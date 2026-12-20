import type { PortfolioCostSummary } from '../types/costEngine.ts'
import type {
  HybridSpendSummary,
  ProviderCostBucket,
  ProviderUsageBucket,
  UsageDataSource,
} from '../types/usageIntelligence.ts'
import { PROVIDER_META, type Workload } from '../types/workload.ts'

/**
 * Computes a deterministic string key suitable for idempotent bucket deduplication
 * on both server (hashed with SHA-256) and client unit tests.
 */
export function buildUsageIdempotencySeed(parts: {
  connectionId: string
  stream: 'usage' | 'cost' | 'balance'
  periodStart: string
  periodEnd: string
  granularity?: string
  rawModelId?: string | null
  externalScopeKey?: string | null
  serviceTier?: string | null
  isBatch?: boolean | null
  lineItem?: string | null
}): string {
  return [
    parts.connectionId,
    parts.stream,
    parts.periodStart,
    parts.periodEnd,
    parts.granularity ?? '',
    (parts.rawModelId ?? '').trim().toLowerCase(),
    (parts.externalScopeKey ?? '').trim(),
    (parts.serviceTier ?? '').trim().toLowerCase(),
    parts.isBatch === null || parts.isBatch === undefined ? '' : String(parts.isBatch),
    (parts.lineItem ?? '').trim().toLowerCase(),
  ].join('|')
}

function roundMoney6(value: number): number {
  return Number(value.toFixed(6))
}

function normalizeScopePair(provider: string, model: string): string {
  return `${provider.toLowerCase()}::${model.trim().toLowerCase()}`
}

/**
 * Converts aggregated connected usage buckets into deterministic monthly Workload
 * projections so the existing pure costEngine can evaluate optimization levers
 * without altering manual workloads or fabricating missing token fields.
 */
export function usageBucketsToWorkloadProjections(
  buckets: readonly ProviderUsageBucket[],
  periodDays: number,
): { projections: Workload[]; skippedIncompleteCount: number } {
  const safeDays = Math.max(1, periodDays)
  const scaleToMonthly = 30 / safeDays

  type Agg = {
    provider: Workload['provider']
    model: string
    requests: number
    inputTokens: number
    outputTokens: number
    cachedInputTokens: number
    batchRequests: number
    latestSyncedAt: string
  }

  const groups = new Map<string, Agg>()
  let skippedIncompleteCount = 0

  for (const bucket of buckets) {
    if (
      !bucket.rawModelId ||
      bucket.requests === null ||
      bucket.requests <= 0 ||
      bucket.inputTokens === null ||
      bucket.outputTokens === null
    ) {
      skippedIncompleteCount += 1
      continue
    }

    const key = normalizeScopePair(bucket.provider, bucket.rawModelId)
    const existing = groups.get(key)
    const cached = bucket.cachedInputTokens ?? 0
    const batchReq = bucket.isBatch ? bucket.requests : 0

    if (!existing) {
      groups.set(key, {
        provider: bucket.provider,
        model: bucket.rawModelId,
        requests: bucket.requests,
        inputTokens: bucket.inputTokens,
        outputTokens: bucket.outputTokens,
        cachedInputTokens: cached,
        batchRequests: batchReq,
        latestSyncedAt: bucket.syncedAt,
      })
    } else {
      existing.requests += bucket.requests
      existing.inputTokens += bucket.inputTokens
      existing.outputTokens += bucket.outputTokens
      existing.cachedInputTokens += cached
      existing.batchRequests += batchReq
      if (bucket.syncedAt > existing.latestSyncedAt) {
        existing.latestSyncedAt = bucket.syncedAt
      }
    }
  }

  const projections: Workload[] = []
  for (const [key, agg] of groups.entries()) {
    const monthlyRequests = Math.round(agg.requests * scaleToMonthly)
    const avgInputTokens = Math.round(agg.inputTokens / agg.requests)
    const avgOutputTokens = Math.round(agg.outputTokens / agg.requests)
    const cacheablePrefixShare =
      agg.inputTokens > 0
        ? Math.min(100, Math.max(0, Number(((agg.cachedInputTokens / agg.inputTokens) * 100).toFixed(1))))
        : 0
    const batchEligibleShare =
      agg.requests > 0
        ? Math.min(100, Math.max(0, Number(((agg.batchRequests / agg.requests) * 100).toFixed(1))))
        : 0

    projections.push({
      id: `conn-proj:${key}`,
      name: `${PROVIDER_META[agg.provider]?.label ?? agg.provider} · ${agg.model} (Imported)`,
      provider: agg.provider,
      currentModel: agg.model,
      monthlyRequests,
      avgInputTokens,
      avgOutputTokens,
      taskType: 'other',
      qualityRequirement: 'balanced',
      cacheablePrefixShare,
      batchEligibleShare,
      color: PROVIDER_META[agg.provider]?.color ?? '#8b7cf6',
      createdAt: agg.latestSyncedAt,
      updatedAt: agg.latestSyncedAt,
      source: 'provider_linked',
      reconciliationMode: 'active_standalone',
    })
  }

  return { projections, skippedIncompleteCount }
}

export interface ReconcileHybridInput {
  workloads: readonly Workload[]
  portfolio: PortfolioCostSummary
  usageBuckets: readonly ProviderUsageBucket[]
  costBuckets: readonly ProviderCostBucket[]
  previousPeriodActualUsd?: number | null
  previousPeriodTokensTotal?: number | null
  periodStart: string
  periodEnd: string
}

/**
 * Deduplicates connected provider usage/cost against manual and AI-extracted workloads.
 * - Actual spending sums ONLY provider_cost_api USD rows (non-USD stays separate without fake FX).
 * - Calculated baseline sums provider_usage_api deterministic estimates.
 * - Standalone estimated spend sums manual/AI workloads NOT shadow-linked to an active connected scope.
 * - Realized savings requires comparable positive token totals in BOTH current and previous actual periods.
 */
export function reconcileHybridPortfolio(input: ReconcileHybridInput): HybridSpendSummary {
  const sources = new Set<UsageDataSource>()

  // 1. Deduplicate cost buckets by idempotencyKey
  const uniqueCostBuckets = new Map<string, ProviderCostBucket>()
  for (const bucket of input.costBuckets) {
    uniqueCostBuckets.set(`${bucket.connectionId}::${bucket.idempotencyKey}`, bucket)
  }

  let hasUsdActuals = false
  let actualSpendUsd = 0
  const nonUsdActualTotals: Record<string, number> = {}
  const connectedScopes = new Set<string>()
  const connectedProviders = new Set<string>()
  let lastSyncedAt: string | null = null

  for (const bucket of uniqueCostBuckets.values()) {
    sources.add('provider_cost_api')
    connectedProviders.add(bucket.provider)
    if (bucket.rawModelId) {
      connectedScopes.add(normalizeScopePair(bucket.provider, bucket.rawModelId))
    }
    if (!lastSyncedAt || bucket.syncedAt > lastSyncedAt) {
      lastSyncedAt = bucket.syncedAt
    }

    const upperCurrency = bucket.currency.trim().toUpperCase()
    if (bucket.reportedAmountUsd !== null && Number.isFinite(bucket.reportedAmountUsd)) {
      hasUsdActuals = true
      actualSpendUsd += bucket.reportedAmountUsd
    } else if (upperCurrency !== 'USD' && Number.isFinite(bucket.reportedAmount)) {
      nonUsdActualTotals[upperCurrency] = roundMoney6(
        (nonUsdActualTotals[upperCurrency] ?? 0) + bucket.reportedAmount,
      )
    }
  }

  // 2. Deduplicate usage buckets by idempotencyKey
  const uniqueUsageBuckets = new Map<string, ProviderUsageBucket>()
  for (const bucket of input.usageBuckets) {
    uniqueUsageBuckets.set(`${bucket.connectionId}::${bucket.idempotencyKey}`, bucket)
  }

  let hasEstimatedUsage = false
  let calculatedBaselineSpendUsd = 0
  let unmappedUsageBucketCount = 0
  let currentPeriodTokensTotal = 0

  for (const bucket of uniqueUsageBuckets.values()) {
    sources.add('provider_usage_api')
    connectedProviders.add(bucket.provider)
    if (bucket.rawModelId) {
      connectedScopes.add(normalizeScopePair(bucket.provider, bucket.rawModelId))
    }
    if (!lastSyncedAt || bucket.syncedAt > lastSyncedAt) {
      lastSyncedAt = bucket.syncedAt
    }

    if (bucket.inputTokens !== null && bucket.outputTokens !== null) {
      currentPeriodTokensTotal += bucket.inputTokens + bucket.outputTokens
    }

    if (bucket.completeness === 'partial_or_unmapped' || bucket.resolvedCatalogId === null) {
      unmappedUsageBucketCount += 1
    }

    if (
      bucket.calculatedEstimatedCostUsd !== null &&
      Number.isFinite(bucket.calculatedEstimatedCostUsd)
    ) {
      hasEstimatedUsage = true
      calculatedBaselineSpendUsd += bucket.calculatedEstimatedCostUsd
    }
  }

  // 3. Reconcile manual / AI-extracted workloads (never double-count shadow_linked overlaps)
  const includedManualWorkloadIds: string[] = []
  const excludedShadowWorkloadIds: string[] = []
  let hasStandaloneEstimate = false
  let estimatedStandaloneSpendUsd = 0
  let hasHypotheticalOptimized = false
  let hypotheticalOptimizedSpendUsd = 0

  for (const workload of input.workloads) {
    const rawSource = workload.source ?? 'manual_workload'
    const src: UsageDataSource =
      rawSource === 'provider_linked' ? 'provider_usage_api' : rawSource
    const mode = workload.reconciliationMode ?? 'active_standalone'
    const assessment = input.portfolio.workloadAssessments.find(
      (a) => a.workloadId === workload.id,
    )

    const resolvedScope = assessment?.resolvedApiModelId
      ? normalizeScopePair(workload.provider, assessment.resolvedApiModelId)
      : normalizeScopePair(workload.provider, workload.currentModel)

    const isConnectedOverlap =
      connectedScopes.has(resolvedScope) ||
      (workload.linkedConnectionId != null && connectedProviders.has(workload.provider))

    const shouldExcludeAsShadow =
      mode === 'shadow_linked' ||
      (mode === 'active_standalone' && isConnectedOverlap && rawSource !== 'provider_linked')

    if (shouldExcludeAsShadow) {
      excludedShadowWorkloadIds.push(workload.id)
      continue
    }

    sources.add(src)
    includedManualWorkloadIds.push(workload.id)

    if (
      assessment?.unoptimizedBaselineMonthlyUsd !== null &&
      assessment?.unoptimizedBaselineMonthlyUsd !== undefined
    ) {
      hasStandaloneEstimate = true
      estimatedStandaloneSpendUsd += assessment.unoptimizedBaselineMonthlyUsd
    }

    if (
      assessment?.optimizedCompleteMonthlyUsd !== null &&
      assessment?.optimizedCompleteMonthlyUsd !== undefined
    ) {
      hasHypotheticalOptimized = true
      hypotheticalOptimizedSpendUsd += assessment.optimizedCompleteMonthlyUsd
    }
  }

  // 4. Verified realized savings: ONLY from two comparable actual-cost periods with positive token volume
  let verifiedRealizedSavingsUsd: number | null = null
  if (
    hasUsdActuals &&
    input.previousPeriodActualUsd !== null &&
    input.previousPeriodActualUsd !== undefined &&
    Number.isFinite(input.previousPeriodActualUsd) &&
    input.previousPeriodTokensTotal !== null &&
    input.previousPeriodTokensTotal !== undefined &&
    input.previousPeriodTokensTotal > 0 &&
    currentPeriodTokensTotal > 0
  ) {
    const prevCostPerToken = input.previousPeriodActualUsd / input.previousPeriodTokensTotal
    const expectedAtPrevUnitRate = prevCostPerToken * currentPeriodTokensTotal
    verifiedRealizedSavingsUsd = roundMoney6(expectedAtPrevUnitRate - actualSpendUsd)
  }

  const varianceActualVsEstimatedUsd =
    hasUsdActuals && hasEstimatedUsage
      ? roundMoney6(actualSpendUsd - calculatedBaselineSpendUsd)
      : null

  return {
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    actualSpendUsd: hasUsdActuals ? roundMoney6(actualSpendUsd) : null,
    nonUsdActualTotals,
    calculatedBaselineSpendUsd: hasEstimatedUsage
      ? roundMoney6(calculatedBaselineSpendUsd)
      : null,
    estimatedStandaloneSpendUsd: hasStandaloneEstimate
      ? roundMoney6(estimatedStandaloneSpendUsd)
      : null,
    hypotheticalOptimizedSpendUsd: hasHypotheticalOptimized
      ? roundMoney6(hypotheticalOptimizedSpendUsd)
      : null,
    verifiedRealizedSavingsUsd,
    varianceActualVsEstimatedUsd,
    includedManualWorkloadIds,
    excludedShadowWorkloadIds,
    unmappedUsageBucketCount,
    lastSyncedAt,
    dataSourcesPresent: Array.from(sources),
  }
}
