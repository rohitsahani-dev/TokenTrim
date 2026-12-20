import type { Request, RequestHandler } from 'express'
import {
  MAX_INTAKE_DESCRIPTION_LENGTH,
  WORKLOAD_EXTRACTION_RESPONSE_SCHEMA,
  WORKLOAD_EXTRACTION_SYSTEM_INSTRUCTION,
  type WorkloadIntakeApiError,
} from '../src/lib/workloadIntake.ts'

export const MICRODOLLARS_PER_USD = 1_000_000

/**
 * Documented Gemini Helium (gemini-helium) Gemini Developer API paid-tier rates (USD per 1M tokens).
 * Because 1M tokens = 1,000,000 microdollars, USD-per-1M equals microdollars-per-token directly.
 */
export const GEMINI_HELIUM_PRICING = {
  inputUsdPerMillion: 1.5,
  cachedInputUsdPerMillion: 0.075,
  outputUsdPerMillion: 7.5, // Includes generated text and thinking/reasoning tokens
} as const

export const EXTRACTION_MAX_OUTPUT_TOKENS = 4096

/**
 * Worst-case uncached input token audit (SentencePiece / UTF-8 byte-fallback upper bound):
 * - System instruction: 1,545 chars (1,547 UTF-8 bytes)
 * - JSON response schema sent in response_format: 2,561 UTF-8 bytes
 * - User description (max 2,000 UTF-16 code units -> max 3 * 2,000 = 6,000 UTF-8 bytes for 3-byte BMP chars)
 * - Conservative API/role/schema-grammar framing overhead: 500 tokens
 * Total worst-case uncached input = 10,608 tokens ($0.015912 at $1.50/1M).
 * Combined with 4,096 max output+thinking tokens ($0.030720 at $7.50/1M),
 * worst-case single request cost = $0.046632 (46,632 microdollars) > $0.04.
 */
export const EXTRACTION_API_INSTRUCTION_OVERHEAD_TOKENS = 500
export const WORST_CASE_INPUT_TOKEN_BREAKDOWN = {
  systemInstructionBytes: Buffer.byteLength(WORKLOAD_EXTRACTION_SYSTEM_INSTRUCTION, 'utf8'),
  responseSchemaBytes: Buffer.byteLength(
    JSON.stringify(WORKLOAD_EXTRACTION_RESPONSE_SCHEMA),
    'utf8',
  ),
  maxUserDescriptionUtf8Bytes: MAX_INTAKE_DESCRIPTION_LENGTH * 3,
  apiInstructionOverheadTokens: EXTRACTION_API_INSTRUCTION_OVERHEAD_TOKENS,
} as const

export const EXTRACTION_WORST_CASE_INPUT_TOKENS =
  WORST_CASE_INPUT_TOKEN_BREAKDOWN.systemInstructionBytes +
  WORST_CASE_INPUT_TOKEN_BREAKDOWN.responseSchemaBytes +
  WORST_CASE_INPUT_TOKEN_BREAKDOWN.maxUserDescriptionUtf8Bytes +
  WORST_CASE_INPUT_TOKEN_BREAKDOWN.apiInstructionOverheadTokens

export const WORST_CASE_EXTRACTION_COST_MICRODOLLARS = Math.ceil(
  EXTRACTION_WORST_CASE_INPUT_TOKENS * GEMINI_HELIUM_PRICING.inputUsdPerMillion +
    EXTRACTION_MAX_OUTPUT_TOKENS * GEMINI_HELIUM_PRICING.outputUsdPerMillion,
)

/**
 * $0.04 (40,000 microdollars) is insufficient for worst-case uncached input (10,608 tokens = $0.015912)
 * plus 4,096 output+thinking tokens ($0.030720) = $0.046632.
 * Reserve $0.05 (50,000 microdollars) upfront so the maximum bounded request cannot exceed its reserve.
 */
export const DEFAULT_RESERVATION_MICRODOLLARS = 50_000
export const DEFAULT_DAILY_BUDGET_USD = 5.0

export const DEFAULT_RATE_LIMIT_MAX_REQUESTS = 15
export const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000

export interface GeminiExtractionUsage {
  totalInputTokens?: number
  totalCachedTokens?: number
  totalOutputTokens?: number
  totalThoughtTokens?: number
  totalTokens?: number
}

export interface IpRateLimiterOptions {
  maxRequests?: number
  windowMs?: number
  now?: () => number
  keyExtractor?: (req: Request) => string
  errorCode?: string
  buildErrorMessage?: (retryAfterSeconds: number, maxRequests: number) => string
}

export function createIpRateLimiter(
  options: IpRateLimiterOptions = {},
): RequestHandler {
  const maxRequests = options.maxRequests ?? DEFAULT_RATE_LIMIT_MAX_REQUESTS
  const windowMs = options.windowMs ?? DEFAULT_RATE_LIMIT_WINDOW_MS
  const now = options.now ?? (() => Date.now())
  const errorCode = options.errorCode ?? 'AI_RATE_LIMITED'
  const buildErrorMessage =
    options.buildErrorMessage ??
    ((retryAfterSeconds: number, limit: number) =>
      `Rate limit exceeded (max ${limit} extraction requests per minute). Retry in ${retryAfterSeconds}s or continue with manual workload entry.`)
  const keyExtractor =
    options.keyExtractor ??
    ((req: Request) => {
      const ip = req.ip?.trim()
      return ip && ip.length > 0 ? ip : 'unknown'
    })

  const hitsByIp = new Map<string, number[]>()

  const pruneIdleKeys = (cutoff: number) => {
    if (hitsByIp.size < 2048) return
    for (const [key, timestamps] of hitsByIp.entries()) {
      const active = timestamps.filter((ts) => ts > cutoff)
      if (active.length === 0) {
        hitsByIp.delete(key)
      } else {
        hitsByIp.set(key, active)
      }
    }
  }

  return (req, res, next) => {
    const currentTime = now()
    const cutoff = currentTime - windowMs
    const clientKey = keyExtractor(req)

    const existing = hitsByIp.get(clientKey) ?? []
    const activeTimestamps = existing.filter((ts) => ts > cutoff)

    res.setHeader('X-RateLimit-Limit', String(maxRequests))

    if (activeTimestamps.length >= maxRequests) {
      const oldestActive = activeTimestamps[0] ?? currentTime
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldestActive + windowMs - currentTime) / 1000),
      )

      hitsByIp.set(clientKey, activeTimestamps)
      res.setHeader('Retry-After', String(retryAfterSeconds))
      res.setHeader('X-RateLimit-Remaining', '0')
      res.setHeader(
        'X-RateLimit-Reset',
        String(Math.ceil((oldestActive + windowMs) / 1000)),
      )

      const payload = {
        ok: false,
        code: errorCode,
        error: buildErrorMessage(retryAfterSeconds, maxRequests),
      } satisfies { ok: false; code: string; error: string }
      res.status(429).json(payload as WorkloadIntakeApiError)
      return
    }

    activeTimestamps.push(currentTime)
    hitsByIp.set(clientKey, activeTimestamps)
    pruneIdleKeys(cutoff)

    res.setHeader(
      'X-RateLimit-Remaining',
      String(Math.max(0, maxRequests - activeTimestamps.length)),
    )
    next()
  }
}

function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

/**
 * Computes actual request cost in microdollars from documented gemini-helium pricing.
 * Returns null if usage metadata does not contain valid input/output token counts so
 * callers never assume an unmeasured request was free.
 */
export function calculateGeminiHeliumCostMicrodollars(
  usage?: GeminiExtractionUsage,
): number | null {
  if (!usage || !isNonNegativeFinite(usage.totalInputTokens)) {
    return null
  }

  const hasOutput = isNonNegativeFinite(usage.totalOutputTokens)
  const hasThought = isNonNegativeFinite(usage.totalThoughtTokens)
  if (!hasOutput && !hasThought) {
    return null
  }

  const totalInput = usage.totalInputTokens
  const rawCached = isNonNegativeFinite(usage.totalCachedTokens)
    ? usage.totalCachedTokens
    : 0
  const cachedTokens = Math.min(rawCached, totalInput)
  const uncachedInputTokens = Math.max(0, totalInput - cachedTokens)

  const outputTokens = hasOutput ? (usage.totalOutputTokens ?? 0) : 0
  const thoughtTokens = hasThought ? (usage.totalThoughtTokens ?? 0) : 0
  const combinedOutputPlusThought = outputTokens + thoughtTokens

  // Guard against double-counting if total_tokens reflects total_output_tokens already including thoughts
  const billedOutputTokens = isNonNegativeFinite(usage.totalTokens)
    ? Math.max(outputTokens, Math.min(combinedOutputPlusThought, Math.max(0, usage.totalTokens - totalInput)))
    : combinedOutputPlusThought

  const microdollars =
    uncachedInputTokens * GEMINI_HELIUM_PRICING.inputUsdPerMillion +
    cachedTokens * GEMINI_HELIUM_PRICING.cachedInputUsdPerMillion +
    billedOutputTokens * GEMINI_HELIUM_PRICING.outputUsdPerMillion

  return Math.max(1, Math.ceil(microdollars))
}

export interface BudgetReservation {
  dayKey: string
  reservedMicrodollars: number
  settle: (usage?: GeminiExtractionUsage) => number
  release: () => void
}

export interface BudgetSnapshot {
  dayKey: string
  dailyBudgetUsd: number
  spentUsd: number
  reservedUsd: number
  remainingUsd: number
  exhausted: boolean
}

export interface DailyBudgetGuardOptions {
  dailyBudgetUsd?: number
  reservePerRequestMicrodollars?: number
  now?: () => Date
}

function getUtcDayKey(date: Date): string {
  return date.toISOString().slice(0, 10)
}

export class DailyBudgetGuard {
  private readonly budgetMicrodollars: number
  private readonly reserveMicrodollars: number
  private readonly now: () => Date

  private dayKey: string
  private spentMicrodollars = 0
  private reservedMicrodollars = 0

  constructor(options: DailyBudgetGuardOptions = {}) {
    const budgetUsd = options.dailyBudgetUsd ?? DEFAULT_DAILY_BUDGET_USD
    this.budgetMicrodollars = Math.max(0, Math.round(budgetUsd * MICRODOLLARS_PER_USD))
    this.reserveMicrodollars = Math.max(
      1,
      Math.round(options.reservePerRequestMicrodollars ?? DEFAULT_RESERVATION_MICRODOLLARS),
    )
    this.now = options.now ?? (() => new Date())
    this.dayKey = getUtcDayKey(this.now())
  }

  private rollOverIfNeeded(): void {
    const currentDay = getUtcDayKey(this.now())
    if (currentDay !== this.dayKey) {
      this.dayKey = currentDay
      this.spentMicrodollars = 0
      this.reservedMicrodollars = 0
    }
  }

  getSnapshot(): BudgetSnapshot {
    this.rollOverIfNeeded()
    const committed = this.spentMicrodollars + this.reservedMicrodollars
    const remainingMicro = Math.max(0, this.budgetMicrodollars - committed)
    return {
      dayKey: this.dayKey,
      dailyBudgetUsd: this.budgetMicrodollars / MICRODOLLARS_PER_USD,
      spentUsd: this.spentMicrodollars / MICRODOLLARS_PER_USD,
      reservedUsd: this.reservedMicrodollars / MICRODOLLARS_PER_USD,
      remainingUsd: remainingMicro / MICRODOLLARS_PER_USD,
      exhausted: remainingMicro < this.reserveMicrodollars,
    }
  }

  tryReserve(): BudgetReservation | null {
    this.rollOverIfNeeded()
    const committed = this.spentMicrodollars + this.reservedMicrodollars
    if (committed + this.reserveMicrodollars > this.budgetMicrodollars) {
      return null
    }

    const reservationDay = this.dayKey
    const reservedAmount = this.reserveMicrodollars
    this.reservedMicrodollars += reservedAmount

    let finalized = false

    return {
      dayKey: reservationDay,
      reservedMicrodollars: reservedAmount,
      settle: (usage?: GeminiExtractionUsage): number => {
        if (finalized) return 0
        finalized = true

        this.rollOverIfNeeded()
        // Never assume a completed request was free if usage is unavailable
        const actualCost =
          calculateGeminiHeliumCostMicrodollars(usage) ?? reservedAmount

        if (this.dayKey === reservationDay) {
          this.reservedMicrodollars = Math.max(
            0,
            this.reservedMicrodollars - reservedAmount,
          )
          this.spentMicrodollars += actualCost
        }

        return actualCost
      },
      release: (): void => {
        if (finalized) return
        finalized = true

        this.rollOverIfNeeded()
        if (this.dayKey === reservationDay) {
          this.reservedMicrodollars = Math.max(
            0,
            this.reservedMicrodollars - reservedAmount,
          )
        }
      },
    }
  }
}
