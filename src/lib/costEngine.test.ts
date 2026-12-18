import { describe, expect, it } from 'vitest'
import { MODEL_CATALOG } from '../data/modelCatalog'
import type { ModelCatalogEntry } from '../types/modelCatalog'
import type { Workload } from '../types/workload'
import {
  assessPortfolioCosts,
  assessWorkloadCost,
  assessWorkloadCostWithCatalog,
  validateWorkloadCostOptions,
} from './costEngine'

function makeWorkload(overrides: Partial<Workload> = {}): Workload {
  return {
    id: 'w-test',
    name: 'Test Workload',
    provider: 'anthropic',
    currentModel: 'claude-sonnet-5-5',
    monthlyRequests: 100,
    avgInputTokens: 10_000,
    avgOutputTokens: 0,
    taskType: 'chat_support',
    qualityRequirement: 'balanced',
    cacheablePrefixShare: 60,
    batchEligibleShare: 0,
    color: '#65c9a6',
    createdAt: '2026-12-17T00:00:00.000Z',
    updatedAt: '2026-12-17T00:00:00.000Z',
    ...overrides,
  }
}

describe('Deterministic LLM Cost Engine (Milestone 3)', () => {
  it('1. enforces cache token conservation across 0%, 50%, and 100% hit rates on claude-sonnet-5-5', () => {
    const workload = makeWorkload({
      provider: 'anthropic',
      currentModel: 'claude-sonnet-5-5',
      monthlyRequests: 100,
      avgInputTokens: 10_000,
      avgOutputTokens: 0,
      cacheablePrefixShare: 60,
    })

    // 0% hit rate: write cost ($1.50) + tail ($0.80) = $2.30 >= $2.00 baseline -> skipped
    const zeroHit = assessWorkloadCost(workload, {
      cacheReuseAssumptions: { mode: 'hit_rate_pct', cacheHitRatePct: 0, ttlTier: '5m' },
    })
    expect(zeroHit.unoptimizedBaselineMonthlyUsd).toBeCloseTo(2.0, 6)
    expect(zeroHit.optimizedCompleteMonthlyUsd).toBeCloseTo(2.0, 6)
    expect(zeroHit.verifiedCompleteMonthlySavingsUsd).toBeCloseTo(0, 6)
    expect(zeroHit.leverWaterfall[0].status).toBe('skipped_not_eligible')

    // 50% hit rate: tail 400K ($0.80) + write 300K ($0.75) + read 300K ($0.03) = $1.58 (savings $0.42)
    const halfHit = assessWorkloadCost(workload, {
      cacheReuseAssumptions: { mode: 'hit_rate_pct', cacheHitRatePct: 50, ttlTier: '5m' },
    })
    expect(halfHit.separatedCacheBreakdown?.tokenConservationVerified).toBe(true)
    expect(halfHit.separatedCacheBreakdown?.uncachedTailTokens).toBe(400_000)
    expect(halfHit.separatedCacheBreakdown?.cacheWriteTokens).toBe(300_000)
    expect(halfHit.separatedCacheBreakdown?.cacheReadTokens).toBe(300_000)
    expect(
      (halfHit.separatedCacheBreakdown?.uncachedTailTokens ?? 0) +
        (halfHit.separatedCacheBreakdown?.cacheWriteTokens ?? 0) +
        (halfHit.separatedCacheBreakdown?.cacheReadTokens ?? 0),
    ).toBe(1_000_000)
    expect(halfHit.optimizedCompleteMonthlyUsd).toBeCloseTo(1.58, 6)
    expect(halfHit.verifiedCompleteMonthlySavingsUsd).toBeCloseTo(0.42, 6)

    // 100% hit rate: tail 400K ($0.80) + write 0 + read 600K ($0.06) = $0.86 (savings $1.14)
    const fullHit = assessWorkloadCost(workload, {
      cacheReuseAssumptions: { mode: 'hit_rate_pct', cacheHitRatePct: 100, ttlTier: '5m' },
    })
    expect(fullHit.separatedCacheBreakdown?.tokenConservationVerified).toBe(true)
    expect(fullHit.separatedCacheBreakdown?.cacheWriteTokens).toBe(0)
    expect(fullHit.separatedCacheBreakdown?.cacheReadTokens).toBe(600_000)
    expect(fullHit.optimizedCompleteMonthlyUsd).toBeCloseTo(0.86, 6)
    expect(fullHit.verifiedCompleteMonthlySavingsUsd).toBeCloseTo(1.14, 6)
  })

  it('2. equates reuses_per_write (R=5) with distinct_prefixes_and_writes (D=10, W=2) and skips net-negative R=1', () => {
    const workload = makeWorkload({
      provider: 'anthropic',
      currentModel: 'claude-sonnet-5-5',
      monthlyRequests: 100,
      avgInputTokens: 10_000,
      avgOutputTokens: 0,
      cacheablePrefixShare: 60,
    })

    // R = 1 -> zero repeat hits, 100% write overhead -> skipped
    const rOne = assessWorkloadCost(workload, {
      cacheReuseAssumptions: { mode: 'reuses_per_write', prefixReuseCountPerWrite: 1, ttlTier: '5m' },
    })
    expect(rOne.optimizedCompleteMonthlyUsd).toBeCloseTo(2.0, 6)
    expect(rOne.verifiedCompleteMonthlySavingsUsd).toBeCloseTo(0, 6)
    expect(rOne.leverWaterfall[0].status).toBe('skipped_not_eligible')

    // R = 5 -> write = 1/5 = 20% (120K), read = 4/5 = 80% (480K) -> $0.80 + $0.30 + $0.048 = $1.148
    const rFive = assessWorkloadCost(workload, {
      cacheReuseAssumptions: { mode: 'reuses_per_write', prefixReuseCountPerWrite: 5, ttlTier: '5m' },
    })
    expect(rFive.separatedCacheBreakdown?.cacheWriteTokens).toBeCloseTo(120_000, 6)
    expect(rFive.separatedCacheBreakdown?.cacheReadTokens).toBeCloseTo(480_000, 6)
    expect(rFive.optimizedCompleteMonthlyUsd).toBeCloseTo(1.148, 6)
    expect(rFive.verifiedCompleteMonthlySavingsUsd).toBeCloseTo(0.852, 6)

    // D = 10, W = 2 on M = 100 -> totalWrites = 20 (20% write fraction, 80% hit fraction)
    const distinctMode = assessWorkloadCost(workload, {
      cacheReuseAssumptions: {
        mode: 'distinct_prefixes_and_writes',
        distinctCachedPrefixesCount: 10,
        writesPerPrefixPerMonth: 2,
        ttlTier: '5m',
      },
    })
    expect(distinctMode.separatedCacheBreakdown?.cacheWriteTokens).toBeCloseTo(120_000, 6)
    expect(distinctMode.separatedCacheBreakdown?.cacheReadTokens).toBeCloseTo(480_000, 6)
    expect(distinctMode.optimizedCompleteMonthlyUsd).toBeCloseTo(1.148, 6)
    expect(distinctMode.verifiedCompleteMonthlySavingsUsd).toBeCloseTo(0.852, 6)
  })

  it('3. skips optional caching without inventing hit rates or blocking complete_verified when cacheReuseAssumptions is omitted', () => {
    const claude = assessWorkloadCost(
      makeWorkload({
        provider: 'anthropic',
        currentModel: 'claude-sonnet-5-5',
        cacheablePrefixShare: 60,
      }),
    )
    expect(claude.optimizedStatus).toBe('complete_verified')
    expect(claude.verifiedCompleteMonthlySavingsUsd).toBe(0)
    expect(claude.leverWaterfall[0].status).toBe('skipped_missing_user_assumptions')
    expect(claude.leverWaterfall[0].unknownDetails[0].code).toBe(
      'MISSING_USER_CACHE_REUSE_ASSUMPTIONS',
    )

    const gpt = assessWorkloadCost(
      makeWorkload({
        provider: 'openai',
        currentModel: 'gpt-6.2-sol',
        cacheablePrefixShare: 60,
      }),
    )
    expect(gpt.optimizedStatus).toBe('complete_verified')
    expect(gpt.verifiedCompleteMonthlySavingsUsd).toBe(0)
    expect(gpt.leverWaterfall[0].status).toBe('skipped_missing_user_assumptions')
    expect(gpt.leverWaterfall[0].unknownDetails[0].code).toBe(
      'MISSING_USER_CACHE_REUSE_ASSUMPTIONS',
    )
  })

  it('4. keeps standard execution by default and applies Batch API only to batchEligibleShare on opt-in', () => {
    const workload = makeWorkload({
      provider: 'openai',
      currentModel: 'gpt-6.2-sol',
      monthlyRequests: 1_000,
      avgInputTokens: 2_000,
      avgOutputTokens: 1_000,
      cacheablePrefixShare: 0,
      batchEligibleShare: 40,
    })

    // Baseline = 2M * $2 + 1M * $10 = $14.00
    const standard = assessWorkloadCost(workload)
    expect(standard.unoptimizedBaselineMonthlyUsd).toBeCloseTo(14.0, 6)
    expect(standard.optimizedCompleteMonthlyUsd).toBeCloseTo(14.0, 6)
    expect(standard.verifiedCompleteMonthlySavingsUsd).toBe(0)
    expect(standard.leverWaterfall[1].status).toBe('skipped_not_opted_in')

    // Batch API opt-in: 50% off on 40% share => $2.80 savings -> $11.20
    const batch = assessWorkloadCost(workload, { executionPreference: 'batch_api' })
    expect(batch.optimizedStatus).toBe('complete_verified')
    expect(batch.optimizedCompleteMonthlyUsd).toBeCloseTo(11.2, 6)
    expect(batch.verifiedCompleteMonthlySavingsUsd).toBeCloseTo(2.8, 6)
  })

  it('5. stacks Anthropic Batch API with prompt caching while preventing unverified double-discounting on OpenAI', () => {
    const sharedParams = {
      monthlyRequests: 1_000,
      avgInputTokens: 10_000,
      avgOutputTokens: 1_000,
      cacheablePrefixShare: 60,
      batchEligibleShare: 50,
    }

    // Anthropic Claude Sonnet 5.5: $30 -> cache $18.60 -> batch stacks (50% * 50% * $18.60 = $4.65) -> $13.95
    const anthropic = assessWorkloadCost(
      makeWorkload({
        ...sharedParams,
        provider: 'anthropic',
        currentModel: 'claude-sonnet-5-5',
      }),
      {
        executionPreference: 'batch_api',
        cacheReuseAssumptions: { mode: 'hit_rate_pct', cacheHitRatePct: 100, ttlTier: '5m' },
      },
    )
    expect(anthropic.unoptimizedBaselineMonthlyUsd).toBeCloseTo(30.0, 6)
    expect(anthropic.leverWaterfall[0].monthlySavingsUsd).toBeCloseTo(11.4, 6)
    expect(anthropic.leverWaterfall[1].monthlySavingsUsd).toBeCloseTo(4.65, 6)
    expect(anthropic.optimizedCompleteMonthlyUsd).toBeCloseTo(13.95, 6)

    // OpenAI GPT-6.2 Sol: $30 -> cache lower bound $18.60 (storage not_documented) -> batch only on tail+output ($8+$10=$18 => $4.50)
    const openai = assessWorkloadCost(
      makeWorkload({
        ...sharedParams,
        provider: 'openai',
        currentModel: 'gpt-6.2-sol',
      }),
      {
        executionPreference: 'batch_api',
        cacheReuseAssumptions: { mode: 'hit_rate_pct', cacheHitRatePct: 100, ttlTier: '30m' },
      },
    )
    expect(openai.optimizedStatus).toBe('incomplete_or_unverified_pricing')
    expect(openai.optimizedCompleteMonthlyUsd).toBeNull()
    expect(openai.partialOptimizedLowerBoundMonthlyUsd).toBeCloseTo(14.1, 6)
    expect(openai.partialSavingsLowerBoundExclUnknownPricingUsd).toBeCloseTo(15.9, 6)
  })

  it('6. enforces exact sequential waterfall conservation across caching, Batch API, and hypothetical 20% committed capacity', () => {
    const workload = makeWorkload({
      provider: 'anthropic',
      currentModel: 'claude-sonnet-5-5',
      monthlyRequests: 1_000,
      avgInputTokens: 10_000,
      avgOutputTokens: 1_000,
      cacheablePrefixShare: 60,
      batchEligibleShare: 50,
    })

    const res = assessWorkloadCost(workload, {
      executionPreference: 'batch_api',
      cacheReuseAssumptions: { mode: 'hit_rate_pct', cacheHitRatePct: 100, ttlTier: '5m' },
      hypotheticalCommittedCapacity: {
        enabled: true,
        eligibleSharePct: 100,
        acknowledgedAssumptionOnly: true,
      },
    })

    const cacheSavings = res.leverWaterfall[0].monthlySavingsUsd ?? 0
    const batchSavings = res.leverWaterfall[1].monthlySavingsUsd ?? 0
    const committedSavings = res.hypotheticalCommittedCapacity.assumedMonthlySavingsUsd ?? 0
    const postAssumption = res.hypotheticalCommittedCapacity.postAssumptionMonthlyUsd ?? 0

    expect(cacheSavings).toBeCloseTo(11.4, 6)
    expect(batchSavings).toBeCloseTo(4.65, 6)
    expect(committedSavings).toBeCloseTo(2.79, 6)
    expect(postAssumption).toBeCloseTo(11.16, 6)
    expect(cacheSavings + batchSavings + committedSavings).toBeCloseTo(18.84, 6)
    expect(30.0 - postAssumption).toBeCloseTo(18.84, 6)
    // Hypothetical discount stays strictly excluded from verifiedCompleteMonthlySavingsUsd
    expect(res.verifiedCompleteMonthlySavingsUsd).toBeCloseTo(16.05, 6)
  })

  it('7. triggers whole-request context-window cliffs above 272K on gpt-6.3-astra and above 100K on claude-haiku-5-5', () => {
    const astraBase = {
      provider: 'openai' as const,
      currentModel: 'gpt-6.3-astra',
      monthlyRequests: 10,
      avgOutputTokens: 0,
      cacheablePrefixShare: 0,
    }
    const astraAtCliff = assessWorkloadCost(makeWorkload({ ...astraBase, avgInputTokens: 272_000 }))
    const astraOverCliff = assessWorkloadCost(makeWorkload({ ...astraBase, avgInputTokens: 272_001 }))
    expect(astraAtCliff.unoptimizedBaselineMonthlyUsd).toBeCloseTo(21.76, 6)
    expect(astraOverCliff.unoptimizedBaselineMonthlyUsd).toBeCloseTo(43.52016, 6)

    const haikuBase = {
      provider: 'anthropic' as const,
      currentModel: 'claude-haiku-5-5',
      monthlyRequests: 10,
      avgOutputTokens: 0,
      cacheablePrefixShare: 0,
    }
    const haikuAtCliff = assessWorkloadCost(makeWorkload({ ...haikuBase, avgInputTokens: 100_000 }))
    const haikuOverCliff = assessWorkloadCost(makeWorkload({ ...haikuBase, avgInputTokens: 100_001 }))
    expect(haikuAtCliff.unoptimizedBaselineMonthlyUsd).toBeCloseTo(0.1, 6)
    expect(haikuOverCliff.unoptimizedBaselineMonthlyUsd).toBeCloseTo(0.500005, 6)
  })

  it('8. gates Gemini 4 implicit caching behind the verified 4,096-token minimum prefix threshold', () => {
    const belowMin = assessWorkloadCost(
      makeWorkload({
        provider: 'google',
        currentModel: 'gemini-4-carbon',
        monthlyRequests: 100,
        avgInputTokens: 8_000,
        avgOutputTokens: 0,
        cacheablePrefixShare: 50, // 4,000 < 4,096
      }),
      {
        cacheReuseAssumptions: { mode: 'hit_rate_pct', cacheHitRatePct: 100 },
      },
    )
    expect(belowMin.leverWaterfall[0].status).toBe('skipped_not_eligible')
    expect(belowMin.verifiedCompleteMonthlySavingsUsd).toBe(0)

    // 100 * 10,000 = 1M tokens ($4.00 baseline); 50% = 5,000 >= 4,096 -> tail 500K ($2.00) + read 500K ($0.10) = $2.10
    const aboveMin = assessWorkloadCost(
      makeWorkload({
        provider: 'google',
        currentModel: 'gemini-4-carbon',
        monthlyRequests: 100,
        avgInputTokens: 10_000,
        avgOutputTokens: 0,
        cacheablePrefixShare: 50,
      }),
      {
        cacheReuseAssumptions: { mode: 'hit_rate_pct', cacheHitRatePct: 100 },
      },
    )
    expect(aboveMin.unoptimizedBaselineMonthlyUsd).toBeCloseTo(4.0, 6)
    expect(aboveMin.separatedCacheBreakdown?.cacheReadUsd).toBeCloseTo(0.1, 6)
    expect(aboveMin.optimizedCompleteMonthlyUsd).toBeCloseTo(2.1, 6)
    expect(aboveMin.verifiedCompleteMonthlySavingsUsd).toBeCloseTo(1.9, 6)
  })

  it('9. prices hourly cache storage on gemini-3.5-flash-lite, skips net-negative storage, and flags missing storage hours', () => {
    const workload = makeWorkload({
      provider: 'google',
      currentModel: 'gemini-3.5-flash-lite',
      monthlyRequests: 1_000,
      avgInputTokens: 10_000,
      avgOutputTokens: 0,
      cacheablePrefixShare: 50,
    })

    // H = 720 -> storage = 2 * 5,000 / 1M * $1.00 * 720 = $7.20 -> net-negative vs $3.00 baseline -> skipped
    const negativeStorage = assessWorkloadCost(workload, {
      cacheReuseAssumptions: {
        mode: 'hit_rate_pct',
        cacheHitRatePct: 100,
        distinctCachedPrefixesCount: 2,
        activeStorageHoursPerMonth: 720,
      },
    })
    expect(negativeStorage.optimizedStatus).toBe('complete_verified')
    expect(negativeStorage.optimizedCompleteMonthlyUsd).toBeCloseTo(3.0, 6)
    expect(negativeStorage.verifiedCompleteMonthlySavingsUsd).toBe(0)
    expect(negativeStorage.leverWaterfall[0].status).toBe('skipped_not_eligible')

    // H = 10 -> storage = $0.10, tail = $1.50, read = $0.15 => total $1.75 (savings $1.25)
    const viableStorage = assessWorkloadCost(workload, {
      cacheReuseAssumptions: {
        mode: 'hit_rate_pct',
        cacheHitRatePct: 100,
        distinctCachedPrefixesCount: 2,
        activeStorageHoursPerMonth: 10,
      },
    })
    expect(viableStorage.separatedCacheBreakdown?.cacheStorageUsd).toBeCloseTo(0.1, 6)
    expect(viableStorage.optimizedCompleteMonthlyUsd).toBeCloseTo(1.75, 6)
    expect(viableStorage.verifiedCompleteMonthlySavingsUsd).toBeCloseTo(1.25, 6)

    // Missing storage hours when caching IS requested -> missing_user_assumptions
    const missingStorage = assessWorkloadCost(workload, {
      cacheReuseAssumptions: {
        mode: 'hit_rate_pct',
        cacheHitRatePct: 100,
      },
    })
    expect(missingStorage.optimizedStatus).toBe('missing_user_assumptions')
    expect(missingStorage.unknownDetails.some((d) => d.code === 'MISSING_USER_CACHE_STORAGE_HOURS')).toBe(
      true,
    )
    expect(missingStorage.optimizedCompleteMonthlyUsd).toBeNull()
  })

  it('10. distinguishes missing user assumptions (DeepSeek UTC range) from unverified/undocumented pricing (GPT-4.1 & GPT-6.2 Sol)', () => {
    const deepseekWorkload = makeWorkload({
      provider: 'deepseek',
      currentModel: 'deepseek-flash',
      monthlyRequests: 10_000,
      avgInputTokens: 100_000, // 1B input tokens = $300 Peak / $150 Off-Peak
      avgOutputTokens: 50_000, // 500M output tokens = $600 Peak / $300 Off-Peak -> $900 Peak / $450 Off-Peak
      cacheablePrefixShare: 0,
    })

    const dsMissingUtc = assessWorkloadCost(deepseekWorkload)
    expect(dsMissingUtc.baselineStatus).toBe('conservative_estimate_with_range')
    expect(dsMissingUtc.optimizedStatus).toBe('conservative_estimate_with_range')
    expect(dsMissingUtc.deepSeekUtcRange?.allOffPeakMonthlyUsd).toBeCloseTo(450, 6)
    expect(dsMissingUtc.deepSeekUtcRange?.allPeakMonthlyUsd).toBeCloseTo(900, 6)
    expect(dsMissingUtc.deepSeekUtcRange?.conservativePointEstimateUsd).toBeCloseTo(900, 6)
    expect(dsMissingUtc.unknownDetails.some((d) => d.code === 'MISSING_USER_UTC_DISTRIBUTION')).toBe(true)

    const dsWithUtc = assessWorkloadCost(deepseekWorkload, { offPeakUtcSharePct: 60 })
    expect(dsWithUtc.baselineStatus).toBe('complete_verified')
    expect(dsWithUtc.optimizedStatus).toBe('complete_verified')
    expect(dsWithUtc.optimizedCompleteMonthlyUsd).toBeCloseTo(630, 6)
    expect(dsWithUtc.verifiedCompleteMonthlySavingsUsd).toBeCloseTo(270, 6)

    // GPT-4.1 cachedInputRead is not_verified
    const gpt41 = assessWorkloadCost(
      makeWorkload({
        provider: 'openai',
        currentModel: 'GPT-4.1',
        monthlyRequests: 1_000,
        avgInputTokens: 10_000,
        avgOutputTokens: 1_000,
        cacheablePrefixShare: 60,
      }),
      {
        cacheReuseAssumptions: { mode: 'hit_rate_pct', cacheHitRatePct: 50 },
      },
    )
    expect(gpt41.resolutionStatus).toBe('resolved_alias_or_display_name')
    expect(gpt41.optimizedStatus).toBe('incomplete_or_unverified_pricing')
    expect(gpt41.unknownDetails.some((d) => d.code === 'UNVERIFIED_PROVIDER_PRICE')).toBe(true)

    // GPT-6.2 Sol cacheStorage is not_documented
    const gpt62 = assessWorkloadCost(
      makeWorkload({
        provider: 'openai',
        currentModel: 'gpt-6.2-sol',
        monthlyRequests: 1_000,
        avgInputTokens: 10_000,
        avgOutputTokens: 1_000,
        cacheablePrefixShare: 60,
      }),
      {
        cacheReuseAssumptions: { mode: 'hit_rate_pct', cacheHitRatePct: 100, ttlTier: '30m' },
      },
    )
    expect(gpt62.optimizedStatus).toBe('incomplete_or_unverified_pricing')
    expect(gpt62.unknownDetails.some((d) => d.code === 'UNDOCUMENTED_PROVIDER_PRICE')).toBe(true)
    expect(gpt62.verifiedCompleteMonthlySavingsUsd).toBeNull()
    expect(gpt62.partialSavingsLowerBoundExclUnknownPricingUsd).not.toBeNull()
  })

  it('11. enforces explicit Fireworks Spot/Flex gating and ignores deprecated Batch API', () => {
    const glmWorkload = makeWorkload({
      provider: 'together',
      currentModel: 'glm-5p3',
      monthlyRequests: 1_000,
      avgInputTokens: 10_000,
      avgOutputTokens: 1_000,
      cacheablePrefixShare: 0,
      batchEligibleShare: 80,
    })

    // Batch API is deprecated on Fireworks -> $0 discount
    const batchDeprecated = assessWorkloadCost(glmWorkload, {
      catalogIdOverride: 'fireworks:accounts/fireworks/models/glm-5p3',
      executionPreference: 'batch_api',
    })
    expect(batchDeprecated.unoptimizedBaselineMonthlyUsd).toBeCloseTo(18.4, 6)
    expect(batchDeprecated.verifiedCompleteMonthlySavingsUsd).toBe(0)
    expect(batchDeprecated.leverWaterfall[1].status).toBe('blocked_incomplete_pricing')

    // Flex 50% share -> $18.40 to $13.80 ($4.60 savings)
    const flexApplied = assessWorkloadCost(glmWorkload, {
      catalogIdOverride: 'fireworks:accounts/fireworks/models/glm-5p3',
      executionPreference: 'fireworks_flex',
      flexLatencyAccepted: true,
      flexEligibleSharePct: 50,
    })
    expect(flexApplied.optimizedStatus).toBe('complete_verified')
    expect(flexApplied.optimizedCompleteMonthlyUsd).toBeCloseTo(13.8, 6)
    expect(flexApplied.verifiedCompleteMonthlySavingsUsd).toBeCloseTo(4.6, 6)

    // Spot without preemption opt-in -> missing_user_assumptions
    const spotUnaccepted = assessWorkloadCost(glmWorkload, {
      catalogIdOverride: 'fireworks:accounts/fireworks/models/glm-5p3',
      executionPreference: 'fireworks_spot',
      spotEligibleSharePct: 50,
    })
    expect(spotUnaccepted.optimizedStatus).toBe('missing_user_assumptions')
    expect(
      spotUnaccepted.unknownDetails.some((d) => d.code === 'MISSING_USER_EXECUTION_SHARE_OR_OPT_IN'),
    ).toBe(true)

    // Spot with preemption opt-in -> $13.80
    const spotAccepted = assessWorkloadCost(glmWorkload, {
      catalogIdOverride: 'fireworks:accounts/fireworks/models/glm-5p3',
      executionPreference: 'fireworks_spot',
      spotPreemptionAccepted: true,
      spotEligibleSharePct: 50,
    })
    expect(spotAccepted.optimizedStatus).toBe('complete_verified')
    expect(spotAccepted.optimizedCompleteMonthlyUsd).toBeCloseTo(13.8, 6)

    // kimi-k3p1-pro Flex pricing is not_documented -> incomplete_or_unverified_pricing
    const kimiFlex = assessWorkloadCost(glmWorkload, {
      catalogIdOverride: 'fireworks:accounts/fireworks/models/kimi-k3p1-pro',
      executionPreference: 'fireworks_flex',
      flexLatencyAccepted: true,
      flexEligibleSharePct: 50,
    })
    expect(kimiFlex.optimizedStatus).toBe('incomplete_or_unverified_pricing')
    expect(kimiFlex.unknownDetails.some((d) => d.code === 'UNDOCUMENTED_PROVIDER_PRICE')).toBe(true)
  })

  it('12. applies OpenAI Background -40% (8h) strictly to explicit backgroundEligibleSharePct', () => {
    const workload = makeWorkload({
      provider: 'openai',
      currentModel: 'gpt-6.1-terra',
      monthlyRequests: 1_000,
      avgInputTokens: 10_000,
      avgOutputTokens: 2_000,
      cacheablePrefixShare: 0,
    })

    const bgApplied = assessWorkloadCost(workload, {
      executionPreference: 'background_8h',
      backgroundEligibleSharePct: 25,
    })
    expect(bgApplied.unoptimizedBaselineMonthlyUsd).toBeCloseTo(20.0, 6)
    expect(bgApplied.optimizedCompleteMonthlyUsd).toBeCloseTo(18.0, 6)
    expect(bgApplied.verifiedCompleteMonthlySavingsUsd).toBeCloseTo(2.0, 6)

    const bgMissingShare = assessWorkloadCost(workload, {
      executionPreference: 'background_8h',
    })
    expect(bgMissingShare.optimizedStatus).toBe('missing_user_assumptions')
    expect(
      bgMissingShare.unknownDetails.some((d) => d.code === 'MISSING_USER_EXECUTION_SHARE_OR_OPT_IN'),
    ).toBe(true)
  })

  it('13. switches Gemini 3.8 Flash scheduled pricing by asOfDate and keeps unverified Gemini 4 2027-01-12 notice out of calculations', () => {
    const flashWorkload = makeWorkload({
      provider: 'google',
      currentModel: 'gemini-3.8-flash',
      monthlyRequests: 1_000,
      avgInputTokens: 10_000,
      avgOutputTokens: 2_000,
      cacheablePrefixShare: 0,
    })

    const intro = assessWorkloadCost(flashWorkload, { asOfDate: '2026-12-17' })
    expect(intro.unoptimizedBaselineMonthlyUsd).toBeCloseTo(15.0, 6)

    const std2027 = assessWorkloadCost(flashWorkload, { asOfDate: '2027-01-01' })
    expect(std2027.unoptimizedBaselineMonthlyUsd).toBeCloseTo(30.0, 6)

    const carbon2027 = assessWorkloadCost(
      makeWorkload({
        provider: 'google',
        currentModel: 'gemini-4-carbon',
        monthlyRequests: 100,
        avgInputTokens: 10_000,
        avgOutputTokens: 0,
        cacheablePrefixShare: 50,
      }),
      {
        asOfDate: '2027-01-15',
        cacheReuseAssumptions: { mode: 'hit_rate_pct', cacheHitRatePct: 50 },
      },
    )
    // Standard 1.0x write ($4.00/1M) preserved; unverified 2027-01-12 1.25x notice only appears in forwardScheduleWarnings
    expect(carbon2027.separatedCacheBreakdown?.cacheWriteUsd).toBeCloseTo(1.0, 6)
    expect(carbon2027.forwardScheduleWarnings.length).toBeGreaterThan(0)
  })

  it('14. requires explicit eligibleSharePct (no 100% default) and acknowledgedAssumptionOnly: true for hypothetical committed capacity', () => {
    const workload = makeWorkload({
      provider: 'anthropic',
      currentModel: 'claude-sonnet-5-5',
      monthlyRequests: 100,
      avgInputTokens: 10_000,
      avgOutputTokens: 0,
      cacheablePrefixShare: 0,
    })

    const missingShare = assessWorkloadCost(workload, {
      hypotheticalCommittedCapacity: {
        enabled: true,
        acknowledgedAssumptionOnly: true,
      },
    })
    expect(missingShare.hypotheticalCommittedCapacity.applied).toBe(false)
    expect(missingShare.optimizedStatus).toBe('missing_user_assumptions')
    expect(
      missingShare.unknownDetails.some((d) => d.code === 'MISSING_USER_COMMITTED_CAPACITY_PARAMS'),
    ).toBe(true)

    const missingAck = assessWorkloadCost(workload, {
      hypotheticalCommittedCapacity: {
        enabled: true,
        eligibleSharePct: 50,
      },
    })
    expect(missingAck.hypotheticalCommittedCapacity.applied).toBe(false)
    expect(missingAck.optimizedStatus).toBe('missing_user_assumptions')

    const valid = assessWorkloadCost(workload, {
      hypotheticalCommittedCapacity: {
        enabled: true,
        eligibleSharePct: 50,
        acknowledgedAssumptionOnly: true,
      },
    })
    expect(valid.optimizedStatus).toBe('complete_verified')
    expect(valid.hypotheticalCommittedCapacity.applied).toBe(true)
    expect(valid.hypotheticalCommittedCapacity.doesNotImplyProviderOrModelQualification).toBe(true)
    // $2.00 * 50% * 20% = $0.20 hypothetical savings; verified savings remains $0
    expect(valid.hypotheticalCommittedCapacity.assumedMonthlySavingsUsd).toBeCloseTo(0.2, 6)
    expect(valid.hypotheticalCommittedCapacity.postAssumptionMonthlyUsd).toBeCloseTo(1.8, 6)
    expect(valid.verifiedCompleteMonthlySavingsUsd).toBe(0)
  })

  it('15. never auto-approves cost-only alternatives, blocks TaskType.other recommendations, and excludes deprecated/preview/restricted models', () => {
    const otherWorkload = makeWorkload({
      provider: 'anthropic',
      currentModel: 'claude-sonnet-5-5',
      taskType: 'other',
    })
    const res = assessWorkloadCost(otherWorkload)
    expect(res.costOnlyAlternativeComparisons.length).toBeGreaterThan(0)
    for (const alt of res.costOnlyAlternativeComparisons) {
      expect(alt.isApprovedQualityPreservingRecommendation).toBe(false)
      expect(alt.requiresManualQualityEvaluation).toBe(true)
      expect(alt.automaticReplacementAllowed).toBe(false)
      expect(alt.taskCategory).toBe('other_unclassified')
      expect(alt.recommendationEligibility).toBe('blocked_missing_evidence')
      expect(alt.eligibleForActiveRecommendations).toBe(true)
      expect(alt.lifecycleStatus).toBe('active')
    }
    expect(
      res.costOnlyAlternativeComparisons.some((c) => c.apiModelId === 'gemini-3.1-pro-preview'),
    ).toBe(false)
    expect(res.costOnlyAlternativeComparisons.some((c) => c.apiModelId === 'gpt-4.1')).toBe(false)
  })

  it('16. isolates complete, range, incomplete, invalid-limit, and unresolved workloads strictly across portfolio buckets', () => {
    const completeW = makeWorkload({
      id: 'w-complete',
      provider: 'anthropic',
      currentModel: 'claude-sonnet-5-5',
      monthlyRequests: 1_000,
      avgInputTokens: 10_000,
      avgOutputTokens: 1_000,
      cacheablePrefixShare: 60,
      batchEligibleShare: 50,
    })
    const rangeW = makeWorkload({
      id: 'w-range',
      provider: 'deepseek',
      currentModel: 'deepseek-flash',
      monthlyRequests: 10_000,
      avgInputTokens: 100_000,
      avgOutputTokens: 50_000,
      cacheablePrefixShare: 0,
    })
    const incompleteW = makeWorkload({
      id: 'w-incomplete',
      provider: 'openai',
      currentModel: 'GPT-4.1',
      monthlyRequests: 1_000,
      avgInputTokens: 10_000,
      avgOutputTokens: 1_000,
      cacheablePrefixShare: 60,
    })
    const invalidW = makeWorkload({
      id: 'w-invalid',
      provider: 'anthropic',
      currentModel: 'claude-haiku-5-5',
      monthlyRequests: 10,
      avgInputTokens: 250_000,
      avgOutputTokens: 0,
      cacheablePrefixShare: 0,
    })
    const unresolvedW = makeWorkload({
      id: 'w-unresolved',
      provider: 'anthropic',
      currentModel: 'Claude Sonnet 4',
    })

    const portfolio = assessPortfolioCosts(
      [completeW, rangeW, incompleteW, invalidW, unresolvedW],
      {
        'w-complete': {
          executionPreference: 'batch_api',
          cacheReuseAssumptions: { mode: 'hit_rate_pct', cacheHitRatePct: 100, ttlTier: '5m' },
        },
        'w-incomplete': {
          cacheReuseAssumptions: { mode: 'hit_rate_pct', cacheHitRatePct: 50 },
        },
      },
    )

    expect(portfolio.portfolioStatus).toBe(
      'contains_partial_ranges_missing_assumptions_invalid_or_unresolved',
    )
    expect(portfolio.completeVerifiedWorkloads.workloadIds).toEqual(['w-complete'])
    expect(portfolio.completeVerifiedWorkloads.unoptimizedBaselineMonthlyUsd).toBeCloseTo(30.0, 6)
    expect(portfolio.completeVerifiedWorkloads.optimizedVerifiedMonthlyUsd).toBeCloseTo(13.95, 6)
    expect(portfolio.completeVerifiedWorkloads.verifiedMonthlySavingsUsd).toBeCloseTo(16.05, 6)

    expect(portfolio.conservativeRangeWorkloads.workloadIds).toEqual(['w-range'])
    expect(portfolio.conservativeRangeWorkloads.minAllOffPeakMonthlyUsd).toBeCloseTo(450, 6)
    expect(portfolio.conservativeRangeWorkloads.maxAllPeakMonthlyUsd).toBeCloseTo(900, 6)

    expect(portfolio.incompletePricingWorkloads.workloadIds).toEqual(['w-incomplete'])
    expect(portfolio.invalidContextLimitWorkloads.workloadIds).toEqual(['w-invalid'])
    expect(portfolio.unresolvedModelWorkloads.workloadIds).toEqual(['w-unresolved'])
  })

  it('17. distinguishes pre-warmed 100% steady-state (zero writes) from write-and-reuse lifecycle (R=5)', () => {
    const workload = makeWorkload({
      provider: 'anthropic',
      currentModel: 'claude-sonnet-5-5',
      monthlyRequests: 100,
      avgInputTokens: 10_000,
      avgOutputTokens: 0,
      cacheablePrefixShare: 60,
    })

    const preWarmed = assessWorkloadCost(workload, {
      cacheReuseAssumptions: { mode: 'hit_rate_pct', cacheHitRatePct: 100, ttlTier: '5m' },
    })
    expect(preWarmed.separatedCacheBreakdown?.cacheScenarioProfile).toBe(
      'pre_warmed_steady_state_zero_writes',
    )
    expect(preWarmed.separatedCacheBreakdown?.cacheWriteTokens).toBe(0)
    expect(preWarmed.separatedCacheBreakdown?.cacheWriteUsd).toBe(0)
    expect(preWarmed.separatedCacheBreakdown?.disclaimer.toLowerCase()).toContain('pre-warmed')

    const writeAndReuse = assessWorkloadCost(workload, {
      cacheReuseAssumptions: { mode: 'reuses_per_write', prefixReuseCountPerWrite: 5, ttlTier: '5m' },
    })
    expect(writeAndReuse.separatedCacheBreakdown?.cacheScenarioProfile).toBe(
      'write_and_reuse_lifecycle',
    )
    expect(writeAndReuse.separatedCacheBreakdown?.cacheWriteTokens).toBeCloseTo(120_000, 6)
    expect(writeAndReuse.separatedCacheBreakdown?.cacheWriteUsd).toBeCloseTo(0.3, 6)
  })

  it('18. blocks resolved models exceeding context window limits and validates WorkloadCostOptions bounds', () => {
    const oversized = assessWorkloadCost(
      makeWorkload({
        provider: 'anthropic',
        currentModel: 'claude-haiku-5-5',
        monthlyRequests: 10,
        avgInputTokens: 250_000, // exceeds 200,000 limit
        avgOutputTokens: 100,
      }),
    )
    expect(oversized.resolutionStatus).toBe('resolved_exact_id')
    expect(oversized.baselineStatus).toBe('invalid_workload_context_limit')
    expect(oversized.optimizedStatus).toBe('invalid_workload_context_limit')
    expect(oversized.unknownDetails[0].code).toBe('EXCEEDS_MODEL_CONTEXT_WINDOW')
    expect(oversized.unoptimizedBaselineMonthlyUsd).toBeNull()
    expect(oversized.optimizedCompleteMonthlyUsd).toBeNull()

    expect(
      validateWorkloadCostOptions({
        cacheReuseAssumptions: { mode: 'hit_rate_pct', cacheHitRatePct: 120 },
      }).success,
    ).toBe(false)
    expect(() =>
      assessWorkloadCost(makeWorkload(), {
        offPeakUtcSharePct: -5,
      }),
    ).toThrow(RangeError)
  })

  it('19. bills Anthropic Opus 5.5 Fast cached reads at $0.40/1M and avoids inventing Fast-mode cache-write discounts', () => {
    const opusWorkload = makeWorkload({
      provider: 'anthropic',
      currentModel: 'claude-opus-5-5',
      monthlyRequests: 100,
      avgInputTokens: 10_000, // 1M total input tokens: 400K tail, 600K cached prefix
      avgOutputTokens: 100_000 / 100, // 1,000 output tokens/req => 100K output tokens
      cacheablePrefixShare: 60,
    })

    // Pre-warmed 100% hit rate (0 writes): tail 400K * $8 = $3.20, read 600K * $0.40 = $0.24, out 100K * $40 = $4.00 => $7.44
    // Fast uncached baseline = 1M * $8 + 100K * $40 = $8.00 + $4.00 = $12.00
    const fastPreWarmed = assessWorkloadCost(opusWorkload, {
      priorityOrFastMode: true,
      cacheReuseAssumptions: { mode: 'hit_rate_pct', cacheHitRatePct: 100, ttlTier: '5m' },
    })
    expect(fastPreWarmed.baselineStatus).toBe('complete_verified')
    expect(fastPreWarmed.optimizedStatus).toBe('complete_verified')
    expect(fastPreWarmed.unoptimizedBaselineMonthlyUsd).toBeCloseTo(12.0, 6)
    expect(fastPreWarmed.separatedCacheBreakdown?.cacheReadUsd).toBeCloseTo(0.24, 6)
    expect(fastPreWarmed.separatedCacheBreakdown?.cacheWriteUsd).toBeCloseTo(0, 6)
    expect(fastPreWarmed.optimizedCompleteMonthlyUsd).toBeCloseTo(7.44, 6)
    expect(fastPreWarmed.verifiedCompleteMonthlySavingsUsd).toBeCloseTo(4.56, 6)
    // Break-even requires 1 write + N hits; explicit Fast write rate is not documented
    expect(fastPreWarmed.cacheBreakEven?.computable).toBe(false)

    // With writes (50% hit rate): must NOT fall back to standard $5.00 write rate (which is below Fast $8.00 input)
    const fastWithWrites = assessWorkloadCost(opusWorkload, {
      priorityOrFastMode: true,
      cacheReuseAssumptions: { mode: 'hit_rate_pct', cacheHitRatePct: 50, ttlTier: '5m' },
    })
    expect(fastWithWrites.optimizedStatus).toBe('incomplete_or_unverified_pricing')
    expect(fastWithWrites.optimizedCompleteMonthlyUsd).toBeNull()
    expect(fastWithWrites.separatedCacheBreakdown?.cacheWriteUsd).toBeNull()
    expect(
      fastWithWrites.unknownDetails.some((d) => d.code === 'UNDOCUMENTED_PROVIDER_PRICE'),
    ).toBe(true)
  })

  it('20. flags OpenAI Fast cached reads as not_documented instead of silently falling back to standard rates', () => {
    const solWorkload = makeWorkload({
      provider: 'openai',
      currentModel: 'gpt-6.2-sol',
      monthlyRequests: 1_000,
      avgInputTokens: 10_000,
      avgOutputTokens: 1_000,
      cacheablePrefixShare: 60,
    })

    const res = assessWorkloadCost(solWorkload, {
      priorityOrFastMode: true,
      cacheReuseAssumptions: { mode: 'hit_rate_pct', cacheHitRatePct: 100, ttlTier: '30m' },
    })
    expect(res.baselineStatus).toBe('complete_verified')
    expect(res.unoptimizedBaselineMonthlyUsd).toBeCloseTo(60.0, 6)
    expect(res.optimizedStatus).toBe('incomplete_or_unverified_pricing')
    expect(res.optimizedCompleteMonthlyUsd).toBeNull()
    expect(res.partialOptimizedLowerBoundMonthlyUsd).toBeNull()
    expect(res.unknownDetails.some((d) => d.code === 'UNDOCUMENTED_PROVIDER_PRICE')).toBe(true)
    expect(res.leverWaterfall[0].status).toBe('blocked_incomplete_pricing')
    expect(res.cacheBreakEven?.computable).toBe(false)
  })

  it('21. surfaces unsupported DeepSeek execution preferences consistently while preserving UTC range and partial cache status', () => {
    const dsWorkload = makeWorkload({
      provider: 'deepseek',
      currentModel: 'deepseek-flash',
      monthlyRequests: 10_000,
      avgInputTokens: 100_000, // $300 Peak / $150 Off-Peak
      avgOutputTokens: 50_000, // $600 Peak / $300 Off-Peak
      cacheablePrefixShare: 0,
      batchEligibleShare: 50,
    })

    // Missing UTC distribution + batch_api -> preserves conservative_estimate_with_range & surfaces unsupported lever
    const missingUtcBatch = assessWorkloadCost(dsWorkload, {
      executionPreference: 'batch_api',
    })
    expect(missingUtcBatch.baselineStatus).toBe('conservative_estimate_with_range')
    expect(missingUtcBatch.optimizedStatus).toBe('conservative_estimate_with_range')
    expect(missingUtcBatch.deepSeekUtcRange?.allPeakMonthlyUsd).toBeCloseTo(900, 6)
    expect(missingUtcBatch.deepSeekUtcRange?.allOffPeakMonthlyUsd).toBeCloseTo(450, 6)
    const batchLeverMissingUtc = missingUtcBatch.leverWaterfall.find((l) => l.leverId === 'batch_api')
    expect(batchLeverMissingUtc).toBeDefined()
    expect(batchLeverMissingUtc?.status).toBe('skipped_not_eligible')
    expect(batchLeverMissingUtc?.unknownDetails[0].code).toBe('UNSUPPORTED_PROVIDER_CAPABILITY')

    // Missing UTC distribution + fireworks_spot -> also surfaces consistently
    const missingUtcSpot = assessWorkloadCost(dsWorkload, {
      executionPreference: 'fireworks_spot',
      spotPreemptionAccepted: true,
      spotEligibleSharePct: 50,
    })
    expect(missingUtcSpot.optimizedStatus).toBe('conservative_estimate_with_range')
    expect(missingUtcSpot.leverWaterfall.find((l) => l.leverId === 'fireworks_spot')?.status).toBe(
      'skipped_not_eligible',
    )

    // Provided UTC distribution (60%) + fireworks_flex -> applies blend & surfaces unsupported flex lever
    const withUtcFlex = assessWorkloadCost(dsWorkload, {
      offPeakUtcSharePct: 60,
      executionPreference: 'fireworks_flex',
      flexLatencyAccepted: true,
      flexEligibleSharePct: 40,
    })
    expect(withUtcFlex.optimizedStatus).toBe('complete_verified')
    expect(withUtcFlex.optimizedCompleteMonthlyUsd).toBeCloseTo(630, 6)
    const flexLever = withUtcFlex.leverWaterfall.find((l) => l.leverId === 'fireworks_flex')
    expect(flexLever).toBeDefined()
    expect(flexLever?.status).toBe('skipped_not_eligible')
    expect(flexLever?.unknownDetails[0].code).toBe('UNSUPPORTED_PROVIDER_CAPABILITY')

    // DeepSeek with caching (not_documented cacheStorage) + offPeakUtcSharePct -> partial status on off-peak lever
    const dsPartialCache = assessWorkloadCost(
      makeWorkload({
        provider: 'deepseek',
        currentModel: 'deepseek-flash',
        monthlyRequests: 1_000,
        avgInputTokens: 10_000,
        avgOutputTokens: 1_000,
        cacheablePrefixShare: 60,
      }),
      {
        offPeakUtcSharePct: 60,
        cacheReuseAssumptions: { mode: 'hit_rate_pct', cacheHitRatePct: 100 },
      },
    )
    expect(dsPartialCache.optimizedStatus).toBe('incomplete_or_unverified_pricing')
    expect(
      dsPartialCache.leverWaterfall.find((l) => l.leverId === 'deepseek_off_peak')?.status,
    ).toBe('applied_partial_excludes_unknown_pricing')
    expect(dsPartialCache.partialOptimizedLowerBoundMonthlyUsd).not.toBeNull()
  })

  it('22. amortizes break-even cache storage across writesPerPrefixPerMonth and honors explicitCaching.minimumTokens', () => {
    const flashLite = makeWorkload({
      provider: 'google',
      currentModel: 'gemini-3.5-flash-lite',
      monthlyRequests: 1_000,
      avgInputTokens: 10_000,
      avgOutputTokens: 0,
      cacheablePrefixShare: 50,
    })

    // D=2, W=10, H=20: total storage = 2 * $1.00 * 20 = $40/1M across 20 writes = $2.00/1M per write.
    // Read savings = $0.30 - $0.03 = $0.27/1M -> ceil(2.00 / 0.27) = 8 hits after write (9 total reuses).
    const multiWrite = assessWorkloadCost(flashLite, {
      cacheReuseAssumptions: {
        mode: 'distinct_prefixes_and_writes',
        distinctCachedPrefixesCount: 2,
        writesPerPrefixPerMonth: 10,
        activeStorageHoursPerMonth: 20,
      },
    })
    expect(multiWrite.cacheBreakEven?.computable).toBe(true)
    expect(multiWrite.cacheBreakEven?.breakEvenCacheHitsAfterWrite).toBe(8)
    expect(multiWrite.cacheBreakEven?.breakEvenTotalReusesInclWrite).toBe(9)

    // Compare W=1 -> $20/1M storage per write -> ceil(20 / 0.27) = 75 hits
    const singleWrite = assessWorkloadCost(flashLite, {
      cacheReuseAssumptions: {
        mode: 'distinct_prefixes_and_writes',
        distinctCachedPrefixesCount: 2,
        writesPerPrefixPerMonth: 1,
        activeStorageHoursPerMonth: 20,
      },
    })
    expect(singleWrite.cacheBreakEven?.breakEvenCacheHitsAfterWrite).toBe(75)

    // Missing distinctCachedPrefixesCount when only activeStorageHoursPerMonth is supplied -> not computable
    const missingDistinctCount = assessWorkloadCost(flashLite, {
      cacheReuseAssumptions: {
        mode: 'hit_rate_pct',
        cacheHitRatePct: 90,
        activeStorageHoursPerMonth: 20,
      },
    })
    expect(missingDistinctCount.cacheBreakEven?.computable).toBe(false)
    expect(missingDistinctCount.cacheBreakEven?.storageStatus).toBe('missing_storage_inputs')

    // Respect explicitCaching.minimumTokens when implicitCaching is disabled
    const sonnetTemplate = MODEL_CATALOG.find(
      (m) => m.catalogId === 'anthropic:claude-sonnet-5-5',
    )!
    const explicitMinEntry: ModelCatalogEntry = {
      ...sonnetTemplate,
      cachingPolicy: {
        implicitCaching: { supported: false, note: 'Disabled' },
        explicitCaching: {
          supported: true,
          minimumTokens: 2_048,
          defaultTtl: '5m',
          note: 'Explicit minimum 2048 tokens',
        },
      },
    }

    const belowExplicitMin = assessWorkloadCostWithCatalog(
      makeWorkload({
        provider: 'anthropic',
        currentModel: 'claude-sonnet-5-5',
        monthlyRequests: 100,
        avgInputTokens: 4_000,
        avgOutputTokens: 0,
        cacheablePrefixShare: 50, // 2,000 < 2,048
      }),
      {
        cacheReuseAssumptions: { mode: 'hit_rate_pct', cacheHitRatePct: 100, ttlTier: '5m' },
      },
      [explicitMinEntry],
    )
    expect(belowExplicitMin.leverWaterfall[0].status).toBe('skipped_not_eligible')
    expect(belowExplicitMin.cacheBreakEven?.minPrefixTokensRequired).toBe(2_048)
    expect(belowExplicitMin.cacheBreakEven?.meetsMinPrefixThreshold).toBe(false)
  })

  it('23. never coerces unknown cached-read or cache-write pricing to $0', () => {
    const sonnetTemplate = MODEL_CATALOG.find(
      (m) => m.catalogId === 'anthropic:claude-sonnet-5-5',
    )!
    const unknownWriteEntry: ModelCatalogEntry = {
      ...sonnetTemplate,
      pricingSchedules: [
        {
          ...sonnetTemplate.pricingSchedules[0],
          cacheWrite: {
            behavior: 'not_verified',
            ttlTiers: [],
            note: 'Cache write multiplier not verified.',
          },
        },
      ],
    }

    const workload = makeWorkload({
      provider: 'anthropic',
      currentModel: 'claude-sonnet-5-5',
      monthlyRequests: 100,
      avgInputTokens: 10_000,
      avgOutputTokens: 0,
      cacheablePrefixShare: 60,
    })

    const unknownWrite = assessWorkloadCostWithCatalog(
      workload,
      {
        cacheReuseAssumptions: { mode: 'hit_rate_pct', cacheHitRatePct: 50, ttlTier: '5m' },
      },
      [unknownWriteEntry],
    )
    expect(unknownWrite.optimizedStatus).toBe('incomplete_or_unverified_pricing')
    expect(unknownWrite.unknownDetails.some((d) => d.code === 'UNVERIFIED_PROVIDER_PRICE')).toBe(true)
    expect(unknownWrite.separatedCacheBreakdown?.cacheWriteUsd).toBeNull()
    expect(unknownWrite.separatedCacheBreakdown?.cacheReadUsd).toBeNull()
    expect(unknownWrite.separatedCacheBreakdown?.totalCachePhaseInputUsd).toBeNull()
    expect(unknownWrite.optimizedCompleteMonthlyUsd).toBeNull()
    expect(unknownWrite.partialOptimizedLowerBoundMonthlyUsd).toBeNull()
    expect(unknownWrite.cacheBreakEven?.computable).toBe(false)

    // Unknown cached read (e.g. gemini-3.1-pro-preview >200K)
    const unknownRead = assessWorkloadCost(
      makeWorkload({
        provider: 'google',
        currentModel: 'gemini-3.1-pro-preview',
        monthlyRequests: 10,
        avgInputTokens: 250_000,
        avgOutputTokens: 0,
        cacheablePrefixShare: 50,
      }),
      {
        cacheReuseAssumptions: { mode: 'hit_rate_pct', cacheHitRatePct: 50 },
      },
    )
    expect(unknownRead.optimizedStatus).toBe('incomplete_or_unverified_pricing')
    expect(unknownRead.separatedCacheBreakdown?.cacheReadUsd).toBeNull()
    expect(unknownRead.partialOptimizedLowerBoundMonthlyUsd).toBeNull()
    expect(unknownRead.cacheBreakEven?.computable).toBe(false)
  })

  it('24. removes silent $0 fallback for unknown Fireworks Spot/Flex cached reads and applies regional multipliers', () => {
    const glmTemplate = MODEL_CATALOG.find(
      (m) => m.catalogId === 'fireworks:accounts/fireworks/models/glm-5p3',
    )!
    const baseSched = glmTemplate.pricingSchedules[0]
    const customGlmEntry: ModelCatalogEntry = {
      ...glmTemplate,
      pricingSchedules: [
        {
          ...baseSched,
          cacheStorage: {
            status: 'zero_price',
            usdPerMillionTokensPerHour: 0,
            reason: 'Test zero passive storage.',
          },
          regionalSurcharges: [
            { regionScope: 'US', multiplier: 1.1, note: '+10% US residency surcharge.' },
          ],
          executionModes: {
            ...baseSched.executionModes,
            spot:
              baseSched.executionModes.spot?.status === 'available'
                ? {
                    ...baseSched.executionModes.spot,
                    cachedInputRead: {
                      status: 'not_documented',
                      reason: 'Spot cached read rate not documented.',
                    },
                  }
                : baseSched.executionModes.spot,
          },
        },
      ],
    }

    const workload = makeWorkload({
      provider: 'together',
      currentModel: 'glm-5p3',
      monthlyRequests: 1_000,
      avgInputTokens: 10_000,
      avgOutputTokens: 1_000,
      cacheablePrefixShare: 60,
    })

    // Spot with cacheReadTokens > 0 and not_documented cachedInputRead -> blocked (never $0 read)
    const spotUnknownRead = assessWorkloadCostWithCatalog(
      workload,
      {
        catalogIdOverride: 'fireworks:accounts/fireworks/models/glm-5p3',
        executionPreference: 'fireworks_spot',
        spotPreemptionAccepted: true,
        spotEligibleSharePct: 100,
        cacheReuseAssumptions: { mode: 'hit_rate_pct', cacheHitRatePct: 100 },
      },
      [customGlmEntry],
    )
    expect(spotUnknownRead.optimizedStatus).toBe('incomplete_or_unverified_pricing')
    expect(spotUnknownRead.unknownDetails.some((d) => d.code === 'UNDOCUMENTED_PROVIDER_PRICE')).toBe(
      true,
    )
    expect(spotUnknownRead.optimizedCompleteMonthlyUsd).toBeNull()
    expect(spotUnknownRead.partialOptimizedLowerBoundMonthlyUsd).toBeNull()
    expect(spotUnknownRead.leverWaterfall[1].status).toBe('blocked_incomplete_pricing')

    // Flex with not_verified cachedInputRead -> also blocked without $0 fallback
    const customFlexUnverified: ModelCatalogEntry = {
      ...customGlmEntry,
      pricingSchedules: [
        {
          ...customGlmEntry.pricingSchedules[0],
          executionModes: {
            ...customGlmEntry.pricingSchedules[0].executionModes,
            flex:
              baseSched.executionModes.flex?.status === 'available'
                ? {
                    ...baseSched.executionModes.flex,
                    cachedInputRead: {
                      status: 'not_verified',
                      reason: 'Flex cached read rate not verified.',
                    },
                  }
                : baseSched.executionModes.flex,
          },
        },
      ],
    }
    const flexUnknownRead = assessWorkloadCostWithCatalog(
      workload,
      {
        catalogIdOverride: 'fireworks:accounts/fireworks/models/glm-5p3',
        executionPreference: 'fireworks_flex',
        flexLatencyAccepted: true,
        flexEligibleSharePct: 100,
        cacheReuseAssumptions: { mode: 'hit_rate_pct', cacheHitRatePct: 100 },
      },
      [customFlexUnverified],
    )
    expect(flexUnknownRead.optimizedStatus).toBe('incomplete_or_unverified_pricing')
    expect(flexUnknownRead.unknownDetails.some((d) => d.code === 'UNVERIFIED_PROVIDER_PRICE')).toBe(
      true,
    )
    expect(flexUnknownRead.optimizedCompleteMonthlyUsd).toBeNull()
    expect(flexUnknownRead.partialOptimizedLowerBoundMonthlyUsd).toBeNull()

    // Flex has priced cached read ($0.13) + 1.1x regional multiplier:
    // Baseline (1.1x): 10M * $1.40 * 1.1 ($15.40) + 1M * $4.40 * 1.1 ($4.84) = $20.24
    // Full Flex w/ 100% cache hit (1.1x):
    //   tail 4M * $0.70 * 1.1 = $3.08
    //   read 6M * $0.13 * 1.1 = $0.858
    //   out  1M * $2.20 * 1.1 = $2.42 -> total $6.358
    const flexRegional = assessWorkloadCostWithCatalog(
      workload,
      {
        catalogIdOverride: 'fireworks:accounts/fireworks/models/glm-5p3',
        executionPreference: 'fireworks_flex',
        flexLatencyAccepted: true,
        flexEligibleSharePct: 100,
        regionalResidency: 'us_or_eu_residency',
        cacheReuseAssumptions: { mode: 'hit_rate_pct', cacheHitRatePct: 100 },
      },
      [customGlmEntry],
    )
    expect(flexRegional.optimizedStatus).toBe('complete_verified')
    expect(flexRegional.unoptimizedBaselineMonthlyUsd).toBeCloseTo(20.24, 6)
    expect(flexRegional.optimizedCompleteMonthlyUsd).toBeCloseTo(6.358, 6)
  })

  it('25. isolates portfolio per-workload asOfDate without leaking across workloads and applies DeepSeek UTC share to cost-only alternatives', () => {
    const baseFlash = {
      provider: 'google' as const,
      currentModel: 'gemini-3.8-flash',
      monthlyRequests: 1_000,
      avgInputTokens: 10_000,
      avgOutputTokens: 2_000,
      cacheablePrefixShare: 0,
    }
    const w2027 = makeWorkload({ ...baseFlash, id: 'w-2027' })
    const wDefaultOpts = makeWorkload({ ...baseFlash, id: 'w-default-opts' })
    const wOmittedOpts = makeWorkload({ ...baseFlash, id: 'w-omitted-opts' })

    const portfolio = assessPortfolioCosts([w2027, wDefaultOpts, wOmittedOpts], {
      'w-2027': { asOfDate: '2027-01-01' }, // $30.00
      'w-default-opts': { executionPreference: 'standard' }, // must use CATALOG_RESEARCH_DATE ($15.00)
      // 'w-omitted-opts' omitted -> must ALSO use CATALOG_RESEARCH_DATE ($15.00), not leak '2027-01-01'
    })

    expect(portfolio.workloadAssessments[0].unoptimizedBaselineMonthlyUsd).toBeCloseTo(30.0, 6)
    expect(portfolio.workloadAssessments[1].unoptimizedBaselineMonthlyUsd).toBeCloseTo(15.0, 6)
    expect(portfolio.workloadAssessments[2].unoptimizedBaselineMonthlyUsd).toBeCloseTo(15.0, 6)
    expect(portfolio.completeVerifiedWorkloads.unoptimizedBaselineMonthlyUsd).toBeCloseTo(60.0, 6)

    // DeepSeek off-peak share applied to costOnlyAlternativeComparisons
    const anthropicWorkload = makeWorkload({
      provider: 'anthropic',
      currentModel: 'claude-sonnet-5-5',
      monthlyRequests: 10_000,
      avgInputTokens: 100_000,
      avgOutputTokens: 50_000,
      cacheablePrefixShare: 0,
    })
    const withUtc = assessWorkloadCost(anthropicWorkload, { offPeakUtcSharePct: 60 })
    const dsAlt = withUtc.costOnlyAlternativeComparisons.find(
      (c) => c.apiModelId === 'deepseek-flash',
    )
    expect(dsAlt).toBeDefined()
    expect(dsAlt?.projectedStatus).toBe('complete_verified')
    expect(dsAlt?.projectedBaselineMonthlyUsd).toBeCloseTo(630.0, 6)
  })
})

