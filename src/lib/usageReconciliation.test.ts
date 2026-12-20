import { describe, expect, it } from 'vitest'
import { assessPortfolioCosts } from './costEngine'
import {
  buildUsageIdempotencySeed,
  reconcileHybridPortfolio,
  usageBucketsToWorkloadProjections,
} from './usageReconciliation'
import type { ProviderCostBucket, ProviderUsageBucket } from '../types/usageIntelligence'
import type { Workload } from '../types/workload'

function makeManualWorkload(overrides: Partial<Workload> = {}): Workload {
  return {
    id: 'w-manual-1',
    name: 'Support Bot',
    provider: 'openai',
    currentModel: 'gpt-4.1',
    monthlyRequests: 1000,
    avgInputTokens: 1000,
    avgOutputTokens: 200,
    taskType: 'chat_support',
    qualityRequirement: 'balanced',
    cacheablePrefixShare: 0,
    batchEligibleShare: 0,
    color: '#b7f357',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    ...overrides,
  }
}

function makeUsageBucket(overrides: Partial<ProviderUsageBucket> = {}): ProviderUsageBucket {
  return {
    id: 'ub-1',
    connectionId: 'conn-1',
    provider: 'openai',
    periodStart: '2026-12-01T00:00:00Z',
    periodEnd: '2026-12-02T00:00:00Z',
    granularity: '1d',
    rawModelId: 'gpt-4.1',
    resolvedCatalogId: 'openai-gpt-4-1',
    externalScopeKey: 'proj_1',
    serviceTier: 'standard',
    isBatch: false,
    requests: 500,
    inputTokens: 500_000,
    uncachedInputTokens: 400_000,
    cachedInputTokens: 100_000,
    cacheWriteTokens: 0,
    outputTokens: 100_000,
    calculatedEstimatedCostUsd: 2.5,
    completeness: 'tokens_only_estimated',
    idempotencyKey: 'k-usage-1',
    syncedAt: '2026-12-02T01:00:00Z',
    ...overrides,
  }
}

function makeCostBucket(overrides: Partial<ProviderCostBucket> = {}): ProviderCostBucket {
  return {
    id: 'cb-1',
    connectionId: 'conn-1',
    provider: 'openai',
    periodStart: '2026-12-01T00:00:00Z',
    periodEnd: '2026-12-02T00:00:00Z',
    lineItem: 'gpt-4.1 input',
    rawModelId: 'gpt-4.1',
    externalScopeKey: 'proj_1',
    currency: 'USD',
    reportedAmount: 2.8,
    reportedAmountUsd: 2.8,
    completeness: 'complete_actual',
    idempotencyKey: 'k-cost-1',
    syncedAt: '2026-12-02T01:00:00Z',
    ...overrides,
  }
}

describe('usageReconciliation', () => {
  it('builds deterministic idempotency seeds independent of case or whitespace', () => {
    const a = buildUsageIdempotencySeed({
      connectionId: 'conn-1',
      stream: 'usage',
      periodStart: '2026-12-01T00:00:00Z',
      periodEnd: '2026-12-02T00:00:00Z',
      granularity: '1d',
      rawModelId: ' GPT-4.1 ',
      externalScopeKey: ' proj_1 ',
      serviceTier: 'Standard',
      isBatch: false,
    })
    const b = buildUsageIdempotencySeed({
      connectionId: 'conn-1',
      stream: 'usage',
      periodStart: '2026-12-01T00:00:00Z',
      periodEnd: '2026-12-02T00:00:00Z',
      granularity: '1d',
      rawModelId: 'gpt-4.1',
      externalScopeKey: 'proj_1',
      serviceTier: 'standard',
      isBatch: false,
    })
    expect(a).toBe(b)
  })

  it('deduplicates replayed usage and cost buckets without double counting', () => {
    const workloads: Workload[] = []
    const portfolio = assessPortfolioCosts(workloads, {})
    const summary = reconcileHybridPortfolio({
      workloads,
      portfolio,
      usageBuckets: [makeUsageBucket(), makeUsageBucket({ id: 'ub-dup' })],
      costBuckets: [makeCostBucket(), makeCostBucket({ id: 'cb-dup' })],
      periodStart: '2026-12-01T00:00:00Z',
      periodEnd: '2026-12-02T00:00:00Z',
    })

    expect(summary.actualSpendUsd).toBe(2.8)
    expect(summary.calculatedBaselineSpendUsd).toBe(2.5)
    expect(summary.varianceActualVsEstimatedUsd).toBeCloseTo(0.3, 5)
  })

  it('excludes overlapping manual workloads as shadow-linked while keeping distinct standalone workloads', () => {
    const overlapping = makeManualWorkload({ id: 'w-overlap', provider: 'openai', currentModel: 'gpt-4.1' })
    const standalone = makeManualWorkload({
      id: 'w-other',
      name: 'Claude Writer',
      provider: 'anthropic',
      currentModel: 'claude-sonnet-5-5',
      source: 'ai_extracted_workload',
    })
    const portfolio = assessPortfolioCosts([overlapping, standalone], {})

    const summary = reconcileHybridPortfolio({
      workloads: [overlapping, standalone],
      portfolio,
      usageBuckets: [makeUsageBucket()],
      costBuckets: [makeCostBucket()],
      periodStart: '2026-12-01T00:00:00Z',
      periodEnd: '2026-12-02T00:00:00Z',
    })

    expect(summary.excludedShadowWorkloadIds).toEqual(['w-overlap'])
    expect(summary.includedManualWorkloadIds).toEqual(['w-other'])
    expect(summary.actualSpendUsd).toBe(2.8)
    expect(summary.dataSourcesPresent).toContain('provider_cost_api')
    expect(summary.dataSourcesPresent).toContain('ai_extracted_workload')
  })

  it('isolates non-USD actual costs without inventing FX conversions', () => {
    const portfolio = assessPortfolioCosts([], {})
    const summary = reconcileHybridPortfolio({
      workloads: [],
      portfolio,
      usageBuckets: [],
      costBuckets: [
        makeCostBucket({
          provider: 'mistral',
          currency: 'EUR',
          reportedAmount: 145.25,
          reportedAmountUsd: null,
        }),
      ],
      periodStart: '2026-12-01T00:00:00Z',
      periodEnd: '2026-12-31T00:00:00Z',
    })

    expect(summary.actualSpendUsd).toBeNull()
    expect(summary.nonUsdActualTotals).toEqual({ EUR: 145.25 })
  })

  it('computes verified realized savings only with two comparable positive-volume periods', () => {
    const portfolio = assessPortfolioCosts([], {})
    const withoutPrev = reconcileHybridPortfolio({
      workloads: [],
      portfolio,
      usageBuckets: [makeUsageBucket({ inputTokens: 500_000, outputTokens: 100_000 })],
      costBuckets: [makeCostBucket({ reportedAmount: 3.0, reportedAmountUsd: 3.0 })],
      periodStart: '2026-12-01T00:00:00Z',
      periodEnd: '2026-12-02T00:00:00Z',
    })
    expect(withoutPrev.verifiedRealizedSavingsUsd).toBeNull()

    const withPrev = reconcileHybridPortfolio({
      workloads: [],
      portfolio,
      usageBuckets: [makeUsageBucket({ inputTokens: 500_000, outputTokens: 100_000 })],
      costBuckets: [makeCostBucket({ reportedAmount: 3.0, reportedAmountUsd: 3.0 })],
      previousPeriodActualUsd: 6.0,
      previousPeriodTokensTotal: 600_000,
      periodStart: '2026-12-01T00:00:00Z',
      periodEnd: '2026-12-02T00:00:00Z',
    })
    expect(withPrev.verifiedRealizedSavingsUsd).toBe(3.0)
  })

  it('never coerces missing token fields or unmapped buckets to zero in projections', () => {
    const { projections, skippedIncompleteCount } = usageBucketsToWorkloadProjections(
      [
        makeUsageBucket({ requests: 100, inputTokens: 200_000, outputTokens: 50_000 }),
        makeUsageBucket({
          id: 'ub-missing',
          idempotencyKey: 'k-missing',
          requests: null,
          inputTokens: null,
          outputTokens: null,
          completeness: 'partial_or_unmapped',
          resolvedCatalogId: null,
        }),
      ],
      10,
    )

    expect(skippedIncompleteCount).toBe(1)
    expect(projections).toHaveLength(1)
    expect(projections[0].monthlyRequests).toBe(300)
    expect(projections[0].avgInputTokens).toBe(2000)
    expect(projections[0].avgOutputTokens).toBe(500)
    expect(projections[0].source).toBe('provider_linked')
  })
})
