import { z } from 'zod'
import {
  CATALOG_RESEARCH_DATE,
  MODEL_CATALOG,
  getActiveRecommendableModels,
  getTaskCategoryForWorkloadTask,
  resolveEffectivePricingSchedules,
} from '../data/modelCatalog'
import {
  EXECUTION_PREFERENCES,
  type CacheBreakEvenResult,
  type CacheReuseAssumptions,
  type CacheStorageCostStatus,
  type CacheTtlTier,
  type CostCalculationStatus,
  type CostOnlyAlternativeComparison,
  type DeepSeekUtcCostRange,
  type HypotheticalCommittedCapacitySummary,
  type OptimizationLeverStep,
  type PortfolioCostSummary,
  type SeparatedCacheCostBreakdown,
  type UnknownDetail,
  type WorkloadCostAssessment,
  type WorkloadCostOptions,
} from '../types/costEngine'
import type {
  CatalogProviderId,
  ModelCatalogEntry,
  PricingSchedule,
} from '../types/modelCatalog'
import type { Workload } from '../types/workload'

const cacheTtlTierSchema = z.enum(['5m', '1h', '30m', '12h'])

const cacheReuseAssumptionsSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('hit_rate_pct'),
    cacheHitRatePct: z.number().finite().min(0).max(100),
    ttlTier: cacheTtlTierSchema.optional(),
    distinctCachedPrefixesCount: z.number().int().min(1).optional(),
    activeStorageHoursPerMonth: z.number().finite().min(0).optional(),
  }),
  z.object({
    mode: z.literal('reuses_per_write'),
    prefixReuseCountPerWrite: z.number().finite().min(1),
    ttlTier: cacheTtlTierSchema.optional(),
    distinctCachedPrefixesCount: z.number().int().min(1).optional(),
    activeStorageHoursPerMonth: z.number().finite().min(0).optional(),
  }),
  z.object({
    mode: z.literal('distinct_prefixes_and_writes'),
    distinctCachedPrefixesCount: z.number().int().min(1),
    writesPerPrefixPerMonth: z.number().int().min(1),
    ttlTier: cacheTtlTierSchema.optional(),
    activeStorageHoursPerMonth: z.number().finite().min(0).optional(),
  }),
])

export const workloadCostOptionsSchema = z.object({
  asOfDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'asOfDate must use YYYY-MM-DD format.')
    .optional(),
  catalogIdOverride: z.string().min(1).optional(),
  cacheReuseAssumptions: cacheReuseAssumptionsSchema.optional(),
  offPeakUtcSharePct: z.number().finite().min(0).max(100).optional(),
  executionPreference: z.enum(EXECUTION_PREFERENCES).optional(),
  spotPreemptionAccepted: z.boolean().optional(),
  spotEligibleSharePct: z.number().finite().min(0).max(100).optional(),
  flexLatencyAccepted: z.boolean().optional(),
  flexEligibleSharePct: z.number().finite().min(0).max(100).optional(),
  backgroundEligibleSharePct: z.number().finite().min(0).max(100).optional(),
  regionalResidency: z.enum(['global_default', 'us_or_eu_residency']).optional(),
  priorityOrFastMode: z.boolean().optional(),
  googleInputModality: z.enum(['text_image_video', 'audio']).optional(),
  hypotheticalCommittedCapacity: z
    .object({
      enabled: z.boolean(),
      eligibleSharePct: z.number().finite().min(0).max(100).optional(),
      acknowledgedAssumptionOnly: z.boolean().optional(),
    })
    .optional(),
})

export function validateWorkloadCostOptions(options: unknown) {
  return workloadCostOptionsSchema.safeParse(options)
}

function cleanZero(value: number): number {
  return Object.is(value, -0) || Math.abs(value) < 1e-12 ? 0 : value
}

function resolveCatalogEntryForWorkload(
  workload: Workload,
  catalogIdOverride?: string,
  catalog: readonly ModelCatalogEntry[] = MODEL_CATALOG,
): {
  entry: ModelCatalogEntry | null
  resolutionStatus: WorkloadCostAssessment['resolutionStatus']
} {
  if (catalogIdOverride) {
    const foundByOverride = catalog.find((item) => item.catalogId === catalogIdOverride)
    if (foundByOverride) {
      return { entry: foundByOverride, resolutionStatus: 'resolved_exact_id' }
    }
    return { entry: null, resolutionStatus: 'unresolvable_model' }
  }

  const normalized = workload.currentModel.trim()
  const lower = normalized.toLowerCase()
  const providerMatches = catalog.filter((item) => item.provider === workload.provider)

  const exactId = providerMatches.find((item) => item.apiModelId === normalized)
  if (exactId) {
    return { entry: exactId, resolutionStatus: 'resolved_exact_id' }
  }

  const caseInsensitiveId = providerMatches.find(
    (item) => item.apiModelId.toLowerCase() === lower,
  )
  if (caseInsensitiveId) {
    return { entry: caseInsensitiveId, resolutionStatus: 'resolved_alias_or_display_name' }
  }

  const aliasOrDisplay = providerMatches.find(
    (item) =>
      item.apiAliases.some((alias) => alias.toLowerCase() === lower) ||
      item.displayName.toLowerCase() === lower,
  )
  if (aliasOrDisplay) {
    return { entry: aliasOrDisplay, resolutionStatus: 'resolved_alias_or_display_name' }
  }

  return { entry: null, resolutionStatus: 'unresolvable_model' }
}

function checkContextAndOutputLimits(
  workload: Workload,
  entry: ModelCatalogEntry,
): UnknownDetail | null {
  const isUnifiedWindow = entry.apiModelId.startsWith('gemini-4-')
  const testedContextTokens = isUnifiedWindow
    ? workload.avgInputTokens + workload.avgOutputTokens
    : workload.avgInputTokens

  if (entry.contextWindowTokens !== null && testedContextTokens > entry.contextWindowTokens) {
    return {
      code: 'EXCEEDS_MODEL_CONTEXT_WINDOW',
      category: 'invalid_workload_limit',
      message: isUnifiedWindow
        ? `Combined input+output tokens (${testedContextTokens}) exceed ${entry.displayName} unified context limit (${entry.contextWindowTokens}).`
        : `Average input tokens (${workload.avgInputTokens}) exceed ${entry.displayName} context limit (${entry.contextWindowTokens}).`,
    }
  }

  if (entry.maxOutputTokens !== null && workload.avgOutputTokens > entry.maxOutputTokens) {
    return {
      code: 'EXCEEDS_MODEL_CONTEXT_WINDOW',
      category: 'invalid_workload_limit',
      message: `Average output tokens (${workload.avgOutputTokens}) exceed ${entry.displayName} max output limit (${entry.maxOutputTokens}).`,
    }
  }

  return null
}

function selectStandardOrThresholdSchedule(
  entry: ModelCatalogEntry,
  avgInputTokens: number,
  asOfDate: string,
): {
  primarySchedule: PricingSchedule | null
  peakSchedule: PricingSchedule | null
  offPeakSchedule: PricingSchedule | null
} {
  const activeSchedules = resolveEffectivePricingSchedules(entry, asOfDate)
  if (activeSchedules.length === 0) {
    return { primarySchedule: null, peakSchedule: null, offPeakSchedule: null }
  }

  if (entry.provider === 'deepseek') {
    const peakSchedule =
      activeSchedules.find((s) => s.conditionType === 'peak_hours') ?? activeSchedules[0]
    const offPeakSchedule =
      activeSchedules.find((s) => s.conditionType === 'off_peak_hours') ?? null
    return { primarySchedule: peakSchedule, peakSchedule, offPeakSchedule }
  }

  const thresholdMatch = activeSchedules.find((s) => {
    if (!s.contextThreshold) return false
    return s.contextThreshold.comparison === 'lte'
      ? avgInputTokens <= s.contextThreshold.thresholdTokens
      : avgInputTokens > s.contextThreshold.thresholdTokens
  })

  if (thresholdMatch) {
    return { primarySchedule: thresholdMatch, peakSchedule: null, offPeakSchedule: null }
  }

  const nonThreshold =
    activeSchedules.find((s) => s.conditionType === 'introductory') ??
    activeSchedules.find((s) => s.conditionType === 'standard') ??
    activeSchedules[0]

  return { primarySchedule: nonThreshold, peakSchedule: null, offPeakSchedule: null }
}

function resolveRegionalMultiplier(
  schedule: PricingSchedule,
  regionalResidency: WorkloadCostOptions['regionalResidency'],
): number {
  if (regionalResidency === 'us_or_eu_residency' && schedule.regionalSurcharges.length > 0) {
    return schedule.regionalSurcharges[0].multiplier
  }
  return 1.0
}

function resolveEffectiveUnitRates(
  entry: ModelCatalogEntry,
  schedule: PricingSchedule,
  options: WorkloadCostOptions,
): {
  inputUsdPerMillion: number
  outputUsdPerMillion: number
  cachedReadField: PricingSchedule['cachedInputRead']
  regionalMultiplier: number
  unsupportedError: UnknownDetail | null
} {
  const regionalMultiplier = resolveRegionalMultiplier(schedule, options.regionalResidency)

  if (options.priorityOrFastMode) {
    const mode = schedule.executionModes.priorityOrFast
    if (!mode || mode.status !== 'available') {
      return {
        inputUsdPerMillion: schedule.inputUsdPerMillion * regionalMultiplier,
        outputUsdPerMillion: schedule.outputUsdPerMillion * regionalMultiplier,
        cachedReadField: schedule.cachedInputRead,
        regionalMultiplier,
        unsupportedError: {
          code: 'UNSUPPORTED_PROVIDER_CAPABILITY',
          category: 'incomplete_or_unverified_pricing',
          message: `Priority/Fast execution mode is not available for ${entry.displayName} under the active schedule.`,
        },
      }
    }

    return {
      inputUsdPerMillion: mode.inputUsdPerMillion * regionalMultiplier,
      outputUsdPerMillion: mode.outputUsdPerMillion * regionalMultiplier,
      cachedReadField: mode.cachedInputRead,
      regionalMultiplier,
      unsupportedError: null,
    }
  }

  let baseInput = schedule.inputUsdPerMillion
  if (
    entry.apiModelId === 'gemini-2.5-flash-lite' &&
    options.googleInputModality === 'audio'
  ) {
    baseInput = 0.3
  }

  return {
    inputUsdPerMillion: baseInput * regionalMultiplier,
    outputUsdPerMillion: schedule.outputUsdPerMillion * regionalMultiplier,
    cachedReadField: schedule.cachedInputRead,
    regionalMultiplier,
    unsupportedError: null,
  }
}

function resolveMinCachePrefixTokens(
  entry: ModelCatalogEntry,
  assumptions?: CacheReuseAssumptions,
): number | null {
  const implicitMin =
    entry.cachingPolicy.implicitCaching.supported !== false
      ? (entry.cachingPolicy.implicitCaching.minimumTokens ?? null)
      : null
  const explicitMin =
    entry.cachingPolicy.explicitCaching.supported !== false
      ? (entry.cachingPolicy.explicitCaching.minimumTokens ?? null)
      : null

  if (implicitMin !== null && explicitMin !== null) {
    return assumptions?.ttlTier !== undefined ||
      assumptions?.activeStorageHoursPerMonth !== undefined
      ? explicitMin
      : implicitMin
  }
  return implicitMin ?? explicitMin
}

function resolveCacheWriteTtlPrice(
  schedule: PricingSchedule,
  ttlTier: CacheTtlTier | undefined,
  regionalMultiplier: number,
  effectiveInputRate: number,
  priorityOrFastMode = false,
): {
  status: 'priced' | 'missing_ttl_tier' | 'incomplete_pricing'
  usdPerMillionTokens: number | null
  unknownDetail?: UnknownDetail
} {
  const cw = schedule.cacheWrite

  if (cw.behavior === 'billed_at_standard_input') {
    return { status: 'priced', usdPerMillionTokens: effectiveInputRate }
  }

  if (cw.behavior === 'explicit_tier_rate') {
    if (priorityOrFastMode) {
      return {
        status: 'incomplete_pricing',
        usdPerMillionTokens: null,
        unknownDetail: {
          code: 'UNDOCUMENTED_PROVIDER_PRICE',
          category: 'incomplete_or_unverified_pricing',
          message:
            'Fast/Priority mode does not separately document explicit TTL cache-write rates; cannot fall back to standard TTL write rates or invent Fast-mode multipliers.',
        },
      }
    }
    if (cw.ttlTiers.length === 0) {
      return {
        status: 'incomplete_pricing',
        usdPerMillionTokens: null,
        unknownDetail: {
          code: 'UNDOCUMENTED_PROVIDER_PRICE',
          category: 'incomplete_or_unverified_pricing',
          message: 'Explicit cache write pricing behavior has no documented TTL tiers.',
        },
      }
    }

    let matchedTier = cw.ttlTiers[0]
    if (cw.ttlTiers.length > 1) {
      if (!ttlTier) {
        return {
          status: 'missing_ttl_tier',
          usdPerMillionTokens: null,
          unknownDetail: {
            code: 'MISSING_USER_TTL_TIER',
            category: 'missing_user_assumption',
            message: `Model offers multiple cache write TTL tiers (${cw.ttlTiers.map((t) => t.ttlLabel).join(', ')}); user must explicitly specify cacheReuseAssumptions.ttlTier.`,
          },
        }
      }
      const found = cw.ttlTiers.find((t) => t.ttlLabel.toLowerCase().includes(ttlTier))
      if (!found) {
        return {
          status: 'missing_ttl_tier',
          usdPerMillionTokens: null,
          unknownDetail: {
            code: 'MISSING_USER_TTL_TIER',
            category: 'missing_user_assumption',
            message: `Requested ttlTier "${ttlTier}" is not available; valid tiers: ${cw.ttlTiers.map((t) => t.ttlLabel).join(', ')}.`,
          },
        }
      }
      matchedTier = found
    }

    if (matchedTier.price.status === 'priced') {
      return {
        status: 'priced',
        usdPerMillionTokens: matchedTier.price.usdPerMillionTokens * regionalMultiplier,
      }
    }
    if (matchedTier.price.status === 'zero_price') {
      return { status: 'priced', usdPerMillionTokens: 0 }
    }
    return {
      status: 'incomplete_pricing',
      usdPerMillionTokens: null,
      unknownDetail: {
        code:
          matchedTier.price.status === 'not_verified'
            ? 'UNVERIFIED_PROVIDER_PRICE'
            : 'UNDOCUMENTED_PROVIDER_PRICE',
        category: 'incomplete_or_unverified_pricing',
        message: matchedTier.price.reason,
      },
    }
  }

  return {
    status: 'incomplete_pricing',
    usdPerMillionTokens: null,
    unknownDetail: {
      code:
        cw.behavior === 'not_verified'
          ? 'UNVERIFIED_PROVIDER_PRICE'
          : cw.behavior === 'not_supported'
            ? 'UNSUPPORTED_PROVIDER_CAPABILITY'
            : 'UNDOCUMENTED_PROVIDER_PRICE',
      category: 'incomplete_or_unverified_pricing',
      message: cw.note,
    },
  }
}

function computeCacheHitFraction(
  assumptions: CacheReuseAssumptions,
  monthlyRequests: number,
): {
  hitFraction: number
  writeFraction: number
  warnings: string[]
} {
  const warnings: string[] = []

  if (assumptions.mode === 'hit_rate_pct') {
    const hitFraction = assumptions.cacheHitRatePct / 100
    const writeFraction = 1 - hitFraction
    if (
      assumptions.distinctCachedPrefixesCount !== undefined &&
      monthlyRequests > 0 &&
      monthlyRequests * writeFraction < Math.min(monthlyRequests, assumptions.distinctCachedPrefixesCount)
    ) {
      warnings.push(
        `Configured cacheHitRatePct implies fewer writes (${(monthlyRequests * writeFraction).toFixed(2)}) than distinctCachedPrefixesCount (${assumptions.distinctCachedPrefixesCount}); valid only if prefixes were pre-warmed prior to this month.`,
      )
    }
    return { hitFraction, writeFraction, warnings }
  }

  if (assumptions.mode === 'reuses_per_write') {
    const r = assumptions.prefixReuseCountPerWrite
    const writeFraction = 1 / r
    const hitFraction = (r - 1) / r
    if (
      assumptions.distinctCachedPrefixesCount !== undefined &&
      monthlyRequests > 0 &&
      monthlyRequests * writeFraction < Math.min(monthlyRequests, assumptions.distinctCachedPrefixesCount)
    ) {
      warnings.push(
        `prefixReuseCountPerWrite=${r} implies fewer writes than distinctCachedPrefixesCount (${assumptions.distinctCachedPrefixesCount}); valid only if prefixes were pre-warmed prior to this month.`,
      )
    }
    return { hitFraction, writeFraction, warnings }
  }

  if (monthlyRequests === 0) {
    return { hitFraction: 0, writeFraction: 0, warnings }
  }

  const totalWrites = Math.min(
    monthlyRequests,
    assumptions.distinctCachedPrefixesCount * assumptions.writesPerPrefixPerMonth,
  )
  const writeFraction = totalWrites / monthlyRequests
  const hitFraction = 1 - writeFraction
  return { hitFraction, writeFraction, warnings }
}

function computeBreakEvenAnalysis(params: {
  entry: ModelCatalogEntry
  schedule: PricingSchedule
  cachedReadField: PricingSchedule['cachedInputRead']
  eligiblePrefixTokensPerReq: number
  effectiveInputRate: number
  regionalMultiplier: number
  priorityOrFastMode?: boolean
  assumptions?: CacheReuseAssumptions
}): CacheBreakEvenResult {
  const {
    entry,
    schedule,
    cachedReadField,
    eligiblePrefixTokensPerReq,
    effectiveInputRate,
    regionalMultiplier,
    priorityOrFastMode = false,
    assumptions,
  } = params
  const minPrefix = resolveMinCachePrefixTokens(entry, assumptions)
  const meetsMin =
    eligiblePrefixTokensPerReq > 0 &&
    (minPrefix === null || eligiblePrefixTokensPerReq >= minPrefix)

  let storageStatus: CacheStorageCostStatus
  if (schedule.cacheStorage.status === 'priced') {
    storageStatus =
      assumptions?.activeStorageHoursPerMonth !== undefined &&
      assumptions?.distinctCachedPrefixesCount !== undefined
        ? 'priced'
        : 'missing_storage_inputs'
  } else {
    storageStatus = schedule.cacheStorage.status
  }

  if (cachedReadField.status !== 'priced' && cachedReadField.status !== 'zero_price') {
    return {
      computable: false,
      reasonIfNotComputable: `Cached input read rate is ${cachedReadField.status}.`,
      storageStatus,
      minPrefixTokensRequired: minPrefix,
      meetsMinPrefixThreshold: meetsMin,
      perMillionReadSavingsUsd: null,
      writeOverheadAboveStandardPerMillionUsd: null,
      breakEvenCacheHitsAfterWrite: null,
      breakEvenTotalReusesInclWrite: null,
    }
  }

  const readRate =
    cachedReadField.status === 'priced'
      ? cachedReadField.usdPerMillionTokens * regionalMultiplier
      : 0
  const perMillionReadSavings = effectiveInputRate - readRate
  if (perMillionReadSavings <= 0) {
    return {
      computable: false,
      reasonIfNotComputable: 'Cached read rate does not reduce cost below standard input.',
      storageStatus,
      minPrefixTokensRequired: minPrefix,
      meetsMinPrefixThreshold: meetsMin,
      perMillionReadSavingsUsd: cleanZero(perMillionReadSavings),
      writeOverheadAboveStandardPerMillionUsd: null,
      breakEvenCacheHitsAfterWrite: null,
      breakEvenTotalReusesInclWrite: null,
    }
  }

  const writeInfo = resolveCacheWriteTtlPrice(
    schedule,
    assumptions?.ttlTier,
    regionalMultiplier,
    effectiveInputRate,
    priorityOrFastMode,
  )
  if (writeInfo.status !== 'priced' || writeInfo.usdPerMillionTokens === null) {
    return {
      computable: false,
      reasonIfNotComputable: writeInfo.unknownDetail?.message ?? 'Cache write tier missing.',
      storageStatus,
      minPrefixTokensRequired: minPrefix,
      meetsMinPrefixThreshold: meetsMin,
      perMillionReadSavingsUsd: cleanZero(perMillionReadSavings),
      writeOverheadAboveStandardPerMillionUsd: null,
      breakEvenCacheHitsAfterWrite: null,
      breakEvenTotalReusesInclWrite: null,
    }
  }

  const writeOverhead = Math.max(0, writeInfo.usdPerMillionTokens - effectiveInputRate)
  let storageOverheadPer1M = 0
  if (schedule.cacheStorage.status === 'priced') {
    if (
      assumptions?.activeStorageHoursPerMonth === undefined ||
      assumptions?.distinctCachedPrefixesCount === undefined
    ) {
      return {
        computable: false,
        reasonIfNotComputable:
          'Hourly cache storage is priced; supply distinctCachedPrefixesCount and activeStorageHoursPerMonth to compute storage-inclusive break-even.',
        storageStatus,
        minPrefixTokensRequired: minPrefix,
        meetsMinPrefixThreshold: meetsMin,
        perMillionReadSavingsUsd: cleanZero(perMillionReadSavings),
        writeOverheadAboveStandardPerMillionUsd: cleanZero(writeOverhead),
        breakEvenCacheHitsAfterWrite: null,
        breakEvenTotalReusesInclWrite: null,
      }
    }
    const distinctPrefixes = assumptions.distinctCachedPrefixesCount
    const writesPerPrefix =
      assumptions.mode === 'distinct_prefixes_and_writes'
        ? assumptions.writesPerPrefixPerMonth
        : 1
    const totalWritesPerMonth = distinctPrefixes * writesPerPrefix
    const totalMonthlyStoragePer1M =
      distinctPrefixes *
      schedule.cacheStorage.usdPerMillionTokensPerHour *
      regionalMultiplier *
      assumptions.activeStorageHoursPerMonth
    storageOverheadPer1M = totalMonthlyStoragePer1M / totalWritesPerMonth
  }

  const totalOverhead = writeOverhead + storageOverheadPer1M
  const hitsNeeded =
    totalOverhead === 0 ? 1 : Math.ceil((totalOverhead + 1e-12) / perMillionReadSavings)

  return {
    computable: true,
    storageStatus,
    minPrefixTokensRequired: minPrefix,
    meetsMinPrefixThreshold: meetsMin,
    perMillionReadSavingsUsd: cleanZero(perMillionReadSavings),
    writeOverheadAboveStandardPerMillionUsd: cleanZero(writeOverhead),
    breakEvenCacheHitsAfterWrite: hitsNeeded,
    breakEvenTotalReusesInclWrite: 1 + hitsNeeded,
  }
}

interface CachePhaseEvaluation {
  breakdown: SeparatedCacheCostBreakdown
  lever: OptimizationLeverStep
  incompletePricingDetails: UnknownDetail[]
  missingAssumptionDetails: UnknownDetail[]
  spendAfterCacheCompleteUsd: number | null
  spendAfterCacheLowerBoundUsd: number | null
  postCacheComponentsUsd: {
    uncachedTailUsd: number
    cacheReadUsd: number | null
    cacheWriteUsd: number | null
    cacheStorageUsd: number | null
    outputUsd: number
  }
  cachingApplied: boolean
}

function evaluateCachingStage(params: {
  workload: Workload
  entry: ModelCatalogEntry
  schedule: PricingSchedule
  cachedReadField: PricingSchedule['cachedInputRead']
  effectiveInputRate: number
  effectiveOutputRate: number
  regionalMultiplier: number
  baselineTotalUsd: number
  options: WorkloadCostOptions
}): CachePhaseEvaluation {
  const {
    workload,
    entry,
    schedule,
    cachedReadField,
    effectiveInputRate,
    effectiveOutputRate,
    regionalMultiplier,
    baselineTotalUsd,
    options,
  } = params

  const m = workload.monthlyRequests
  const tIn = workload.avgInputTokens
  const totalInputTokens = m * tIn
  const outputUsd = ((m * workload.avgOutputTokens) / 1_000_000) * effectiveOutputRate

  const makeNotApplied = (
    status: OptimizationLeverStep['status'],
    reasonCode: UnknownDetail | null,
    note: string,
    certainty: SeparatedCacheCostBreakdown['savingsCertainty'] = 'not_estimated_missing_assumptions',
  ): CachePhaseEvaluation => ({
    breakdown: {
      isEstimate: true,
      savingsCertainty: certainty,
      cacheScenarioProfile: 'not_applied',
      totalInputTokens,
      eligiblePrefixTokens: 0,
      uncachedTailTokens: totalInputTokens,
      cacheWriteTokens: 0,
      cacheReadTokens: 0,
      tokenConservationVerified: true,
      cacheHitFractionUsed: null,
      uncachedTailUsd: cleanZero((totalInputTokens / 1_000_000) * effectiveInputRate),
      cacheWriteUsd: 0,
      cacheReadUsd: 0,
      cacheStorageUsd: schedule.cacheStorage.status === 'zero_price' ? 0 : null,
      cacheStorageStatus: schedule.cacheStorage.status,
      totalCachePhaseInputUsd: cleanZero((totalInputTokens / 1_000_000) * effectiveInputRate),
      lowerBoundExcludingUnknownStorageUsd: null,
      disclaimer:
        'Caching lever not applied; no cache hit rates or savings were invented from cacheablePrefixShare.',
    },
    lever: {
      leverId: 'prefix_caching',
      label: 'Prompt prefix caching',
      status,
      trafficShareAffectedPct: 0,
      isEstimate: true,
      isHypotheticalAssumption: false,
      spendBeforeUsd: cleanZero(baselineTotalUsd),
      spendAfterUsd: cleanZero(baselineTotalUsd),
      monthlySavingsUsd: 0,
      unknownDetails: reasonCode ? [reasonCode] : [],
      notes: [note],
    },
    incompletePricingDetails: [],
    missingAssumptionDetails: [],
    spendAfterCacheCompleteUsd: cleanZero(baselineTotalUsd),
    spendAfterCacheLowerBoundUsd: cleanZero(baselineTotalUsd),
    postCacheComponentsUsd: {
      uncachedTailUsd: cleanZero((totalInputTokens / 1_000_000) * effectiveInputRate),
      cacheReadUsd: 0,
      cacheWriteUsd: 0,
      cacheStorageUsd: 0,
      outputUsd: cleanZero(outputUsd),
    },
    cachingApplied: false,
  })

  if (m === 0 || tIn === 0 || workload.cacheablePrefixShare === 0) {
    return makeNotApplied(
      'skipped_not_eligible',
      null,
      'Workload has 0 cacheable prefix tokens (cacheablePrefixShare = 0 or zero volume).',
    )
  }

  const assumptions = options.cacheReuseAssumptions
  if (!assumptions) {
    return makeNotApplied(
      'skipped_missing_user_assumptions',
      {
        code: 'MISSING_USER_CACHE_REUSE_ASSUMPTIONS',
        category: 'missing_user_assumption',
        message: `Workload defines ${workload.cacheablePrefixShare}% cacheablePrefixShare, which does not prove actual cache hits. Optional cacheReuseAssumptions were not supplied, so caching was skipped without inventing hit rates.`,
      },
      'Skipped optional caching lever because user cacheReuseAssumptions were not provided.',
    )
  }

  // User supplied explicit cache reuse assumptions — check provider capability & pricing
  if (
    cachedReadField.status === 'not_supported' ||
    (entry.cachingPolicy.implicitCaching.supported === false &&
      entry.cachingPolicy.explicitCaching.supported === false)
  ) {
    return makeNotApplied(
      'skipped_not_eligible',
      {
        code: 'UNSUPPORTED_PROVIDER_CAPABILITY',
        category: 'incomplete_or_unverified_pricing',
        message: `Prompt caching is not supported on ${entry.displayName}.`,
      },
      `Skipped caching: not supported on ${entry.displayName}.`,
    )
  }

  const minPrefix = resolveMinCachePrefixTokens(entry, assumptions) ?? 0
  const rawPrefixTokensPerReq = tIn * (workload.cacheablePrefixShare / 100)
  if (rawPrefixTokensPerReq < minPrefix) {
    return makeNotApplied(
      'skipped_not_eligible',
      null,
      `Shareable prefix per request (${rawPrefixTokensPerReq.toFixed(0)} tokens) is below ${entry.displayName} minimum (${minPrefix} tokens); effective cached prefix = 0.`,
    )
  }

  // Check read pricing completeness when user actually requested caching
  if (cachedReadField.status !== 'priced' && cachedReadField.status !== 'zero_price') {
    const detail: UnknownDetail = {
      code:
        cachedReadField.status === 'not_verified'
          ? 'UNVERIFIED_PROVIDER_PRICE'
          : 'UNDOCUMENTED_PROVIDER_PRICE',
      category: 'incomplete_or_unverified_pricing',
      message: cachedReadField.reason,
    }
    return {
      breakdown: {
        isEstimate: true,
        savingsCertainty: 'not_estimated_missing_assumptions',
        cacheScenarioProfile: 'not_applied',
        totalInputTokens,
        eligiblePrefixTokens: m * rawPrefixTokensPerReq,
        uncachedTailTokens: totalInputTokens,
        cacheWriteTokens: 0,
        cacheReadTokens: 0,
        tokenConservationVerified: true,
        cacheHitFractionUsed: null,
        uncachedTailUsd: cleanZero((totalInputTokens / 1_000_000) * effectiveInputRate),
        cacheWriteUsd: null,
        cacheReadUsd: null,
        cacheStorageUsd: null,
        cacheStorageStatus: schedule.cacheStorage.status,
        totalCachePhaseInputUsd: null,
        lowerBoundExcludingUnknownStorageUsd: null,
        disclaimer: 'Caching calculation blocked due to unverified or undocumented cached read price.',
      },
      lever: {
        leverId: 'prefix_caching',
        label: 'Prompt prefix caching',
        status: 'blocked_incomplete_pricing',
        trafficShareAffectedPct: workload.cacheablePrefixShare,
        isEstimate: true,
        isHypotheticalAssumption: false,
        spendBeforeUsd: cleanZero(baselineTotalUsd),
        spendAfterUsd: null,
        monthlySavingsUsd: null,
        unknownDetails: [detail],
        notes: [detail.message],
      },
      incompletePricingDetails: [detail],
      missingAssumptionDetails: [],
      spendAfterCacheCompleteUsd: null,
      spendAfterCacheLowerBoundUsd: null,
      postCacheComponentsUsd: {
        uncachedTailUsd: cleanZero((totalInputTokens / 1_000_000) * effectiveInputRate),
        cacheReadUsd: null,
        cacheWriteUsd: null,
        cacheStorageUsd: null,
        outputUsd: cleanZero(outputUsd),
      },
      cachingApplied: false,
    }
  }

  // Compute exact hit fraction and token conservation
  const { hitFraction, writeFraction, warnings } = computeCacheHitFraction(assumptions, m)
  const uncachedTailTokens = m * (tIn - rawPrefixTokensPerReq)
  const cacheWriteTokens = m * rawPrefixTokensPerReq * writeFraction
  const cacheReadTokens = m * rawPrefixTokensPerReq * hitFraction
  const eligiblePrefixTokens = m * rawPrefixTokensPerReq
  const conservationOk =
    Math.abs(uncachedTailTokens + cacheWriteTokens + cacheReadTokens - totalInputTokens) < 1e-6

  let writePriceUsdPerMillion = 0
  if (writeFraction > 0) {
    const writePriceResult = resolveCacheWriteTtlPrice(
      schedule,
      assumptions.ttlTier,
      regionalMultiplier,
      effectiveInputRate,
      options.priorityOrFastMode ?? false,
    )
    if (writePriceResult.status === 'missing_ttl_tier') {
      const detail = writePriceResult.unknownDetail!
      return {
        ...makeNotApplied('skipped_missing_user_assumptions', detail, detail.message),
        missingAssumptionDetails: [detail],
        spendAfterCacheCompleteUsd: null,
        spendAfterCacheLowerBoundUsd: null,
      }
    }
    if (
      writePriceResult.status === 'incomplete_pricing' ||
      writePriceResult.usdPerMillionTokens === null
    ) {
      const detail = writePriceResult.unknownDetail!
      return {
        breakdown: {
          isEstimate: true,
          savingsCertainty: 'not_estimated_missing_assumptions',
          cacheScenarioProfile: 'not_applied',
          totalInputTokens,
          eligiblePrefixTokens,
          uncachedTailTokens: totalInputTokens,
          cacheWriteTokens: 0,
          cacheReadTokens: 0,
          tokenConservationVerified: true,
          cacheHitFractionUsed: null,
          uncachedTailUsd: cleanZero((totalInputTokens / 1_000_000) * effectiveInputRate),
          cacheWriteUsd: null,
          cacheReadUsd: null,
          cacheStorageUsd: null,
          cacheStorageStatus: schedule.cacheStorage.status,
          totalCachePhaseInputUsd: null,
          lowerBoundExcludingUnknownStorageUsd: null,
          disclaimer: 'Caching calculation blocked due to unverified or undocumented cache write price.',
        },
        lever: {
          leverId: 'prefix_caching',
          label: 'Prompt prefix caching',
          status: 'blocked_incomplete_pricing',
          trafficShareAffectedPct: workload.cacheablePrefixShare,
          isEstimate: true,
          isHypotheticalAssumption: false,
          spendBeforeUsd: cleanZero(baselineTotalUsd),
          spendAfterUsd: null,
          monthlySavingsUsd: null,
          unknownDetails: [detail],
          notes: [detail.message],
        },
        incompletePricingDetails: [detail],
        missingAssumptionDetails: [],
        spendAfterCacheCompleteUsd: null,
        spendAfterCacheLowerBoundUsd: null,
        postCacheComponentsUsd: {
          uncachedTailUsd: cleanZero((totalInputTokens / 1_000_000) * effectiveInputRate),
          cacheReadUsd: null,
          cacheWriteUsd: null,
          cacheStorageUsd: null,
          outputUsd: cleanZero(outputUsd),
        },
        cachingApplied: false,
      }
    }
    writePriceUsdPerMillion = writePriceResult.usdPerMillionTokens
  }

  const effectiveReadRate =
    cachedReadField.status === 'priced'
      ? cachedReadField.usdPerMillionTokens * regionalMultiplier
      : 0

  const uncachedTailUsd = cleanZero((uncachedTailTokens / 1_000_000) * effectiveInputRate)
  const cacheWriteUsd = cleanZero((cacheWriteTokens / 1_000_000) * writePriceUsdPerMillion)
  const cacheReadUsd = cleanZero((cacheReadTokens / 1_000_000) * effectiveReadRate)
  const baselineInputUsd = cleanZero((totalInputTokens / 1_000_000) * effectiveInputRate)

  const scenarioProfile: SeparatedCacheCostBreakdown['cacheScenarioProfile'] =
    hitFraction === 1 ? 'pre_warmed_steady_state_zero_writes' : 'write_and_reuse_lifecycle'

  const scenarioDisclaimer =
    scenarioProfile === 'pre_warmed_steady_state_zero_writes'
      ? 'Pre-warmed steady-state assumption (100% cache hit rate, zero cache writes during this billing period). Not a normal cold-start scenario and not guaranteed savings.'
      : 'Estimated cache savings based strictly on user-configured reuse/TTL assumptions; actual savings depend on traffic locality and TTL retention.'

  // Evaluate cache storage
  let cacheStorageUsd: number | null = null
  let cacheStorageStatus: CacheStorageCostStatus = schedule.cacheStorage.status
  const incompletePricingDetails: UnknownDetail[] = []
  const missingAssumptionDetails: UnknownDetail[] = []

  if (schedule.cacheStorage.status === 'zero_price') {
    cacheStorageUsd = 0
  } else if (schedule.cacheStorage.status === 'priced') {
    if (
      assumptions.distinctCachedPrefixesCount === undefined ||
      assumptions.activeStorageHoursPerMonth === undefined
    ) {
      cacheStorageStatus = 'missing_storage_inputs'
      const detail: UnknownDetail = {
        code: 'MISSING_USER_CACHE_STORAGE_HOURS',
        category: 'missing_user_assumption',
        message: `${entry.displayName} charges $${schedule.cacheStorage.usdPerMillionTokensPerHour}/1M/hr for cache storage; supply distinctCachedPrefixesCount and activeStorageHoursPerMonth.`,
      }
      missingAssumptionDetails.push(detail)
      return {
        breakdown: {
          isEstimate: true,
          savingsCertainty: 'not_estimated_missing_assumptions',
          cacheScenarioProfile: scenarioProfile,
          totalInputTokens,
          eligiblePrefixTokens,
          uncachedTailTokens,
          cacheWriteTokens,
          cacheReadTokens,
          tokenConservationVerified: conservationOk,
          cacheHitFractionUsed: hitFraction,
          uncachedTailUsd,
          cacheWriteUsd,
          cacheReadUsd,
          cacheStorageUsd: null,
          cacheStorageStatus,
          totalCachePhaseInputUsd: null,
          lowerBoundExcludingUnknownStorageUsd: cleanZero(uncachedTailUsd + cacheWriteUsd + cacheReadUsd),
          disclaimer: scenarioDisclaimer,
        },
        lever: {
          leverId: 'prefix_caching',
          label: 'Prompt prefix caching',
          status: 'skipped_missing_user_assumptions',
          trafficShareAffectedPct: workload.cacheablePrefixShare,
          isEstimate: true,
          isHypotheticalAssumption: false,
          spendBeforeUsd: cleanZero(baselineTotalUsd),
          spendAfterUsd: null,
          monthlySavingsUsd: null,
          unknownDetails: [detail],
          notes: [detail.message, ...warnings],
        },
        incompletePricingDetails: [],
        missingAssumptionDetails,
        spendAfterCacheCompleteUsd: null,
        spendAfterCacheLowerBoundUsd: cleanZero(uncachedTailUsd + cacheWriteUsd + cacheReadUsd + outputUsd),
        postCacheComponentsUsd: {
          uncachedTailUsd,
          cacheReadUsd,
          cacheWriteUsd,
          cacheStorageUsd: null,
          outputUsd: cleanZero(outputUsd),
        },
        cachingApplied: false,
      }
    }

    const residentTokens = assumptions.distinctCachedPrefixesCount * rawPrefixTokensPerReq
    cacheStorageUsd = cleanZero(
      (residentTokens / 1_000_000) *
        schedule.cacheStorage.usdPerMillionTokensPerHour *
        regionalMultiplier *
        assumptions.activeStorageHoursPerMonth,
    )
  } else {
    cacheStorageUsd = null
    incompletePricingDetails.push({
      code:
        schedule.cacheStorage.status === 'not_verified'
          ? 'UNVERIFIED_PROVIDER_PRICE'
          : 'UNDOCUMENTED_PROVIDER_PRICE',
      category: 'incomplete_or_unverified_pricing',
      message: `${entry.displayName} passive cache storage pricing is ${schedule.cacheStorage.status}; cannot report complete verified cache savings without assuming $0 storage.`,
    })
  }

  const lowerBoundInputUsd = cleanZero(uncachedTailUsd + cacheWriteUsd + cacheReadUsd)

  // Handle undocumented/unverified storage case cleanly without inventing $0
  if (cacheStorageUsd === null) {
    if (lowerBoundInputUsd >= baselineInputUsd) {
      return {
        ...makeNotApplied(
          'skipped_not_eligible',
          null,
          'Caching read/write phase is already >= baseline input cost even before unknown storage fees; skipped.',
        ),
        incompletePricingDetails,
      }
    }

    const lowerBoundTotal = cleanZero(lowerBoundInputUsd + outputUsd)
    return {
      breakdown: {
        isEstimate: true,
        savingsCertainty: 'user_parameterized_estimate',
        cacheScenarioProfile: scenarioProfile,
        totalInputTokens,
        eligiblePrefixTokens,
        uncachedTailTokens,
        cacheWriteTokens,
        cacheReadTokens,
        tokenConservationVerified: conservationOk,
        cacheHitFractionUsed: hitFraction,
        uncachedTailUsd,
        cacheWriteUsd,
        cacheReadUsd,
        cacheStorageUsd: null,
        cacheStorageStatus,
        totalCachePhaseInputUsd: null,
        lowerBoundExcludingUnknownStorageUsd: lowerBoundInputUsd,
        disclaimer: `${scenarioDisclaimer} Passive cache storage fee is ${cacheStorageStatus} and excluded from lower-bound figure.`,
      },
      lever: {
        leverId: 'prefix_caching',
        label: 'Prompt prefix caching (partial — excludes undocumented storage)',
        status: 'applied_partial_excludes_unknown_pricing',
        trafficShareAffectedPct: workload.cacheablePrefixShare,
        isEstimate: true,
        isHypotheticalAssumption: false,
        spendBeforeUsd: cleanZero(baselineTotalUsd),
        spendAfterUsd: null,
        monthlySavingsUsd: null,
        unknownDetails: incompletePricingDetails,
        notes: [
          `Lower-bound estimate excl. ${cacheStorageStatus} storage: $${lowerBoundTotal.toFixed(4)}/mo.`,
          ...warnings,
        ],
      },
      incompletePricingDetails,
      missingAssumptionDetails: [],
      spendAfterCacheCompleteUsd: null,
      spendAfterCacheLowerBoundUsd: lowerBoundTotal,
      postCacheComponentsUsd: {
        uncachedTailUsd,
        cacheReadUsd,
        cacheWriteUsd,
        cacheStorageUsd: null,
        outputUsd: cleanZero(outputUsd),
      },
      cachingApplied: true,
    }
  }

  // Complete cache storage priced or zero_price
  const completeCacheInputUsd = cleanZero(lowerBoundInputUsd + cacheStorageUsd)
  if (completeCacheInputUsd >= baselineInputUsd) {
    return makeNotApplied(
      'skipped_not_eligible',
      null,
      `Configured cache reuse (write $${cacheWriteUsd.toFixed(4)} + read $${cacheReadUsd.toFixed(4)} + storage $${cacheStorageUsd.toFixed(4)}) is net-negative vs. uncached prefix ($${cleanZero((eligiblePrefixTokens / 1_000_000) * effectiveInputRate).toFixed(4)}); skipped.`,
      'user_parameterized_estimate',
    )
  }

  const totalAfterCache = cleanZero(completeCacheInputUsd + outputUsd)
  const cacheSavings = cleanZero(baselineTotalUsd - totalAfterCache)

  return {
    breakdown: {
      isEstimate: true,
      savingsCertainty: 'user_parameterized_estimate',
      cacheScenarioProfile: scenarioProfile,
      totalInputTokens,
      eligiblePrefixTokens,
      uncachedTailTokens,
      cacheWriteTokens,
      cacheReadTokens,
      tokenConservationVerified: conservationOk,
      cacheHitFractionUsed: hitFraction,
      uncachedTailUsd,
      cacheWriteUsd,
      cacheReadUsd,
      cacheStorageUsd,
      cacheStorageStatus,
      totalCachePhaseInputUsd: completeCacheInputUsd,
      lowerBoundExcludingUnknownStorageUsd: lowerBoundInputUsd,
      disclaimer: scenarioDisclaimer,
    },
    lever: {
      leverId: 'prefix_caching',
      label: 'Prompt prefix caching (estimate)',
      status: 'applied_user_parameterized_estimate',
      trafficShareAffectedPct: workload.cacheablePrefixShare,
      isEstimate: true,
      isHypotheticalAssumption: false,
      spendBeforeUsd: cleanZero(baselineTotalUsd),
      spendAfterUsd: totalAfterCache,
      monthlySavingsUsd: cacheSavings,
      unknownDetails: [],
      notes: [scenarioDisclaimer, ...warnings],
    },
    incompletePricingDetails: [],
    missingAssumptionDetails: [],
    spendAfterCacheCompleteUsd: totalAfterCache,
    spendAfterCacheLowerBoundUsd: totalAfterCache,
    postCacheComponentsUsd: {
      uncachedTailUsd,
      cacheReadUsd,
      cacheWriteUsd,
      cacheStorageUsd,
      outputUsd: cleanZero(outputUsd),
    },
    cachingApplied: true,
  }
}

function buildUnsupportedExecutionPreferenceLever(params: {
  pref: Exclude<WorkloadCostOptions['executionPreference'], undefined | 'standard'>
  entry: ModelCatalogEntry
  schedule: PricingSchedule
  spendBeforeUsd: number | null
}): {
  lever: OptimizationLeverStep
  incompletePricingDetail: UnknownDetail | null
} {
  const { pref, entry, schedule, spendBeforeUsd } = params

  if (pref === 'batch_api') {
    const batch = schedule.executionModes.batchApi
    const isUndocumented = batch.status === 'not_documented'
    const isNotSupported = batch.status === 'not_supported'
    const detail: UnknownDetail = {
      code: isUndocumented ? 'UNDOCUMENTED_PROVIDER_PRICE' : 'UNSUPPORTED_PROVIDER_CAPABILITY',
      category: 'incomplete_or_unverified_pricing',
      message: batch.status === 'available' ? '' : batch.reason,
    }
    return {
      lever: {
        leverId: 'batch_api',
        label: 'Batch API',
        status: isNotSupported ? 'skipped_not_eligible' : 'blocked_incomplete_pricing',
        trafficShareAffectedPct: 0,
        isEstimate: false,
        isHypotheticalAssumption: false,
        spendBeforeUsd,
        spendAfterUsd: spendBeforeUsd,
        monthlySavingsUsd: spendBeforeUsd !== null ? 0 : null,
        unknownDetails: [detail],
        notes: [detail.message],
      },
      incompletePricingDetail: isUndocumented ? detail : null,
    }
  }

  if (pref === 'fireworks_spot') {
    const spot = schedule.executionModes.spot
    const isUndocumented = spot?.status === 'not_documented'
    const isNotSupported = !spot || spot.status === 'not_supported'
    const detail: UnknownDetail = {
      code: isUndocumented ? 'UNDOCUMENTED_PROVIDER_PRICE' : 'UNSUPPORTED_PROVIDER_CAPABILITY',
      category: 'incomplete_or_unverified_pricing',
      message: spot && spot.status !== 'available' ? spot.reason : `Preemptible Spot execution is not available for ${entry.displayName}.`,
    }
    return {
      lever: {
        leverId: 'fireworks_spot',
        label: 'Fireworks Spot mode',
        status: isNotSupported ? 'skipped_not_eligible' : 'blocked_incomplete_pricing',
        trafficShareAffectedPct: 0,
        isEstimate: false,
        isHypotheticalAssumption: false,
        spendBeforeUsd,
        spendAfterUsd: spendBeforeUsd,
        monthlySavingsUsd: spendBeforeUsd !== null ? 0 : null,
        unknownDetails: [detail],
        notes: [detail.message],
      },
      incompletePricingDetail: isUndocumented ? detail : null,
    }
  }

  if (pref === 'fireworks_flex') {
    const flex = schedule.executionModes.flex
    const isUndocumented = flex?.status === 'not_documented'
    const isNotSupported = !flex || flex.status === 'not_supported'
    const detail: UnknownDetail = {
      code: isUndocumented ? 'UNDOCUMENTED_PROVIDER_PRICE' : 'UNSUPPORTED_PROVIDER_CAPABILITY',
      category: 'incomplete_or_unverified_pricing',
      message: flex && flex.status !== 'available' ? flex.reason : `Fireworks Flex execution is not available for ${entry.displayName}.`,
    }
    return {
      lever: {
        leverId: 'fireworks_flex',
        label: 'Fireworks Flex mode',
        status: isNotSupported ? 'skipped_not_eligible' : 'blocked_incomplete_pricing',
        trafficShareAffectedPct: 0,
        isEstimate: false,
        isHypotheticalAssumption: false,
        spendBeforeUsd,
        spendAfterUsd: spendBeforeUsd,
        monthlySavingsUsd: spendBeforeUsd !== null ? 0 : null,
        unknownDetails: [detail],
        notes: [detail.message],
      },
      incompletePricingDetail: isUndocumented ? detail : null,
    }
  }

  const bg = schedule.executionModes.background
  const isUndocumented = bg?.status === 'not_documented'
  const isNotSupported = !bg || bg.status === 'not_supported'
  const detail: UnknownDetail = {
    code: isUndocumented ? 'UNDOCUMENTED_PROVIDER_PRICE' : 'UNSUPPORTED_PROVIDER_CAPABILITY',
    category: 'incomplete_or_unverified_pricing',
    message: bg && bg.status !== 'available' ? bg.reason : `Background mode (${pref}) is not available on ${entry.displayName}.`,
  }
  return {
    lever: {
      leverId: 'openai_background',
      label: `OpenAI Background (${pref})`,
      status: isNotSupported ? 'skipped_not_eligible' : 'blocked_incomplete_pricing',
      trafficShareAffectedPct: 0,
      isEstimate: false,
      isHypotheticalAssumption: false,
      spendBeforeUsd,
      spendAfterUsd: spendBeforeUsd,
      monthlySavingsUsd: spendBeforeUsd !== null ? 0 : null,
      unknownDetails: [detail],
      notes: [detail.message],
    },
    incompletePricingDetail: isUndocumented ? detail : null,
  }
}

function evaluateExecutionModeStage(params: {
  workload: Workload
  entry: ModelCatalogEntry
  schedule: PricingSchedule
  offPeakSchedule: PricingSchedule | null
  regionalMultiplier: number
  cacheResult: CachePhaseEvaluation
  options: WorkloadCostOptions
}): {
  levers: OptimizationLeverStep[]
  spendAfterExecCompleteUsd: number | null
  spendAfterExecLowerBoundUsd: number | null
  missingAssumptionDetails: UnknownDetail[]
  incompletePricingDetails: UnknownDetail[]
  deepSeekRange: DeepSeekUtcCostRange | null
} {
  const { workload, entry, schedule, offPeakSchedule, regionalMultiplier, cacheResult, options } =
    params
  const pref = options.executionPreference ?? 'standard'
  const beforeComplete = cacheResult.spendAfterCacheCompleteUsd
  const beforeLower = cacheResult.spendAfterCacheLowerBoundUsd
  const workingBase = beforeComplete ?? beforeLower

  const missingAssumptionDetails: UnknownDetail[] = []
  const incompletePricingDetails: UnknownDetail[] = []

  // DeepSeek time-of-day UTC schedule evaluation runs independently of standard execution modes
  if (entry.provider === 'deepseek' && offPeakSchedule) {
    const offPeakCacheResult = evaluateCachingStage({
      workload,
      entry,
      schedule: offPeakSchedule,
      cachedReadField: offPeakSchedule.cachedInputRead,
      effectiveInputRate: offPeakSchedule.inputUsdPerMillion,
      effectiveOutputRate: offPeakSchedule.outputUsdPerMillion,
      regionalMultiplier: 1.0,
      baselineTotalUsd:
        ((workload.monthlyRequests * workload.avgInputTokens) / 1_000_000) *
          offPeakSchedule.inputUsdPerMillion +
        ((workload.monthlyRequests * workload.avgOutputTokens) / 1_000_000) *
          offPeakSchedule.outputUsdPerMillion,
      options,
    })

    const peakVal = workingBase
    const offPeakVal =
      offPeakCacheResult.spendAfterCacheCompleteUsd ??
      offPeakCacheResult.spendAfterCacheLowerBoundUsd

    if (options.offPeakUtcSharePct === undefined) {
      const detail: UnknownDetail = {
        code: 'MISSING_USER_UTC_DISTRIBUTION',
        category: 'missing_user_assumption',
        message:
          'DeepSeek rates vary by UTC Peak vs. Off-Peak (50% off). User did not supply offPeakUtcSharePct; using conservative Peak baseline with disclosed [Off-Peak, Peak] range.',
      }
      missingAssumptionDetails.push(detail)

      const dsLever: OptimizationLeverStep = {
        leverId: 'deepseek_off_peak',
        label: 'DeepSeek Off-Peak UTC scheduling',
        status: 'skipped_missing_user_assumptions',
        trafficShareAffectedPct: 0,
        isEstimate: false,
        isHypotheticalAssumption: false,
        spendBeforeUsd: workingBase,
        spendAfterUsd: workingBase,
        monthlySavingsUsd: workingBase !== null ? 0 : null,
        unknownDetails: [detail],
        notes: [
          peakVal !== null && offPeakVal !== null
            ? `Verified range: $${offPeakVal.toFixed(4)} (100% Off-Peak) to $${peakVal.toFixed(4)} (100% Peak).`
            : 'DeepSeek Off-Peak UTC range unavailable because baseline/cache phase has incomplete pricing.',
        ],
      }

      const levers: OptimizationLeverStep[] = [dsLever]
      if (pref !== 'standard') {
        const unsupported = buildUnsupportedExecutionPreferenceLever({
          pref,
          entry,
          schedule,
          spendBeforeUsd: beforeComplete,
        })
        levers.push(unsupported.lever)
        if (unsupported.incompletePricingDetail) {
          incompletePricingDetails.push(unsupported.incompletePricingDetail)
        }
      }

      return {
        levers,
        spendAfterExecCompleteUsd: beforeComplete,
        spendAfterExecLowerBoundUsd: beforeLower,
        missingAssumptionDetails,
        incompletePricingDetails,
        deepSeekRange:
          peakVal !== null && offPeakVal !== null
            ? {
                allOffPeakMonthlyUsd: cleanZero(offPeakVal),
                allPeakMonthlyUsd: cleanZero(peakVal),
                offPeakUtcSharePctUsed: null,
                conservativePointEstimateUsd: cleanZero(peakVal),
              }
            : null,
      }
    }

    const u = options.offPeakUtcSharePct / 100
    const blended =
      peakVal !== null && offPeakVal !== null
        ? cleanZero((1 - u) * peakVal + u * offPeakVal)
        : null
    const savings =
      peakVal !== null && blended !== null ? cleanZero(peakVal - blended) : null

    const dsStatus: OptimizationLeverStep['status'] =
      u > 0
        ? beforeComplete !== null
          ? 'applied_verified'
          : 'applied_partial_excludes_unknown_pricing'
        : 'skipped_not_eligible'

    const dsLever: OptimizationLeverStep = {
      leverId: 'deepseek_off_peak',
      label: `DeepSeek Off-Peak UTC (${options.offPeakUtcSharePct}% off-peak traffic)`,
      status: dsStatus,
      trafficShareAffectedPct: options.offPeakUtcSharePct,
      isEstimate: false,
      isHypotheticalAssumption: false,
      spendBeforeUsd: beforeComplete !== null && peakVal !== null ? cleanZero(peakVal) : null,
      spendAfterUsd: beforeComplete !== null ? blended : null,
      monthlySavingsUsd: beforeComplete !== null ? savings : null,
      unknownDetails: [],
      notes: [
        peakVal !== null && offPeakVal !== null
          ? `Blended ${(100 - options.offPeakUtcSharePct).toFixed(1)}% Peak ($${peakVal.toFixed(4)}) + ${options.offPeakUtcSharePct.toFixed(1)}% Off-Peak ($${offPeakVal.toFixed(4)}).`
          : 'DeepSeek Off-Peak UTC blend unavailable because baseline/cache phase has incomplete pricing.',
      ],
    }

    const levers: OptimizationLeverStep[] = [dsLever]
    if (pref !== 'standard') {
      const unsupported = buildUnsupportedExecutionPreferenceLever({
        pref,
        entry,
        schedule,
        spendBeforeUsd: beforeComplete !== null ? blended : null,
      })
      levers.push(unsupported.lever)
      if (unsupported.incompletePricingDetail) {
        incompletePricingDetails.push(unsupported.incompletePricingDetail)
      }
    }

    return {
      levers,
      spendAfterExecCompleteUsd: beforeComplete !== null ? blended : null,
      spendAfterExecLowerBoundUsd: beforeLower !== null ? blended : null,
      missingAssumptionDetails: [],
      incompletePricingDetails,
      deepSeekRange:
        peakVal !== null && offPeakVal !== null && blended !== null
          ? {
              allOffPeakMonthlyUsd: cleanZero(offPeakVal),
              allPeakMonthlyUsd: cleanZero(peakVal),
              offPeakUtcSharePctUsed: options.offPeakUtcSharePct,
              conservativePointEstimateUsd: cleanZero(blended),
            }
          : null,
    }
  }

  // Standard default (even if batchEligibleShare > 0)
  if (pref === 'standard') {
    const note =
      workload.batchEligibleShare > 0
        ? `${workload.batchEligibleShare}% of traffic is marked batchEligibleShare, but Batch API requires explicit executionPreference: 'batch_api' opt-in. Standard synchronous execution applied.`
        : 'Standard execution mode active.'
    return {
      levers: [
        {
          leverId: 'batch_api',
          label: 'Batch API / asynchronous execution',
          status: 'skipped_not_opted_in',
          trafficShareAffectedPct: 0,
          isEstimate: false,
          isHypotheticalAssumption: false,
          spendBeforeUsd: beforeComplete,
          spendAfterUsd: beforeComplete,
          monthlySavingsUsd: beforeComplete !== null ? 0 : null,
          unknownDetails: [],
          notes: [note],
        },
      ],
      spendAfterExecCompleteUsd: beforeComplete,
      spendAfterExecLowerBoundUsd: beforeLower,
      missingAssumptionDetails: [],
      incompletePricingDetails: [],
      deepSeekRange: null,
    }
  }

  // Explicit Batch API opt-in
  if (pref === 'batch_api') {
    const batch = schedule.executionModes.batchApi
    if (batch.status !== 'available') {
      const unsupported = buildUnsupportedExecutionPreferenceLever({
        pref: 'batch_api',
        entry,
        schedule,
        spendBeforeUsd: beforeComplete,
      })
      if (unsupported.incompletePricingDetail) {
        incompletePricingDetails.push(unsupported.incompletePricingDetail)
      }
      return {
        levers: [unsupported.lever],
        spendAfterExecCompleteUsd: beforeComplete,
        spendAfterExecLowerBoundUsd: beforeLower,
        missingAssumptionDetails: [],
        incompletePricingDetails,
        deepSeekRange: null,
      }
    }

    const f = workload.batchEligibleShare / 100
    if (f === 0) {
      return {
        levers: [
          {
            leverId: 'batch_api',
            label: 'Batch API',
            status: 'skipped_not_eligible',
            trafficShareAffectedPct: 0,
            isEstimate: false,
            isHypotheticalAssumption: false,
            spendBeforeUsd: beforeComplete,
            spendAfterUsd: beforeComplete,
            monthlySavingsUsd: beforeComplete !== null ? 0 : null,
            unknownDetails: [],
            notes: ['executionPreference is batch_api, but workload batchEligibleShare is 0%.'],
          },
        ],
        spendAfterExecCompleteUsd: beforeComplete,
        spendAfterExecLowerBoundUsd: beforeLower,
        missingAssumptionDetails: [],
        incompletePricingDetails: [],
        deepSeekRange: null,
      }
    }

    const c = cacheResult.postCacheComponentsUsd
    const outDiscount = f * c.outputUsd * (1 - batch.outputMultiplier)
    const tailDiscount = f * c.uncachedTailUsd * (1 - batch.inputMultiplier)
    let cacheDiscount = 0
    const notes: string[] = [
      `Applied ${(batch.discountFraction * 100).toFixed(0)}% Batch API discount to ${workload.batchEligibleShare}% batch-eligible traffic share only.`,
    ]

    if (batch.stacksWithCaching === true && batch.discountAppliesToCacheReads === true) {
      const readUsd = c.cacheReadUsd ?? 0
      const writeUsd = c.cacheWriteUsd ?? 0
      cacheDiscount = f * (readUsd + writeUsd) * (1 - batch.inputMultiplier)
      notes.push('Provider explicitly supports stacking Batch discount with prompt cache reads and writes.')
    } else if (cacheResult.cachingApplied) {
      notes.push(
        'Batch stacking with prompt cache reads/writes is not documented; applied 0% Batch discount to cached reads/writes to prevent double-counting.',
      )
    }

    const batchSavings = cleanZero(outDiscount + tailDiscount + cacheDiscount)
    const afterComplete = beforeComplete !== null ? cleanZero(beforeComplete - batchSavings) : null
    const afterLower = beforeLower !== null ? cleanZero(beforeLower - batchSavings) : null

    return {
      levers: [
        {
          leverId: 'batch_api',
          label: `Batch API (${workload.batchEligibleShare}% eligible share)`,
          status: beforeComplete !== null ? 'applied_verified' : 'applied_partial_excludes_unknown_pricing',
          trafficShareAffectedPct: workload.batchEligibleShare,
          isEstimate: false,
          isHypotheticalAssumption: false,
          spendBeforeUsd: beforeComplete !== null ? cleanZero(beforeComplete) : null,
          spendAfterUsd: afterComplete,
          monthlySavingsUsd: beforeComplete !== null ? batchSavings : null,
          unknownDetails: [],
          notes,
        },
      ],
      spendAfterExecCompleteUsd: afterComplete,
      spendAfterExecLowerBoundUsd: afterLower,
      missingAssumptionDetails: [],
      incompletePricingDetails: [],
      deepSeekRange: null,
    }
  }

  // Fireworks Spot
  if (pref === 'fireworks_spot') {
    const spot = schedule.executionModes.spot
    if (!spot || spot.status !== 'available') {
      const unsupported = buildUnsupportedExecutionPreferenceLever({
        pref: 'fireworks_spot',
        entry,
        schedule,
        spendBeforeUsd: beforeComplete,
      })
      if (unsupported.incompletePricingDetail) {
        incompletePricingDetails.push(unsupported.incompletePricingDetail)
      }
      return {
        levers: [unsupported.lever],
        spendAfterExecCompleteUsd: beforeComplete,
        spendAfterExecLowerBoundUsd: beforeLower,
        missingAssumptionDetails: [],
        incompletePricingDetails,
        deepSeekRange: null,
      }
    }

    if (!options.spotPreemptionAccepted || options.spotEligibleSharePct === undefined) {
      const detail: UnknownDetail = {
        code: 'MISSING_USER_EXECUTION_SHARE_OR_OPT_IN',
        category: 'missing_user_assumption',
        message:
          'Fireworks Spot requires explicit spotPreemptionAccepted: true and spotEligibleSharePct (0-100); never inferred from batchEligibleShare.',
      }
      missingAssumptionDetails.push(detail)
      return {
        levers: [
          {
            leverId: 'fireworks_spot',
            label: 'Fireworks Spot mode',
            status: 'skipped_missing_user_assumptions',
            trafficShareAffectedPct: 0,
            isEstimate: false,
            isHypotheticalAssumption: false,
            spendBeforeUsd: beforeComplete,
            spendAfterUsd: null,
            monthlySavingsUsd: null,
            unknownDetails: [detail],
            notes: [detail.message],
          },
        ],
        spendAfterExecCompleteUsd: null,
        spendAfterExecLowerBoundUsd: beforeLower,
        missingAssumptionDetails,
        incompletePricingDetails: [],
        deepSeekRange: null,
      }
    }

    const f = options.spotEligibleSharePct / 100
    if (f === 0) {
      return {
        levers: [
          {
            leverId: 'fireworks_spot',
            label: 'Fireworks Preemptible Spot (0% traffic)',
            status: 'skipped_not_eligible',
            trafficShareAffectedPct: 0,
            isEstimate: false,
            isHypotheticalAssumption: false,
            spendBeforeUsd: beforeComplete,
            spendAfterUsd: beforeComplete,
            monthlySavingsUsd: beforeComplete !== null ? 0 : null,
            unknownDetails: [],
            notes: ['spotEligibleSharePct is 0%; Spot pricing not applied.'],
          },
        ],
        spendAfterExecCompleteUsd: beforeComplete,
        spendAfterExecLowerBoundUsd: beforeLower,
        missingAssumptionDetails: [],
        incompletePricingDetails: [],
        deepSeekRange: null,
      }
    }

    const m = workload.monthlyRequests
    const bd = cacheResult.breakdown
    const spotNotes: string[] = [
      `Applied preemptible Spot rates ($${(spot.inputUsdPerMillion * regionalMultiplier).toFixed(4)}/$${(spot.outputUsdPerMillion * regionalMultiplier).toFixed(4)}) strictly to user-specified ${options.spotEligibleSharePct}% traffic share.`,
    ]

    let spotReadRate = 0
    if (bd.cacheReadTokens > 0) {
      if (spot.cachedInputRead.status === 'priced') {
        spotReadRate = spot.cachedInputRead.usdPerMillionTokens * regionalMultiplier
      } else if (spot.cachedInputRead.status === 'zero_price') {
        spotReadRate = 0
      } else if (spot.cachedInputRead.status === 'not_supported') {
        spotReadRate = spot.inputUsdPerMillion * regionalMultiplier
        spotNotes.push(
          'Fireworks Spot does not support discounted cached reads; billed cached read tokens on Spot share at Spot input rate.',
        )
      } else {
        const detail: UnknownDetail = {
          code:
            spot.cachedInputRead.status === 'not_verified'
              ? 'UNVERIFIED_PROVIDER_PRICE'
              : 'UNDOCUMENTED_PROVIDER_PRICE',
          category: 'incomplete_or_unverified_pricing',
          message: spot.cachedInputRead.reason,
        }
        incompletePricingDetails.push(detail)
        return {
          levers: [
            {
              leverId: 'fireworks_spot',
              label: `Fireworks Preemptible Spot (${options.spotEligibleSharePct}% traffic)`,
              status: 'blocked_incomplete_pricing',
              trafficShareAffectedPct: options.spotEligibleSharePct,
              isEstimate: false,
              isHypotheticalAssumption: false,
              spendBeforeUsd: beforeComplete,
              spendAfterUsd: null,
              monthlySavingsUsd: null,
              unknownDetails: [detail],
              notes: [detail.message],
            },
          ],
          spendAfterExecCompleteUsd: null,
          spendAfterExecLowerBoundUsd: null,
          missingAssumptionDetails: [],
          incompletePricingDetails,
          deepSeekRange: null,
        }
      }
    }

    const spotTail =
      (bd.uncachedTailTokens / 1_000_000) * (spot.inputUsdPerMillion * regionalMultiplier)
    const spotWrite =
      (bd.cacheWriteTokens / 1_000_000) * (spot.inputUsdPerMillion * regionalMultiplier)
    const spotRead = (bd.cacheReadTokens / 1_000_000) * spotReadRate
    const spotOut =
      ((m * workload.avgOutputTokens) / 1_000_000) *
      (spot.outputUsdPerMillion * regionalMultiplier)
    const spotStorage = bd.cacheStorageUsd ?? 0
    const fullSpotCost = cleanZero(spotTail + spotWrite + spotRead + spotOut + spotStorage)
    const spotSavings = workingBase !== null ? cleanZero(f * (workingBase - fullSpotCost)) : 0
    const afterComplete = beforeComplete !== null ? cleanZero(beforeComplete - spotSavings) : null
    const afterLower = beforeLower !== null ? cleanZero(beforeLower - spotSavings) : null

    return {
      levers: [
        {
          leverId: 'fireworks_spot',
          label: `Fireworks Preemptible Spot (${options.spotEligibleSharePct}% traffic)`,
          status: beforeComplete !== null ? 'applied_verified' : 'applied_partial_excludes_unknown_pricing',
          trafficShareAffectedPct: options.spotEligibleSharePct,
          isEstimate: false,
          isHypotheticalAssumption: false,
          spendBeforeUsd: beforeComplete !== null ? cleanZero(beforeComplete) : null,
          spendAfterUsd: afterComplete,
          monthlySavingsUsd: beforeComplete !== null ? spotSavings : null,
          unknownDetails: [],
          notes: spotNotes,
        },
      ],
      spendAfterExecCompleteUsd: afterComplete,
      spendAfterExecLowerBoundUsd: afterLower,
      missingAssumptionDetails: [],
      incompletePricingDetails: [],
      deepSeekRange: null,
    }
  }

  // Fireworks Flex
  if (pref === 'fireworks_flex') {
    const flex = schedule.executionModes.flex
    if (!flex || flex.status !== 'available') {
      const unsupported = buildUnsupportedExecutionPreferenceLever({
        pref: 'fireworks_flex',
        entry,
        schedule,
        spendBeforeUsd: beforeComplete,
      })
      if (unsupported.incompletePricingDetail) {
        incompletePricingDetails.push(unsupported.incompletePricingDetail)
      }
      return {
        levers: [unsupported.lever],
        spendAfterExecCompleteUsd: beforeComplete,
        spendAfterExecLowerBoundUsd: beforeLower,
        missingAssumptionDetails: [],
        incompletePricingDetails,
        deepSeekRange: null,
      }
    }

    if (!options.flexLatencyAccepted || options.flexEligibleSharePct === undefined) {
      const detail: UnknownDetail = {
        code: 'MISSING_USER_EXECUTION_SHARE_OR_OPT_IN',
        category: 'missing_user_assumption',
        message:
          'Fireworks Flex requires explicit flexLatencyAccepted: true and flexEligibleSharePct (0-100).',
      }
      missingAssumptionDetails.push(detail)
      return {
        levers: [
          {
            leverId: 'fireworks_flex',
            label: 'Fireworks Flex mode',
            status: 'skipped_missing_user_assumptions',
            trafficShareAffectedPct: 0,
            isEstimate: false,
            isHypotheticalAssumption: false,
            spendBeforeUsd: beforeComplete,
            spendAfterUsd: null,
            monthlySavingsUsd: null,
            unknownDetails: [detail],
            notes: [detail.message],
          },
        ],
        spendAfterExecCompleteUsd: null,
        spendAfterExecLowerBoundUsd: beforeLower,
        missingAssumptionDetails,
        incompletePricingDetails: [],
        deepSeekRange: null,
      }
    }

    const f = options.flexEligibleSharePct / 100
    if (f === 0) {
      return {
        levers: [
          {
            leverId: 'fireworks_flex',
            label: 'Fireworks Queued Flex (0% traffic)',
            status: 'skipped_not_eligible',
            trafficShareAffectedPct: 0,
            isEstimate: false,
            isHypotheticalAssumption: false,
            spendBeforeUsd: beforeComplete,
            spendAfterUsd: beforeComplete,
            monthlySavingsUsd: beforeComplete !== null ? 0 : null,
            unknownDetails: [],
            notes: ['flexEligibleSharePct is 0%; Flex pricing not applied.'],
          },
        ],
        spendAfterExecCompleteUsd: beforeComplete,
        spendAfterExecLowerBoundUsd: beforeLower,
        missingAssumptionDetails: [],
        incompletePricingDetails: [],
        deepSeekRange: null,
      }
    }

    const m = workload.monthlyRequests
    const bd = cacheResult.breakdown
    const flexNotes: string[] = [
      `Applied queued Flex rates ($${(flex.inputUsdPerMillion * regionalMultiplier).toFixed(4)}/$${(flex.outputUsdPerMillion * regionalMultiplier).toFixed(4)}) strictly to ${options.flexEligibleSharePct}% traffic share.`,
    ]

    let flexReadRate = 0
    if (bd.cacheReadTokens > 0) {
      if (flex.cachedInputRead.status === 'priced') {
        flexReadRate = flex.cachedInputRead.usdPerMillionTokens * regionalMultiplier
      } else if (flex.cachedInputRead.status === 'zero_price') {
        flexReadRate = 0
      } else if (flex.cachedInputRead.status === 'not_supported') {
        flexReadRate = flex.inputUsdPerMillion * regionalMultiplier
        flexNotes.push(
          'Fireworks Flex does not support discounted cached reads; billed cached read tokens on Flex share at Flex input rate.',
        )
      } else {
        const detail: UnknownDetail = {
          code:
            flex.cachedInputRead.status === 'not_verified'
              ? 'UNVERIFIED_PROVIDER_PRICE'
              : 'UNDOCUMENTED_PROVIDER_PRICE',
          category: 'incomplete_or_unverified_pricing',
          message: flex.cachedInputRead.reason,
        }
        incompletePricingDetails.push(detail)
        return {
          levers: [
            {
              leverId: 'fireworks_flex',
              label: `Fireworks Queued Flex (${options.flexEligibleSharePct}% traffic)`,
              status: 'blocked_incomplete_pricing',
              trafficShareAffectedPct: options.flexEligibleSharePct,
              isEstimate: false,
              isHypotheticalAssumption: false,
              spendBeforeUsd: beforeComplete,
              spendAfterUsd: null,
              monthlySavingsUsd: null,
              unknownDetails: [detail],
              notes: [detail.message],
            },
          ],
          spendAfterExecCompleteUsd: null,
          spendAfterExecLowerBoundUsd: null,
          missingAssumptionDetails: [],
          incompletePricingDetails,
          deepSeekRange: null,
        }
      }
    }

    const flexTail =
      (bd.uncachedTailTokens / 1_000_000) * (flex.inputUsdPerMillion * regionalMultiplier)
    const flexWrite =
      (bd.cacheWriteTokens / 1_000_000) * (flex.inputUsdPerMillion * regionalMultiplier)
    const flexRead = (bd.cacheReadTokens / 1_000_000) * flexReadRate
    const flexOut =
      ((m * workload.avgOutputTokens) / 1_000_000) *
      (flex.outputUsdPerMillion * regionalMultiplier)
    const flexStorage = bd.cacheStorageUsd ?? 0
    const fullFlexCost = cleanZero(flexTail + flexWrite + flexRead + flexOut + flexStorage)
    const flexSavings = workingBase !== null ? cleanZero(f * (workingBase - fullFlexCost)) : 0
    const afterComplete = beforeComplete !== null ? cleanZero(beforeComplete - flexSavings) : null
    const afterLower = beforeLower !== null ? cleanZero(beforeLower - flexSavings) : null

    return {
      levers: [
        {
          leverId: 'fireworks_flex',
          label: `Fireworks Queued Flex (${options.flexEligibleSharePct}% traffic)`,
          status: beforeComplete !== null ? 'applied_verified' : 'applied_partial_excludes_unknown_pricing',
          trafficShareAffectedPct: options.flexEligibleSharePct,
          isEstimate: false,
          isHypotheticalAssumption: false,
          spendBeforeUsd: beforeComplete !== null ? cleanZero(beforeComplete) : null,
          spendAfterUsd: afterComplete,
          monthlySavingsUsd: beforeComplete !== null ? flexSavings : null,
          unknownDetails: [],
          notes: flexNotes,
        },
      ],
      spendAfterExecCompleteUsd: afterComplete,
      spendAfterExecLowerBoundUsd: afterLower,
      missingAssumptionDetails: [],
      incompletePricingDetails: [],
      deepSeekRange: null,
    }
  }

  // OpenAI Background 2h / 8h
  const bg = schedule.executionModes.background
  if (!bg || bg.status !== 'available') {
    const unsupported = buildUnsupportedExecutionPreferenceLever({
      pref,
      entry,
      schedule,
      spendBeforeUsd: beforeComplete,
    })
    if (unsupported.incompletePricingDetail) {
      incompletePricingDetails.push(unsupported.incompletePricingDetail)
    }
    return {
      levers: [unsupported.lever],
      spendAfterExecCompleteUsd: beforeComplete,
      spendAfterExecLowerBoundUsd: beforeLower,
      missingAssumptionDetails: [],
      incompletePricingDetails,
      deepSeekRange: null,
    }
  }

  if (options.backgroundEligibleSharePct === undefined) {
    const detail: UnknownDetail = {
      code: 'MISSING_USER_EXECUTION_SHARE_OR_OPT_IN',
      category: 'missing_user_assumption',
      message: `OpenAI ${pref} requires explicit backgroundEligibleSharePct (0-100).`,
    }
    missingAssumptionDetails.push(detail)
    return {
      levers: [
        {
          leverId: 'openai_background',
          label: `OpenAI Background (${pref})`,
          status: 'skipped_missing_user_assumptions',
          trafficShareAffectedPct: 0,
          isEstimate: false,
          isHypotheticalAssumption: false,
          spendBeforeUsd: beforeComplete,
          spendAfterUsd: null,
          monthlySavingsUsd: null,
          unknownDetails: [detail],
          notes: [detail.message],
        },
      ],
      spendAfterExecCompleteUsd: null,
      spendAfterExecLowerBoundUsd: beforeLower,
      missingAssumptionDetails,
      incompletePricingDetails: [],
      deepSeekRange: null,
    }
  }

  const targetWindowPrefix = pref === 'background_2h' ? '2-hour' : '8-hour'
  const matchedWindow = bg.windows.find((w) =>
    w.windowLabel.toLowerCase().includes(targetWindowPrefix),
  )
  const discountFraction = matchedWindow?.discountFraction ?? 0
  const f = options.backgroundEligibleSharePct / 100
  const c = cacheResult.postCacheComponentsUsd
  const bgSavings = cleanZero(f * (c.uncachedTailUsd + c.outputUsd) * discountFraction)
  const afterComplete = beforeComplete !== null ? cleanZero(beforeComplete - bgSavings) : null
  const afterLower = beforeLower !== null ? cleanZero(beforeLower - bgSavings) : null

  return {
    levers: [
      {
        leverId: 'openai_background',
        label: `OpenAI Background ${targetWindowPrefix} (-${(discountFraction * 100).toFixed(0)}% on ${options.backgroundEligibleSharePct}% share)`,
        status: beforeComplete !== null ? 'applied_verified' : 'applied_partial_excludes_unknown_pricing',
        trafficShareAffectedPct: options.backgroundEligibleSharePct,
        isEstimate: false,
        isHypotheticalAssumption: false,
        spendBeforeUsd: beforeComplete !== null ? cleanZero(beforeComplete) : null,
        spendAfterUsd: afterComplete,
        monthlySavingsUsd: beforeComplete !== null ? bgSavings : null,
        unknownDetails: [],
        notes: [
          `Applied ${(discountFraction * 100).toFixed(0)}% Background discount to uncached input + output of ${options.backgroundEligibleSharePct}% traffic share.`,
        ],
      },
    ],
    spendAfterExecCompleteUsd: afterComplete,
    spendAfterExecLowerBoundUsd: afterLower,
    missingAssumptionDetails: [],
    incompletePricingDetails: [],
    deepSeekRange: null,
  }
}

function evaluateHypotheticalCommittedCapacityStage(params: {
  options: WorkloadCostOptions
  remainingVerifiedSpendUsd: number | null
}): {
  summary: HypotheticalCommittedCapacitySummary
  lever: OptimizationLeverStep
  missingAssumptionDetails: UnknownDetail[]
} {
  const { options, remainingVerifiedSpendUsd } = params
  const opt = options.hypotheticalCommittedCapacity
  const disclaimer =
    'Hypothetical 20% assignment assumption only. Does NOT imply any provider or model qualifies for committed-capacity discounts; applied strictly after verified optimization levers.'

  if (!opt || !opt.enabled) {
    return {
      summary: {
        applied: false,
        discountFraction: 0.2,
        isHypotheticalAssignmentAssumption: true,
        appliesOnlyToRemainingPostVerifiedSpend: true,
        doesNotImplyProviderOrModelQualification: true,
        eligibleSharePct: null,
        remainingSpendBaseUsd: remainingVerifiedSpendUsd,
        assumedMonthlySavingsUsd: null,
        postAssumptionMonthlyUsd: null,
        disclaimer,
      },
      lever: {
        leverId: 'hypothetical_committed_capacity_20pct',
        label: 'Hypothetical 20% committed-capacity discount (assignment assumption)',
        status: 'skipped_not_opted_in',
        trafficShareAffectedPct: 0,
        isEstimate: true,
        isHypotheticalAssumption: true,
        spendBeforeUsd: remainingVerifiedSpendUsd,
        spendAfterUsd: remainingVerifiedSpendUsd,
        monthlySavingsUsd: null,
        unknownDetails: [],
        notes: [disclaimer],
      },
      missingAssumptionDetails: [],
    }
  }

  if (opt.eligibleSharePct === undefined || opt.acknowledgedAssumptionOnly !== true) {
    const detail: UnknownDetail = {
      code: 'MISSING_USER_COMMITTED_CAPACITY_PARAMS',
      category: 'missing_user_assumption',
      message:
        'Hypothetical committed-capacity discount requires explicit eligibleSharePct (0-100) and acknowledgedAssumptionOnly: true (no default 100% assumption).',
    }
    return {
      summary: {
        applied: false,
        discountFraction: 0.2,
        isHypotheticalAssignmentAssumption: true,
        appliesOnlyToRemainingPostVerifiedSpend: true,
        doesNotImplyProviderOrModelQualification: true,
        eligibleSharePct: opt.eligibleSharePct ?? null,
        remainingSpendBaseUsd: remainingVerifiedSpendUsd,
        assumedMonthlySavingsUsd: null,
        postAssumptionMonthlyUsd: null,
        disclaimer,
      },
      lever: {
        leverId: 'hypothetical_committed_capacity_20pct',
        label: 'Hypothetical 20% committed-capacity discount (assignment assumption)',
        status: 'skipped_missing_user_assumptions',
        trafficShareAffectedPct: 0,
        isEstimate: true,
        isHypotheticalAssumption: true,
        spendBeforeUsd: remainingVerifiedSpendUsd,
        spendAfterUsd: null,
        monthlySavingsUsd: null,
        unknownDetails: [detail],
        notes: [detail.message],
      },
      missingAssumptionDetails: [detail],
    }
  }

  if (remainingVerifiedSpendUsd === null) {
    return {
      summary: {
        applied: false,
        discountFraction: 0.2,
        isHypotheticalAssignmentAssumption: true,
        appliesOnlyToRemainingPostVerifiedSpend: true,
        doesNotImplyProviderOrModelQualification: true,
        eligibleSharePct: opt.eligibleSharePct,
        remainingSpendBaseUsd: null,
        assumedMonthlySavingsUsd: null,
        postAssumptionMonthlyUsd: null,
        disclaimer,
      },
      lever: {
        leverId: 'hypothetical_committed_capacity_20pct',
        label: 'Hypothetical 20% committed-capacity discount (assignment assumption)',
        status: 'blocked_incomplete_pricing',
        trafficShareAffectedPct: 0,
        isEstimate: true,
        isHypotheticalAssumption: true,
        spendBeforeUsd: null,
        spendAfterUsd: null,
        monthlySavingsUsd: null,
        unknownDetails: [],
        notes: ['Post-verified remaining spend is incomplete/unavailable; cannot compute assumed 20% reduction.'],
      },
      missingAssumptionDetails: [],
    }
  }

  const f = opt.eligibleSharePct / 100
  const savings = cleanZero(remainingVerifiedSpendUsd * f * 0.2)
  const postAssumption = cleanZero(remainingVerifiedSpendUsd - savings)

  return {
    summary: {
      applied: true,
      discountFraction: 0.2,
      isHypotheticalAssignmentAssumption: true,
      appliesOnlyToRemainingPostVerifiedSpend: true,
      doesNotImplyProviderOrModelQualification: true,
      eligibleSharePct: opt.eligibleSharePct,
      remainingSpendBaseUsd: cleanZero(remainingVerifiedSpendUsd),
      assumedMonthlySavingsUsd: savings,
      postAssumptionMonthlyUsd: postAssumption,
      disclaimer,
    },
    lever: {
      leverId: 'hypothetical_committed_capacity_20pct',
      label: `Hypothetical 20% committed-capacity discount (${opt.eligibleSharePct}% share)`,
      status: 'applied_hypothetical_assumption',
      trafficShareAffectedPct: opt.eligibleSharePct,
      isEstimate: true,
      isHypotheticalAssumption: true,
      spendBeforeUsd: cleanZero(remainingVerifiedSpendUsd),
      spendAfterUsd: postAssumption,
      monthlySavingsUsd: savings,
      unknownDetails: [],
      notes: [disclaimer],
    },
    missingAssumptionDetails: [],
  }
}

function buildCostOnlyAlternatives(params: {
  workload: Workload
  currentEntry: ModelCatalogEntry
  currentBaselineUsd: number | null
  options: WorkloadCostOptions
}): CostOnlyAlternativeComparison[] {
  const { workload, currentEntry, currentBaselineUsd, options } = params
  const taskCategory = getTaskCategoryForWorkloadTask(workload.taskType)
  const asOfDate = options.asOfDate ?? CATALOG_RESEARCH_DATE
  const candidates = getActiveRecommendableModels()

  const rows: CostOnlyAlternativeComparison[] = []

  for (const candidate of candidates) {
    if (candidate.catalogId === currentEntry.catalogId) {
      continue
    }

    const evidence = candidate.taskEvidence[taskCategory]
    const contextViolation = checkContextAndOutputLimits(workload, candidate)
    const { primarySchedule, offPeakSchedule } = selectStandardOrThresholdSchedule(
      candidate,
      workload.avgInputTokens,
      asOfDate,
    )

    let projectedBaselineUsd: number | null = null
    let projectedStatus: CostCalculationStatus = 'complete_verified'
    const warnings: string[] = [
      'Cost-only comparison; candidate model has uncalibrated benchmark status and requires manual quality evaluation before any substitution.',
    ]

    if (contextViolation) {
      projectedStatus = 'invalid_workload_context_limit'
      warnings.push(contextViolation.message)
    } else if (!primarySchedule) {
      projectedStatus = 'incomplete_or_unverified_pricing'
      warnings.push('No verified pricing schedule available for candidate at requested asOfDate.')
    } else {
      const rateInfo = resolveEffectiveUnitRates(candidate, primarySchedule, {
        regionalResidency: options.regionalResidency,
      })
      const peakBaselineUsd = cleanZero(
        ((workload.monthlyRequests * workload.avgInputTokens) / 1_000_000) *
          rateInfo.inputUsdPerMillion +
          ((workload.monthlyRequests * workload.avgOutputTokens) / 1_000_000) *
            rateInfo.outputUsdPerMillion,
      )
      if (candidate.provider === 'deepseek' && offPeakSchedule) {
        const offPeakBaselineUsd = cleanZero(
          ((workload.monthlyRequests * workload.avgInputTokens) / 1_000_000) *
            offPeakSchedule.inputUsdPerMillion +
            ((workload.monthlyRequests * workload.avgOutputTokens) / 1_000_000) *
              offPeakSchedule.outputUsdPerMillion,
        )
        if (options.offPeakUtcSharePct !== undefined) {
          const u = options.offPeakUtcSharePct / 100
          projectedBaselineUsd = cleanZero((1 - u) * peakBaselineUsd + u * offPeakBaselineUsd)
          projectedStatus = 'complete_verified'
        } else {
          projectedBaselineUsd = peakBaselineUsd
          projectedStatus = 'conservative_estimate_with_range'
          warnings.push(
            `DeepSeek candidate priced at conservative Peak rate ($${peakBaselineUsd.toFixed(4)}/mo; verified Off-Peak floor $${offPeakBaselineUsd.toFixed(4)}/mo; missing offPeakUtcSharePct).`,
          )
        }
      } else {
        projectedBaselineUsd = peakBaselineUsd
      }
    }

    if (taskCategory === 'other_unclassified') {
      warnings.push(
        'Workload task type "other" maps to other_unclassified; automatic quality-based recommendations are permanently blocked.',
      )
    }

    const deltaVsBaseline =
      projectedBaselineUsd !== null && currentBaselineUsd !== null
        ? cleanZero(projectedBaselineUsd - currentBaselineUsd)
        : null

    rows.push({
      candidateCatalogId: candidate.catalogId,
      provider: candidate.provider,
      apiModelId: candidate.apiModelId,
      displayName: candidate.displayName,
      lifecycleStatus: candidate.lifecycleStatus,
      eligibleForActiveRecommendations: candidate.eligibleForActiveRecommendations,
      taskCategory,
      evidenceStatus: evidence.evidenceStatus,
      calibrationStatus: evidence.calibrationStatus,
      recommendationEligibility: evidence.recommendationEligibility,
      isApprovedQualityPreservingRecommendation: false,
      requiresManualQualityEvaluation: true,
      automaticReplacementAllowed: false,
      projectedBaselineMonthlyUsd: projectedBaselineUsd,
      projectedStatus,
      costDeltaVsCurrentBaselineUsd: deltaVsBaseline,
      warnings,
    })
  }

  return rows
}

export function assessWorkloadCost(
  workload: Workload,
  optionsInput: WorkloadCostOptions = {},
): WorkloadCostAssessment {
  return assessWorkloadCostWithCatalog(workload, optionsInput, MODEL_CATALOG)
}

export function assessWorkloadCostWithCatalog(
  workload: Workload,
  optionsInput: WorkloadCostOptions = {},
  catalog: readonly ModelCatalogEntry[] = MODEL_CATALOG,
): WorkloadCostAssessment {
  const parsedOptions = workloadCostOptionsSchema.safeParse(optionsInput)
  if (!parsedOptions.success) {
    const firstIssue = parsedOptions.error.issues[0]
    throw new RangeError(
      `Invalid WorkloadCostOptions (${firstIssue?.path.join('.') || 'options'}): ${firstIssue?.message ?? 'validation failed'}`,
    )
  }

  const options = parsedOptions.data
  const asOfDate = options.asOfDate ?? CATALOG_RESEARCH_DATE
  const { entry, resolutionStatus } = resolveCatalogEntryForWorkload(
    workload,
    options.catalogIdOverride,
    catalog,
  )

  if (!entry) {
    const unresolvedDetail: UnknownDetail = {
      code: 'UNRESOLVED_MODEL_ID',
      category: 'unresolved_model',
      message: `Model "${workload.currentModel}" under provider "${workload.provider}" is not in the verified Milestone 2 catalog.`,
    }
    return {
      workloadId: workload.id,
      workloadName: workload.name,
      workloadProvider: workload.provider,
      currentModelInput: workload.currentModel,
      resolutionStatus: 'unresolvable_model',
      resolvedCatalogId: null,
      resolvedApiModelId: null,
      lifecycleStatus: null,
      scheduleUsed: null,
      baselineStatus: 'unresolved_model',
      optimizedStatus: 'unresolved_model',
      unknownDetails: [unresolvedDetail],
      unoptimizedBaselineMonthlyUsd: null,
      optimizedCompleteMonthlyUsd: null,
      verifiedCompleteMonthlySavingsUsd: null,
      partialOptimizedLowerBoundMonthlyUsd: null,
      partialSavingsLowerBoundExclUnknownPricingUsd: null,
      hypotheticalCommittedCapacity: {
        applied: false,
        discountFraction: 0.2,
        isHypotheticalAssignmentAssumption: true,
        appliesOnlyToRemainingPostVerifiedSpend: true,
        doesNotImplyProviderOrModelQualification: true,
        eligibleSharePct: null,
        remainingSpendBaseUsd: null,
        assumedMonthlySavingsUsd: null,
        postAssumptionMonthlyUsd: null,
        disclaimer:
          'Hypothetical committed-capacity assumption not applied because current model could not be resolved.',
      },
      deepSeekUtcRange: null,
      separatedCacheBreakdown: null,
      cacheBreakEven: null,
      leverWaterfall: [],
      costOnlyAlternativeComparisons: [],
      forwardScheduleWarnings: [],
      explanationSummary: [unresolvedDetail.message],
      provenanceUrls: [],
    }
  }

  // Context window check on resolved model
  const limitViolation = checkContextAndOutputLimits(workload, entry)
  if (limitViolation) {
    return {
      workloadId: workload.id,
      workloadName: workload.name,
      workloadProvider: workload.provider,
      currentModelInput: workload.currentModel,
      resolutionStatus,
      resolvedCatalogId: entry.catalogId,
      resolvedApiModelId: entry.apiModelId,
      lifecycleStatus: entry.lifecycleStatus,
      scheduleUsed: null,
      baselineStatus: 'invalid_workload_context_limit',
      optimizedStatus: 'invalid_workload_context_limit',
      unknownDetails: [limitViolation],
      unoptimizedBaselineMonthlyUsd: null,
      optimizedCompleteMonthlyUsd: null,
      verifiedCompleteMonthlySavingsUsd: null,
      partialOptimizedLowerBoundMonthlyUsd: null,
      partialSavingsLowerBoundExclUnknownPricingUsd: null,
      hypotheticalCommittedCapacity: {
        applied: false,
        discountFraction: 0.2,
        isHypotheticalAssignmentAssumption: true,
        appliesOnlyToRemainingPostVerifiedSpend: true,
        doesNotImplyProviderOrModelQualification: true,
        eligibleSharePct: null,
        remainingSpendBaseUsd: null,
        assumedMonthlySavingsUsd: null,
        postAssumptionMonthlyUsd: null,
        disclaimer:
          'Cost and optimization calculations blocked because workload exceeds model context or output limits.',
      },
      deepSeekUtcRange: null,
      separatedCacheBreakdown: null,
      cacheBreakEven: null,
      leverWaterfall: [],
      costOnlyAlternativeComparisons: [],
      forwardScheduleWarnings: entry.unverifiedScheduleLimitations,
      explanationSummary: [limitViolation.message],
      provenanceUrls: entry.provenanceSources.map((s) => s.url),
    }
  }

  const { primarySchedule, offPeakSchedule } = selectStandardOrThresholdSchedule(
    entry,
    workload.avgInputTokens,
    asOfDate,
  )

  if (!primarySchedule) {
    const missingSched: UnknownDetail = {
      code: 'UNVERIFIED_PROVIDER_PRICE',
      category: 'incomplete_or_unverified_pricing',
      message: `No verified pricing schedule found for ${entry.displayName} as of ${asOfDate}.`,
    }
    return {
      workloadId: workload.id,
      workloadName: workload.name,
      workloadProvider: workload.provider,
      currentModelInput: workload.currentModel,
      resolutionStatus,
      resolvedCatalogId: entry.catalogId,
      resolvedApiModelId: entry.apiModelId,
      lifecycleStatus: entry.lifecycleStatus,
      scheduleUsed: null,
      baselineStatus: 'incomplete_or_unverified_pricing',
      optimizedStatus: 'incomplete_or_unverified_pricing',
      unknownDetails: [missingSched],
      unoptimizedBaselineMonthlyUsd: null,
      optimizedCompleteMonthlyUsd: null,
      verifiedCompleteMonthlySavingsUsd: null,
      partialOptimizedLowerBoundMonthlyUsd: null,
      partialSavingsLowerBoundExclUnknownPricingUsd: null,
      hypotheticalCommittedCapacity: {
        applied: false,
        discountFraction: 0.2,
        isHypotheticalAssignmentAssumption: true,
        appliesOnlyToRemainingPostVerifiedSpend: true,
        doesNotImplyProviderOrModelQualification: true,
        eligibleSharePct: null,
        remainingSpendBaseUsd: null,
        assumedMonthlySavingsUsd: null,
        postAssumptionMonthlyUsd: null,
        disclaimer: 'Missing verified schedule.',
      },
      deepSeekUtcRange: null,
      separatedCacheBreakdown: null,
      cacheBreakEven: null,
      leverWaterfall: [],
      costOnlyAlternativeComparisons: [],
      forwardScheduleWarnings: entry.unverifiedScheduleLimitations,
      explanationSummary: [missingSched.message],
      provenanceUrls: entry.provenanceSources.map((s) => s.url),
    }
  }

  const rateInfo = resolveEffectiveUnitRates(entry, primarySchedule, options)
  if (rateInfo.unsupportedError) {
    return {
      workloadId: workload.id,
      workloadName: workload.name,
      workloadProvider: workload.provider,
      currentModelInput: workload.currentModel,
      resolutionStatus,
      resolvedCatalogId: entry.catalogId,
      resolvedApiModelId: entry.apiModelId,
      lifecycleStatus: entry.lifecycleStatus,
      scheduleUsed: primarySchedule,
      baselineStatus: 'incomplete_or_unverified_pricing',
      optimizedStatus: 'incomplete_or_unverified_pricing',
      unknownDetails: [rateInfo.unsupportedError],
      unoptimizedBaselineMonthlyUsd: null,
      optimizedCompleteMonthlyUsd: null,
      verifiedCompleteMonthlySavingsUsd: null,
      partialOptimizedLowerBoundMonthlyUsd: null,
      partialSavingsLowerBoundExclUnknownPricingUsd: null,
      hypotheticalCommittedCapacity: {
        applied: false,
        discountFraction: 0.2,
        isHypotheticalAssignmentAssumption: true,
        appliesOnlyToRemainingPostVerifiedSpend: true,
        doesNotImplyProviderOrModelQualification: true,
        eligibleSharePct: null,
        remainingSpendBaseUsd: null,
        assumedMonthlySavingsUsd: null,
        postAssumptionMonthlyUsd: null,
        disclaimer: rateInfo.unsupportedError.message,
      },
      deepSeekUtcRange: null,
      separatedCacheBreakdown: null,
      cacheBreakEven: null,
      leverWaterfall: [],
      costOnlyAlternativeComparisons: [],
      forwardScheduleWarnings: entry.unverifiedScheduleLimitations,
      explanationSummary: [rateInfo.unsupportedError.message],
      provenanceUrls: entry.provenanceSources.map((s) => s.url),
    }
  }

  const baselineInputUsd =
    ((workload.monthlyRequests * workload.avgInputTokens) / 1_000_000) *
    rateInfo.inputUsdPerMillion
  const baselineOutputUsd =
    ((workload.monthlyRequests * workload.avgOutputTokens) / 1_000_000) *
    rateInfo.outputUsdPerMillion
  const baselineTotalUsd = cleanZero(baselineInputUsd + baselineOutputUsd)

  const minPrefix = resolveMinCachePrefixTokens(entry, options.cacheReuseAssumptions) ?? 0
  const rawPrefixTokensPerReq = workload.avgInputTokens * (workload.cacheablePrefixShare / 100)
  const eligiblePrefixPerReq = rawPrefixTokensPerReq >= minPrefix ? rawPrefixTokensPerReq : 0

  const cacheBreakEven =
    workload.cacheablePrefixShare > 0
      ? computeBreakEvenAnalysis({
          entry,
          schedule: primarySchedule,
          cachedReadField: rateInfo.cachedReadField,
          eligiblePrefixTokensPerReq: eligiblePrefixPerReq,
          effectiveInputRate: rateInfo.inputUsdPerMillion,
          regionalMultiplier: rateInfo.regionalMultiplier,
          priorityOrFastMode: options.priorityOrFastMode,
          assumptions: options.cacheReuseAssumptions,
        })
      : null

  const cacheStage = evaluateCachingStage({
    workload,
    entry,
    schedule: primarySchedule,
    cachedReadField: rateInfo.cachedReadField,
    effectiveInputRate: rateInfo.inputUsdPerMillion,
    effectiveOutputRate: rateInfo.outputUsdPerMillion,
    regionalMultiplier: rateInfo.regionalMultiplier,
    baselineTotalUsd,
    options,
  })

  const execStage = evaluateExecutionModeStage({
    workload,
    entry,
    schedule: primarySchedule,
    offPeakSchedule,
    regionalMultiplier: rateInfo.regionalMultiplier,
    cacheResult: cacheStage,
    options,
  })

  const committedStage = evaluateHypotheticalCommittedCapacityStage({
    options,
    remainingVerifiedSpendUsd: execStage.spendAfterExecCompleteUsd,
  })

  const unknownDetails: UnknownDetail[] = [
    ...cacheStage.incompletePricingDetails,
    ...cacheStage.missingAssumptionDetails,
    ...execStage.incompletePricingDetails,
    ...execStage.missingAssumptionDetails,
    ...committedStage.missingAssumptionDetails,
  ]

  let baselineStatus: CostCalculationStatus = 'complete_verified'
  let optimizedStatus: CostCalculationStatus = 'complete_verified'

  if (execStage.deepSeekRange && options.offPeakUtcSharePct === undefined) {
    baselineStatus = 'conservative_estimate_with_range'
    optimizedStatus = 'conservative_estimate_with_range'
  }

  // Incomplete or unverified pricing dominates optimizedStatus whenever an active lever hit missing/unverified provider rates
  if (
    cacheStage.incompletePricingDetails.length > 0 ||
    execStage.incompletePricingDetails.length > 0
  ) {
    optimizedStatus = 'incomplete_or_unverified_pricing'
  } else if (
    cacheStage.missingAssumptionDetails.length > 0 ||
    committedStage.missingAssumptionDetails.length > 0 ||
    (execStage.missingAssumptionDetails.length > 0 && !execStage.deepSeekRange)
  ) {
    optimizedStatus = 'missing_user_assumptions'
  }

  const optimizedComplete =
    optimizedStatus === 'complete_verified' ||
    optimizedStatus === 'conservative_estimate_with_range'
      ? execStage.spendAfterExecCompleteUsd
      : null

  const verifiedCompleteSavings =
    optimizedComplete !== null ? cleanZero(baselineTotalUsd - optimizedComplete) : null

  const partialLowerBound =
    optimizedStatus === 'incomplete_or_unverified_pricing'
      ? execStage.spendAfterExecLowerBoundUsd
      : null
  const partialSavingsLowerBound =
    partialLowerBound !== null ? cleanZero(baselineTotalUsd - partialLowerBound) : null

  const comparisons = buildCostOnlyAlternatives({
    workload,
    currentEntry: entry,
    currentBaselineUsd: baselineTotalUsd,
    options,
  })

  const explanations: string[] = []
  explanations.push(
    `Resolved "${workload.currentModel}" to ${entry.catalogId} (${entry.lifecycleStatus}); baseline unoptimized spend $${baselineTotalUsd.toFixed(4)}/mo.`,
  )
  if (entry.lifecycleStatus !== 'active') {
    explanations.push(
      `Lifecycle notice: ${entry.displayName} is ${entry.lifecycleStatus}${entry.shutdownAt ? ` (shutdown ${entry.shutdownAt})` : ''}${entry.replacementModelId ? `; suggested migration target: ${entry.replacementModelId}` : ''}.`,
    )
  }
  if (execStage.deepSeekRange && options.offPeakUtcSharePct === undefined) {
    explanations.push(
      `DeepSeek offPeakUtcSharePct missing: verified range $${execStage.deepSeekRange.allOffPeakMonthlyUsd.toFixed(4)}–$${execStage.deepSeekRange.allPeakMonthlyUsd.toFixed(4)}/mo (conservative Peak baseline used).`,
    )
  }
  for (const detail of unknownDetails) {
    explanations.push(`[${detail.code}] ${detail.message}`)
  }

  return {
    workloadId: workload.id,
    workloadName: workload.name,
    workloadProvider: workload.provider,
    currentModelInput: workload.currentModel,
    resolutionStatus,
    resolvedCatalogId: entry.catalogId,
    resolvedApiModelId: entry.apiModelId,
    lifecycleStatus: entry.lifecycleStatus,
    scheduleUsed: primarySchedule,
    baselineStatus,
    optimizedStatus,
    unknownDetails,
    unoptimizedBaselineMonthlyUsd: baselineTotalUsd,
    optimizedCompleteMonthlyUsd: optimizedComplete,
    verifiedCompleteMonthlySavingsUsd: verifiedCompleteSavings,
    partialOptimizedLowerBoundMonthlyUsd: partialLowerBound,
    partialSavingsLowerBoundExclUnknownPricingUsd: partialSavingsLowerBound,
    hypotheticalCommittedCapacity: committedStage.summary,
    deepSeekUtcRange: execStage.deepSeekRange,
    separatedCacheBreakdown: cacheStage.breakdown,
    cacheBreakEven,
    leverWaterfall: [cacheStage.lever, ...execStage.levers, committedStage.lever],
    costOnlyAlternativeComparisons: comparisons,
    forwardScheduleWarnings: entry.unverifiedScheduleLimitations,
    explanationSummary: explanations,
    provenanceUrls: Array.from(
      new Set([
        ...primarySchedule.sourceUrls,
        ...entry.provenanceSources.map((s) => s.url),
      ]),
    ),
  }
}

export function assessPortfolioCosts(
  workloads: readonly Workload[],
  optionsByWorkloadId: Readonly<Record<string, WorkloadCostOptions>> = {},
): PortfolioCostSummary {
  const effectiveDates = workloads.map(
    (workload) => optionsByWorkloadId[workload.id]?.asOfDate ?? CATALOG_RESEARCH_DATE,
  )
  const distinctDates = Array.from(new Set(effectiveDates))
  const portfolioAsOfDate =
    distinctDates.length === 1 ? distinctDates[0] : CATALOG_RESEARCH_DATE

  const assessments = workloads.map((workload) =>
    assessWorkloadCost(
      workload,
      optionsByWorkloadId[workload.id] ?? { asOfDate: CATALOG_RESEARCH_DATE },
    ),
  )

  const completeIds: string[] = []
  let completeBase = 0
  let completeOpt = 0
  let completeSav = 0

  const rangeIds: string[] = []
  let rangeMin = 0
  let rangeMax = 0
  let rangeConservative = 0
  const rangeReasons: Record<string, UnknownDetail[]> = {}

  const missingAssumptionIds: string[] = []
  const missingAssumptionReasons: Record<string, UnknownDetail[]> = {}

  const incompleteIds: string[] = []
  let incompleteLowerSum = 0
  let hasIncompleteLower = false
  const incompleteReasons: Record<string, UnknownDetail[]> = {}

  const invalidLimitIds: string[] = []
  const invalidLimitReasons: Record<string, UnknownDetail[]> = {}

  const unresolvedIds: string[] = []
  const unresolvedReasons: Record<string, UnknownDetail[]> = {}

  let committedEnabledCount = 0
  let committedAssumedSavings = 0

  for (const item of assessments) {
    if (item.hypotheticalCommittedCapacity.applied && item.hypotheticalCommittedCapacity.assumedMonthlySavingsUsd !== null) {
      committedEnabledCount += 1
      committedAssumedSavings += item.hypotheticalCommittedCapacity.assumedMonthlySavingsUsd
    }

    switch (item.optimizedStatus) {
      case 'complete_verified':
        completeIds.push(item.workloadId)
        completeBase += item.unoptimizedBaselineMonthlyUsd ?? 0
        completeOpt += item.optimizedCompleteMonthlyUsd ?? 0
        completeSav += item.verifiedCompleteMonthlySavingsUsd ?? 0
        break
      case 'conservative_estimate_with_range':
        rangeIds.push(item.workloadId)
        rangeMin += item.deepSeekUtcRange?.allOffPeakMonthlyUsd ?? 0
        rangeMax += item.deepSeekUtcRange?.allPeakMonthlyUsd ?? 0
        rangeConservative += item.deepSeekUtcRange?.conservativePointEstimateUsd ?? 0
        rangeReasons[item.workloadId] = item.unknownDetails
        break
      case 'missing_user_assumptions':
        missingAssumptionIds.push(item.workloadId)
        missingAssumptionReasons[item.workloadId] = item.unknownDetails
        break
      case 'incomplete_or_unverified_pricing':
        incompleteIds.push(item.workloadId)
        if (item.partialOptimizedLowerBoundMonthlyUsd !== null) {
          hasIncompleteLower = true
          incompleteLowerSum += item.partialOptimizedLowerBoundMonthlyUsd
        }
        incompleteReasons[item.workloadId] = item.unknownDetails
        break
      case 'invalid_workload_context_limit':
        invalidLimitIds.push(item.workloadId)
        invalidLimitReasons[item.workloadId] = item.unknownDetails
        break
      case 'unresolved_model':
        unresolvedIds.push(item.workloadId)
        unresolvedReasons[item.workloadId] = item.unknownDetails
        break
    }
  }

  const allComplete =
    rangeIds.length === 0 &&
    missingAssumptionIds.length === 0 &&
    incompleteIds.length === 0 &&
    invalidLimitIds.length === 0 &&
    unresolvedIds.length === 0

  return {
    asOfDate: portfolioAsOfDate,
    portfolioStatus: allComplete
      ? 'all_complete_verified'
      : 'contains_partial_ranges_missing_assumptions_invalid_or_unresolved',
    totalWorkloadsCount: workloads.length,
    completeVerifiedWorkloads: {
      workloadsCount: completeIds.length,
      workloadIds: completeIds,
      unoptimizedBaselineMonthlyUsd: cleanZero(completeBase),
      optimizedVerifiedMonthlyUsd: cleanZero(completeOpt),
      verifiedMonthlySavingsUsd: cleanZero(completeSav),
    },
    conservativeRangeWorkloads: {
      workloadsCount: rangeIds.length,
      workloadIds: rangeIds,
      minAllOffPeakMonthlyUsd: cleanZero(rangeMin),
      maxAllPeakMonthlyUsd: cleanZero(rangeMax),
      conservativePeakBaselineMonthlyUsd: cleanZero(rangeConservative),
      missingAssumptionsByWorkloadId: rangeReasons,
    },
    missingAssumptionBlockedWorkloads: {
      workloadsCount: missingAssumptionIds.length,
      workloadIds: missingAssumptionIds,
      reasonsByWorkloadId: missingAssumptionReasons,
    },
    incompletePricingWorkloads: {
      workloadsCount: incompleteIds.length,
      workloadIds: incompleteIds,
      partialOptimizedLowerBoundMonthlyUsd: hasIncompleteLower ? cleanZero(incompleteLowerSum) : null,
      reasonsByWorkloadId: incompleteReasons,
    },
    invalidContextLimitWorkloads: {
      workloadsCount: invalidLimitIds.length,
      workloadIds: invalidLimitIds,
      reasonsByWorkloadId: invalidLimitReasons,
    },
    unresolvedModelWorkloads: {
      workloadsCount: unresolvedIds.length,
      workloadIds: unresolvedIds,
      reasonsByWorkloadId: unresolvedReasons,
    },
    hypotheticalCommittedCapacitySubtotal: {
      enabledWorkloadsCount: committedEnabledCount,
      assumedMonthlySavingsUsd: cleanZero(committedAssumedSavings),
      disclaimer:
        'Hypothetical 20% committed-capacity assignment assumption only; never merged into verified savings and does not imply provider qualification.',
    },
    workloadAssessments: assessments,
  }
}

export function getCatalogProviderDisplayCount(provider: CatalogProviderId): number {
  return MODEL_CATALOG.filter((m) => m.provider === provider).length
}
