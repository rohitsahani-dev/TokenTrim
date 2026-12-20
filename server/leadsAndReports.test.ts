import http from 'node:http'
import type { AddressInfo } from 'node:net'
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, describe, expect, it } from 'vitest'
import { assessPortfolioCosts } from '../src/lib/costEngine'
import {
  buildPublicReportPayloadFromPortfolio,
  type CreatePublicReportSuccess,
  type GetPublicReportSuccess,
  type LeadOrReportApiError,
  type LeadSubmissionSuccess,
} from '../src/lib/leadAndReportSchemas'
import { DEFAULT_SEED_WORKLOADS } from '../src/lib/workloadStorage'
import { createApiApp, type CreateApiAppOptions } from './app'
import {
  createInMemoryDevPersistenceStore,
  createSupabasePersistenceStore,
  createUnconfiguredProductionPersistenceStore,
  PersistenceError,
  type PersistenceStore,
} from './persistence'
import {
  buildPublicReportSocialMeta,
  injectReportSocialMetaIntoHtml,
} from './reportMetaHtml'

async function startTestServer(options: CreateApiAppOptions = {}) {
  const app = createApiApp(options)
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

function makeSampleReportPayload() {
  const portfolio = assessPortfolioCosts(DEFAULT_SEED_WORKLOADS)
  return buildPublicReportPayloadFromPortfolio(portfolio, 'Shared Optimization Audit')
}

describe('Lead Capture & Public Shareable Reports API', () => {
  const closers: Array<() => Promise<void>> = []

  afterEach(async () => {
    while (closers.length > 0) {
      const close = closers.pop()
      if (close) await close()
    }
  })

  it('accepts valid lead submissions, rejects invalid/missing fields, and blocks duplicate normalized emails', async () => {
    const store = createInMemoryDevPersistenceStore()
    const srv = await startTestServer({ persistenceStore: store })
    closers.push(srv.close)

    // Missing required email
    const missingRes = await fetch(`${srv.baseUrl}/api/leads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ company: 'Acme Corp' }),
    })
    expect(missingRes.status).toBe(400)
    expect(((await missingRes.json()) as LeadOrReportApiError).code).toBe('INVALID_INPUT')

    // Invalid email format
    const invalidEmailRes = await fetch(`${srv.baseUrl}/api/leads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'not-valid-email' }),
    })
    expect(invalidEmailRes.status).toBe(400)
    expect(((await invalidEmailRes.json()) as LeadOrReportApiError).code).toBe('INVALID_INPUT')

    // Valid lead submission
    const validRes = await fetch(`${srv.baseUrl}/api/leads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: '  Alice@Acme.io ',
        company: 'Acme Cloud',
        role: 'VP Engineering',
        monthlySpendBand: '10k_50k',
      }),
    })
    expect(validRes.status).toBe(201)
    const validBody = (await validRes.json()) as LeadSubmissionSuccess
    expect(validBody.ok).toBe(true)
    expect(validBody.storageMode).toBe('memory_dev_only')
    expect(validBody.emailNotificationSent).toBe(false)

    // Duplicate email (case-insensitive normalization)
    const dupRes = await fetch(`${srv.baseUrl}/api/leads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@acme.io' }),
    })
    expect(dupRes.status).toBe(409)
    expect(((await dupRes.json()) as LeadOrReportApiError).code).toBe('DUPLICATE_LEAD')
  })

  it('rejects oversized lead and report payloads cleanly', async () => {
    const store = createInMemoryDevPersistenceStore()
    const srv = await startTestServer({ persistenceStore: store })
    closers.push(srv.close)

    // > 8 KB body limit on /api/leads
    const hugeLeadRes = await fetch(`${srv.baseUrl}/api/leads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'lead@acme.io',
        company: 'x'.repeat(10_000),
      }),
    })
    expect(hugeLeadRes.status).toBe(413)
    expect(((await hugeLeadRes.json()) as LeadOrReportApiError).code).toBe('INVALID_INPUT')

    // > 32 KB body limit on /api/reports
    const hugeReportRes = await fetch(`${srv.baseUrl}/api/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...makeSampleReportPayload(),
        summaryNote: 'x'.repeat(40_000),
      }),
    })
    expect(hugeReportRes.status).toBe(413)
    expect(((await hugeReportRes.json()) as LeadOrReportApiError).code).toBe('INVALID_INPUT')
  })

  it('enforces per-IP rate limiting on lead submissions and public report creation', async () => {
    let clockMs = 1_797_700_000_000
    const store = createInMemoryDevPersistenceStore()
    const srv = await startTestServer({
      persistenceStore: store,
      leadsRateLimiter: { maxRequests: 2, windowMs: 60_000, now: () => clockMs },
      reportsRateLimiter: { maxRequests: 2, windowMs: 60_000, now: () => clockMs },
    })
    closers.push(srv.close)

    for (let i = 0; i < 2; i += 1) {
      const okLead = await fetch(`${srv.baseUrl}/api/leads`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': '198.51.100.50',
        },
        body: JSON.stringify({ email: `user${i}@acme.io` }),
      })
      expect(okLead.status).toBe(201)
    }

    const blockedLead = await fetch(`${srv.baseUrl}/api/leads`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.50',
      },
      body: JSON.stringify({ email: 'user3@acme.io' }),
    })
    expect(blockedLead.status).toBe(429)
    expect(Number(blockedLead.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1)
    expect(((await blockedLead.json()) as LeadOrReportApiError).code).toBe('RATE_LIMITED')

    const sample = makeSampleReportPayload()
    for (let i = 0; i < 2; i += 1) {
      const okReport = await fetch(`${srv.baseUrl}/api/reports`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': '198.51.100.51',
        },
        body: JSON.stringify(sample),
      })
      expect(okReport.status).toBe(201)
    }

    const blockedReport = await fetch(`${srv.baseUrl}/api/reports`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.51',
      },
      body: JSON.stringify(sample),
    })
    expect(blockedReport.status).toBe(429)
    expect(((await blockedReport.json()) as LeadOrReportApiError).code).toBe('RATE_LIMITED')
  })

  it('handles database failures and unconfigured production mode cleanly without leaking secrets', async () => {
    const secretKey = 'sb_secret_never_leak_this_key_123456'

    // 1. Failing DB adapter
    const failingStore: PersistenceStore = {
      getStorageMode: () => 'supabase',
      saveLead: async () => {
        throw new Error(`Connection error using ${secretKey}`)
      },
      createPublicReport: async () => {
        throw new PersistenceError('DB_ERROR', `Supabase error ${secretKey}`)
      },
      getPublicReport: async () => {
        throw new PersistenceError('DB_ERROR', `Query failed ${secretKey}`)
      },
    }

    const srvFail = await startTestServer({ persistenceStore: failingStore })
    closers.push(srvFail.close)

    const leadFail = await fetch(`${srvFail.baseUrl}/api/leads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'ops@acme.io' }),
    })
    expect(leadFail.status).toBe(503)
    const leadFailText = await leadFail.text()
    expect(leadFailText).not.toContain(secretKey)
    expect((JSON.parse(leadFailText) as LeadOrReportApiError).code).toBe('DB_ERROR')

    const reportFail = await fetch(`${srvFail.baseUrl}/api/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(makeSampleReportPayload()),
    })
    expect(reportFail.status).toBe(503)
    expect(await reportFail.text()).not.toContain(secretKey)

    // 2. Unconfigured production fail-closed store
    const unconfiguredSrv = await startTestServer({
      persistenceStore: createUnconfiguredProductionPersistenceStore(),
    })
    closers.push(unconfiguredSrv.close)

    const unconfLead = await fetch(`${unconfiguredSrv.baseUrl}/api/leads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'ops@acme.io' }),
    })
    expect(unconfLead.status).toBe(503)
    expect(((await unconfLead.json()) as LeadOrReportApiError).code).toBe('DB_NOT_CONFIGURED')
  })

  it('creates non-guessable public reports, rejects invalid/missing IDs, and never leaks lead or private info in JSON or social HTML', async () => {
    const store = createInMemoryDevPersistenceStore()
    const srv = await startTestServer({ persistenceStore: store })
    closers.push(srv.close)

    // Submit a private lead first
    const leadRes = await fetch(`${srv.baseUrl}/api/leads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'sensitive.founder@stealthstartup.ai',
        company: 'StealthStartup LLC',
        role: 'Chief Architect',
        monthlySpendBand: '50k_plus',
      }),
    })
    expect(leadRes.status).toBe(201)

    // Attempt to sneak private keys into report creation -> rejected by .strict()
    const pollutedCreateRes = await fetch(`${srv.baseUrl}/api/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...makeSampleReportPayload(),
        email: 'sensitive.founder@stealthstartup.ai',
        company: 'StealthStartup LLC',
      }),
    })
    expect(pollutedCreateRes.status).toBe(400)

    // Valid report creation
    const createRes = await fetch(`${srv.baseUrl}/api/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(makeSampleReportPayload()),
    })
    expect(createRes.status).toBe(201)
    const created = (await createRes.json()) as CreatePublicReportSuccess
    expect(created.ok).toBe(true)
    expect(created.reportId).toMatch(/^[A-Za-z0-9_-]{22}$/)
    expect(created.sharePath).toBe(`/r/${created.reportId}`)

    // Retrieve across a separate request
    const getRes = await fetch(`${srv.baseUrl}/api/reports/${created.reportId}`)
    expect(getRes.status).toBe(200)
    const fetchedText = await getRes.text()
    const fetched = JSON.parse(fetchedText) as GetPublicReportSuccess
    expect(fetched.report.reportId).toBe(created.reportId)
    expect(fetched.report.workloadsCount).toBe(3)
    expect(fetchedText).not.toContain('sensitive.founder@stealthstartup.ai')
    expect(fetchedText).not.toContain('StealthStartup LLC')
    expect(fetchedText).not.toContain('Chief Architect')
    expect(fetchedText).not.toContain('50k_plus')

    // Even if underlying storage returned extra private fields, GET projects strict allowlist
    const pollutedStore: PersistenceStore = {
      ...store,
      async getPublicReport() {
        return {
          ...created.report,
          email: 'leak@evil.test',
          company: 'EvilCorp',
          role: 'Admin',
          leadId: 'secret-lead-id',
        } as unknown as CreatePublicReportSuccess['report']
      },
    }
    const srvPolluted = await startTestServer({ persistenceStore: pollutedStore })
    closers.push(srvPolluted.close)

    const sanitizedGetText = await (
      await fetch(`${srvPolluted.baseUrl}/api/reports/${created.reportId}`)
    ).text()
    expect(sanitizedGetText).not.toContain('leak@evil.test')
    expect(sanitizedGetText).not.toContain('EvilCorp')
    expect(sanitizedGetText).not.toContain('secret-lead-id')

    // Invalid report ID format -> 400
    const badIdRes = await fetch(`${srv.baseUrl}/api/reports/short`)
    expect(badIdRes.status).toBe(400)
    expect(((await badIdRes.json()) as LeadOrReportApiError).code).toBe('INVALID_REPORT_ID')

    // Nonexistent valid-format report ID -> 404
    const missingIdRes = await fetch(
      `${srv.baseUrl}/api/reports/AbCdEfGhIjKlMnOpQrStUv`,
    )
    expect(missingIdRes.status).toBe(404)
    expect(((await missingIdRes.json()) as LeadOrReportApiError).code).toBe(
      'REPORT_NOT_FOUND',
    )

    // Social metadata escapes HTML/XSS, preserves $100/$40 verbatim, and contains zero private data
    const meta = buildPublicReportSocialMeta(
      {
        ...created.report,
        title: 'Audit <script>alert(1)</script> "Team"',
        currentMonthlySpendUsd: 100,
        optimizedMonthlySpendUsd: 60,
        estimatedMonthlySavingsUsd: 40,
      },
      `https://tokentrim.example/r/${created.reportId}`,
    )
    const html = injectReportSocialMetaIntoHtml(
      '<!doctype html><html><head><title>Base</title></head><body></body></html>',
      meta,
    )
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('Save $40.00/mo')
    expect(html).toContain('Baseline: $100.00/mo. Optimized: $60.00/mo.')
    expect(html).toContain('property="og:title"')
    expect(html).toContain('name="twitter:card"')
    expect(html).not.toContain('sensitive.founder@stealthstartup.ai')
    expect(html).not.toContain('StealthStartup LLC')
  })

  it('correctly invokes Supabase adapter queries, handles 23505 duplicate violations, and returns storageMode=supabase', async () => {
    let insertedLeadCalls = 0
    const fakeClient = {
      from(table: string) {
        if (table === 'leads') {
          return {
            insert() {
              return {
                select() {
                  return {
                    async single() {
                      insertedLeadCalls += 1
                      if (insertedLeadCalls === 1) {
                        return {
                          data: { id: 'uuid-1', created_at: '2026-12-19T00:00:00Z' },
                          error: null,
                        }
                      }
                      return {
                        data: null,
                        error: { code: '23505', message: 'duplicate key value' },
                      }
                    },
                  }
                },
              }
            },
          }
        }
        return {
          insert(row: { id: string; payload: unknown }) {
            return {
              select() {
                return {
                  async single() {
                    return {
                      data: {
                        id: row.id,
                        payload: row.payload,
                        created_at: '2026-12-19T00:00:00Z',
                      },
                      error: null,
                    }
                  },
                }
              },
            }
          },
          select() {
            return {
              eq() {
                return {
                  async maybeSingle() {
                    return { data: null, error: null }
                  },
                }
              },
            }
          },
        }
      },
    } as unknown as SupabaseClient

    const sbStore = createSupabasePersistenceStore(
      'https://example.supabase.co',
      'sb_secret_test',
      fakeClient,
    )
    expect(sbStore.getStorageMode()).toBe('supabase')

    const first = await sbStore.saveLead({
      email: 'alice@example.com',
      company: 'Acme',
      role: null,
      monthlySpendBand: '1k_10k',
      reportId: null,
    })
    expect(first).toEqual({
      status: 'created',
      id: 'uuid-1',
      createdAt: '2026-12-19T00:00:00Z',
    })

    const dup = await sbStore.saveLead({
      email: 'alice@example.com',
      company: null,
      role: null,
      monthlySpendBand: null,
      reportId: null,
    })
    expect(dup).toEqual({ status: 'duplicate' })
  })
})
