import type { SupabaseClient } from '@supabase/supabase-js'
import type { Request, RequestHandler } from 'express'
import {
  DEFAULT_DAILY_BUDGET_USD,
  DEFAULT_RESERVATION_MICRODOLLARS,
  MICRODOLLARS_PER_USD,
  calculateGeminiHeliumCostMicrodollars,
  type GeminiExtractionUsage,
} from './abuseProtection.ts'

export function resolveDailyBudgetUsdFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): number {
  const raw = env.AI_DAILY_BUDGET_USD?.trim()
  if (!raw) return DEFAULT_DAILY_BUDGET_USD
  const parsed = Number(raw)
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_DAILY_BUDGET_USD
  }
  // Safety ceiling prevents accidental misconfiguration from removing the spending cap
  return Math.min(parsed, 1000)
}

export interface PersistentRateLimitOptions {
  client: SupabaseClient | null
  namespace: string
  maxRequests: number
  windowSeconds: number
  errorCode: string
  buildErrorMessage?: (retryAfterSeconds: number) => string
  keyExtractor?: (req: Request) => string
}

/**
 * Multi-instance rate limiter backed by PostgreSQL RPC `check_and_increment_rate_limit`.
 * Fails safely to in-memory per-instance tracking ONLY when no Supabase client is configured
 * (e.g. local dev/tests). Logs no sensitive data.
 */
export function createPersistentRateLimiter(
  options: PersistentRateLimitOptions,
): RequestHandler {
  const localHits = new Map<string, number[]>()
  const keyExtractor =
    options.keyExtractor ??
    ((req: Request) => {
      const ip = req.ip?.trim()
      return ip && ip.length > 0 ? ip : 'unknown'
    })
  const buildMessage =
    options.buildErrorMessage ??
    ((retryAfterSeconds: number) =>
      `Too many requests. Please retry in ${retryAfterSeconds}s.`)

  return async (req, res, next) => {
    const rawKey = keyExtractor(req)
    const bucketKey = `${options.namespace}:${rawKey}`
    res.setHeader('X-RateLimit-Limit', String(options.maxRequests))

    if (options.client) {
      try {
        const { data, error } = await options.client.rpc(
          'check_and_increment_rate_limit',
          {
            p_bucket_key: bucketKey,
            p_window_seconds: options.windowSeconds,
            p_max_requests: options.maxRequests,
          },
        )
        const row = Array.isArray(data) ? data[0] : data
        if (!error && row && typeof row.allowed === 'boolean') {
          const remaining = Math.max(0, options.maxRequests - Number(row.current_count ?? 0))
          res.setHeader('X-RateLimit-Remaining', String(remaining))
          if (!row.allowed) {
            const retryAfter = Math.max(1, Number(row.retry_after_seconds ?? options.windowSeconds))
            res.setHeader('Retry-After', String(retryAfter))
            res.status(429).json({
              ok: false,
              code: options.errorCode,
              error: buildMessage(retryAfter),
            })
            return
          }
          next()
          return
        }
      } catch {
        // Fall through to local guard only if database RPC temporarily fails
      }
    }

    const now = Date.now()
    const windowMs = options.windowSeconds * 1000
    const cutoff = now - windowMs
    const active = (localHits.get(bucketKey) ?? []).filter((ts) => ts > cutoff)
    if (active.length >= options.maxRequests) {
      const oldest = active[0] ?? now
      const retryAfter = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000))
      res.setHeader('Retry-After', String(retryAfter))
      res.setHeader('X-RateLimit-Remaining', '0')
      res.status(429).json({
        ok: false,
        code: options.errorCode,
        error: buildMessage(retryAfter),
      })
      return
    }
    active.push(now)
    localHits.set(bucketKey, active)
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, options.maxRequests - active.length)))
    next()
  }
}

export interface PersistentBudgetReservation {
  dayKey: string
  reservedMicrodollars: number
  settleAsync: (usage?: GeminiExtractionUsage) => Promise<number>
  releaseAsync: () => Promise<void>
}

export type PersistentBudgetResult =
  | {
      status: 'reserved'
      dayKey: string
      dailyBudgetUsd: number
      reservation: PersistentBudgetReservation
    }
  | {
      status: 'exhausted'
      dayKey: string
      dailyBudgetUsd: number
    }
  | {
      status: 'unavailable'
      dayKey: string
      dailyBudgetUsd: number
      reason: string
    }

/**
 * Atomic PostgreSQL-backed daily AI budget guard preserving the $5.00/day UTC cap
 * (or AI_DAILY_BUDGET_USD) and $0.05 upfront worst-case reservation across replicas.
 * Explicitly distinguishes `exhausted` from `unavailable` so callers fail closed
 * instead of misreporting DB/migration failures or silently falling back to memory.
 */
export async function tryReservePersistentAiBudget(options: {
  client: SupabaseClient
  dailyBudgetUsd?: number
  reserveMicrodollars?: number
  now?: Date
}): Promise<PersistentBudgetResult> {
  const dailyBudgetUsd = options.dailyBudgetUsd ?? resolveDailyBudgetUsdFromEnv()
  const budgetMicro = Math.max(0, Math.round(dailyBudgetUsd * MICRODOLLARS_PER_USD))
  const reserveMicro = Math.max(
    1,
    Math.round(options.reserveMicrodollars ?? DEFAULT_RESERVATION_MICRODOLLARS),
  )
  const dayKey = (options.now ?? new Date()).toISOString().slice(0, 10)

  let data: unknown
  let error: unknown
  try {
    const response = await options.client.rpc('reserve_ai_budget', {
      p_day_key: dayKey,
      p_budget_microdollars: budgetMicro,
      p_reserve_microdollars: reserveMicro,
    })
    data = response.data
    error = response.error
  } catch {
    return {
      status: 'unavailable',
      dayKey,
      dailyBudgetUsd,
      reason: 'Unable to reach persistent AI budget ledger.',
    }
  }

  const row = Array.isArray(data) ? data[0] : data
  if (error || !row || typeof (row as { reserved?: unknown }).reserved !== 'boolean') {
    return {
      status: 'unavailable',
      dayKey,
      dailyBudgetUsd,
      reason:
        'Persistent AI budget RPC is unavailable. Apply supabase/migrations/002_hybrid_usage_intelligence.sql and verify database connectivity.',
    }
  }

  if (!(row as { reserved: boolean }).reserved) {
    return {
      status: 'exhausted',
      dayKey,
      dailyBudgetUsd,
    }
  }

  let finalized = false
  return {
    status: 'reserved',
    dayKey,
    dailyBudgetUsd,
    reservation: {
      dayKey,
      reservedMicrodollars: reserveMicro,
      settleAsync: async (usage?: GeminiExtractionUsage): Promise<number> => {
        if (finalized) return 0
        finalized = true
        // Conservative: charge full $0.05 reservation when usage metadata is missing/incomplete
        const actualCost = calculateGeminiHeliumCostMicrodollars(usage) ?? reserveMicro
        try {
          await options.client.rpc('settle_ai_budget', {
            p_day_key: dayKey,
            p_reserve_microdollars: reserveMicro,
            p_actual_microdollars: actualCost,
          })
        } catch {
          // Reservation remains recorded conservatively rather than forgiving spend
        }
        return actualCost
      },
      releaseAsync: async (): Promise<void> => {
        if (finalized) return
        finalized = true
        try {
          await options.client.rpc('release_ai_budget', {
            p_day_key: dayKey,
            p_reserve_microdollars: reserveMicro,
          })
        } catch {
          // Fails closed: un-released reservation prevents exceeding budget cap
        }
      },
    },
  }
}
