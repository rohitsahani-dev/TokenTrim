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

const ANTHROPIC_ALLOWED_HOSTS = new Set(['api.anthropic.com'])
const ANTHROPIC_VERSION = '2023-06-01'

const legacyUsagePageSchema = z.object({
  data: z.array(
    z.object({
      starting_at: z.string(),
      ending_at: z.string(),
      results: z.array(
        z.object({
          uncached_input_tokens: z.number().optional(),
          cache_read_input_tokens: z.number().optional(),
          cache_creation_input_tokens: z.number().optional(),
          output_tokens: z.number().optional(),
          model: z.string().nullable().optional(),
          workspace_id: z.string().nullable().optional(),
          service_tier: z.string().nullable().optional(),
          context_window: z.string().nullable().optional(),
        }),
      ),
    }),
  ),
  has_more: z.boolean().optional(),
  next_page: z.string().nullable().optional(),
})

const legacyCostPageSchema = z.object({
  data: z.array(
    z.object({
      starting_at: z.string(),
      ending_at: z.string(),
      results: z.array(
        z.object({
          amount: z.union([z.number(), z.string()]),
          currency: z.string().optional(),
          description: z.string().nullable().optional(),
          workspace_id: z.string().nullable().optional(),
          model: z.string().nullable().optional(),
        }),
      ),
    }),
  ),
  has_more: z.boolean().optional(),
  next_page: z.string().nullable().optional(),
})

/**
 * Anthropic Admin API connector using the stable legacy usage/cost report endpoints
 * (GET /v1/organizations/usage_report/messages & /v1/organizations/cost_report).
 * Note: Legacy /cost_report returns USD amounts in cents (converted deterministically to USD).
 */
export function createAnthropicConnector(fetchImpl?: FetchLike): ProviderConnector {
  const buildHeaders = (credential: string) => ({
    'x-api-key': credential.trim(),
    'anthropic-version': ANTHROPIC_VERSION,
    'Content-Type': 'application/json',
  })

  return {
    provider: 'anthropic',

    async verify(credential) {
      const end = new Date()
      const start = new Date(end.getTime() - 86_400_000)
      const url = new URL('https://api.anthropic.com/v1/organizations/usage_report/messages')
      url.searchParams.set('starting_at', start.toISOString())
      url.searchParams.set('ending_at', end.toISOString())
      url.searchParams.set('bucket_width', '1d')
      url.searchParams.set('limit', '1')

      await fetchOfficialJson(
        url,
        ANTHROPIC_ALLOWED_HOSTS,
        { method: 'GET', headers: buildHeaders(credential) },
        { fetchImpl },
      )

      let costApi = false
      try {
        const costUrl = new URL('https://api.anthropic.com/v1/organizations/cost_report')
        costUrl.searchParams.set('starting_at', start.toISOString())
        costUrl.searchParams.set('ending_at', end.toISOString())
        costUrl.searchParams.set('limit', '1')
        await fetchOfficialJson(
          costUrl,
          ANTHROPIC_ALLOWED_HOSTS,
          { method: 'GET', headers: buildHeaders(credential) },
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
          ? 'Verified Anthropic Admin API usage and cost report access.'
          : 'Verified Anthropic usage report access (cost report denied for this key).',
      }
    },

    async fetchUsagePage(
      credential,
      window: ProviderFetchWindow,
    ): Promise<PaginatedFetchResult<Omit<ProviderUsageBucket, 'id' | 'syncedAt'>>> {
      const url = new URL('https://api.anthropic.com/v1/organizations/usage_report/messages')
      url.searchParams.set('starting_at', window.periodStart)
      url.searchParams.set('ending_at', window.periodEnd)
      url.searchParams.set('bucket_width', '1d')
      url.searchParams.set('limit', String(Math.min(31, Math.max(1, window.limit ?? 31))))
      url.searchParams.append('group_by[]', 'model')
      url.searchParams.append('group_by[]', 'workspace_id')
      if (window.pageCursor) url.searchParams.set('page', window.pageCursor)

      const raw = await fetchOfficialJson(
        url,
        ANTHROPIC_ALLOWED_HOSTS,
        { method: 'GET', headers: buildHeaders(credential) },
        { fetchImpl },
      )

      const parsed = legacyUsagePageSchema.safeParse(raw)
      if (!parsed.success) {
        throw new ConnectorError({
          code: 'INVALID_RESPONSE',
          message: 'Anthropic usage report response did not match expected schema.',
          retryable: false,
        })
      }

      const items: Array<Omit<ProviderUsageBucket, 'id' | 'syncedAt'>> = []
      for (const bucket of parsed.data.data) {
        for (const r of bucket.results) {
          const rawModelId = r.model?.trim() || null
          const catalogEntry = rawModelId
            ? getCatalogEntryByModelId('anthropic', rawModelId)
            : undefined
          const uncachedInputTokens = safeNonNegativeInt(r.uncached_input_tokens)
          const cachedInputTokens = safeNonNegativeInt(r.cache_read_input_tokens)
          const cacheWriteTokens = safeNonNegativeInt(r.cache_creation_input_tokens)
          const outputTokens = safeNonNegativeInt(r.output_tokens)
          const hasAnyInput =
            uncachedInputTokens !== null || cachedInputTokens !== null || cacheWriteTokens !== null
          const inputTokens = hasAnyInput
            ? (uncachedInputTokens ?? 0) + (cachedInputTokens ?? 0) + (cacheWriteTokens ?? 0)
            : null
          const externalScopeKey = r.workspace_id
            ? `ws:${sha256Hex(r.workspace_id).slice(0, 12)}`
            : ''
          const serviceTier = r.service_tier?.trim() ?? ''

          const seed = buildUsageIdempotencySeed({
            connectionId: window.connectionId,
            stream: 'usage',
            periodStart: bucket.starting_at,
            periodEnd: bucket.ending_at,
            granularity: '1d',
            rawModelId,
            externalScopeKey,
            serviceTier,
          })

          const isComplete = Boolean(catalogEntry) && inputTokens !== null && outputTokens !== null

          items.push({
            connectionId: window.connectionId,
            provider: 'anthropic',
            periodStart: bucket.starting_at,
            periodEnd: bucket.ending_at,
            granularity: '1d',
            rawModelId,
            resolvedCatalogId: catalogEntry?.catalogId ?? null,
            externalScopeKey,
            serviceTier,
            isBatch: null,
            requests: null, // Legacy messages report returns token counts, not always request counts
            inputTokens,
            uncachedInputTokens,
            cachedInputTokens,
            cacheWriteTokens,
            outputTokens,
            calculatedEstimatedCostUsd: null,
            completeness: isComplete ? 'tokens_only_estimated' : 'partial_or_unmapped',
            idempotencyKey: sha256Hex(seed),
          })
        }
      }

      return {
        items,
        nextCursor: parsed.data.has_more ? (parsed.data.next_page ?? null) : null,
      }
    },

    async fetchCostPage(
      credential,
      window: ProviderFetchWindow,
    ): Promise<PaginatedFetchResult<Omit<ProviderCostBucket, 'id' | 'syncedAt'>>> {
      const url = new URL('https://api.anthropic.com/v1/organizations/cost_report')
      url.searchParams.set('starting_at', window.periodStart)
      url.searchParams.set('ending_at', window.periodEnd)
      url.searchParams.set('limit', String(Math.min(31, Math.max(1, window.limit ?? 31))))
      url.searchParams.append('group_by[]', 'workspace_id')
      url.searchParams.append('group_by[]', 'description')
      if (window.pageCursor) url.searchParams.set('page', window.pageCursor)

      const raw = await fetchOfficialJson(
        url,
        ANTHROPIC_ALLOWED_HOSTS,
        { method: 'GET', headers: buildHeaders(credential) },
        { fetchImpl },
      )

      const parsed = legacyCostPageSchema.safeParse(raw)
      if (!parsed.success) {
        throw new ConnectorError({
          code: 'INVALID_RESPONSE',
          message: 'Anthropic cost report response did not match expected schema.',
          retryable: false,
        })
      }

      const items: Array<Omit<ProviderCostBucket, 'id' | 'syncedAt'>> = []
      for (const bucket of parsed.data.data) {
        for (const r of bucket.results) {
          const rawCents = parseFlexibleDecimal(r.amount)
          if (rawCents === null) continue
          const reportedUsd = Number((rawCents / 100).toFixed(6))
          const currency = (r.currency ?? 'USD').trim().toUpperCase()
          const lineItem = r.description?.trim() ?? ''
          const rawModelId = r.model?.trim() || null
          const externalScopeKey = r.workspace_id
            ? `ws:${sha256Hex(r.workspace_id).slice(0, 12)}`
            : ''
          const seed = buildUsageIdempotencySeed({
            connectionId: window.connectionId,
            stream: 'cost',
            periodStart: bucket.starting_at,
            periodEnd: bucket.ending_at,
            granularity: '1d',
            rawModelId,
            externalScopeKey,
            lineItem,
          })

          items.push({
            connectionId: window.connectionId,
            provider: 'anthropic',
            periodStart: bucket.starting_at,
            periodEnd: bucket.ending_at,
            lineItem,
            rawModelId,
            externalScopeKey,
            currency,
            reportedAmount: reportedUsd,
            reportedAmountUsd: currency === 'USD' ? reportedUsd : null,
            completeness: lineItem ? 'complete_actual' : 'cost_only_unattributed',
            idempotencyKey: sha256Hex(seed),
          })
        }
      }

      return {
        items,
        nextCursor: parsed.data.has_more ? (parsed.data.next_page ?? null) : null,
      }
    },
  }
}
