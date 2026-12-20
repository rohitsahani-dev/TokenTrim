import { z } from 'zod'
import { getCatalogEntryByModelId } from '../../src/data/modelCatalog.ts'
import { buildUsageIdempotencySeed } from '../../src/lib/usageReconciliation.ts'
import type { ProviderCostBucket, ProviderUsageBucket } from '../../src/types/usageIntelligence.ts'
import { sha256Hex } from '../crypto.ts'
import {
  ConnectorError,
  fetchOfficialJson,
  parseFlexibleDecimal,
  safeNonNegativeInt,
  type FetchLike,
  type PaginatedFetchResult,
  type ProviderConnector,
  type ProviderFetchWindow,
} from './types.ts'

const OPENAI_ALLOWED_HOSTS = new Set(['api.openai.com'])

const openAiUsageResultSchema = z.object({
  input_tokens: z.number().optional(),
  output_tokens: z.number().optional(),
  input_cached_tokens: z.number().optional(),
  num_model_requests: z.number().optional(),
  model: z.string().nullable().optional(),
  project_id: z.string().nullable().optional(),
  api_key_id: z.string().nullable().optional(),
  service_tier: z.string().nullable().optional(),
  batch: z.boolean().nullable().optional(),
})

const openAiUsagePageSchema = z.object({
  data: z.array(
    z.object({
      start_time: z.number(),
      end_time: z.number(),
      results: z.array(openAiUsageResultSchema),
    }),
  ),
  next_page: z.string().nullable().optional(),
})

const openAiCostResultSchema = z.object({
  amount: z.object({
    value: z.union([z.number(), z.string()]),
    currency: z.string().optional(),
  }),
  line_item: z.string().nullable().optional(),
  project_id: z.string().nullable().optional(),
  api_key_id: z.string().nullable().optional(),
})

const openAiCostPageSchema = z.object({
  data: z.array(
    z.object({
      start_time: z.number(),
      end_time: z.number(),
      results: z.array(openAiCostResultSchema),
    }),
  ),
  next_page: z.string().nullable().optional(),
})

function unixSeconds(iso: string): number {
  return Math.floor(new Date(iso).getTime() / 1000)
}

export function createOpenAiConnector(fetchImpl?: FetchLike): ProviderConnector {
  return {
    provider: 'openai',

    async verify(credential) {
      const nowSec = Math.floor(Date.now() / 1000)
      const url = new URL('https://api.openai.com/v1/organization/usage/completions')
      url.searchParams.set('start_time', String(nowSec - 86_400))
      url.searchParams.set('bucket_width', '1d')
      url.searchParams.set('limit', '1')

      await fetchOfficialJson(
        url,
        OPENAI_ALLOWED_HOSTS,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${credential.trim()}`,
            'Content-Type': 'application/json',
          },
        },
        { fetchImpl },
      )

      // Check cost endpoint capability separately without failing if only usage scope granted
      let costApi = false
      try {
        const costUrl = new URL('https://api.openai.com/v1/organization/costs')
        costUrl.searchParams.set('start_time', String(nowSec - 86_400))
        costUrl.searchParams.set('limit', '1')
        await fetchOfficialJson(
          costUrl,
          OPENAI_ALLOWED_HOSTS,
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${credential.trim()}`,
              'Content-Type': 'application/json',
            },
          },
          { fetchImpl },
        )
        costApi = true
      } catch (err) {
        if (err instanceof ConnectorError && err.code === 'INSUFFICIENT_PERMISSIONS') {
          costApi = false
        } else {
          throw err
        }
      }

      return {
        ok: true,
        capabilities: {
          usageApi: true,
          costApi,
          balanceOnly: false,
          requiresEnterprisePlan: false,
          requiresGcpBillingExport: false,
        },
        externalAccountRef: null,
        note: costApi
          ? 'Verified OpenAI Organization Usage and Costs API access.'
          : 'Verified OpenAI Usage API access (Costs endpoint denied for this key).',
      }
    },

    async fetchUsagePage(
      credential,
      window: ProviderFetchWindow,
    ): Promise<PaginatedFetchResult<Omit<ProviderUsageBucket, 'id' | 'syncedAt'>>> {
      const url = new URL('https://api.openai.com/v1/organization/usage/completions')
      url.searchParams.set('start_time', String(unixSeconds(window.periodStart)))
      url.searchParams.set('end_time', String(unixSeconds(window.periodEnd)))
      url.searchParams.set('bucket_width', '1d')
      url.searchParams.set('limit', String(Math.min(31, Math.max(1, window.limit ?? 31))))
      url.searchParams.append('group_by', 'model')
      url.searchParams.append('group_by', 'project_id')
      url.searchParams.append('group_by', 'batch')
      url.searchParams.append('group_by', 'service_tier')
      if (window.pageCursor) url.searchParams.set('page', window.pageCursor)

      const raw = await fetchOfficialJson(
        url,
        OPENAI_ALLOWED_HOSTS,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${credential.trim()}`,
            'Content-Type': 'application/json',
          },
        },
        { fetchImpl },
      )

      const parsed = openAiUsagePageSchema.safeParse(raw)
      if (!parsed.success) {
        throw new ConnectorError({
          code: 'INVALID_RESPONSE',
          message: 'OpenAI usage response did not match expected schema.',
          retryable: false,
        })
      }

      const items: Array<Omit<ProviderUsageBucket, 'id' | 'syncedAt'>> = []
      for (const bucket of parsed.data.data) {
        const periodStart = new Date(bucket.start_time * 1000).toISOString()
        const periodEnd = new Date(bucket.end_time * 1000).toISOString()

        for (const r of bucket.results) {
          const rawModelId = r.model?.trim() || null
          const catalogEntry = rawModelId ? getCatalogEntryByModelId('openai', rawModelId) : undefined
          const inputTokens = safeNonNegativeInt(r.input_tokens)
          const cachedInputTokens = safeNonNegativeInt(r.input_cached_tokens)
          const outputTokens = safeNonNegativeInt(r.output_tokens)
          const requests = safeNonNegativeInt(r.num_model_requests)
          const uncachedInputTokens =
            inputTokens !== null && cachedInputTokens !== null
              ? Math.max(0, inputTokens - Math.min(cachedInputTokens, inputTokens))
              : inputTokens
          const externalScopeKey = r.project_id
            ? `proj:${sha256Hex(r.project_id).slice(0, 12)}`
            : ''
          const serviceTier = r.service_tier?.trim() ?? ''
          const isBatch = typeof r.batch === 'boolean' ? r.batch : null

          const seed = buildUsageIdempotencySeed({
            connectionId: window.connectionId,
            stream: 'usage',
            periodStart,
            periodEnd,
            granularity: '1d',
            rawModelId,
            externalScopeKey,
            serviceTier,
            isBatch,
          })

          const isComplete =
            Boolean(catalogEntry) && inputTokens !== null && outputTokens !== null && requests !== null

          items.push({
            connectionId: window.connectionId,
            provider: 'openai',
            periodStart,
            periodEnd,
            granularity: '1d',
            rawModelId,
            resolvedCatalogId: catalogEntry?.catalogId ?? null,
            externalScopeKey,
            serviceTier,
            isBatch,
            requests,
            inputTokens,
            uncachedInputTokens,
            cachedInputTokens,
            cacheWriteTokens: null,
            outputTokens,
            calculatedEstimatedCostUsd: null, // populated by cost engine reconciliation
            completeness: isComplete ? 'tokens_only_estimated' : 'partial_or_unmapped',
            idempotencyKey: sha256Hex(seed),
          })
        }
      }

      return { items, nextCursor: parsed.data.next_page ?? null }
    },

    async fetchCostPage(
      credential,
      window: ProviderFetchWindow,
    ): Promise<PaginatedFetchResult<Omit<ProviderCostBucket, 'id' | 'syncedAt'>>> {
      const url = new URL('https://api.openai.com/v1/organization/costs')
      url.searchParams.set('start_time', String(unixSeconds(window.periodStart)))
      url.searchParams.set('end_time', String(unixSeconds(window.periodEnd)))
      url.searchParams.set('limit', String(Math.min(180, Math.max(1, window.limit ?? 31))))
      url.searchParams.append('group_by', 'line_item')
      url.searchParams.append('group_by', 'project_id')
      if (window.pageCursor) url.searchParams.set('page', window.pageCursor)

      const raw = await fetchOfficialJson(
        url,
        OPENAI_ALLOWED_HOSTS,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${credential.trim()}`,
            'Content-Type': 'application/json',
          },
        },
        { fetchImpl },
      )

      const parsed = openAiCostPageSchema.safeParse(raw)
      if (!parsed.success) {
        throw new ConnectorError({
          code: 'INVALID_RESPONSE',
          message: 'OpenAI costs response did not match expected schema.',
          retryable: false,
        })
      }

      const items: Array<Omit<ProviderCostBucket, 'id' | 'syncedAt'>> = []
      for (const bucket of parsed.data.data) {
        const periodStart = new Date(bucket.start_time * 1000).toISOString()
        const periodEnd = new Date(bucket.end_time * 1000).toISOString()

        for (const r of bucket.results) {
          const reportedAmount = parseFlexibleDecimal(r.amount.value)
          if (reportedAmount === null) continue
          const currency = (r.amount.currency ?? 'usd').trim().toUpperCase()
          const lineItem = r.line_item?.trim() ?? ''
          const externalScopeKey = r.project_id
            ? `proj:${sha256Hex(r.project_id).slice(0, 12)}`
            : ''
          const seed = buildUsageIdempotencySeed({
            connectionId: window.connectionId,
            stream: 'cost',
            periodStart,
            periodEnd,
            granularity: '1d',
            externalScopeKey,
            lineItem,
          })

          items.push({
            connectionId: window.connectionId,
            provider: 'openai',
            periodStart,
            periodEnd,
            lineItem,
            rawModelId: null, // OpenAI /costs returns line_item, not always canonical model ID
            externalScopeKey,
            currency,
            reportedAmount,
            reportedAmountUsd: currency === 'USD' ? reportedAmount : null,
            completeness: lineItem ? 'complete_actual' : 'cost_only_unattributed',
            idempotencyKey: sha256Hex(seed),
          })
        }
      }

      return { items, nextCursor: parsed.data.next_page ?? null }
    },
  }
}
