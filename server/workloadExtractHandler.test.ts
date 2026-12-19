import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import type {
  WorkloadIntakeApiError,
  WorkloadIntakeApiSuccess,
} from '../src/lib/workloadIntake'
import { createApiApp } from './app'
import type { WorkloadExtractHandlerOptions } from './workloadExtractHandler'

async function startTestServer(options: WorkloadExtractHandlerOptions) {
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
        server.close((err) => (err ? reject(err) : resolve()))
      }),
  }
}

async function readErrorJson(res: Response): Promise<WorkloadIntakeApiError> {
  return (await res.json()) as WorkloadIntakeApiError
}

async function readSuccessJson(res: Response): Promise<WorkloadIntakeApiSuccess> {
  return (await res.json()) as WorkloadIntakeApiSuccess
}

describe('POST /api/workloads/extract', () => {
  const activeServers: Array<() => Promise<void>> = []

  afterEach(async () => {
    while (activeServers.length > 0) {
      const close = activeServers.pop()
      if (close) await close()
    }
  })

  it('returns 503 when GEMINI_API_KEY is missing', async () => {
    const srv = await startTestServer({
      getApiKey: () => '',
      extractRawText: async () => {
        throw new Error('Should not be called without an API key')
      },
    })
    activeServers.push(srv.close)

    const res = await fetch(`${srv.baseUrl}/api/workloads/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        description:
          'Customer support chatbot handling 100,000 requests per month using GPT-4.1.',
      }),
    })

    expect(res.status).toBe(503)
    const json = await readErrorJson(res)
    expect(json.ok).toBe(false)
    expect(json.code).toBe('AI_NOT_CONFIGURED')
  })

  it('returns 400 on invalid, short, oversized, and malformed JSON inputs', async () => {
    const srv = await startTestServer({
      getApiKey: () => 'test-key-should-not-leak',
      extractRawText: async () => '{}',
    })
    activeServers.push(srv.close)

    const tooShort = await fetch(`${srv.baseUrl}/api/workloads/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ description: 'short' }),
    })
    expect(tooShort.status).toBe(400)
    expect((await readErrorJson(tooShort)).code).toBe('INVALID_INPUT')

    const oversized = await fetch(`${srv.baseUrl}/api/workloads/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ description: 'x'.repeat(2005) }),
    })
    expect(oversized.status).toBe(400)
    expect((await readErrorJson(oversized)).code).toBe('INVALID_INPUT')

    const badJson = await fetch(`${srv.baseUrl}/api/workloads/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"description":',
    })
    expect(badJson.status).toBe(400)
    expect((await readErrorJson(badJson)).code).toBe('INVALID_INPUT')
  })

  it('returns 502 on malformed AI response or invalid schema values', async () => {
    const srvMalformed = await startTestServer({
      getApiKey: () => 'test-key',
      extractRawText: async () => 'Sure! Here is your workload: not json',
    })
    activeServers.push(srvMalformed.close)

    const malformedRes = await fetch(`${srvMalformed.baseUrl}/api/workloads/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        description:
          'Customer support bot handling 100k requests/mo on GPT-4.1.',
      }),
    })
    expect(malformedRes.status).toBe(502)
    expect((await readErrorJson(malformedRes)).code).toBe('MALFORMED_AI_RESPONSE')

    const srvBadSchema = await startTestServer({
      getApiKey: () => 'test-key',
      extractRawText: async () =>
        JSON.stringify({
          name: 'Bot',
          provider: 'openai',
          currentModel: 'gpt-4.1',
          monthlyRequests: -10,
          cacheablePrefixShare: 150,
          missingFields: [],
          uncertainties: [],
        }),
    })
    activeServers.push(srvBadSchema.close)

    const badSchemaRes = await fetch(`${srvBadSchema.baseUrl}/api/workloads/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        description:
          'Customer support bot handling 100k requests/mo on GPT-4.1.',
      }),
    })
    expect(badSchemaRes.status).toBe(502)
    expect((await readErrorJson(badSchemaRes)).code).toBe('INVALID_AI_SCHEMA')
  })

  it('flags unsupported models honestly without substituting another catalog model', async () => {
    const srv = await startTestServer({
      getApiKey: () => 'test-key',
      extractRawText: async () =>
        JSON.stringify({
          name: 'Internal agent',
          provider: 'openai',
          currentModel: 'gpt-99-unreleased',
          monthlyRequests: 20000,
          avgInputTokens: 1000,
          avgOutputTokens: 200,
          taskType: 'other',
          qualityRequirement: 'balanced',
          cacheablePrefixShare: 0,
          batchEligibleShare: 0,
          missingFields: [],
          uncertainties: [],
        }),
    })
    activeServers.push(srv.close)

    const res = await fetch(`${srv.baseUrl}/api/workloads/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        description:
          'Internal agent on gpt-99-unreleased with 20,000 requests/mo, 1,000 input and 200 output tokens.',
      }),
    })

    expect(res.status).toBe(200)
    const body = await readSuccessJson(res)
    expect(body.ok).toBe(true)
    expect(body.review.catalogMatch.status).toBe('unsupported_or_unknown')
    expect(body.review.draftValues.currentModel).toBe('gpt-99-unreleased')
    expect(body.review.uncertainties.some((u) => u.includes('not found'))).toBe(
      true,
    )
  })

  it('returns missing required fields explicitly instead of fabricating defaults', async () => {
    const srv = await startTestServer({
      getApiKey: () => 'test-key',
      extractRawText: async () =>
        JSON.stringify({
          name: 'Document summarizer',
          provider: 'anthropic',
          currentModel: 'claude-sonnet-5-5',
          monthlyRequests: null,
          avgInputTokens: null,
          avgOutputTokens: null,
          taskType: 'summarization',
          qualityRequirement: null,
          cacheablePrefixShare: null,
          batchEligibleShare: null,
          missingFields: [
            'monthlyRequests',
            'avgInputTokens',
            'avgOutputTokens',
            'qualityRequirement',
            'cacheablePrefixShare',
            'batchEligibleShare',
          ],
          uncertainties: ['Traffic volume and token counts were omitted.'],
        }),
    })
    activeServers.push(srv.close)

    const res = await fetch(`${srv.baseUrl}/api/workloads/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        description: 'Document summarizer running on claude-sonnet-5-5.',
      }),
    })

    expect(res.status).toBe(200)
    const body = await readSuccessJson(res)
    expect(body.ok).toBe(true)
    expect(body.review.catalogMatch.status).toBe('matched_exact')
    expect(body.review.draftValues.monthlyRequests).toBe('')
    expect(body.review.draftValues.cacheablePrefixShare).toBe('')
    expect(body.review.missingFields).toContain('monthlyRequests')
    expect(body.review.missingFields).toContain('avgInputTokens')
    expect(body.review.missingFields).toContain('batchEligibleShare')
  })

  it('returns validated extraction and catalog match on valid AI response', async () => {
    const srv = await startTestServer({
      getApiKey: () => 'test-key',
      extractRawText: async () =>
        JSON.stringify({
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
          missingFields: [
            'qualityRequirement',
            'cacheablePrefixShare',
            'batchEligibleShare',
          ],
          uncertainties: [],
        }),
    })
    activeServers.push(srv.close)

    const res = await fetch(`${srv.baseUrl}/api/workloads/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        description:
          'I operate a customer support chatbot with 100,000 requests per month, averaging 1,500 input tokens and 300 output tokens per request. It currently uses GPT-4.1.',
      }),
    })

    expect(res.status).toBe(200)
    const body = await readSuccessJson(res)
    expect(body.ok).toBe(true)
    expect(body.modelUsed).toBe('gemini-helium')
    expect(body.review.draftValues).toMatchObject({
      name: 'Customer support chatbot',
      provider: 'openai',
      currentModel: 'gpt-4.1',
      monthlyRequests: '100000',
      avgInputTokens: '1500',
      avgOutputTokens: '300',
      taskType: 'chat_support',
      qualityRequirement: '',
      cacheablePrefixShare: '',
      batchEligibleShare: '',
    })
    expect(body.review.catalogMatch.catalogId).toBe('openai:gpt-4.1')
    expect(body.review.catalogMatch.status).toBe('matched_deprecated')
  })

  it('handles API provider failures and rate limits without leaking the API key', async () => {
    const secret = 'AIzaSyFakeSecretValueNeverLeak'
    const srvError = await startTestServer({
      getApiKey: () => secret,
      extractRawText: async () => {
        throw new Error(`Upstream failed with key ${secret}`)
      },
    })
    activeServers.push(srvError.close)

    const errRes = await fetch(`${srvError.baseUrl}/api/workloads/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        description:
          'Customer support bot handling 100,000 requests/mo on GPT-4.1.',
      }),
    })
    expect(errRes.status).toBe(502)
    const errText = await errRes.text()
    expect(errText).not.toContain(secret)
    expect((JSON.parse(errText) as WorkloadIntakeApiError).code).toBe(
      'AI_PROVIDER_ERROR',
    )

    const srvRate = await startTestServer({
      getApiKey: () => secret,
      extractRawText: async () => {
        const err = new Error('RESOURCE_EXHAUSTED') as Error & { status?: number }
        err.status = 429
        throw err
      },
    })
    activeServers.push(srvRate.close)

    const rateRes = await fetch(`${srvRate.baseUrl}/api/workloads/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        description:
          'Customer support bot handling 100,000 requests/mo on GPT-4.1.',
      }),
    })
    expect(rateRes.status).toBe(429)
    expect((await readErrorJson(rateRes)).code).toBe('AI_RATE_LIMITED')
  })
})
