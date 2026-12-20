import crypto from 'node:crypto'
import type { Server } from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApiApp } from './app.ts'
import { createAnthropicConnector } from './connectors/anthropic.ts'
import { createOpenAiConnector } from './connectors/openai.ts'
import {
  createDeepSeekConnector,
  createGoogleGeminiConnector,
  createMistralConnector,
} from './connectors/otherProviders.ts'
import { ConnectorError, fetchOfficialJson, type FetchLike } from './connectors/types.ts'
import {
  decryptSecretEnvelope,
  encryptSecretEnvelope,
  maskKeyFingerprint,
  rewrapEnvelopeDek,
  safeTimingEqual,
  type Keyring,
} from './crypto.ts'
import { computeIncrementalSyncWindow, runProviderSync } from './syncEngine.ts'

function makeTestKeyring(): Keyring {
  const k1 = crypto.randomBytes(32)
  return {
    activeVersion: 'v1',
    keysByVersion: new Map([['v1', k1]]),
  }
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  })
}

describe('envelope encryption and security utilities', () => {
  it('encrypts, decrypts, detects tampering, and rotates DEKs without exposing plaintext', () => {
    const keyring1 = makeTestKeyring()
    const secret = 'sk-admin-test-credential-value-9876'
    const env = encryptSecretEnvelope(secret, keyring1)

    expect(env.ciphertext.toString('utf8')).not.toContain('9876')
    expect(env.kmsKeyVersion).toBe('v1')
    expect(decryptSecretEnvelope(env, keyring1)).toBe(secret)

    const tampered = { ...env, authTag: Buffer.from(env.authTag) }
    tampered.authTag[0] ^= 0xff
    expect(() => decryptSecretEnvelope(tampered, keyring1)).toThrow()

    const k2 = crypto.randomBytes(32)
    const rotatedKeyring: Keyring = {
      activeVersion: 'v2',
      keysByVersion: new Map([
        ['v1', keyring1.keysByVersion.get('v1')!],
        ['v2', k2],
      ]),
    }
    const rewrapped = rewrapEnvelopeDek(env, rotatedKeyring)
    expect(rewrapped.kmsKeyVersion).toBe('v2')
    expect(decryptSecretEnvelope(rewrapped, rotatedKeyring)).toBe(secret)
    expect(maskKeyFingerprint(secret)).toBe('••••9876')
  })

  it('compares secrets in constant time length-safely', () => {
    expect(safeTimingEqual('abc123', 'abc123')).toBe(true)
    expect(safeTimingEqual('abc123', 'abc124')).toBe(false)
    expect(safeTimingEqual('short', 'much-longer')).toBe(false)
  })
})

describe('SSRF protection & official provider connectors', () => {
  it('blocks non-HTTPS and untrusted hostnames in fetchOfficialJson', async () => {
    const fetchSpy = vi.fn<FetchLike>()
    await expect(
      fetchOfficialJson(
        new URL('http://api.openai.com/v1/organization/costs'),
        new Set(['api.openai.com']),
        {},
        { fetchImpl: fetchSpy },
      ),
    ).rejects.toBeInstanceOf(ConnectorError)
    await expect(
      fetchOfficialJson(
        new URL('https://169.254.169.254/latest/meta-data/'),
        new Set(['api.openai.com']),
        {},
        { fetchImpl: fetchSpy },
      ),
    ).rejects.toBeInstanceOf(ConnectorError)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('parses OpenAI usage and costs (number or string amount.value) with cursor pagination', async () => {
    const fetchMock: FetchLike = async (input) => {
      const url = String(input)
      if (url.includes('/usage/completions')) {
        return jsonResponse({
          data: [
            {
              start_time: 1733011200,
              end_time: 1733097600,
              results: [
                {
                  model: 'gpt-4.1',
                  num_model_requests: 12,
                  input_tokens: 10000,
                  input_cached_tokens: 2500,
                  output_tokens: 2000,
                  batch: false,
                },
              ],
            },
          ],
          next_page: null,
        })
      }
      return jsonResponse({
        data: [
          {
            start_time: 1733011200,
            end_time: 1733097600,
            results: [
              {
                amount: { value: '1.2543', currency: 'usd' },
                line_item: 'gpt-4.1 tokens',
                model: 'gpt-4.1',
              },
            ],
          },
        ],
        next_page: null,
      })
    }

    const connector = createOpenAiConnector(fetchMock)
    const usage = await connector.fetchUsagePage!('sk-admin-dummy', {
      connectionId: 'c1',
      periodStart: '2026-12-01T00:00:00Z',
      periodEnd: '2026-12-02T00:00:00Z',
    })
    const costs = await connector.fetchCostPage!('sk-admin-dummy', {
      connectionId: 'c1',
      periodStart: '2026-12-01T00:00:00Z',
      periodEnd: '2026-12-02T00:00:00Z',
    })

    expect(usage.items).toHaveLength(1)
    expect(usage.items[0].cachedInputTokens).toBe(2500)
    expect(costs.items).toHaveLength(1)
    expect(costs.items[0].currency).toBe('USD')
    expect(costs.items[0].reportedAmountUsd).toBe(1.2543)
  })

  it('converts Anthropic legacy cost cents deterministically to USD', async () => {
    const fetchMock: FetchLike = async () =>
      jsonResponse({
        data: [
          {
            starting_at: '2026-12-01T00:00:00Z',
            ending_at: '2026-12-02T00:00:00Z',
            results: [{ amount: '425', currency: 'USD', description: 'Claude Sonnet', model: 'claude-sonnet-4' }],
          },
        ],
        has_more: false,
      })
    const connector = createAnthropicConnector(fetchMock)
    const costs = await connector.fetchCostPage!('sk-ant-admin-dummy', {
      connectionId: 'c2',
      periodStart: '2026-12-01T00:00:00Z',
      periodEnd: '2026-12-02T00:00:00Z',
    })
    expect(costs.items[0].reportedAmountUsd).toBe(4.25)
  })

  it('preserves Mistral non-USD currency verbatim without fake FX conversion', async () => {
    const fetchMock: FetchLike = async () =>
      jsonResponse({
        start_date: '2026-12-01T00:00:00Z',
        end_date: '2026-12-31T00:00:00Z',
        currency: 'EUR',
        chat: { total_cost: 88.5 },
      })
    const connector = createMistralConnector(fetchMock)
    const costs = await connector.fetchCostPage!('mistral-admin-dummy', {
      connectionId: 'c3',
      periodStart: '2026-12-01T00:00:00Z',
      periodEnd: '2026-12-31T00:00:00Z',
    })
    expect(costs.items[0].currency).toBe('EUR')
    expect(costs.items[0].reportedAmount).toBe(88.5)
    expect(costs.items[0].reportedAmountUsd).toBeNull()
  })

  it('keeps DeepSeek strictly balance-only and rejects raw AI Studio keys for Google Gemini', async () => {
    const dsFetch: FetchLike = async () =>
      jsonResponse({
        is_available: true,
        balance_infos: [
          { currency: 'USD', total_balance: '19.50', granted_balance: '5.00', topped_up_balance: '14.50' },
        ],
      })
    const ds = createDeepSeekConnector(dsFetch)
    expect(ds.fetchUsagePage).toBeUndefined()
    expect(ds.fetchCostPage).toBeUndefined()
    const snap = await ds.fetchBalance!('sk-ds-dummy', 'c4')
    expect(snap.totalBalance).toBe(19.5)

    const google = createGoogleGeminiConnector()
    await expect(google.verify('AIzaSyFakeKey')).rejects.toMatchObject({
      code: 'UNSUPPORTED_CAPABILITY',
    })
    const verified = await google.verify(
      JSON.stringify({
        type: 'service_account',
        client_email: 'billing-reader@demo.iam.gserviceaccount.com',
        private_key: '-----BEGIN PRIVATE KEY-----\ndummy\n-----END PRIVATE KEY-----',
        project_id: 'demo-billing',
      }),
    )
    expect(verified.externalAccountRef).toBe('gcp:demo-billing')
  })

  it('retries 429 once and stops immediately on 401 auth errors', async () => {
    let calls = 0
    const retryConnector = {
      provider: 'openai' as const,
      verify: vi.fn(),
      fetchUsagePage: async () => {
        calls += 1
        if (calls === 1) {
          throw new ConnectorError({
            code: 'RATE_LIMITED',
            message: '429',
            retryable: true,
            retryAfterSeconds: 1,
          })
        }
        return { items: [], nextCursor: null }
      },
    }
    const okOutcome = await runProviderSync({
      connector: retryConnector,
      credential: 'dummy',
      connectionId: 'c1',
      periodStart: '2026-12-01T00:00:00Z',
      periodEnd: '2026-12-02T00:00:00Z',
      sleepFn: async () => {},
    })
    expect(okOutcome.status).toBe('succeeded')
    expect(calls).toBe(2)

    const authFailConnector = {
      provider: 'openai' as const,
      verify: vi.fn(),
      fetchUsagePage: async () => {
        throw new ConnectorError({
          code: 'INVALID_CREDENTIAL',
          message: '401',
          retryable: false,
        })
      },
    }
    const authOutcome = await runProviderSync({
      connector: authFailConnector,
      credential: 'dummy',
      connectionId: 'c1',
      periodStart: '2026-12-01T00:00:00Z',
      periodEnd: '2026-12-02T00:00:00Z',
      sleepFn: async () => {},
    })
    expect(authOutcome.status).toBe('failed')
    expect(authOutcome.disableConnectionAsAuthError).toBe(true)

    const win = computeIncrementalSyncWindow('2026-12-10T00:00:00Z', new Date('2026-12-11T00:00:00Z'))
    expect(win.runType).toBe('incremental')
    expect(win.periodStart).toBe('2026-12-07T00:00:00.000Z')
  })
})

describe('API security headers, health, readiness, and auth gates', () => {
  let server: Server | null = null

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()))
      server = null
    }
  })

  it('enforces security headers, strict non-wildcard CORS, auth 401/503, and scheduler secret', async () => {
    const app = createApiApp({
      supabaseClient: null,
      tokenVerifier: null,
      keyring: null,
      internalSyncSecret: 'super-secret-scheduler-token',
      allowedOrigins: ['https://app.tokentrim.example'],
    })

    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s))
    })
    const addr = server.address() as { port: number }
    const base = `http://127.0.0.1:${addr.port}`

    const health = await fetch(`${base}/api/health`)
    expect(health.status).toBe(200)
    expect(health.headers.get('x-content-type-options')).toBe('nosniff')
    expect(health.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin')
    expect(health.headers.get('access-control-allow-origin')).toBeNull()

    const preflightBad = await fetch(`${base}/api/health`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example' },
    })
    expect(preflightBad.status).toBe(403)

    const preflightGood = await fetch(`${base}/api/health`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://app.tokentrim.example' },
    })
    expect(preflightGood.status).toBe(204)
    expect(preflightGood.headers.get('access-control-allow-origin')).toBe(
      'https://app.tokentrim.example',
    )

    const ready = await fetch(`${base}/api/ready`)
    expect(ready.status).toBe(200)
    const readyBody = (await ready.json()) as { authConfigured: boolean }
    expect(readyBody.authConfigured).toBe(false)

    const caps = await fetch(`${base}/api/providers/capabilities`)
    expect(caps.status).toBe(200)
    const capsBody = (await caps.json()) as { providers: unknown[] }
    expect(capsBody.providers).toHaveLength(5)

    const unconfiguredAuth = await fetch(`${base}/api/workspaces`)
    expect(unconfiguredAuth.status).toBe(503)

    const badScheduler = await fetch(`${base}/api/internal/sync-tick`, {
      method: 'POST',
      headers: { Authorization: 'Bearer wrong-token' },
    })
    expect(badScheduler.status).toBe(401)
  })
})
