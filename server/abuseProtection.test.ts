import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import type {
  WorkloadIntakeApiError,
  WorkloadIntakeApiSuccess,
} from '../src/lib/workloadIntake'
import {
  DEFAULT_DAILY_BUDGET_USD,
  DEFAULT_RESERVATION_MICRODOLLARS,
  DailyBudgetGuard,
  EXTRACTION_MAX_OUTPUT_TOKENS,
  EXTRACTION_WORST_CASE_INPUT_TOKENS,
  MICRODOLLARS_PER_USD,
  WORST_CASE_EXTRACTION_COST_MICRODOLLARS,
  WORST_CASE_INPUT_TOKEN_BREAKDOWN,
  calculateGeminiHeliumCostMicrodollars,
} from './abuseProtection'
import { createApiApp, type CreateApiAppOptions } from './app'

const VALID_DESCRIPTION =
  'I operate a customer support chatbot with 100,000 requests per month, averaging 1,500 input tokens and 300 output tokens per request. It currently uses GPT-4.1.'

const VALID_EXTRACTION_JSON = JSON.stringify({
  name: 'Customer support chatbot',
  provider: 'openai',
  currentModel: 'GPT-4.1',
  monthlyRequests: 100000,
  avgInputTokens: 1500,
  avgOutputTokens: 300,
  taskType: 'chat_support',
  qualityRequirement: null,
  cacheablePrefixShare: null,
  batchEligibleShare: null,
  missingFields: ['qualityRequirement', 'cacheablePrefixShare', 'batchEligibleShare'],
  uncertainties: [],
})

async function startTestServer(options: CreateApiAppOptions) {
  const app = createApiApp(options)
  // Add a non-extraction route to prove rate limiting is scoped only to /api/workloads/extract
  app.get('/healthz', (_req, res) => {
    res.status(200).json({ ok: true })
  })
  const server = http.createServer(app)
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address() as AddressInfo
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections?.()
        server.close((err) => (err ? reject(err) : resolve()))
      }),
  }
}

describe('AI API Abuse Protection — Per-IP Rate Limit & Daily Budget Guard', () => {
  const closers: Array<() => Promise<void>> = []

  afterEach(async () => {
    while (closers.length > 0) {
      const close = closers.pop()
      if (close) await close()
    }
  })

  it('allows up to 15 requests per minute per IP and rejects the 16th with 429 + Retry-After without affecting other routes or IPs', async () => {
    let clockMs = 1_797_642_000_000
    const srv = await startTestServer({
      getApiKey: () => 'test-key',
      extractRawText: async () => ({
        text: VALID_EXTRACTION_JSON,
        usage: {
          totalInputTokens: 1000,
          totalOutputTokens: 200,
          totalThoughtTokens: 100,
          totalTokens: 1300,
        },
      }),
      rateLimiter: {
        maxRequests: 15,
        windowMs: 60_000,
        now: () => clockMs,
      },
    })
    closers.push(srv.close)

    for (let i = 0; i < 15; i += 1) {
      const res = await fetch(`${srv.baseUrl}/api/workloads/extract`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': '203.0.113.10',
        },
        body: JSON.stringify({ description: VALID_DESCRIPTION }),
      })
      expect(res.status).toBe(200)
      expect(res.headers.get('X-RateLimit-Limit')).toBe('15')
      expect(res.headers.get('X-RateLimit-Remaining')).toBe(String(14 - i))
    }

    // 16th request from same IP within the 60s window must be rejected
    const blockedRes = await fetch(`${srv.baseUrl}/api/workloads/extract`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '203.0.113.10',
      },
      body: JSON.stringify({ description: VALID_DESCRIPTION }),
    })
    expect(blockedRes.status).toBe(429)
    const retryAfter = Number(blockedRes.headers.get('Retry-After'))
    expect(retryAfter).toBeGreaterThanOrEqual(1)
    expect(retryAfter).toBeLessThanOrEqual(60)
    const blockedBody = (await blockedRes.json()) as WorkloadIntakeApiError
    expect(blockedBody.ok).toBe(false)
    expect(blockedBody.code).toBe('AI_RATE_LIMITED')

    // Other application routes must remain unaffected for the same IP
    const healthRes = await fetch(`${srv.baseUrl}/healthz`, {
      headers: { 'X-Forwarded-For': '203.0.113.10' },
    })
    expect(healthRes.status).toBe(200)

    // Different IP address must still be allowed
    const otherIpRes = await fetch(`${srv.baseUrl}/api/workloads/extract`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.42',
      },
      body: JSON.stringify({ description: VALID_DESCRIPTION }),
    })
    expect(otherIpRes.status).toBe(200)

    // Advancing past the 60s window allows the first IP again
    clockMs += 60_001
    const recoveredRes = await fetch(`${srv.baseUrl}/api/workloads/extract`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '203.0.113.10',
      },
      body: JSON.stringify({ description: VALID_DESCRIPTION }),
    })
    expect(recoveredRes.status).toBe(200)
  })

  it('rejects requests once daily budget is exhausted and never assumes free requests when usage is unavailable', async () => {
    // Budget $0.08 with $0.04 conservative reservation allows 2 requests when usage metadata is missing
    const guard = new DailyBudgetGuard({
      dailyBudgetUsd: 0.08,
      reservePerRequestMicrodollars: 40_000,
    })

    let providerCalls = 0
    const srv = await startTestServer({
      getApiKey: () => 'test-key',
      budgetGuard: guard,
      // Bare string return simulates missing usage metadata -> must settle at conservative $0.04, not $0
      extractRawText: async () => {
        providerCalls += 1
        return VALID_EXTRACTION_JSON
      },
    })
    closers.push(srv.close)

    for (let i = 0; i < 2; i += 1) {
      const res = await fetch(`${srv.baseUrl}/api/workloads/extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description: VALID_DESCRIPTION }),
      })
      expect(res.status).toBe(200)
    }

    expect(providerCalls).toBe(2)
    expect(guard.getSnapshot().spentUsd).toBeCloseTo(0.08, 6)
    expect(guard.getSnapshot().exhausted).toBe(true)

    const exhaustedRes = await fetch(`${srv.baseUrl}/api/workloads/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ description: VALID_DESCRIPTION }),
    })
    expect(exhaustedRes.status).toBe(503)
    const exhaustedBody = (await exhaustedRes.json()) as WorkloadIntakeApiError
    expect(exhaustedBody.code).toBe('AI_BUDGET_EXHAUSTED')
    expect(providerCalls).toBe(2)
  })

  it('prevents concurrent requests from exceeding the daily budget via upfront reservations', async () => {
    const guard = new DailyBudgetGuard({
      dailyBudgetUsd: 0.1,
      reservePerRequestMicrodollars: 50_000,
    })

    let releaseInFlight!: () => void
    const inFlightGate = new Promise<void>((resolve) => {
      releaseInFlight = resolve
    })
    let markTwoStarted!: () => void
    const twoStarted = new Promise<void>((resolve) => {
      markTwoStarted = resolve
    })
    let startedCount = 0

    const srv = await startTestServer({
      getApiKey: () => 'test-key',
      budgetGuard: guard,
      extractRawText: async () => {
        startedCount += 1
        if (startedCount === 2) {
          markTwoStarted()
        }
        await inFlightGate
        return {
          text: VALID_EXTRACTION_JSON,
          usage: {
            totalInputTokens: 1000,
            totalOutputTokens: 200,
            totalThoughtTokens: 100,
            totalTokens: 1300,
          },
        }
      },
    })
    closers.push(srv.close)

    try {
      // Launch 2 concurrent requests that consume both $0.05 reservations inside $0.10 budget
      const req1 = fetch(`${srv.baseUrl}/api/workloads/extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.0.0.1' },
        body: JSON.stringify({ description: VALID_DESCRIPTION }),
      })
      const req2 = fetch(`${srv.baseUrl}/api/workloads/extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.0.0.2' },
        body: JSON.stringify({ description: VALID_DESCRIPTION }),
      })

      await twoStarted
      expect(startedCount).toBe(2)
      expect(guard.getSnapshot().reservedUsd).toBeCloseTo(0.1, 6)

      // 3rd concurrent request arrives while req1 and req2 are paused in flight
      const res3 = await fetch(`${srv.baseUrl}/api/workloads/extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.0.0.3' },
        body: JSON.stringify({ description: VALID_DESCRIPTION }),
      })
      expect(res3.status).toBe(503)
      expect(((await res3.json()) as WorkloadIntakeApiError).code).toBe(
        'AI_BUDGET_EXHAUSTED',
      )
      expect(startedCount).toBe(2)

      // Let the 2 reserved requests finish and settle to actual usage
      releaseInFlight()
      const [res1, res2] = await Promise.all([req1, req2])
      expect(res1.status).toBe(200)
      expect(res2.status).toBe(200)
      expect(((await res1.json()) as WorkloadIntakeApiSuccess).ok).toBe(true)

      const afterSnapshot = guard.getSnapshot()
      expect(afterSnapshot.reservedUsd).toBe(0)
      // Actual usage: 2 * (1000 * 1.5 + 300 * 7.5) = 2 * 3750 microdollars = $0.0075
      expect(afterSnapshot.spentUsd).toBeCloseTo(0.0075, 6)
    } finally {
      releaseInFlight()
    }
  })

  it('releases reserved budget when the Gemini API call fails', async () => {
    const guard = new DailyBudgetGuard({
      dailyBudgetUsd: 0.04,
      reservePerRequestMicrodollars: 40_000,
    })

    let shouldFail = true
    const srv = await startTestServer({
      getApiKey: () => 'test-key',
      budgetGuard: guard,
      extractRawText: async () => {
        if (shouldFail) {
          throw new Error('Transient Gemini 500 error')
        }
        return {
          text: VALID_EXTRACTION_JSON,
          usage: {
            totalInputTokens: 1000,
            totalOutputTokens: 200,
            totalTokens: 1200,
          },
        }
      },
    })
    closers.push(srv.close)

    const failRes = await fetch(`${srv.baseUrl}/api/workloads/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ description: VALID_DESCRIPTION }),
    })
    expect(failRes.status).toBe(502)

    // Reservation must be released with zero spent
    expect(guard.getSnapshot().reservedUsd).toBe(0)
    expect(guard.getSnapshot().spentUsd).toBe(0)
    expect(guard.getSnapshot().exhausted).toBe(false)

    // Subsequent call succeeds using the freed budget
    shouldFail = false
    const okRes = await fetch(`${srv.baseUrl}/api/workloads/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ description: VALID_DESCRIPTION }),
    })
    expect(okRes.status).toBe(200)
    expect(guard.getSnapshot().spentUsd).toBeCloseTo(0.003, 6)
  })

  it('resets the daily budget automatically at the 00:00 UTC day boundary', () => {
    let currentDate = new Date('2026-12-19T23:59:50.000Z')
    const guard = new DailyBudgetGuard({
      dailyBudgetUsd: 0.04,
      reservePerRequestMicrodollars: 40_000,
      now: () => currentDate,
    })

    const reservation = guard.tryReserve()
    expect(reservation).not.toBeNull()
    reservation?.settle(undefined) // Missing usage -> full $0.04 charged
    expect(guard.getSnapshot().exhausted).toBe(true)
    expect(guard.tryReserve()).toBeNull()

    // Cross midnight UTC
    currentDate = new Date('2026-12-20T00:00:01.000Z')
    const resetSnapshot = guard.getSnapshot()
    expect(resetSnapshot.dayKey).toBe('2026-12-20')
    expect(resetSnapshot.spentUsd).toBe(0)
    expect(resetSnapshot.reservedUsd).toBe(0)
    expect(resetSnapshot.exhausted).toBe(false)
    expect(guard.tryReserve()).not.toBeNull()
  })

  it('calculates documented gemini-helium pricing accurately and returns null when usage is incomplete', () => {
    // 1,000 uncached input ($1.50/1M = 1,500u$) + 1,000 cached ($0.075/1M = 75u$) + 400 output ($7.50/1M = 3,000u$) = 4,575u$
    expect(
      calculateGeminiHeliumCostMicrodollars({
        totalInputTokens: 2000,
        totalCachedTokens: 1000,
        totalOutputTokens: 250,
        totalThoughtTokens: 150,
        totalTokens: 2400,
      }),
    ).toBe(4575)

    // Missing usage or missing output counts -> null (so caller bills conservative reservation)
    expect(calculateGeminiHeliumCostMicrodollars(undefined)).toBeNull()
    expect(calculateGeminiHeliumCostMicrodollars({ totalInputTokens: 500 })).toBeNull()
  })

  it('proves the maximum bounded request (worst-case uncached input + 4,096 output/thinking tokens) cannot exceed its reserved amount', () => {
    // Verify exact worst-case input components: system prompt + JSON schema + max 2,000-char UTF-8 input + API framing
    expect(WORST_CASE_INPUT_TOKEN_BREAKDOWN.systemInstructionBytes).toBe(1547)
    expect(WORST_CASE_INPUT_TOKEN_BREAKDOWN.responseSchemaBytes).toBe(2561)
    expect(WORST_CASE_INPUT_TOKEN_BREAKDOWN.maxUserDescriptionUtf8Bytes).toBe(6000)
    expect(EXTRACTION_WORST_CASE_INPUT_TOKENS).toBe(10608)
    expect(EXTRACTION_MAX_OUTPUT_TOKENS).toBe(4096)

    // $0.04 (40,000 microdollars) would be insufficient ($0.015912 input + $0.030720 output = $0.046632)
    expect(WORST_CASE_EXTRACTION_COST_MICRODOLLARS).toBe(46632)
    expect(WORST_CASE_EXTRACTION_COST_MICRODOLLARS).toBeGreaterThan(40_000)

    // Default reservation ($0.05 = 50,000 microdollars) strictly covers the worst-case request
    expect(DEFAULT_RESERVATION_MICRODOLLARS).toBe(50_000)
    expect(WORST_CASE_EXTRACTION_COST_MICRODOLLARS).toBeLessThanOrEqual(
      DEFAULT_RESERVATION_MICRODOLLARS,
    )

    // Simulate a single request hitting the exact worst-case uncached input + max 4,096 output+thinking tokens
    const guard = new DailyBudgetGuard()
    const reservation = guard.tryReserve()
    expect(reservation).not.toBeNull()
    expect(reservation?.reservedMicrodollars).toBe(DEFAULT_RESERVATION_MICRODOLLARS)

    const settledCostMicrodollars = reservation!.settle({
      totalInputTokens: EXTRACTION_WORST_CASE_INPUT_TOKENS,
      totalCachedTokens: 0,
      totalOutputTokens: 1024,
      totalThoughtTokens: 3072,
      totalTokens: EXTRACTION_WORST_CASE_INPUT_TOKENS + EXTRACTION_MAX_OUTPUT_TOKENS,
    })

    expect(settledCostMicrodollars).toBe(WORST_CASE_EXTRACTION_COST_MICRODOLLARS)
    expect(settledCostMicrodollars).toBeLessThanOrEqual(
      reservation!.reservedMicrodollars,
    )
    expect(guard.getSnapshot().spentUsd).toBe(
      WORST_CASE_EXTRACTION_COST_MICRODOLLARS / MICRODOLLARS_PER_USD,
    )
  })

  it('confirms reservation settlement cannot increase the daily budget or total daily spend beyond $5.00', () => {
    const worstCaseUsage = {
      totalInputTokens: EXTRACTION_WORST_CASE_INPUT_TOKENS,
      totalCachedTokens: 0,
      totalOutputTokens: EXTRACTION_MAX_OUTPUT_TOKENS,
      totalThoughtTokens: 0,
      totalTokens: EXTRACTION_WORST_CASE_INPUT_TOKENS + EXTRACTION_MAX_OUTPUT_TOKENS,
    }

    // Scenario A: 100 worst-case uncached requests ($0.05 reserve each -> 100 reservations fit in $5.00)
    const guardA = new DailyBudgetGuard()
    expect(guardA.getSnapshot().dailyBudgetUsd).toBe(DEFAULT_DAILY_BUDGET_USD)

    for (let i = 0; i < 100; i += 1) {
      const r = guardA.tryReserve()
      expect(r).not.toBeNull()
      r!.settle(worstCaseUsage)
    }

    const snapshotA = guardA.getSnapshot()
    expect(snapshotA.dailyBudgetUsd).toBe(5)
    expect(snapshotA.spentUsd).toBeLessThanOrEqual(5)
    expect(snapshotA.spentUsd + snapshotA.reservedUsd).toBeLessThanOrEqual(5)
    // Even with $0.3368 unused headroom after settling worst-case requests, 7 more fit before exhaustion, never exceeding $5.00
    while (true) {
      const extra = guardA.tryReserve()
      if (!extra) break
      extra.settle(worstCaseUsage)
      const snap = guardA.getSnapshot()
      expect(snap.dailyBudgetUsd).toBe(5)
      expect(snap.spentUsd + snap.reservedUsd).toBeLessThanOrEqual(5)
    }
    expect(guardA.getSnapshot().exhausted).toBe(true)
    expect(guardA.getSnapshot().spentUsd).toBeLessThanOrEqual(5)

    // Scenario B: At exact boundary ($4.95 spent via 99 missing-usage settlements), final $0.05 reservation settles <= $5.00
    const guardB = new DailyBudgetGuard()
    for (let i = 0; i < 99; i += 1) {
      const r = guardB.tryReserve()
      expect(r).not.toBeNull()
      r!.settle(undefined)
    }
    expect(guardB.getSnapshot().spentUsd).toBeCloseTo(4.95, 6)

    const finalSlot = guardB.tryReserve()
    expect(finalSlot).not.toBeNull()
    // No second concurrent reservation can be issued past $5.00
    expect(guardB.tryReserve()).toBeNull()

    // Settling the final slot with missing usage OR worst-case usage never exceeds $5.00
    finalSlot!.settle(undefined)
    // Duplicate settle calls are idempotent no-ops
    expect(finalSlot!.settle(worstCaseUsage)).toBe(0)

    const finalSnapshotB = guardB.getSnapshot()
    expect(finalSnapshotB.dailyBudgetUsd).toBe(5)
    expect(finalSnapshotB.spentUsd).toBe(5)
    expect(finalSnapshotB.reservedUsd).toBe(0)
    expect(finalSnapshotB.remainingUsd).toBe(0)
    expect(finalSnapshotB.exhausted).toBe(true)
    expect(guardB.tryReserve()).toBeNull()
  })
})
