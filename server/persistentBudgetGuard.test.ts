import type { SupabaseClient } from '@supabase/supabase-js'
import express from 'express'
import type { Server } from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_RESERVATION_MICRODOLLARS } from './abuseProtection.ts'
import {
  resolveDailyBudgetUsdFromEnv,
  tryReservePersistentAiBudget,
} from './persistentGuards.ts'
import { createWorkloadExtractHandler } from './workloadExtractHandler.ts'

interface LedgerState {
  spent: number
  reserved: number
}

/**
 * In-memory atomic simulator matching the PostgreSQL RPC contract in
 * supabase/migrations/002_hybrid_usage_intelligence.sql (FOR UPDATE row lock semantics).
 */
function createMockBudgetSupabaseClient(options: { failRpc?: boolean } = {}) {
  const days = new Map<string, LedgerState>()
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = []

  const getRow = (dayKey: string): LedgerState => {
    let row = days.get(dayKey)
    if (!row) {
      row = { spent: 0, reserved: 0 }
      days.set(dayKey, row)
    }
    return row
  }

  const client = {
    rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args })
      if (options.failRpc) {
        return { data: null, error: { message: 'function public.reserve_ai_budget does not exist' } }
      }
      const dayKey = String(args.p_day_key)
      const row = getRow(dayKey)

      if (fn === 'reserve_ai_budget') {
        const budget = Number(args.p_budget_microdollars)
        const reserve = Number(args.p_reserve_microdollars)
        if (row.spent + row.reserved + reserve > budget) {
          return {
            data: [{ reserved: false, spent_microdollars: row.spent, reserved_microdollars: row.reserved }],
            error: null,
          }
        }
        row.reserved += reserve
        return {
          data: [{ reserved: true, spent_microdollars: row.spent, reserved_microdollars: row.reserved }],
          error: null,
        }
      }

      if (fn === 'settle_ai_budget') {
        const reserve = Math.max(0, Number(args.p_reserve_microdollars))
        const actual = Math.max(0, Number(args.p_actual_microdollars))
        row.reserved = Math.max(0, row.reserved - reserve)
        row.spent += actual
        return { data: null, error: null }
      }

      if (fn === 'release_ai_budget') {
        const reserve = Math.max(0, Number(args.p_reserve_microdollars))
        row.reserved = Math.max(0, row.reserved - reserve)
        return { data: null, error: null }
      }

      return { data: null, error: { message: `Unknown RPC ${fn}` } }
    }),
  } as unknown as SupabaseClient

  return { client, days, calls, getRow }
}

describe('resolveDailyBudgetUsdFromEnv', () => {
  it('parses valid positive numbers and safely falls back for empty, zero, negative, or NaN values', () => {
    expect(resolveDailyBudgetUsdFromEnv({})).toBe(5)
    expect(resolveDailyBudgetUsdFromEnv({ AI_DAILY_BUDGET_USD: '12.50' })).toBe(12.5)
    expect(resolveDailyBudgetUsdFromEnv({ AI_DAILY_BUDGET_USD: '0' })).toBe(5)
    expect(resolveDailyBudgetUsdFromEnv({ AI_DAILY_BUDGET_USD: '-3' })).toBe(5)
    expect(resolveDailyBudgetUsdFromEnv({ AI_DAILY_BUDGET_USD: 'abc' })).toBe(5)
    expect(resolveDailyBudgetUsdFromEnv({ AI_DAILY_BUDGET_USD: '99999' })).toBe(1000)
  })
})

describe('tryReservePersistentAiBudget', () => {
  it('serializes concurrent reservations atomically against the UTC daily cap and prevents overspend', async () => {
    const mock = createMockBudgetSupabaseClient()
    const now = new Date('2026-12-20T12:00:00Z')

    // $0.10 cap with default $0.05 (50,000 microdollar) reservation allows EXACTLY 2 concurrent reserves
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        tryReservePersistentAiBudget({
          client: mock.client,
          dailyBudgetUsd: 0.1,
          now,
        }),
      ),
    )

    const reserved = results.filter((r) => r.status === 'reserved')
    const exhausted = results.filter((r) => r.status === 'exhausted')
    expect(reserved).toHaveLength(2)
    expect(exhausted).toHaveLength(3)
    expect(mock.getRow('2026-12-20').reserved).toBe(DEFAULT_RESERVATION_MICRODOLLARS * 2)
  })

  it('settles actual usage, charges full $0.05 conservatively when usage is missing, and releases cleanly on failure', async () => {
    const mock = createMockBudgetSupabaseClient()
    const day = new Date('2026-12-20T23:55:00Z')

    // 1. Real usage settlement (idempotent double call ignored)
    const r1 = await tryReservePersistentAiBudget({ client: mock.client, dailyBudgetUsd: 5, now: day })
    expect(r1.status).toBe('reserved')
    if (r1.status === 'reserved') {
      const settled = await r1.reservation.settleAsync({
        totalInputTokens: 1000,
        totalOutputTokens: 200,
        totalTokens: 1200,
      })
      expect(settled).toBe(3000) // 1000*1.5 + 200*7.5 microdollars
      expect(await r1.reservation.settleAsync()).toBe(0)
    }

    // 2. Missing usage metadata -> conservative full $0.05 charge
    const r2 = await tryReservePersistentAiBudget({ client: mock.client, dailyBudgetUsd: 5, now: day })
    expect(r2.status).toBe('reserved')
    if (r2.status === 'reserved') {
      const settled = await r2.reservation.settleAsync(undefined)
      expect(settled).toBe(DEFAULT_RESERVATION_MICRODOLLARS)
    }

    // 3. Failure release (idempotent)
    const r3 = await tryReservePersistentAiBudget({ client: mock.client, dailyBudgetUsd: 5, now: day })
    expect(r3.status).toBe('reserved')
    if (r3.status === 'reserved') {
      await r3.reservation.releaseAsync()
      await r3.reservation.releaseAsync()
    }

    expect(mock.getRow('2026-12-20').reserved).toBe(0)
    expect(mock.getRow('2026-12-20').spent).toBe(3000 + DEFAULT_RESERVATION_MICRODOLLARS)
  })

  it('tracks separate UTC calendar days independently', async () => {
    const mock = createMockBudgetSupabaseClient()
    const d1 = await tryReservePersistentAiBudget({
      client: mock.client,
      dailyBudgetUsd: 0.05,
      now: new Date('2026-12-20T23:59:59Z'),
    })
    const d2 = await tryReservePersistentAiBudget({
      client: mock.client,
      dailyBudgetUsd: 0.05,
      now: new Date('2026-12-21T00:00:01Z'),
    })
    expect(d1.status).toBe('reserved')
    expect(d2.status).toBe('reserved')
  })

  it('returns status unavailable (not exhausted) when the PostgreSQL RPC errors', async () => {
    const mock = createMockBudgetSupabaseClient({ failRpc: true })
    const res = await tryReservePersistentAiBudget({ client: mock.client, dailyBudgetUsd: 5 })
    expect(res.status).toBe('unavailable')
  })
})

describe('POST /api/workloads/extract persistent budget wiring', () => {
  let server: Server | null = null

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()))
      server = null
    }
  })

  async function startApp(handler: express.RequestHandler) {
    const app = express()
    app.use(express.json())
    app.post('/api/workloads/extract', handler)
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s))
    })
    const addr = server.address() as { port: number }
    return `http://127.0.0.1:${addr.port}`
  }

  it('fails closed with 503 AI_BUDGET_UNAVAILABLE in production when no persistent client is configured', async () => {
    const extractor = vi.fn()
    const base = await startApp(
      createWorkloadExtractHandler({
        getApiKey: () => 'dummy-key',
        extractRawText: extractor,
        supabaseClient: null,
        isProduction: true,
      }),
    )

    const res = await fetch(`${base}/api/workloads/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ description: 'Support bot handling 100k requests monthly on GPT-4.1' }),
    })
    expect(res.status).toBe(503)
    const body = (await res.json()) as { code: string }
    expect(body.code).toBe('AI_BUDGET_UNAVAILABLE')
    expect(extractor).not.toHaveBeenCalled()
  })

  it('reserves via RPC, settles on success, releases on upstream failure, and rejects RPC errors with 503', async () => {
    const mock = createMockBudgetSupabaseClient()
    let shouldFail = false
    const base = await startApp(
      createWorkloadExtractHandler({
        getApiKey: () => 'dummy-key',
        supabaseClient: mock.client,
        dailyBudgetUsd: 5,
        isProduction: true,
        extractRawText: async () => {
          if (shouldFail) throw new Error('upstream timeout')
          return {
            text: JSON.stringify({
              name: 'Support Bot',
              provider: 'openai',
              currentModel: 'gpt-4.1',
              monthlyRequests: 10000,
              avgInputTokens: null,
              avgOutputTokens: null,
              taskType: 'chat_support',
              qualityRequirement: null,
              cacheablePrefixShare: null,
              batchEligibleShare: null,
              missingFields: ['avgInputTokens', 'avgOutputTokens'],
              uncertainties: [],
            }),
            usage: { totalInputTokens: 500, totalOutputTokens: 100, totalTokens: 600 },
          }
        },
      }),
    )

    const okRes = await fetch(`${base}/api/workloads/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ description: 'Support bot handling 10k requests monthly on GPT-4.1' }),
    })
    expect(okRes.status).toBe(200)
    expect(mock.calls.map((c) => c.fn)).toEqual(['reserve_ai_budget', 'settle_ai_budget'])

    shouldFail = true
    const failRes = await fetch(`${base}/api/workloads/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ description: 'Support bot handling 10k requests monthly on GPT-4.1' }),
    })
    expect(failRes.status).toBe(502)
    expect(mock.calls.map((c) => c.fn)).toEqual([
      'reserve_ai_budget',
      'settle_ai_budget',
      'reserve_ai_budget',
      'release_ai_budget',
    ])
  })
})
