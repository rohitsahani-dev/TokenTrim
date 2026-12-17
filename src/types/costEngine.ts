import type {
  CalibrationStatus,
  CatalogProviderId,
  CatalogTaskCategory,
  CrossModelRecommendationEligibility,
  EvidenceStatus,
  LifecycleStatus,
  PricingSchedule,
  UnverifiedScheduleLimitation,
} from './modelCatalog'
import type { Workload } from './workload'

export const COST_CALCULATION_STATUSES = [
  'complete_verified',
  'conservative_estimate_with_range',
  'missing_user_assumptions',
  'incomplete_or_unverified_pricing',
  'invalid_workload_context_limit',
  'unresolved_model',
] as const

export type CostCalculationStatus = (typeof COST_CALCULATION_STATUSES)[number]

export const UNKNOWN_REASON_CODES = [
  'UNRESOLVED_MODEL_ID',
  'EXCEEDS_MODEL_CONTEXT_WINDOW',
  'MISSING_USER_UTC_DISTRIBUTION',
  'MISSING_USER_CACHE_REUSE_ASSUMPTIONS',
  'MISSING_USER_CACHE_STORAGE_HOURS',
  'MISSING_USER_EXECUTION_SHARE_OR_OPT_IN',
  'MISSING_USER_TTL_TIER',
  'MISSING_USER_COMMITTED_CAPACITY_PARAMS',
  'UNDOCUMENTED_PROVIDER_PRICE',
  'UNVERIFIED_PROVIDER_PRICE',
  'UNSUPPORTED_PROVIDER_CAPABILITY',
] as const

export type UnknownReasonCode = (typeof UNKNOWN_REASON_CODES)[number]

export interface UnknownDetail {
  code: UnknownReasonCode
  category:
    | 'missing_user_assumption'
    | 'incomplete_or_unverified_pricing'
    | 'invalid_workload_limit'
    | 'unresolved_model'
  message: string
}

export type CacheTtlTier = '5m' | '1h' | '30m' | '12h'

export type CacheReuseAssumptions =
  | {
      mode: 'hit_rate_pct'
      cacheHitRatePct: number
      ttlTier?: CacheTtlTier
      distinctCachedPrefixesCount?: number
      activeStorageHoursPerMonth?: number
    }
  | {
      mode: 'reuses_per_write'
      prefixReuseCountPerWrite: number
      ttlTier?: CacheTtlTier
      distinctCachedPrefixesCount?: number
      activeStorageHoursPerMonth?: number
    }
  | {
      mode: 'distinct_prefixes_and_writes'
      distinctCachedPrefixesCount: number
      writesPerPrefixPerMonth: number
      ttlTier?: CacheTtlTier
      activeStorageHoursPerMonth?: number
    }

export const EXECUTION_PREFERENCES = [
  'standard',
  'batch_api',
  'fireworks_spot',
  'fireworks_flex',
  'background_2h',
  'background_8h',
] as const

export type ExecutionPreference = (typeof EXECUTION_PREFERENCES)[number]

export interface HypotheticalCommittedCapacityOption {
  enabled: boolean
  eligibleSharePct?: number
  acknowledgedAssumptionOnly?: boolean
}

export interface WorkloadCostOptions {
  asOfDate?: string
  catalogIdOverride?: string
  cacheReuseAssumptions?: CacheReuseAssumptions
  offPeakUtcSharePct?: number
  executionPreference?: ExecutionPreference
  spotPreemptionAccepted?: boolean
  spotEligibleSharePct?: number
  flexLatencyAccepted?: boolean
  flexEligibleSharePct?: number
  backgroundEligibleSharePct?: number
  regionalResidency?: 'global_default' | 'us_or_eu_residency'
  priorityOrFastMode?: boolean
  googleInputModality?: 'text_image_video' | 'audio'
  hypotheticalCommittedCapacity?: HypotheticalCommittedCapacityOption
}

export type CacheStorageCostStatus =
  | 'priced'
  | 'zero_price'
  | 'not_supported'
  | 'not_documented'
  | 'not_verified'
  | 'missing_storage_inputs'

export interface SeparatedCacheCostBreakdown {
  isEstimate: true
  savingsCertainty: 'user_parameterized_estimate' | 'not_estimated_missing_assumptions'
  cacheScenarioProfile:
    | 'pre_warmed_steady_state_zero_writes'
    | 'write_and_reuse_lifecycle'
    | 'not_applied'
  totalInputTokens: number
  eligiblePrefixTokens: number
  uncachedTailTokens: number
  cacheWriteTokens: number
  cacheReadTokens: number
  tokenConservationVerified: boolean
  cacheHitFractionUsed: number | null
  uncachedTailUsd: number
  cacheWriteUsd: number | null
  cacheReadUsd: number | null
  cacheStorageUsd: number | null
  cacheStorageStatus: CacheStorageCostStatus
  totalCachePhaseInputUsd: number | null
  lowerBoundExcludingUnknownStorageUsd: number | null
  disclaimer: string
}

export interface CacheBreakEvenResult {
  computable: boolean
  reasonIfNotComputable?: string
  storageStatus: CacheStorageCostStatus
  minPrefixTokensRequired: number | null
  meetsMinPrefixThreshold: boolean
  perMillionReadSavingsUsd: number | null
  writeOverheadAboveStandardPerMillionUsd: number | null
  breakEvenCacheHitsAfterWrite: number | null
  breakEvenTotalReusesInclWrite: number | null
}

export interface OptimizationLeverStep {
  leverId:
    | 'prefix_caching'
    | 'batch_api'
    | 'deepseek_off_peak'
    | 'fireworks_spot'
    | 'fireworks_flex'
    | 'openai_background'
    | 'hypothetical_committed_capacity_20pct'
  label: string
  status:
    | 'applied_verified'
    | 'applied_user_parameterized_estimate'
    | 'applied_partial_excludes_unknown_pricing'
    | 'applied_hypothetical_assumption'
    | 'skipped_not_eligible'
    | 'skipped_not_opted_in'
    | 'skipped_missing_user_assumptions'
    | 'blocked_incomplete_pricing'
  trafficShareAffectedPct: number
  isEstimate: boolean
  isHypotheticalAssumption: boolean
  spendBeforeUsd: number | null
  spendAfterUsd: number | null
  monthlySavingsUsd: number | null
  unknownDetails: UnknownDetail[]
  notes: string[]
}

export interface HypotheticalCommittedCapacitySummary {
  applied: boolean
  discountFraction: 0.2
  isHypotheticalAssignmentAssumption: true
  appliesOnlyToRemainingPostVerifiedSpend: true
  doesNotImplyProviderOrModelQualification: true
  eligibleSharePct: number | null
  remainingSpendBaseUsd: number | null
  assumedMonthlySavingsUsd: number | null
  postAssumptionMonthlyUsd: number | null
  disclaimer: string
}

export interface CostOnlyAlternativeComparison {
  candidateCatalogId: string
  provider: CatalogProviderId
  apiModelId: string
  displayName: string
  lifecycleStatus: LifecycleStatus
  eligibleForActiveRecommendations: boolean
  taskCategory: CatalogTaskCategory
  evidenceStatus: EvidenceStatus
  calibrationStatus: CalibrationStatus
  recommendationEligibility: CrossModelRecommendationEligibility
  isApprovedQualityPreservingRecommendation: false
  requiresManualQualityEvaluation: true
  automaticReplacementAllowed: false
  projectedBaselineMonthlyUsd: number | null
  projectedStatus: CostCalculationStatus
  costDeltaVsCurrentBaselineUsd: number | null
  warnings: string[]
}

export interface DeepSeekUtcCostRange {
  allOffPeakMonthlyUsd: number
  allPeakMonthlyUsd: number
  offPeakUtcSharePctUsed: number | null
  conservativePointEstimateUsd: number
}

export interface WorkloadCostAssessment {
  workloadId: string
  workloadName: string
  workloadProvider: Workload['provider']
  currentModelInput: string
  resolutionStatus: 'resolved_exact_id' | 'resolved_alias_or_display_name' | 'unresolvable_model'
  resolvedCatalogId: string | null
  resolvedApiModelId: string | null
  lifecycleStatus: LifecycleStatus | null
  scheduleUsed: PricingSchedule | null

  baselineStatus: CostCalculationStatus
  optimizedStatus: CostCalculationStatus
  unknownDetails: UnknownDetail[]

  unoptimizedBaselineMonthlyUsd: number | null
  optimizedCompleteMonthlyUsd: number | null
  verifiedCompleteMonthlySavingsUsd: number | null

  partialOptimizedLowerBoundMonthlyUsd: number | null
  partialSavingsLowerBoundExclUnknownPricingUsd: number | null

  hypotheticalCommittedCapacity: HypotheticalCommittedCapacitySummary
  deepSeekUtcRange: DeepSeekUtcCostRange | null
  separatedCacheBreakdown: SeparatedCacheCostBreakdown | null
  cacheBreakEven: CacheBreakEvenResult | null
  leverWaterfall: OptimizationLeverStep[]
  costOnlyAlternativeComparisons: CostOnlyAlternativeComparison[]

  forwardScheduleWarnings: UnverifiedScheduleLimitation[]
  explanationSummary: string[]
  provenanceUrls: string[]
}

export interface PortfolioCostSummary {
  asOfDate: string
  portfolioStatus: 'all_complete_verified' | 'contains_partial_ranges_missing_assumptions_invalid_or_unresolved'
  totalWorkloadsCount: number

  completeVerifiedWorkloads: {
    workloadsCount: number
    workloadIds: string[]
    unoptimizedBaselineMonthlyUsd: number
    optimizedVerifiedMonthlyUsd: number
    verifiedMonthlySavingsUsd: number
  }
  conservativeRangeWorkloads: {
    workloadsCount: number
    workloadIds: string[]
    minAllOffPeakMonthlyUsd: number
    maxAllPeakMonthlyUsd: number
    conservativePeakBaselineMonthlyUsd: number
    missingAssumptionsByWorkloadId: Record<string, UnknownDetail[]>
  }
  missingAssumptionBlockedWorkloads: {
    workloadsCount: number
    workloadIds: string[]
    reasonsByWorkloadId: Record<string, UnknownDetail[]>
  }
  incompletePricingWorkloads: {
    workloadsCount: number
    workloadIds: string[]
    partialOptimizedLowerBoundMonthlyUsd: number | null
    reasonsByWorkloadId: Record<string, UnknownDetail[]>
  }
  invalidContextLimitWorkloads: {
    workloadsCount: number
    workloadIds: string[]
    reasonsByWorkloadId: Record<string, UnknownDetail[]>
  }
  unresolvedModelWorkloads: {
    workloadsCount: number
    workloadIds: string[]
    reasonsByWorkloadId: Record<string, UnknownDetail[]>
  }

  hypotheticalCommittedCapacitySubtotal: {
    enabledWorkloadsCount: number
    assumedMonthlySavingsUsd: number
    disclaimer: string
  }

  workloadAssessments: WorkloadCostAssessment[]
}
