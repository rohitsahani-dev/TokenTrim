import { z } from 'zod'
import { buildUsageIdempotencySeed } from '../../src/lib/usageReconciliation.ts'
import type { BalanceSnapshot, ProviderCostBucket } from '../../src/types/usageIntelligence.ts'
import { sha256Hex } from '../crypto.ts'
import {
  ConnectorError,
  fetchOfficialJson,
  parseFlexibleDecimal,
  type FetchLike,
  type PaginatedFetchResult,
  type ProviderConnector,
  type ProviderFetchWindow,
} from './types.ts'

const MISTRAL_ALLOWED_HOSTS = new Set(['api.mistral.ai'])
const DEEPSEEK_ALLOWED_HOSTS = new Set(['api.deepseek.com'])

const mistralMonthlyUsageSchema = z.object({
  start_date: z.string(),
  end_date: z.string(),
  currency: z.string().optional(),
  chat: z.unknown().optional(),
  completion: z.unknown().optional(),
  ocr: z.unknown().optional(),
  audio: z.unknown().optional(),
})

export function createMistralConnector(fetchImpl?: FetchLike): ProviderConnector {
  return {
    provider: 'mistral',

    async verify(credential) {
      const now = new Date()
      const url = new URL('https://api.mistral.ai/v1/admin/usage')
      url.searchParams.set('month', String(now.getUTCMonth() + 1))
      url.searchParams.set('year', String(now.getUTCFullYear()))

      await fetchOfficialJson(
        url,
        MISTRAL_ALLOWED_HOSTS,
        {
          method: 'GET',
          headers: {
            'x-api-key': credential.trim(),
            'Content-Type': 'application/json',
          },
        },
        { fetchImpl },
      )

      return {
        ok: true,
        capabilities: {
          usageApi: true,
          costApi: true,
          balanceOnly: false,
          requiresEnterprisePlan: true,
          requiresGcpBillingExport: false,
        },
        externalAccountRef: null,
        note: 'Verified Mistral Enterprise Admin billing usage access. Non-USD currencies are preserved verbatim.',
      }
    },

    async fetchCostPage(
      credential,
      window: ProviderFetchWindow,
    ): Promise<PaginatedFetchResult<Omit<ProviderCostBucket, 'id' | 'syncedAt'>>> {
      const start = new Date(window.periodStart)
      const url = new URL('https://api.mistral.ai/v1/admin/usage')
      url.searchParams.set('month', String(start.getUTCMonth() + 1))
      url.searchParams.set('year', String(start.getUTCFullYear()))

      const raw = await fetchOfficialJson(
        url,
        MISTRAL_ALLOWED_HOSTS,
        {
          method: 'GET',
          headers: {
            'x-api-key': credential.trim(),
            'Content-Type': 'application/json',
          },
        },
        { fetchImpl },
      )

      const parsed = mistralMonthlyUsageSchema.safeParse(raw)
      if (!parsed.success) {
        throw new ConnectorError({
          code: 'INVALID_RESPONSE',
          message: 'Mistral billing usage response did not match expected schema.',
          retryable: false,
        })
      }

      const currency = (parsed.data.currency ?? 'EUR').trim().toUpperCase()
      const categories: Array<[string, unknown]> = [
        ['chat', parsed.data.chat],
        ['completion', parsed.data.completion],
        ['ocr', parsed.data.ocr],
        ['audio', parsed.data.audio],
      ]

      const items: Array<Omit<ProviderCostBucket, 'id' | 'syncedAt'>> = []
      for (const [category, rawValue] of categories) {
        const obj = rawValue && typeof rawValue === 'object' ? (rawValue as Record<string, unknown>) : null
        const cost = parseFlexibleDecimal(obj?.cost ?? obj?.total_cost ?? rawValue)
        if (cost === null) continue
        const seed = buildUsageIdempotencySeed({
          connectionId: window.connectionId,
          stream: 'cost',
          periodStart: parsed.data.start_date,
          periodEnd: parsed.data.end_date,
          granularity: 'month',
          lineItem: category,
        })
        items.push({
          connectionId: window.connectionId,
          provider: 'mistral',
          periodStart: parsed.data.start_date,
          periodEnd: parsed.data.end_date,
          lineItem: category,
          rawModelId: null,
          externalScopeKey: '',
          currency,
          reportedAmount: cost,
          reportedAmountUsd: currency === 'USD' ? cost : null,
          completeness: 'cost_only_unattributed',
          idempotencyKey: sha256Hex(seed),
        })
      }

      return { items, nextCursor: null }
    },
  }
}

const deepSeekBalanceSchema = z.object({
  is_available: z.boolean(),
  balance_infos: z.array(
    z.object({
      currency: z.string(),
      total_balance: z.union([z.number(), z.string()]),
      granted_balance: z.union([z.number(), z.string()]).optional(),
      topped_up_balance: z.union([z.number(), z.string()]).optional(),
    }),
  ),
})

export function createDeepSeekConnector(fetchImpl?: FetchLike): ProviderConnector {
  return {
    provider: 'deepseek',

    async verify(credential) {
      const raw = await fetchOfficialJson(
        new URL('https://api.deepseek.com/user/balance'),
        DEEPSEEK_ALLOWED_HOSTS,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${credential.trim()}` },
        },
        { fetchImpl },
      )

      const parsed = deepSeekBalanceSchema.safeParse(raw)
      if (!parsed.success) {
        throw new ConnectorError({
          code: 'INVALID_RESPONSE',
          message: 'DeepSeek balance response did not match expected schema.',
          retryable: false,
        })
      }

      return {
        ok: true,
        capabilities: {
          usageApi: false,
          costApi: false,
          balanceOnly: true,
          requiresEnterprisePlan: false,
          requiresGcpBillingExport: false,
        },
        externalAccountRef: null,
        note: 'Verified DeepSeek account balance endpoint ONLY. Historical usage and itemized model costs are not available via DeepSeek API.',
      }
    },

    async fetchBalance(
      credential,
      connectionId: string,
    ): Promise<Omit<BalanceSnapshot, 'id'>> {
      const raw = await fetchOfficialJson(
        new URL('https://api.deepseek.com/user/balance'),
        DEEPSEEK_ALLOWED_HOSTS,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${credential.trim()}` },
        },
        { fetchImpl },
      )

      const parsed = deepSeekBalanceSchema.safeParse(raw)
      if (!parsed.success || parsed.data.balance_infos.length === 0) {
        throw new ConnectorError({
          code: 'INVALID_RESPONSE',
          message: 'DeepSeek returned no balance records.',
          retryable: false,
        })
      }

      const info = parsed.data.balance_infos[0]
      const totalBalance = parseFlexibleDecimal(info.total_balance)
      if (totalBalance === null) {
        throw new ConnectorError({
          code: 'INVALID_RESPONSE',
          message: 'DeepSeek balance total could not be parsed.',
          retryable: false,
        })
      }

      return {
        connectionId,
        provider: 'deepseek',
        currency: info.currency.trim().toUpperCase(),
        isAvailable: parsed.data.is_available,
        totalBalance,
        grantedBalance: parseFlexibleDecimal(info.granted_balance),
        toppedUpBalance: parseFlexibleDecimal(info.topped_up_balance),
        capturedAt: new Date().toISOString(),
      }
    },
  }
}

const gcpServiceAccountSchema = z.object({
  type: z.literal('service_account'),
  project_id: z.string().min(1),
  client_email: z.string().email(),
  private_key: z.string().includes('PRIVATE KEY'),
  token_uri: z.string().optional(),
})

/**
 * Google Gemini / Cloud Billing connector:
 * Honest boundary — rejects raw AI Studio API keys because Google AI Studio does not
 * provide a billing/cost REST endpoint. Validates GCP Service Account JSON for BigQuery
 * Cloud Billing Export readiness.
 */
export function createGoogleGeminiConnector(): ProviderConnector {
  return {
    provider: 'google',

    async verify(credential) {
      const trimmed = credential.trim()
      if (!trimmed.startsWith('{')) {
        throw new ConnectorError({
          code: 'UNSUPPORTED_CAPABILITY',
          message:
            'Direct Google AI Studio API keys do not expose billing or historical cost endpoints. Provide a read-only GCP Service Account JSON linked to a Cloud Billing BigQuery export, or continue with manual/AI workload entry.',
          retryable: false,
        })
      }

      let parsedJson: unknown
      try {
        parsedJson = JSON.parse(trimmed)
      } catch {
        throw new ConnectorError({
          code: 'INVALID_CREDENTIAL',
          message: 'GCP Service Account JSON could not be parsed.',
          retryable: false,
        })
      }

      const validated = gcpServiceAccountSchema.safeParse(parsedJson)
      if (!validated.success) {
        throw new ConnectorError({
          code: 'INVALID_CREDENTIAL',
          message:
            'JSON must be a valid GCP service_account credential containing project_id, client_email, and private_key.',
          retryable: false,
        })
      }

      return {
        ok: true,
        capabilities: {
          usageApi: false,
          costApi: true,
          balanceOnly: false,
          requiresEnterprisePlan: false,
          requiresGcpBillingExport: true,
        },
        externalAccountRef: `gcp:${validated.data.project_id}`,
        note: 'Service Account JSON structure validated. Live BigQuery Billing Export querying requires configuring the billing dataset ID and IAM BigQuery Data Viewer + Job User permissions.',
      }
    },
  }
}
