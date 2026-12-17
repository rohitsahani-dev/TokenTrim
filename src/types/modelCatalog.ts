import type { TaskType, WorkloadProvider } from './workload'

export const CATALOG_PROVIDERS = [
  'openai',
  'anthropic',
  'google',
  'mistral',
  'deepseek',
  'fireworks',
  'together',
] as const

export type CatalogProviderId = WorkloadProvider | 'fireworks'

export const PRIMARY_CATALOG_PROVIDERS = [
  'openai',
  'anthropic',
  'google',
  'mistral',
  'deepseek',
  'fireworks',
] as const

export type PrimaryCatalogProviderId = (typeof PRIMARY_CATALOG_PROVIDERS)[number]

export const PROVIDER_CATALOG_POSITIONS = [
  'flagship',
  'mid_tier',
  'small_low_cost',
  'legacy_baseline',
] as const

export type ProviderCatalogPosition = (typeof PROVIDER_CATALOG_POSITIONS)[number]

export const CATALOG_TASK_CATEGORIES = [
  'chat',
  'classification_extraction',
  'summarization',
  'code_generation',
  'rag_qa',
  'reasoning',
  'terminal_agentic_coding',
  'other_unclassified',
] as const

export type CatalogTaskCategory = (typeof CATALOG_TASK_CATEGORIES)[number]

export const WORKLOAD_TASK_TO_CATALOG_CATEGORY: Record<TaskType, CatalogTaskCategory> = {
  chat_support: 'chat',
  summarization: 'summarization',
  classification: 'classification_extraction',
  code_generation: 'code_generation',
  extraction: 'classification_extraction',
  reasoning: 'reasoning',
  other: 'other_unclassified',
}

export const LIFECYCLE_STATUSES = [
  'active',
  'preview',
  'restricted',
  'deprecated',
] as const

export type LifecycleStatus = (typeof LIFECYCLE_STATUSES)[number]

export const PRICING_CONDITION_TYPES = [
  'standard',
  'introductory',
  'context_threshold',
  'peak_hours',
  'off_peak_hours',
] as const

export type PricingConditionType = (typeof PRICING_CONDITION_TYPES)[number]

export type TokenPriceField =
  | {
      status: 'priced'
      usdPerMillionTokens: number
      note?: string
    }
  | {
      status: 'zero_price'
      usdPerMillionTokens: 0
      reason: string
    }
  | {
      status: 'not_supported'
      reason: string
    }
  | {
      status: 'not_documented'
      reason: string
    }
  | {
      status: 'not_verified'
      reason: string
    }

export type CacheStoragePriceField =
  | {
      status: 'priced'
      usdPerMillionTokensPerHour: number
      note?: string
    }
  | {
      status: 'zero_price'
      usdPerMillionTokensPerHour: 0
      reason: string
    }
  | {
      status: 'not_supported'
      reason: string
    }
  | {
      status: 'not_documented'
      reason: string
    }
  | {
      status: 'not_verified'
      reason: string
    }

export const CACHE_WRITE_BILLING_BEHAVIORS = [
  'explicit_tier_rate',
  'billed_at_standard_input',
  'not_supported',
  'not_documented',
  'not_verified',
] as const

export type CacheWriteBillingBehavior = (typeof CACHE_WRITE_BILLING_BEHAVIORS)[number]

export interface CacheWritePricing {
  behavior: CacheWriteBillingBehavior
  ttlTiers: Array<{
    ttlLabel: string
    price: TokenPriceField
  }>
  note: string
}

export interface ContextThresholdCondition {
  thresholdTokens: number
  comparison: 'lte' | 'gt'
  scope: 'whole_request_input_including_cache' | 'whole_request_input' | 'not_specified'
  note: string
}

export interface ScheduleWindowCondition {
  timezone: 'UTC'
  windows: string[]
  excludedDays: string[]
  excludedHolidays?: string
  note: string
}

export type BatchExecutionMode =
  | {
      status: 'available'
      discountFraction: number
      inputMultiplier: number
      outputMultiplier: number
      discountAppliesToCacheReads: boolean | 'not_documented'
      stacksWithCaching: boolean | 'not_documented'
      completionWindow: string
      note: string
    }
  | {
      status: 'not_supported' | 'not_documented' | 'deprecated'
      reason: string
    }

export type BackgroundExecutionMode =
  | {
      status: 'available'
      windows: Array<{
        windowLabel: string
        discountFraction: number
      }>
      note: string
    }
  | {
      status: 'not_supported' | 'not_documented'
      reason: string
    }

export type SpotExecutionMode =
  | {
      status: 'available'
      preemptionRisk: 'preemptible_spot'
      appliesToBatchEligibleShare: false
      inputUsdPerMillion: number
      cachedInputRead: TokenPriceField
      outputUsdPerMillion: number
      note: string
    }
  | {
      status: 'not_supported' | 'not_documented'
      appliesToBatchEligibleShare: false
      reason: string
    }

export type FlexExecutionMode =
  | {
      status: 'available'
      executionBehavior: 'queued_slower_flex'
      discountFraction: number
      inputUsdPerMillion: number
      cachedInputRead: TokenPriceField
      outputUsdPerMillion: number
      note: string
    }
  | {
      status: 'not_supported' | 'not_documented'
      reason: string
    }

export type FastOrPriorityMode =
  | {
      status: 'available'
      modeName: 'priority' | 'fast'
      inputUsdPerMillion: number
      cachedInputRead: TokenPriceField
      outputUsdPerMillion: number
      note: string
    }
  | {
      status: 'not_supported' | 'not_documented'
      reason: string
    }

export interface ExecutionModePricing {
  batchApi: BatchExecutionMode
  background?: BackgroundExecutionMode
  spot?: SpotExecutionMode
  flex?: FlexExecutionMode
  priorityOrFast?: FastOrPriorityMode
}

export interface RegionalSurcharge {
  regionScope: string
  multiplier: number
  note: string
}

export interface PricingSchedule {
  scheduleId: string
  label: string
  effectiveFrom: string | null
  effectiveUntil: string | null
  conditionType: PricingConditionType
  contextThreshold?: ContextThresholdCondition
  scheduleWindow?: ScheduleWindowCondition
  inputUsdPerMillion: number
  outputUsdPerMillion: number
  cachedInputRead: TokenPriceField
  cacheWrite: CacheWritePricing
  cacheStorage: CacheStoragePriceField
  executionModes: ExecutionModePricing
  regionalSurcharges: RegionalSurcharge[]
  verificationStatus: 'verified'
  sourceUrls: string[]
  verifiedAt: string
}

export interface UnverifiedScheduleLimitation {
  limitationId: string
  summary: string
  affectedArea: string
  effectiveDateIfConfirmed: string | null
  claimedChange: string
  verificationStatus: 'not_verified'
  excludedFromDeterministicCalculations: true
  sourceUrls: string[]
  recordedAt: string
}

export interface CachingMechanismPolicy {
  supported: boolean | 'not_documented'
  minimumTokens?: number
  defaultTtl?: string
  note: string
}

export interface CachingPolicy {
  implicitCaching: CachingMechanismPolicy
  explicitCaching: CachingMechanismPolicy
}

export const EVIDENCE_STATUSES = [
  'independent_evidence',
  'provider_reported_evidence',
  'missing_evidence',
  'blocked_lifecycle',
] as const

export type EvidenceStatus = (typeof EVIDENCE_STATUSES)[number]

export const CALIBRATION_STATUSES = [
  'uncalibrated_raw_scores_only',
  'calibrated_verified',
] as const

export type CalibrationStatus = (typeof CALIBRATION_STATUSES)[number]

export const CROSS_MODEL_RECOMMENDATION_ELIGIBILITIES = [
  'verified_calibrated_eligible',
  'not_approved_uncalibrated',
  'not_approved_provider_only_uncalibrated',
  'blocked_missing_evidence',
  'blocked_lifecycle',
] as const

export type CrossModelRecommendationEligibility =
  (typeof CROSS_MODEL_RECOMMENDATION_ELIGIBILITIES)[number]

export interface BenchmarkObservation {
  benchmarkName: string
  modelSnapshotEvaluated: string
  scoreDisplay: string
  numericScore: number
  unit: 'percentage' | 'elo_rating' | 'score'
  evaluationDate: string
  evaluationHarness: string
  sourceAttribution: 'independent' | 'provider_reported'
  sourceUrl: string
  notes?: string
}

export interface TaskEvidenceRecord {
  taskCategory: CatalogTaskCategory
  evidenceStatus: EvidenceStatus
  calibrationStatus: CalibrationStatus
  recommendationEligibility: CrossModelRecommendationEligibility
  independentBenchmarks: BenchmarkObservation[]
  providerReportedBenchmarks: BenchmarkObservation[]
  rationale: string
}

export interface CompositeBenchmarkEvidence {
  benchmarkName: string
  modelSnapshotEvaluated: string
  scoreDisplay: string
  numericScore: number
  unit: 'percentage' | 'score'
  evaluationDate: string
  evaluationHarness: string
  sourceAttribution: 'independent' | 'provider_reported'
  sourceUrl: string
  canProofIndividualTaskCategory: false
  excludedReason: string
}

export const PROVENANCE_ROLES = [
  'pricing',
  'model_id_registry',
  'lifecycle_deprecation',
  'caching_policy',
  'benchmark_evidence',
] as const

export type ProvenanceRole = (typeof PROVENANCE_ROLES)[number]

export interface ProvenanceSource {
  role: ProvenanceRole
  label: string
  url: string
  verifiedAt: string
}

export interface ModelCatalogEntry {
  catalogId: string
  provider: CatalogProviderId
  providerName: string
  apiPlatform: string
  apiModelId: string
  modelVersionTag: string | null
  apiAliases: string[]
  displayName: string
  providerCatalogPosition: ProviderCatalogPosition
  lifecycleStatus: LifecycleStatus
  deprecatedAt: string | null
  shutdownAt: string | null
  replacementModelId: string | null
  eligibleForActiveRecommendations: boolean
  accessTierRestriction: string
  contextWindowTokens: number | null
  maxOutputTokens: number | null
  modalities: string[]
  currency: 'USD'
  pricingUnit: 'per_1m_tokens'
  pricingSchedules: PricingSchedule[]
  unverifiedScheduleLimitations: UnverifiedScheduleLimitation[]
  pricingConditionsSummary: string
  cachingPolicy: CachingPolicy
  taskEvidence: Record<CatalogTaskCategory, TaskEvidenceRecord>
  compositeBenchmarks: CompositeBenchmarkEvidence[]
  provenanceSources: ProvenanceSource[]
  researchedAt: string
}

export interface ExcludedCatalogModel {
  provider: CatalogProviderId
  apiModelId: string
  displayName: string
  status: 'retired' | 'retiring_imminently' | 'deprecated_excluded' | 'unverified_pricing_or_id'
  deprecatedAt: string | null
  shutdownAt: string | null
  exclusionReason: string
  sourceUrl: string
}

export interface ProviderCoverageSummary {
  provider: CatalogProviderId
  providerName: string
  primaryAssignmentRole: 'primary_six' | 'legacy_milestone_1_compatibility'
  coverageStatus: 'complete_3_tiers' | 'incomplete_documented_gap' | 'legacy_partial_compatibility'
  tiersPresent: ProviderCatalogPosition[]
  activeRecommendedModelCount: number
  blockedOrNonRecommendedCount: number
  unresolvedGaps: string[]
  excludedModels: ExcludedCatalogModel[]
  notes: string
}
