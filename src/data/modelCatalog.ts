import { z } from 'zod'
import {
  CACHE_WRITE_BILLING_BEHAVIORS,
  CALIBRATION_STATUSES,
  CATALOG_PROVIDERS,
  CATALOG_TASK_CATEGORIES,
  CROSS_MODEL_RECOMMENDATION_ELIGIBILITIES,
  EVIDENCE_STATUSES,
  LIFECYCLE_STATUSES,
  PRICING_CONDITION_TYPES,
  PROVENANCE_ROLES,
  PROVIDER_CATALOG_POSITIONS,
  WORKLOAD_TASK_TO_CATALOG_CATEGORY,
  type BenchmarkObservation,
  type CatalogProviderId,
  type CatalogTaskCategory,
  type ModelCatalogEntry,
  type PricingSchedule,
  type ProviderCoverageSummary,
  type TaskEvidenceRecord,
} from '../types/modelCatalog'
import type { TaskType } from '../types/workload'

export const CATALOG_RESEARCH_DATE = '2026-12-17'

const tokenPriceFieldSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('priced'),
    usdPerMillionTokens: z.number().nonnegative(),
    note: z.string().optional(),
  }),
  z.object({
    status: z.literal('zero_price'),
    usdPerMillionTokens: z.literal(0),
    reason: z.string().min(1),
  }),
  z.object({
    status: z.literal('not_supported'),
    reason: z.string().min(1),
  }),
  z.object({
    status: z.literal('not_documented'),
    reason: z.string().min(1),
  }),
  z.object({
    status: z.literal('not_verified'),
    reason: z.string().min(1),
  }),
])

const cacheStoragePriceFieldSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('priced'),
    usdPerMillionTokensPerHour: z.number().nonnegative(),
    note: z.string().optional(),
  }),
  z.object({
    status: z.literal('zero_price'),
    usdPerMillionTokensPerHour: z.literal(0),
    reason: z.string().min(1),
  }),
  z.object({
    status: z.literal('not_supported'),
    reason: z.string().min(1),
  }),
  z.object({
    status: z.literal('not_documented'),
    reason: z.string().min(1),
  }),
  z.object({
    status: z.literal('not_verified'),
    reason: z.string().min(1),
  }),
])

const cacheWritePricingSchema = z.object({
  behavior: z.enum(CACHE_WRITE_BILLING_BEHAVIORS),
  ttlTiers: z.array(
    z.object({
      ttlLabel: z.string().min(1),
      price: tokenPriceFieldSchema,
    }),
  ),
  note: z.string().min(1),
})

const batchExecutionModeSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('available'),
    discountFraction: z.number().min(0).max(1),
    inputMultiplier: z.number().positive(),
    outputMultiplier: z.number().positive(),
    discountAppliesToCacheReads: z.union([z.boolean(), z.literal('not_documented')]),
    stacksWithCaching: z.union([z.boolean(), z.literal('not_documented')]),
    completionWindow: z.string().min(1),
    note: z.string().min(1),
  }),
  z.object({
    status: z.enum(['not_supported', 'not_documented', 'deprecated']),
    reason: z.string().min(1),
  }),
])

const backgroundExecutionModeSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('available'),
    windows: z.array(
      z.object({
        windowLabel: z.string().min(1),
        discountFraction: z.number().min(0).max(1),
      }),
    ),
    note: z.string().min(1),
  }),
  z.object({
    status: z.enum(['not_supported', 'not_documented']),
    reason: z.string().min(1),
  }),
])

const spotExecutionModeSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('available'),
    preemptionRisk: z.literal('preemptible_spot'),
    appliesToBatchEligibleShare: z.literal(false),
    inputUsdPerMillion: z.number().nonnegative(),
    cachedInputRead: tokenPriceFieldSchema,
    outputUsdPerMillion: z.number().nonnegative(),
    note: z.string().min(1),
  }),
  z.object({
    status: z.enum(['not_supported', 'not_documented']),
    appliesToBatchEligibleShare: z.literal(false),
    reason: z.string().min(1),
  }),
])

const flexExecutionModeSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('available'),
    executionBehavior: z.literal('queued_slower_flex'),
    discountFraction: z.number().min(0).max(1),
    inputUsdPerMillion: z.number().nonnegative(),
    cachedInputRead: tokenPriceFieldSchema,
    outputUsdPerMillion: z.number().nonnegative(),
    note: z.string().min(1),
  }),
  z.object({
    status: z.enum(['not_supported', 'not_documented']),
    reason: z.string().min(1),
  }),
])

const priorityOrFastModeSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('available'),
    modeName: z.enum(['priority', 'fast']),
    inputUsdPerMillion: z.number().nonnegative(),
    cachedInputRead: tokenPriceFieldSchema,
    outputUsdPerMillion: z.number().nonnegative(),
    note: z.string().min(1),
  }),
  z.object({
    status: z.enum(['not_supported', 'not_documented']),
    reason: z.string().min(1),
  }),
])

const pricingScheduleSchema = z.object({
  scheduleId: z.string().min(1),
  label: z.string().min(1),
  effectiveFrom: z.string().nullable(),
  effectiveUntil: z.string().nullable(),
  conditionType: z.enum(PRICING_CONDITION_TYPES),
  contextThreshold: z
    .object({
      thresholdTokens: z.number().int().positive(),
      comparison: z.enum(['lte', 'gt']),
      scope: z.enum([
        'whole_request_input_including_cache',
        'whole_request_input',
        'not_specified',
      ]),
      note: z.string().min(1),
    })
    .optional(),
  scheduleWindow: z
    .object({
      timezone: z.literal('UTC'),
      windows: z.array(z.string().min(1)),
      excludedDays: z.array(z.string().min(1)),
      excludedHolidays: z.string().optional(),
      note: z.string().min(1),
    })
    .optional(),
  inputUsdPerMillion: z.number().nonnegative(),
  outputUsdPerMillion: z.number().nonnegative(),
  cachedInputRead: tokenPriceFieldSchema,
  cacheWrite: cacheWritePricingSchema,
  cacheStorage: cacheStoragePriceFieldSchema,
  executionModes: z.object({
    batchApi: batchExecutionModeSchema,
    background: backgroundExecutionModeSchema.optional(),
    spot: spotExecutionModeSchema.optional(),
    flex: flexExecutionModeSchema.optional(),
    priorityOrFast: priorityOrFastModeSchema.optional(),
  }),
  regionalSurcharges: z.array(
    z.object({
      regionScope: z.string().min(1),
      multiplier: z.number().positive(),
      note: z.string().min(1),
    }),
  ),
  verificationStatus: z.literal('verified'),
  sourceUrls: z.array(z.url()).min(1),
  verifiedAt: z.string().min(1),
})

const unverifiedScheduleLimitationSchema = z.object({
  limitationId: z.string().min(1),
  summary: z.string().min(1),
  affectedArea: z.string().min(1),
  effectiveDateIfConfirmed: z.string().nullable(),
  claimedChange: z.string().min(1),
  verificationStatus: z.literal('not_verified'),
  excludedFromDeterministicCalculations: z.literal(true),
  sourceUrls: z.array(z.url()).min(1),
  recordedAt: z.string().min(1),
})

const benchmarkObservationSchema = z.object({
  benchmarkName: z.string().min(1),
  modelSnapshotEvaluated: z.string().min(1),
  scoreDisplay: z.string().min(1),
  numericScore: z.number(),
  unit: z.enum(['percentage', 'elo_rating', 'score']),
  evaluationDate: z.string().min(1),
  evaluationHarness: z.string().min(1),
  sourceAttribution: z.enum(['independent', 'provider_reported']),
  sourceUrl: z.url(),
  notes: z.string().optional(),
})

const taskEvidenceRecordSchema = z
  .object({
    taskCategory: z.enum(CATALOG_TASK_CATEGORIES),
    evidenceStatus: z.enum(EVIDENCE_STATUSES),
    calibrationStatus: z.enum(CALIBRATION_STATUSES),
    recommendationEligibility: z.enum(CROSS_MODEL_RECOMMENDATION_ELIGIBILITIES),
    independentBenchmarks: z.array(benchmarkObservationSchema),
    providerReportedBenchmarks: z.array(benchmarkObservationSchema),
    rationale: z.string().min(1),
  })
  .superRefine((record, ctx) => {
    for (const obs of record.independentBenchmarks) {
      if (obs.sourceAttribution !== 'independent') {
        ctx.addIssue({
          code: 'custom',
          message: 'independentBenchmarks must only contain independent observations.',
        })
      }
    }
    for (const obs of record.providerReportedBenchmarks) {
      if (obs.sourceAttribution !== 'provider_reported') {
        ctx.addIssue({
          code: 'custom',
          message: 'providerReportedBenchmarks must only contain provider_reported observations.',
        })
      }
    }

    if (record.taskCategory === 'other_unclassified') {
      if (
        record.independentBenchmarks.length > 0 ||
        record.providerReportedBenchmarks.length > 0
      ) {
        ctx.addIssue({
          code: 'custom',
          message: 'other_unclassified must never contain benchmark evidence.',
        })
      }
      if (
        record.evidenceStatus !== 'missing_evidence' &&
        record.evidenceStatus !== 'blocked_lifecycle'
      ) {
        ctx.addIssue({
          code: 'custom',
          message: 'other_unclassified evidenceStatus must be missing_evidence or blocked_lifecycle.',
        })
      }
      if (
        record.recommendationEligibility !== 'blocked_missing_evidence' &&
        record.recommendationEligibility !== 'blocked_lifecycle'
      ) {
        ctx.addIssue({
          code: 'custom',
          message:
            'other_unclassified recommendationEligibility must be blocked_missing_evidence or blocked_lifecycle.',
        })
      }
    }

    const allObs = [...record.independentBenchmarks, ...record.providerReportedBenchmarks]
    for (const obs of allObs) {
      const lowerName = obs.benchmarkName.toLowerCase()
      if (lowerName.includes('terminal-bench') && record.taskCategory !== 'terminal_agentic_coding') {
        ctx.addIssue({
          code: 'custom',
          message: 'Terminal-Bench evidence must map exclusively to terminal_agentic_coding.',
        })
      }
      if (
        (lowerName.includes('gpqa') || lowerName.includes('hle-diamond')) &&
        record.taskCategory !== 'reasoning'
      ) {
        ctx.addIssue({
          code: 'custom',
          message: 'GPQA / HLE-Diamond evidence must map exclusively to reasoning.',
        })
      }
      if (
        (lowerName.includes('swe') ||
          lowerName.includes('frontierswe') ||
          lowerName.includes('cursorbench') ||
          lowerName.includes('frontiercode') ||
          lowerName.includes('codeforces')) &&
        record.taskCategory !== 'code_generation'
      ) {
        ctx.addIssue({
          code: 'custom',
          message: 'Coding benchmarks must map exclusively to code_generation.',
        })
      }
    }
  })

const taskEvidenceMapSchema = z
  .object({
    chat: taskEvidenceRecordSchema,
    classification_extraction: taskEvidenceRecordSchema,
    summarization: taskEvidenceRecordSchema,
    code_generation: taskEvidenceRecordSchema,
    rag_qa: taskEvidenceRecordSchema,
    reasoning: taskEvidenceRecordSchema,
    terminal_agentic_coding: taskEvidenceRecordSchema,
    other_unclassified: taskEvidenceRecordSchema,
  })
  .superRefine((map, ctx) => {
    for (const category of CATALOG_TASK_CATEGORIES) {
      if (map[category].taskCategory !== category) {
        ctx.addIssue({
          code: 'custom',
          message: `Task evidence key ${category} does not match nested taskCategory ${map[category].taskCategory}.`,
        })
      }
    }
  })

export const modelCatalogEntrySchema = z
  .object({
    catalogId: z.string().min(1),
    provider: z.enum(CATALOG_PROVIDERS),
    providerName: z.string().min(1),
    apiPlatform: z.string().min(1),
    apiModelId: z.string().min(1),
    modelVersionTag: z.string().min(1).nullable(),
    apiAliases: z.array(z.string().min(1)),
    displayName: z.string().min(1),
    providerCatalogPosition: z.enum(PROVIDER_CATALOG_POSITIONS),
    lifecycleStatus: z.enum(LIFECYCLE_STATUSES),
    deprecatedAt: z.string().nullable(),
    shutdownAt: z.string().nullable(),
    replacementModelId: z.string().nullable(),
    eligibleForActiveRecommendations: z.boolean(),
    accessTierRestriction: z.string().min(1),
    contextWindowTokens: z.number().int().positive().nullable(),
    maxOutputTokens: z.number().int().positive().nullable(),
    modalities: z.array(z.string().min(1)).min(1),
    currency: z.literal('USD'),
    pricingUnit: z.literal('per_1m_tokens'),
    pricingSchedules: z.array(pricingScheduleSchema).min(1),
    unverifiedScheduleLimitations: z.array(unverifiedScheduleLimitationSchema),
    pricingConditionsSummary: z.string().min(1),
    cachingPolicy: z.object({
      implicitCaching: z.object({
        supported: z.union([z.boolean(), z.literal('not_documented')]),
        minimumTokens: z.number().int().positive().optional(),
        defaultTtl: z.string().min(1).optional(),
        note: z.string().min(1),
      }),
      explicitCaching: z.object({
        supported: z.union([z.boolean(), z.literal('not_documented')]),
        minimumTokens: z.number().int().positive().optional(),
        defaultTtl: z.string().min(1).optional(),
        note: z.string().min(1),
      }),
    }),
    taskEvidence: taskEvidenceMapSchema,
    compositeBenchmarks: z.array(
      z.object({
        benchmarkName: z.string().min(1),
        modelSnapshotEvaluated: z.string().min(1),
        scoreDisplay: z.string().min(1),
        numericScore: z.number(),
        unit: z.enum(['percentage', 'score']),
        evaluationDate: z.string().min(1),
        evaluationHarness: z.string().min(1),
        sourceAttribution: z.enum(['independent', 'provider_reported']),
        sourceUrl: z.url(),
        canProofIndividualTaskCategory: z.literal(false),
        excludedReason: z.string().min(1),
      }),
    ),
    provenanceSources: z
      .array(
        z.object({
          role: z.enum(PROVENANCE_ROLES),
          label: z.string().min(1),
          url: z.url(),
          verifiedAt: z.string().min(1),
        }),
      )
      .min(1),
    researchedAt: z.string().min(1),
  })
  .superRefine((entry, ctx) => {
    if (entry.lifecycleStatus !== 'active') {
      if (entry.eligibleForActiveRecommendations) {
        ctx.addIssue({
          code: 'custom',
          message: `${entry.catalogId} has lifecycleStatus=${entry.lifecycleStatus} and must not be eligibleForActiveRecommendations.`,
        })
      }
      for (const category of CATALOG_TASK_CATEGORIES) {
        const rec = entry.taskEvidence[category]
        if (
          rec.evidenceStatus !== 'blocked_lifecycle' ||
          rec.recommendationEligibility !== 'blocked_lifecycle'
        ) {
          ctx.addIssue({
            code: 'custom',
            message: `${entry.catalogId} (${entry.lifecycleStatus}) must block all task categories via blocked_lifecycle.`,
          })
        }
      }
    }
  })

export const modelCatalogCollectionSchema = z.array(modelCatalogEntrySchema).superRefine((entries, ctx) => {
  const catalogIds = new Set<string>()
  const providerModelPairs = new Set<string>()

  for (const entry of entries) {
    if (catalogIds.has(entry.catalogId)) {
      ctx.addIssue({
        code: 'custom',
        message: `Duplicate catalogId detected: ${entry.catalogId}`,
      })
    }
    catalogIds.add(entry.catalogId)

    const pair = `${entry.provider}::${entry.apiModelId}`
    if (providerModelPairs.has(pair)) {
      ctx.addIssue({
        code: 'custom',
        message: `Duplicate (provider, apiModelId) detected: ${pair}`,
      })
    }
    providerModelPairs.add(pair)
  }
})

export const providerCoverageSummarySchema = z.object({
  provider: z.enum(CATALOG_PROVIDERS),
  providerName: z.string().min(1),
  primaryAssignmentRole: z.enum(['primary_six', 'legacy_milestone_1_compatibility']),
  coverageStatus: z.enum([
    'complete_3_tiers',
    'incomplete_documented_gap',
    'legacy_partial_compatibility',
  ]),
  tiersPresent: z.array(z.enum(PROVIDER_CATALOG_POSITIONS)).min(1),
  activeRecommendedModelCount: z.number().int().nonnegative(),
  blockedOrNonRecommendedCount: z.number().int().nonnegative(),
  unresolvedGaps: z.array(z.string().min(1)),
  excludedModels: z.array(
    z.object({
      provider: z.enum(CATALOG_PROVIDERS),
      apiModelId: z.string().min(1),
      displayName: z.string().min(1),
      status: z.enum([
        'retired',
        'retiring_imminently',
        'deprecated_excluded',
        'unverified_pricing_or_id',
      ]),
      deprecatedAt: z.string().nullable(),
      shutdownAt: z.string().nullable(),
      exclusionReason: z.string().min(1),
      sourceUrl: z.url(),
    }),
  ),
  notes: z.string().min(1),
})

function buildMissingOrBlockedTaskEvidence(
  mode: 'missing' | 'blocked_lifecycle',
  blockedReason?: string,
): Record<CatalogTaskCategory, TaskEvidenceRecord> {
  const entries = CATALOG_TASK_CATEGORIES.map((taskCategory): [CatalogTaskCategory, TaskEvidenceRecord] => {
    if (mode === 'blocked_lifecycle') {
      return [
        taskCategory,
        {
          taskCategory,
          evidenceStatus: 'blocked_lifecycle',
          calibrationStatus: 'uncalibrated_raw_scores_only',
          recommendationEligibility: 'blocked_lifecycle',
          independentBenchmarks: [],
          providerReportedBenchmarks: [],
          rationale:
            blockedReason ??
            'Blocked from active recommendations due to model lifecycle status (deprecated, preview, or restricted).',
        },
      ]
    }

    return [
      taskCategory,
      {
        taskCategory,
        evidenceStatus: 'missing_evidence',
        calibrationStatus: 'uncalibrated_raw_scores_only',
        recommendationEligibility: 'blocked_missing_evidence',
        independentBenchmarks: [],
        providerReportedBenchmarks: [],
        rationale:
          taskCategory === 'other_unclassified'
            ? 'Unclassified workload category (other_unclassified). Never mapped to chat and never eligible for benchmark-based automatic cross-model recommendations.'
            : `No directly verified benchmark evaluation for ${taskCategory} under Milestone 2 attribution rules.`,
      },
    ]
  })

  return Object.fromEntries(entries) as Record<CatalogTaskCategory, TaskEvidenceRecord>
}

function buildTaskEvidenceWithOverrides(
  overrides: Partial<
    Record<
      Exclude<CatalogTaskCategory, 'other_unclassified'>,
      {
        independentBenchmarks?: BenchmarkObservation[]
        providerReportedBenchmarks?: BenchmarkObservation[]
        rationale: string
      }
    >
  >,
): Record<CatalogTaskCategory, TaskEvidenceRecord> {
  const base = buildMissingOrBlockedTaskEvidence('missing')

  for (const [key, override] of Object.entries(overrides)) {
    const category = key as Exclude<CatalogTaskCategory, 'other_unclassified'>
    const independentBenchmarks = override?.independentBenchmarks ?? []
    const providerReportedBenchmarks = override?.providerReportedBenchmarks ?? []

    if (independentBenchmarks.length > 0) {
      base[category] = {
        taskCategory: category,
        evidenceStatus: 'independent_evidence',
        calibrationStatus: 'uncalibrated_raw_scores_only',
        recommendationEligibility: 'not_approved_uncalibrated',
        independentBenchmarks,
        providerReportedBenchmarks,
        rationale: override?.rationale ?? base[category].rationale,
      }
    } else if (providerReportedBenchmarks.length > 0) {
      base[category] = {
        taskCategory: category,
        evidenceStatus: 'provider_reported_evidence',
        calibrationStatus: 'uncalibrated_raw_scores_only',
        recommendationEligibility: 'not_approved_provider_only_uncalibrated',
        independentBenchmarks: [],
        providerReportedBenchmarks,
        rationale: override?.rationale ?? base[category].rationale,
      }
    }
  }

  return base
}

function openaiDualThresholdSchedules(params: {
  baseId: string
  stdInput: number
  stdOutput: number
  stdCached: number
  stdWrite30m: number
  stdWrite12h: number
  sourceUrls: string[]
}): PricingSchedule[] {
  const longInput = Number((params.stdInput * 2).toFixed(4))
  const longOutput = Number((params.stdOutput * 1.5).toFixed(4))
  const longCached = Number((params.stdCached * 2).toFixed(4))
  const longWrite30m = Number((params.stdWrite30m * 2).toFixed(4))
  const longWrite12h = Number((params.stdWrite12h * 2).toFixed(4))

  const sharedExecutionModes = {
    batchApi: {
      status: 'available' as const,
      discountFraction: 0.5,
      inputMultiplier: 0.5,
      outputMultiplier: 0.5,
      discountAppliesToCacheReads: 'not_documented' as const,
      stacksWithCaching: 'not_documented' as const,
      completionWindow: '24h',
      note: 'OpenAI Batch API provides 50% discount vs. standard input/output rates.',
    },
    background: {
      status: 'available' as const,
      windows: [
        { windowLabel: '2-hour background completion window', discountFraction: 0.3 },
        { windowLabel: '8-hour background completion window', discountFraction: 0.4 },
      ],
      note: 'Eligible asynchronous background workloads receive 30% (2h) or 40% (8h) below standard rates.',
    },
    priorityOrFast: {
      status: 'available' as const,
      modeName: 'fast' as const,
      inputUsdPerMillion: Number((params.stdInput * 2).toFixed(4)),
      cachedInputRead: {
        status: 'not_documented' as const,
        reason: 'Fast mode multiplier on cached read rates not itemized separately.',
      },
      outputUsdPerMillion: Number((params.stdOutput * 2).toFixed(4)),
      note: 'OpenAI Fast mode bills at 2x standard rates (base tier reference).',
    },
  }

  const sharedRegional = [
    {
      regionScope: 'Regional / US or EU data residency',
      multiplier: 1.1,
      note: '+10% surcharge applies to regional residency inference endpoints.',
    },
  ]

  return [
    {
      scheduleId: `${params.baseId}-std-lte-272k`,
      label: 'Standard Context (<=272K whole-request input tokens)',
      effectiveFrom: null,
      effectiveUntil: null,
      conditionType: 'context_threshold',
      contextThreshold: {
        thresholdTokens: 272_000,
        comparison: 'lte',
        scope: 'whole_request_input_including_cache',
        note: 'Whole request input <=272K tokens; exceeding 272K triggers long-context rerating for the entire request.',
      },
      inputUsdPerMillion: params.stdInput,
      outputUsdPerMillion: params.stdOutput,
      cachedInputRead: {
        status: 'priced',
        usdPerMillionTokens: params.stdCached,
      },
      cacheWrite: {
        behavior: 'explicit_tier_rate',
        ttlTiers: [
          {
            ttlLabel: '30m retention',
            price: { status: 'priced', usdPerMillionTokens: params.stdWrite30m },
          },
          {
            ttlLabel: '12h retention',
            price: { status: 'priced', usdPerMillionTokens: params.stdWrite12h },
          },
        ],
        note: 'OpenAI GPT-6 prompt caching defines explicit 30m and 12h cache-write rates.',
      },
      cacheStorage: {
        status: 'not_documented',
        reason: 'OpenAI pricing documents TTL write tiers without a separate passive per-hour storage fee.',
      },
      executionModes: sharedExecutionModes,
      regionalSurcharges: sharedRegional,
      verificationStatus: 'verified',
      sourceUrls: params.sourceUrls,
      verifiedAt: CATALOG_RESEARCH_DATE,
    },
    {
      scheduleId: `${params.baseId}-long-gt-272k`,
      label: 'Long Context (>272K whole-request input tokens)',
      effectiveFrom: null,
      effectiveUntil: null,
      conditionType: 'context_threshold',
      contextThreshold: {
        thresholdTokens: 272_000,
        comparison: 'gt',
        scope: 'whole_request_input_including_cache',
        note: 'Whole-request pricing cliff >272K tokens: 2x input/cached/write rates and 1.5x output rate.',
      },
      inputUsdPerMillion: longInput,
      outputUsdPerMillion: longOutput,
      cachedInputRead: {
        status: 'priced',
        usdPerMillionTokens: longCached,
      },
      cacheWrite: {
        behavior: 'explicit_tier_rate',
        ttlTiers: [
          {
            ttlLabel: '30m retention (>272K)',
            price: { status: 'priced', usdPerMillionTokens: longWrite30m },
          },
          {
            ttlLabel: '12h retention (>272K)',
            price: { status: 'priced', usdPerMillionTokens: longWrite12h },
          },
        ],
        note: 'Long-context cache-write rates scale 2x above 272K input tokens.',
      },
      cacheStorage: {
        status: 'not_documented',
        reason: 'OpenAI pricing documents TTL write tiers without a separate passive per-hour storage fee.',
      },
      executionModes: {
        ...sharedExecutionModes,
        priorityOrFast: {
          status: 'available',
          modeName: 'fast',
          inputUsdPerMillion: Number((longInput * 2).toFixed(4)),
          cachedInputRead: {
            status: 'not_documented',
            reason: 'Fast mode long-context cached read multiplier not separately itemized.',
          },
          outputUsdPerMillion: Number((longOutput * 2).toFixed(4)),
          note: 'OpenAI Fast mode bills at 2x active context tier rates.',
        },
      },
      regionalSurcharges: sharedRegional,
      verificationStatus: 'verified',
      sourceUrls: params.sourceUrls,
      verifiedAt: CATALOG_RESEARCH_DATE,
    },
  ]
}

const OPENAI_PRICING_URL = 'https://developers.openai.com/api/docs/pricing'
const OPENAI_DEPRECATIONS_URL = 'https://developers.openai.com/api/docs/deprecations'
const OPENAI_GPT63_ASTRA_URL = 'https://openai.com/index/introducing-gpt-6-3-astra'
const OPENAI_GPT62_SOL_GPQA_URL =
  'https://openai.com/index/introducing-gpt-6-2-astra-and-sol'

const ANTHROPIC_PRICING_URL = 'https://platform.claude.com/docs/pricing'
const ANTHROPIC_OPUS_55_URL = 'https://www.anthropic.com/news/claude-opus-5-5'
const ANTHROPIC_SONNET_55_URL = 'https://www.anthropic.com/news/claude-sonnet-5-5'

const GOOGLE_PRICING_URL = 'https://ai.google.dev/gemini-api/docs/pricing'
const GOOGLE_MODELS_URL = 'https://ai.google.dev/gemini-api/docs/models'

const MISTRAL_PRICING_URL = 'https://mistral.ai/pricing'
const MISTRAL_MODELS_DOC_URL = 'https://docs.mistral.ai/getting-started/models/models_overview/'
const MISTRAL_DEPRECATIONS_URL = 'https://docs.mistral.ai/getting-started/models/deprecations/'

const DEEPSEEK_PRICING_URL = 'https://api-docs.deepseek.com/quick_start/pricing'
const DEEPSEEK_V41_FLASH_CARD_URL = 'https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash'

const FIREWORKS_PRICING_URL = 'https://fireworks.ai/pricing'
const FIREWORKS_SPOT_FLEX_URL = 'https://docs.fireworks.ai/guides/ondemand-deployments'

const TOGETHER_PRICING_URL = 'https://www.together.ai/pricing'

const GEMINI_4_UNVERIFIED_CACHE_WRITE_LIMITATION = {
  limitationId: 'gemini-4-unverified-2027-01-12-cache-write-notice',
  summary:
    'Secondary reports mention a 1.25x explicit cache-write fee effective 2027-01-12 on Gemini 4 models, not directly confirmed on canonical ai.google.dev/gemini-api/docs/pricing.',
  affectedArea: 'cacheWrite',
  effectiveDateIfConfirmed: '2027-01-12',
  claimedChange: '1.25x base input rate for explicit cache writes with 5-minute default TTL.',
  verificationStatus: 'not_verified' as const,
  excludedFromDeterministicCalculations: true as const,
  sourceUrls: [GOOGLE_PRICING_URL],
  recordedAt: CATALOG_RESEARCH_DATE,
}

export const MODEL_CATALOG: ModelCatalogEntry[] = [
  // ========================
  // 1. OPENAI (5 models)
  // ========================
  {
    catalogId: 'openai:gpt-6.3-astra',
    provider: 'openai',
    providerName: 'OpenAI',
    apiPlatform: 'OpenAI API',
    apiModelId: 'gpt-6.3-astra',
    modelVersionTag: '6.3',
    apiAliases: [],
    displayName: 'GPT-6.3 Astra',
    providerCatalogPosition: 'flagship',
    lifecycleStatus: 'active',
    deprecatedAt: null,
    shutdownAt: null,
    replacementModelId: null,
    eligibleForActiveRecommendations: true,
    accessTierRestriction: 'General Availability (Paid API)',
    contextWindowTokens: 1_050_000,
    maxOutputTokens: null,
    modalities: ['text', 'image', 'audio', 'video'],
    currency: 'USD',
    pricingUnit: 'per_1m_tokens',
    pricingSchedules: openaiDualThresholdSchedules({
      baseId: 'openai-gpt-6-3-astra',
      stdInput: 8.0,
      stdOutput: 40.0,
      stdCached: 0.4,
      stdWrite30m: 10.0,
      stdWrite12h: 20.0,
      sourceUrls: [OPENAI_PRICING_URL, OPENAI_GPT63_ASTRA_URL],
    }),
    unverifiedScheduleLimitations: [],
    pricingConditionsSummary:
      'Whole-request >272K context cliff (2x input/cached/write, 1.5x output); Batch 50% off; Background -30% (2h) / -40% (8h); Fast 2x; Regional +10%.',
    cachingPolicy: {
      implicitCaching: {
        supported: true,
        note: 'Automatic prefix cache read discount ($0.40/1M <=272K; $0.80/1M >272K).',
      },
      explicitCaching: {
        supported: true,
        defaultTtl: '30m / 12h retention tiers',
        note: 'Explicit cache write tiers priced at $10.00 (30m) and $20.00 (12h) <=272K.',
      },
    },
    taskEvidence: buildTaskEvidenceWithOverrides({
      terminal_agentic_coding: {
        providerReportedBenchmarks: [
          {
            benchmarkName: 'Terminal-Bench 4.1',
            modelSnapshotEvaluated: 'gpt-6.3-astra',
            scoreDisplay: '67.3%',
            numericScore: 67.3,
            unit: 'percentage',
            evaluationDate: '2026-12-11',
            evaluationHarness: 'OpenAI Terminal-Bench 4.1 evaluation harness',
            sourceAttribution: 'provider_reported',
            sourceUrl: OPENAI_GPT63_ASTRA_URL,
            notes:
              'Mapped strictly to terminal_agentic_coding (terminal/CLI agentic coding), not general multi-step agent workflows.',
          },
        ],
        rationale:
          'Provider-reported Terminal-Bench 4.1 (67.3%) on terminal_agentic_coding; uncalibrated raw score.',
      },
    }),
    compositeBenchmarks: [
      {
        benchmarkName: 'Vals Index',
        modelSnapshotEvaluated: 'openai_gpt-6.3-astra',
        scoreDisplay: '71.74%',
        numericScore: 71.74,
        unit: 'percentage',
        evaluationDate: '2026-12-15',
        evaluationHarness: 'Vals AI composite enterprise benchmark suite',
        sourceAttribution: 'independent',
        sourceUrl: 'https://www.vals.ai/models/openai_gpt-6.3-astra',
        canProofIndividualTaskCategory: false,
        excludedReason:
          'Multi-domain composite index; must never be mapped to terminal_agentic_coding or used as proof of any single task category.',
      },
    ],
    provenanceSources: [
      { role: 'pricing', label: 'OpenAI API Pricing', url: OPENAI_PRICING_URL, verifiedAt: CATALOG_RESEARCH_DATE },
      {
        role: 'benchmark_evidence',
        label: 'Introducing GPT-6.3 Astra',
        url: OPENAI_GPT63_ASTRA_URL,
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
      {
        role: 'benchmark_evidence',
        label: 'Vals AI — GPT-6.3 Astra Composite Index',
        url: 'https://www.vals.ai/models/openai_gpt-6.3-astra',
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    researchedAt: CATALOG_RESEARCH_DATE,
  },
  {
    catalogId: 'openai:gpt-6.2-sol',
    provider: 'openai',
    providerName: 'OpenAI',
    apiPlatform: 'OpenAI API',
    apiModelId: 'gpt-6.2-sol',
    modelVersionTag: '6.2',
    apiAliases: [],
    displayName: 'GPT-6.2 Sol',
    providerCatalogPosition: 'mid_tier',
    lifecycleStatus: 'active',
    deprecatedAt: null,
    shutdownAt: null,
    replacementModelId: null,
    eligibleForActiveRecommendations: true,
    accessTierRestriction: 'General Availability (Paid API)',
    contextWindowTokens: 1_050_000,
    maxOutputTokens: null,
    modalities: ['text', 'image'],
    currency: 'USD',
    pricingUnit: 'per_1m_tokens',
    pricingSchedules: openaiDualThresholdSchedules({
      baseId: 'openai-gpt-6-2-sol',
      stdInput: 2.0,
      stdOutput: 10.0,
      stdCached: 0.1,
      stdWrite30m: 2.5,
      stdWrite12h: 5.0,
      sourceUrls: [OPENAI_PRICING_URL],
    }),
    unverifiedScheduleLimitations: [],
    pricingConditionsSummary:
      'Whole-request >272K context cliff (2x input/cached/write, 1.5x output); Batch 50% off; Background -30%/-40%; Fast 2x; Regional +10%.',
    cachingPolicy: {
      implicitCaching: { supported: true, note: 'Cached read $0.10/1M <=272K; $0.20/1M >272K.' },
      explicitCaching: {
        supported: true,
        defaultTtl: '30m / 12h retention tiers',
        note: 'Write tiers $2.50 (30m) and $5.00 (12h) <=272K.',
      },
    },
    taskEvidence: buildTaskEvidenceWithOverrides({
      reasoning: {
        providerReportedBenchmarks: [
          {
            benchmarkName: 'GPQA Diamond (no tools)',
            modelSnapshotEvaluated: 'gpt-6.2-sol',
            scoreDisplay: '96.0%',
            numericScore: 96.0,
            unit: 'percentage',
            evaluationDate: '2026-11-17',
            evaluationHarness: 'OpenAI system card evaluation (no external tools)',
            sourceAttribution: 'provider_reported',
            sourceUrl: OPENAI_GPT62_SOL_GPQA_URL,
          },
        ],
        rationale: 'Provider-reported GPQA Diamond (96.0%) on reasoning; uncalibrated raw score.',
      },
    }),
    compositeBenchmarks: [],
    provenanceSources: [
      { role: 'pricing', label: 'OpenAI API Pricing', url: OPENAI_PRICING_URL, verifiedAt: CATALOG_RESEARCH_DATE },
      {
        role: 'benchmark_evidence',
        label: 'OpenAI GPT-6.2 System Evaluation',
        url: OPENAI_GPT62_SOL_GPQA_URL,
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    researchedAt: CATALOG_RESEARCH_DATE,
  },
  {
    catalogId: 'openai:gpt-6.1-terra',
    provider: 'openai',
    providerName: 'OpenAI',
    apiPlatform: 'OpenAI API',
    apiModelId: 'gpt-6.1-terra',
    modelVersionTag: '6.1',
    apiAliases: [],
    displayName: 'GPT-6.1 Terra',
    providerCatalogPosition: 'mid_tier',
    lifecycleStatus: 'active',
    deprecatedAt: null,
    shutdownAt: null,
    replacementModelId: null,
    eligibleForActiveRecommendations: true,
    accessTierRestriction: 'General Availability (Paid API)',
    contextWindowTokens: 1_050_000,
    maxOutputTokens: null,
    modalities: ['text', 'image'],
    currency: 'USD',
    pricingUnit: 'per_1m_tokens',
    pricingSchedules: openaiDualThresholdSchedules({
      baseId: 'openai-gpt-6-1-terra',
      stdInput: 1.0,
      stdOutput: 5.0,
      stdCached: 0.05,
      stdWrite30m: 1.25,
      stdWrite12h: 2.5,
      sourceUrls: [OPENAI_PRICING_URL],
    }),
    unverifiedScheduleLimitations: [],
    pricingConditionsSummary:
      'Whole-request >272K context cliff (2x input/cached/write, 1.5x output); Batch 50% off; Background -30%/-40%; Fast 2x; Regional +10%.',
    cachingPolicy: {
      implicitCaching: { supported: true, note: 'Cached read $0.05/1M <=272K; $0.10/1M >272K.' },
      explicitCaching: {
        supported: true,
        defaultTtl: '30m / 12h retention tiers',
        note: 'Write tiers $1.25 (30m) and $2.50 (12h) <=272K.',
      },
    },
    taskEvidence: buildMissingOrBlockedTaskEvidence('missing'),
    compositeBenchmarks: [],
    provenanceSources: [
      { role: 'pricing', label: 'OpenAI API Pricing', url: OPENAI_PRICING_URL, verifiedAt: CATALOG_RESEARCH_DATE },
    ],
    researchedAt: CATALOG_RESEARCH_DATE,
  },
  {
    catalogId: 'openai:gpt-6-luna',
    provider: 'openai',
    providerName: 'OpenAI',
    apiPlatform: 'OpenAI API',
    apiModelId: 'gpt-6-luna',
    modelVersionTag: '6.0',
    apiAliases: [],
    displayName: 'GPT-6 Luna',
    providerCatalogPosition: 'small_low_cost',
    lifecycleStatus: 'active',
    deprecatedAt: null,
    shutdownAt: null,
    replacementModelId: null,
    eligibleForActiveRecommendations: true,
    accessTierRestriction: 'General Availability (Paid API)',
    contextWindowTokens: 1_050_000,
    maxOutputTokens: null,
    modalities: ['text', 'image'],
    currency: 'USD',
    pricingUnit: 'per_1m_tokens',
    pricingSchedules: openaiDualThresholdSchedules({
      baseId: 'openai-gpt-6-luna',
      stdInput: 0.1,
      stdOutput: 0.5,
      stdCached: 0.01,
      stdWrite30m: 0.125,
      stdWrite12h: 0.25,
      sourceUrls: [OPENAI_PRICING_URL],
    }),
    unverifiedScheduleLimitations: [],
    pricingConditionsSummary:
      'Whole-request >272K context cliff (2x input/cached/write, 1.5x output); Batch 50% off; Background -30%/-40%; Fast 2x; Regional +10%.',
    cachingPolicy: {
      implicitCaching: { supported: true, note: 'Cached read $0.01/1M <=272K; $0.02/1M >272K.' },
      explicitCaching: {
        supported: true,
        defaultTtl: '30m / 12h retention tiers',
        note: 'Write tiers $0.125 (30m) and $0.25 (12h) <=272K.',
      },
    },
    taskEvidence: buildMissingOrBlockedTaskEvidence('missing'),
    compositeBenchmarks: [],
    provenanceSources: [
      { role: 'pricing', label: 'OpenAI API Pricing', url: OPENAI_PRICING_URL, verifiedAt: CATALOG_RESEARCH_DATE },
    ],
    researchedAt: CATALOG_RESEARCH_DATE,
  },
  {
    catalogId: 'openai:gpt-4.1',
    provider: 'openai',
    providerName: 'OpenAI',
    apiPlatform: 'OpenAI API',
    apiModelId: 'gpt-4.1',
    modelVersionTag: 'gpt-4.1-2025-04-14',
    apiAliases: ['gpt-4.1-2025-04-14'],
    displayName: 'GPT-4.1 (Deprecated Legacy)',
    providerCatalogPosition: 'legacy_baseline',
    lifecycleStatus: 'deprecated',
    deprecatedAt: '2026-10-14',
    shutdownAt: '2027-01-14',
    replacementModelId: 'gpt-6-luna',
    eligibleForActiveRecommendations: false,
    accessTierRestriction: 'Deprecated (existing callers only until 2027-01-14 shutdown)',
    contextWindowTokens: 1_047_576,
    maxOutputTokens: 32_768,
    modalities: ['text', 'image'],
    currency: 'USD',
    pricingUnit: 'per_1m_tokens',
    pricingSchedules: [
      {
        scheduleId: 'openai-gpt-4-1-legacy',
        label: 'Legacy Standard Rate (scheduled shutdown 2027-01-14)',
        effectiveFrom: '2025-04-14',
        effectiveUntil: '2027-01-14',
        conditionType: 'standard',
        inputUsdPerMillion: 2.0,
        outputUsdPerMillion: 8.0,
        cachedInputRead: {
          status: 'not_verified',
          reason: 'Legacy cache read rates show $0.50-$0.75/1M variance across snapshots prior to shutdown.',
        },
        cacheWrite: {
          behavior: 'not_supported',
          ttlTiers: [],
          note: 'No explicit prompt cache-write surcharge tier on gpt-4.1.',
        },
        cacheStorage: {
          status: 'not_documented',
          reason: 'No separate passive storage rate documented for gpt-4.1.',
        },
        executionModes: {
          batchApi: {
            status: 'available',
            discountFraction: 0.5,
            inputMultiplier: 0.5,
            outputMultiplier: 0.5,
            discountAppliesToCacheReads: 'not_documented',
            stacksWithCaching: 'not_documented',
            completionWindow: '24h',
            note: 'Batch API applies 50% discount while endpoint remains active.',
          },
        },
        regionalSurcharges: [],
        verificationStatus: 'verified',
        sourceUrls: [OPENAI_PRICING_URL, OPENAI_DEPRECATIONS_URL],
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    unverifiedScheduleLimitations: [],
    pricingConditionsSummary:
      'Deprecated 2026-10-14; scheduled shutdown 2027-01-14 (migration target: gpt-6-luna). Retained solely for baseline modeling.',
    cachingPolicy: {
      implicitCaching: {
        supported: true,
        note: 'Legacy implicit caching supported, but cached-read price variance unverified.',
      },
      explicitCaching: { supported: false, note: 'Explicit TTL cache write unsupported.' },
    },
    taskEvidence: buildMissingOrBlockedTaskEvidence(
      'blocked_lifecycle',
      'Deprecated model shutting down 2027-01-14; excluded from active recommendations.',
    ),
    compositeBenchmarks: [],
    provenanceSources: [
      { role: 'pricing', label: 'OpenAI API Pricing', url: OPENAI_PRICING_URL, verifiedAt: CATALOG_RESEARCH_DATE },
      {
        role: 'lifecycle_deprecation',
        label: 'OpenAI Deprecations Tracker',
        url: OPENAI_DEPRECATIONS_URL,
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    researchedAt: CATALOG_RESEARCH_DATE,
  },

  // ========================
  // 2. ANTHROPIC (3 models)
  // ========================
  {
    catalogId: 'anthropic:claude-opus-5-5',
    provider: 'anthropic',
    providerName: 'Anthropic',
    apiPlatform: 'Claude Developer Platform',
    apiModelId: 'claude-opus-5-5',
    modelVersionTag: '5.5',
    apiAliases: [],
    displayName: 'Claude Opus 5.5',
    providerCatalogPosition: 'flagship',
    lifecycleStatus: 'active',
    deprecatedAt: null,
    shutdownAt: null,
    replacementModelId: null,
    eligibleForActiveRecommendations: true,
    accessTierRestriction: 'General Availability (Paid API)',
    contextWindowTokens: 1_000_000,
    maxOutputTokens: null,
    modalities: ['text', 'image', 'pdf'],
    currency: 'USD',
    pricingUnit: 'per_1m_tokens',
    pricingSchedules: [
      {
        scheduleId: 'anthropic-claude-opus-5-5-std',
        label: 'Standard Rate',
        effectiveFrom: null,
        effectiveUntil: null,
        conditionType: 'standard',
        inputUsdPerMillion: 4.0,
        outputUsdPerMillion: 20.0,
        cachedInputRead: {
          status: 'priced',
          usdPerMillionTokens: 0.2,
        },
        cacheWrite: {
          behavior: 'explicit_tier_rate',
          ttlTiers: [
            { ttlLabel: '5m TTL write', price: { status: 'priced', usdPerMillionTokens: 5.0 } },
            { ttlLabel: '1h TTL write', price: { status: 'priced', usdPerMillionTokens: 8.0 } },
          ],
          note: 'Explicit 5m ($5.00/1M) and 1h ($8.00/1M) cache-write pricing covers retention.',
        },
        cacheStorage: {
          status: 'zero_price',
          usdPerMillionTokensPerHour: 0,
          reason: 'Anthropic cache-write multipliers cover TTL retention with zero passive hourly storage fee.',
        },
        executionModes: {
          batchApi: {
            status: 'available',
            discountFraction: 0.5,
            inputMultiplier: 0.5,
            outputMultiplier: 0.5,
            discountAppliesToCacheReads: true,
            stacksWithCaching: true,
            completionWindow: '24h',
            note: 'Message Batches API offers 50% discount and stacks with prompt caching.',
          },
          priorityOrFast: {
            status: 'available',
            modeName: 'fast',
            inputUsdPerMillion: 8.0,
            cachedInputRead: { status: 'priced', usdPerMillionTokens: 0.4 },
            outputUsdPerMillion: 40.0,
            note: 'Opus 5.5 Fast Mode bills at 2x standard rates ($8.00 in / $40.00 out).',
          },
        },
        regionalSurcharges: [
          {
            regionScope: 'US-only inference (inference_geo: "us")',
            multiplier: 1.1,
            note: '1.1x multiplier applies across token rates for US-only inference residency.',
          },
        ],
        verificationStatus: 'verified',
        sourceUrls: [ANTHROPIC_PRICING_URL, ANTHROPIC_OPUS_55_URL],
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    unverifiedScheduleLimitations: [],
    pricingConditionsSummary:
      'Prompt cache writes $5.00 (5m) / $8.00 (1h) with $0 passive storage; Batch 50% stacks with caching; Fast Mode 2x ($8/$40); US-only inference 1.1x.',
    cachingPolicy: {
      implicitCaching: { supported: false, note: 'Uses explicit cache_control breakpoints.' },
      explicitCaching: {
        supported: true,
        defaultTtl: '5m or 1h TTL',
        note: '5m and 1h TTL write pricing with $0.20/1M cache reads.',
      },
    },
    taskEvidence: buildTaskEvidenceWithOverrides({
      terminal_agentic_coding: {
        providerReportedBenchmarks: [
          {
            benchmarkName: 'Terminal-Bench 4.0',
            modelSnapshotEvaluated: 'claude-opus-5-5',
            scoreDisplay: '66.4%',
            numericScore: 66.4,
            unit: 'percentage',
            evaluationDate: '2026-11-24',
            evaluationHarness: 'Anthropic Terminal-Bench 4.0 evaluation (high/xhigh effort)',
            sourceAttribution: 'provider_reported',
            sourceUrl: ANTHROPIC_OPUS_55_URL,
            notes: 'Mapped strictly to terminal_agentic_coding.',
          },
        ],
        rationale:
          'Provider-reported Terminal-Bench 4.0 (66.4%) on terminal_agentic_coding; uncalibrated raw score.',
      },
    }),
    compositeBenchmarks: [],
    provenanceSources: [
      { role: 'pricing', label: 'Claude Platform Pricing Docs', url: ANTHROPIC_PRICING_URL, verifiedAt: CATALOG_RESEARCH_DATE },
      {
        role: 'benchmark_evidence',
        label: 'Anthropic Claude Opus 5.5 Announcement',
        url: ANTHROPIC_OPUS_55_URL,
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    researchedAt: CATALOG_RESEARCH_DATE,
  },
  {
    catalogId: 'anthropic:claude-sonnet-5-5',
    provider: 'anthropic',
    providerName: 'Anthropic',
    apiPlatform: 'Claude Developer Platform',
    apiModelId: 'claude-sonnet-5-5',
    modelVersionTag: '5.5',
    apiAliases: [],
    displayName: 'Claude Sonnet 5.5',
    providerCatalogPosition: 'mid_tier',
    lifecycleStatus: 'active',
    deprecatedAt: null,
    shutdownAt: null,
    replacementModelId: null,
    eligibleForActiveRecommendations: true,
    accessTierRestriction: 'General Availability (Paid API)',
    contextWindowTokens: 1_000_000,
    maxOutputTokens: null,
    modalities: ['text', 'image', 'pdf'],
    currency: 'USD',
    pricingUnit: 'per_1m_tokens',
    pricingSchedules: [
      {
        scheduleId: 'anthropic-claude-sonnet-5-5-std',
        label: 'Standard Rate',
        effectiveFrom: null,
        effectiveUntil: null,
        conditionType: 'standard',
        inputUsdPerMillion: 2.0,
        outputUsdPerMillion: 10.0,
        cachedInputRead: {
          status: 'priced',
          usdPerMillionTokens: 0.1,
        },
        cacheWrite: {
          behavior: 'explicit_tier_rate',
          ttlTiers: [
            { ttlLabel: '5m TTL write', price: { status: 'priced', usdPerMillionTokens: 2.5 } },
            { ttlLabel: '1h TTL write', price: { status: 'priced', usdPerMillionTokens: 4.0 } },
          ],
          note: 'Explicit 5m ($2.50/1M) and 1h ($4.00/1M) cache-write pricing covers retention.',
        },
        cacheStorage: {
          status: 'zero_price',
          usdPerMillionTokensPerHour: 0,
          reason: 'Anthropic cache-write multipliers cover TTL retention with zero passive hourly storage fee.',
        },
        executionModes: {
          batchApi: {
            status: 'available',
            discountFraction: 0.5,
            inputMultiplier: 0.5,
            outputMultiplier: 0.5,
            discountAppliesToCacheReads: true,
            stacksWithCaching: true,
            completionWindow: '24h',
            note: 'Message Batches API offers 50% discount and stacks with prompt caching.',
          },
        },
        regionalSurcharges: [
          {
            regionScope: 'US-only inference (inference_geo: "us")',
            multiplier: 1.1,
            note: '1.1x multiplier applies across token rates for US-only inference residency.',
          },
        ],
        verificationStatus: 'verified',
        sourceUrls: [ANTHROPIC_PRICING_URL, ANTHROPIC_SONNET_55_URL],
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    unverifiedScheduleLimitations: [],
    pricingConditionsSummary:
      'Prompt cache writes $2.50 (5m) / $4.00 (1h) with $0 passive storage; Batch 50% stacks with caching; US-only inference 1.1x.',
    cachingPolicy: {
      implicitCaching: { supported: false, note: 'Uses explicit cache_control breakpoints.' },
      explicitCaching: {
        supported: true,
        defaultTtl: '5m or 1h TTL',
        note: '5m and 1h TTL write pricing with $0.10/1M cache reads.',
      },
    },
    taskEvidence: buildTaskEvidenceWithOverrides({
      terminal_agentic_coding: {
        providerReportedBenchmarks: [
          {
            benchmarkName: 'Terminal-Bench 4.0',
            modelSnapshotEvaluated: 'claude-sonnet-5-5',
            scoreDisplay: '70.6%',
            numericScore: 70.6,
            unit: 'percentage',
            evaluationDate: '2026-12-03',
            evaluationHarness: 'Anthropic Terminal-Bench 4.0 evaluation harness',
            sourceAttribution: 'provider_reported',
            sourceUrl: ANTHROPIC_SONNET_55_URL,
            notes: 'Mapped strictly to terminal_agentic_coding.',
          },
        ],
        rationale:
          'Provider-reported Terminal-Bench 4.0 (70.6%) on terminal_agentic_coding; uncalibrated raw score.',
      },
    }),
    compositeBenchmarks: [],
    provenanceSources: [
      { role: 'pricing', label: 'Claude Platform Pricing Docs', url: ANTHROPIC_PRICING_URL, verifiedAt: CATALOG_RESEARCH_DATE },
      {
        role: 'benchmark_evidence',
        label: 'Anthropic Claude Sonnet 5.5 Announcement',
        url: ANTHROPIC_SONNET_55_URL,
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    researchedAt: CATALOG_RESEARCH_DATE,
  },
  {
    catalogId: 'anthropic:claude-haiku-5-5',
    provider: 'anthropic',
    providerName: 'Anthropic',
    apiPlatform: 'Claude Developer Platform',
    apiModelId: 'claude-haiku-5-5',
    modelVersionTag: '5.5',
    apiAliases: [],
    displayName: 'Claude Haiku 5.5',
    providerCatalogPosition: 'small_low_cost',
    lifecycleStatus: 'active',
    deprecatedAt: null,
    shutdownAt: null,
    replacementModelId: null,
    eligibleForActiveRecommendations: true,
    accessTierRestriction: 'General Availability (Paid API)',
    contextWindowTokens: 200_000,
    maxOutputTokens: null,
    modalities: ['text', 'image', 'pdf'],
    currency: 'USD',
    pricingUnit: 'per_1m_tokens',
    pricingSchedules: [
      {
        scheduleId: 'anthropic-claude-haiku-5-5-lte-100k',
        label: 'Standard Context (<=100K input tokens including cache)',
        effectiveFrom: null,
        effectiveUntil: null,
        conditionType: 'context_threshold',
        contextThreshold: {
          thresholdTokens: 100_000,
          comparison: 'lte',
          scope: 'whole_request_input_including_cache',
          note: 'Prompts <=100K tokens (including cache reads/writes) bill at $0.10/1M in, $0.50/1M out.',
        },
        inputUsdPerMillion: 0.1,
        outputUsdPerMillion: 0.5,
        cachedInputRead: {
          status: 'priced',
          usdPerMillionTokens: 0.01,
        },
        cacheWrite: {
          behavior: 'explicit_tier_rate',
          ttlTiers: [
            { ttlLabel: '5m TTL write (<=100K)', price: { status: 'priced', usdPerMillionTokens: 0.125 } },
            { ttlLabel: '1h TTL write (<=100K)', price: { status: 'priced', usdPerMillionTokens: 0.2 } },
          ],
          note: 'Explicit 5m ($0.125/1M) and 1h ($0.20/1M) cache-write pricing for prompts <=100K.',
        },
        cacheStorage: {
          status: 'zero_price',
          usdPerMillionTokensPerHour: 0,
          reason: 'Anthropic cache-write multipliers cover TTL retention with zero passive hourly storage fee.',
        },
        executionModes: {
          batchApi: {
            status: 'available',
            discountFraction: 0.5,
            inputMultiplier: 0.5,
            outputMultiplier: 0.5,
            discountAppliesToCacheReads: true,
            stacksWithCaching: true,
            completionWindow: '24h',
            note: 'Message Batches API offers 50% discount and stacks with prompt caching.',
          },
        },
        regionalSurcharges: [
          {
            regionScope: 'US-only inference (inference_geo: "us")',
            multiplier: 1.1,
            note: '1.1x multiplier applies across token rates for US-only inference residency.',
          },
        ],
        verificationStatus: 'verified',
        sourceUrls: [ANTHROPIC_PRICING_URL],
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
      {
        scheduleId: 'anthropic-claude-haiku-5-5-gt-100k',
        label: 'Long Context (>100K whole-request input tokens — 5x multiplier)',
        effectiveFrom: null,
        effectiveUntil: null,
        conditionType: 'context_threshold',
        contextThreshold: {
          thresholdTokens: 100_000,
          comparison: 'gt',
          scope: 'whole_request_input_including_cache',
          note: 'Prompts >100K tokens (including cache tokens) trigger 5x whole-request rates ($0.50 in / $2.50 out).',
        },
        inputUsdPerMillion: 0.5,
        outputUsdPerMillion: 2.5,
        cachedInputRead: {
          status: 'priced',
          usdPerMillionTokens: 0.05,
        },
        cacheWrite: {
          behavior: 'explicit_tier_rate',
          ttlTiers: [
            { ttlLabel: '5m TTL write (>100K)', price: { status: 'priced', usdPerMillionTokens: 0.625 } },
            { ttlLabel: '1h TTL write (>100K)', price: { status: 'priced', usdPerMillionTokens: 1.0 } },
          ],
          note: '5x whole-request multiplier applies to cache write tiers when >100K tokens.',
        },
        cacheStorage: {
          status: 'zero_price',
          usdPerMillionTokensPerHour: 0,
          reason: 'Anthropic cache-write multipliers cover TTL retention with zero passive hourly storage fee.',
        },
        executionModes: {
          batchApi: {
            status: 'available',
            discountFraction: 0.5,
            inputMultiplier: 0.5,
            outputMultiplier: 0.5,
            discountAppliesToCacheReads: true,
            stacksWithCaching: true,
            completionWindow: '24h',
            note: 'Message Batches API offers 50% discount on active context tier rates.',
          },
        },
        regionalSurcharges: [
          {
            regionScope: 'US-only inference (inference_geo: "us")',
            multiplier: 1.1,
            note: '1.1x multiplier applies across token rates for US-only inference residency.',
          },
        ],
        verificationStatus: 'verified',
        sourceUrls: [ANTHROPIC_PRICING_URL],
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    unverifiedScheduleLimitations: [],
    pricingConditionsSummary:
      '5x whole-request multiplier above 100K input tokens (including cache reads/writes); $0 passive storage; Batch 50%; US-only 1.1x.',
    cachingPolicy: {
      implicitCaching: { supported: false, note: 'Uses explicit cache_control breakpoints.' },
      explicitCaching: {
        supported: true,
        defaultTtl: '5m or 1h TTL',
        note: 'Cache reads scale from $0.01/1M (<=100K) to $0.05/1M (>100K).',
      },
    },
    taskEvidence: buildMissingOrBlockedTaskEvidence('missing'),
    compositeBenchmarks: [],
    provenanceSources: [
      { role: 'pricing', label: 'Claude Platform Pricing Docs', url: ANTHROPIC_PRICING_URL, verifiedAt: CATALOG_RESEARCH_DATE },
    ],
    researchedAt: CATALOG_RESEARCH_DATE,
  },

  // ======================================
  // 3. GOOGLE GEMINI DEVELOPER API (7 models)
  // ======================================
  {
    catalogId: 'google:gemini-4-carbon',
    provider: 'google',
    providerName: 'Google Gemini',
    apiPlatform: 'Gemini Developer API (distinct from Vertex AI)',
    apiModelId: 'gemini-4-carbon',
    modelVersionTag: '4.0',
    apiAliases: [],
    displayName: 'Gemini 4 Carbon',
    providerCatalogPosition: 'flagship',
    lifecycleStatus: 'active',
    deprecatedAt: null,
    shutdownAt: null,
    replacementModelId: null,
    eligibleForActiveRecommendations: true,
    accessTierRestriction: 'Paid API Tier only (No Free Tier)',
    contextWindowTokens: 1_048_576,
    maxOutputTokens: 65_536,
    modalities: ['text', 'image', 'audio', 'video', 'documents'],
    currency: 'USD',
    pricingUnit: 'per_1m_tokens',
    pricingSchedules: [
      {
        scheduleId: 'google-gemini-4-carbon-std',
        label: 'Standard Paid Tier (Post-introductory rate eff. 2026-12-01)',
        effectiveFrom: '2026-12-01',
        effectiveUntil: null,
        conditionType: 'standard',
        inputUsdPerMillion: 4.0,
        outputUsdPerMillion: 20.0,
        cachedInputRead: {
          status: 'priced',
          usdPerMillionTokens: 0.2,
          note: 'Implicit/durable caching 95% discount ($0.20/1M); requires >=4,096 token prefix.',
        },
        cacheWrite: {
          behavior: 'billed_at_standard_input',
          ttlTiers: [
            {
              ttlLabel: 'Implicit cache write / miss',
              price: { status: 'priced', usdPerMillionTokens: 4.0 },
            },
          ],
          note: 'Explicit caches.create unsupported; implicit cache fills currently bill at standard 1.0x input ($4.00/1M). Unverified 2027-01-12 1.25x notice excluded.',
        },
        cacheStorage: {
          status: 'zero_price',
          usdPerMillionTokensPerHour: 0,
          reason:
            'Gemini 4 durable implicit caching has zero upfront hourly storage fee (up to 12h SSD fallback).',
        },
        executionModes: {
          batchApi: {
            status: 'available',
            discountFraction: 0.5,
            inputMultiplier: 0.5,
            outputMultiplier: 0.5,
            discountAppliesToCacheReads: 'not_documented',
            stacksWithCaching: 'not_documented',
            completionWindow: '24h',
            note: 'Gemini Batch API provides 50% discount on standard rates.',
          },
        },
        regionalSurcharges: [],
        verificationStatus: 'verified',
        sourceUrls: [GOOGLE_PRICING_URL, GOOGLE_MODELS_URL],
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    unverifiedScheduleLimitations: [GEMINI_4_UNVERIFIED_CACHE_WRITE_LIMITATION],
    pricingConditionsSummary:
      'Paid tier only; output pricing includes thinking tokens; explicit caches.create not supported (implicit >=4,096 tokens); Batch 50% off; unverified 2027-01-12 1.25x cache-write notice excluded.',
    cachingPolicy: {
      implicitCaching: {
        supported: true,
        minimumTokens: 4096,
        defaultTtl: 'Up to 12h SSD fallback',
        note: 'Automatic implicit caching only (>=4,096 token minimum); 95% read discount.',
      },
      explicitCaching: {
        supported: false,
        note: 'Explicit caches.create API is not supported on Gemini 4 Carbon.',
      },
    },
    taskEvidence: buildTaskEvidenceWithOverrides({
      code_generation: {
        independentBenchmarks: [
          {
            benchmarkName: 'FrontierSWE v2',
            modelSnapshotEvaluated: 'gemini-4-carbon',
            scoreDisplay: '61.2%',
            numericScore: 61.2,
            unit: 'percentage',
            evaluationDate: '2026-10-30',
            evaluationHarness: 'FrontierSWE v2 20-hour multi-file engineering harness',
            sourceAttribution: 'independent',
            sourceUrl: 'https://www.frontierswe.com/',
          },
          {
            benchmarkName: 'SWE-sweep',
            modelSnapshotEvaluated: 'gemini-4-carbon',
            scoreDisplay: '9.6%',
            numericScore: 9.6,
            unit: 'percentage',
            evaluationDate: '2026-10-30',
            evaluationHarness: 'Standard provider-harness SWE-sweep evaluation',
            sourceAttribution: 'independent',
            sourceUrl: 'https://deepmind.google/models/gemini/',
            notes: 'Reported on model card under standard SWE-sweep harness alongside independent FrontierSWE.',
          },
        ],
        rationale:
          'Independent FrontierSWE v2 (61.2%) + SWE-sweep (9.6%) under code_generation; uncalibrated raw scores only.',
      },
      terminal_agentic_coding: {
        independentBenchmarks: [
          {
            benchmarkName: 'Terminal-Bench 4.0',
            modelSnapshotEvaluated: 'gemini-4-carbon',
            scoreDisplay: '65.2%',
            numericScore: 65.2,
            unit: 'percentage',
            evaluationDate: '2026-10-30',
            evaluationHarness: 'Artificial Analysis independent Terminal-Bench 4.0 evaluation harness',
            sourceAttribution: 'independent',
            sourceUrl: 'https://deepmind.google/models/gemini/',
            notes:
              'Artificial Analysis independent result cited via Gemini 4 Carbon model card; mapped strictly to terminal_agentic_coding.',
          },
        ],
        rationale:
          'Independent Terminal-Bench 4.0 (65.2%) via Artificial Analysis on terminal_agentic_coding; uncalibrated raw score.',
      },
    }),
    compositeBenchmarks: [],
    provenanceSources: [
      { role: 'pricing', label: 'Gemini API Pricing', url: GOOGLE_PRICING_URL, verifiedAt: CATALOG_RESEARCH_DATE },
      { role: 'model_id_registry', label: 'Gemini API Models', url: GOOGLE_MODELS_URL, verifiedAt: CATALOG_RESEARCH_DATE },
      {
        role: 'benchmark_evidence',
        label: 'FrontierSWE v2 Benchmark',
        url: 'https://www.frontierswe.com/',
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    researchedAt: CATALOG_RESEARCH_DATE,
  },
  {
    catalogId: 'google:gemini-4-neon',
    provider: 'google',
    providerName: 'Google Gemini',
    apiPlatform: 'Gemini Developer API (distinct from Vertex AI)',
    apiModelId: 'gemini-4-neon',
    modelVersionTag: '4.0',
    apiAliases: [],
    displayName: 'Gemini 4 Neon',
    providerCatalogPosition: 'mid_tier',
    lifecycleStatus: 'active',
    deprecatedAt: null,
    shutdownAt: null,
    replacementModelId: null,
    eligibleForActiveRecommendations: true,
    accessTierRestriction: 'Paid API Tier only (No Free Tier)',
    contextWindowTokens: 1_048_576,
    maxOutputTokens: null,
    modalities: ['text', 'image', 'audio', 'video', 'documents'],
    currency: 'USD',
    pricingUnit: 'per_1m_tokens',
    pricingSchedules: [
      {
        scheduleId: 'google-gemini-4-neon-std',
        label: 'Standard Paid Tier',
        effectiveFrom: '2026-11-18',
        effectiveUntil: null,
        conditionType: 'standard',
        inputUsdPerMillion: 3.0,
        outputUsdPerMillion: 15.0,
        cachedInputRead: {
          status: 'priced',
          usdPerMillionTokens: 0.15,
          note: 'Implicit caching 95% read discount ($0.15/1M); minimum 4,096 tokens.',
        },
        cacheWrite: {
          behavior: 'billed_at_standard_input',
          ttlTiers: [
            {
              ttlLabel: 'Implicit cache write / miss',
              price: { status: 'priced', usdPerMillionTokens: 3.0 },
            },
          ],
          note: 'Explicit caches.create unsupported; implicit cache fills bill at 1.0x standard input ($3.00/1M). Unverified 2027-01-12 notice excluded.',
        },
        cacheStorage: {
          status: 'zero_price',
          usdPerMillionTokensPerHour: 0,
          reason: 'Zero upfront hourly cache storage fee documented for Gemini 4 durable implicit caching.',
        },
        executionModes: {
          batchApi: {
            status: 'available',
            discountFraction: 0.5,
            inputMultiplier: 0.5,
            outputMultiplier: 0.5,
            discountAppliesToCacheReads: 'not_documented',
            stacksWithCaching: 'not_documented',
            completionWindow: '24h',
            note: 'Gemini Batch API provides 50% discount.',
          },
        },
        regionalSurcharges: [],
        verificationStatus: 'verified',
        sourceUrls: [GOOGLE_PRICING_URL, GOOGLE_MODELS_URL],
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    unverifiedScheduleLimitations: [GEMINI_4_UNVERIFIED_CACHE_WRITE_LIMITATION],
    pricingConditionsSummary:
      'Paid tier only; output pricing includes thinking tokens; implicit caching only (>=4,096 tokens); Batch 50%; unverified 2027-01-12 cache-write notice excluded.',
    cachingPolicy: {
      implicitCaching: {
        supported: true,
        minimumTokens: 4096,
        defaultTtl: 'Up to 12h SSD fallback',
        note: 'Automatic implicit caching only (>=4,096 tokens).',
      },
      explicitCaching: { supported: false, note: 'Explicit caches.create is not supported.' },
    },
    taskEvidence: buildTaskEvidenceWithOverrides({
      code_generation: {
        providerReportedBenchmarks: [
          {
            benchmarkName: 'CursorBench 4.1',
            modelSnapshotEvaluated: 'gemini-4-neon',
            scoreDisplay: '65.4%',
            numericScore: 65.4,
            unit: 'percentage',
            evaluationDate: '2026-11-18',
            evaluationHarness: 'Google DeepMind model card evaluation (CursorBench 4.1)',
            sourceAttribution: 'provider_reported',
            sourceUrl: 'https://deepmind.google/models/gemini/',
          },
          {
            benchmarkName: 'FrontierCode 2.0',
            modelSnapshotEvaluated: 'gemini-4-neon',
            scoreDisplay: '46.2%',
            numericScore: 46.2,
            unit: 'percentage',
            evaluationDate: '2026-11-18',
            evaluationHarness: 'Google DeepMind model card evaluation (high default reasoning)',
            sourceAttribution: 'provider_reported',
            sourceUrl: 'https://deepmind.google/models/gemini/',
          },
        ],
        rationale:
          'Provider-reported CursorBench 4.1 (65.4%) and FrontierCode 2.0 (46.2%) on code_generation; uncalibrated raw scores.',
      },
      terminal_agentic_coding: {
        providerReportedBenchmarks: [
          {
            benchmarkName: 'Terminal-Bench 4.1 (cheating-adjusted)',
            modelSnapshotEvaluated: 'gemini-4-neon',
            scoreDisplay: '65.2%',
            numericScore: 65.2,
            unit: 'percentage',
            evaluationDate: '2026-11-18',
            evaluationHarness: 'Google DeepMind cheating-adjusted Terminal-Bench 4.1 harness',
            sourceAttribution: 'provider_reported',
            sourceUrl: 'https://deepmind.google/models/gemini/',
            notes: 'Mapped strictly to terminal_agentic_coding.',
          },
        ],
        rationale:
          'Provider-reported cheating-adjusted Terminal-Bench 4.1 (65.2%) on terminal_agentic_coding; uncalibrated raw score.',
      },
    }),
    compositeBenchmarks: [],
    provenanceSources: [
      { role: 'pricing', label: 'Gemini API Pricing', url: GOOGLE_PRICING_URL, verifiedAt: CATALOG_RESEARCH_DATE },
      { role: 'model_id_registry', label: 'Gemini API Models', url: GOOGLE_MODELS_URL, verifiedAt: CATALOG_RESEARCH_DATE },
      {
        role: 'benchmark_evidence',
        label: 'Google DeepMind Gemini 4 Model Card',
        url: 'https://deepmind.google/models/gemini/',
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    researchedAt: CATALOG_RESEARCH_DATE,
  },
  {
    catalogId: 'google:gemini-4-hydrogen',
    provider: 'google',
    providerName: 'Google Gemini',
    apiPlatform: 'Gemini Developer API (distinct from Vertex AI)',
    apiModelId: 'gemini-4-hydrogen',
    modelVersionTag: '4.0',
    apiAliases: [],
    displayName: 'Gemini 4 Hydrogen',
    providerCatalogPosition: 'mid_tier',
    lifecycleStatus: 'active',
    deprecatedAt: null,
    shutdownAt: null,
    replacementModelId: null,
    eligibleForActiveRecommendations: true,
    accessTierRestriction: 'Free & Paid API Tiers',
    contextWindowTokens: 1_048_576,
    maxOutputTokens: null,
    modalities: ['text', 'image', 'audio', 'video', 'documents'],
    currency: 'USD',
    pricingUnit: 'per_1m_tokens',
    pricingSchedules: [
      {
        scheduleId: 'google-gemini-4-hydrogen-std',
        label: 'Standard Paid Tier (Free tier also available)',
        effectiveFrom: '2026-11-18',
        effectiveUntil: null,
        conditionType: 'standard',
        inputUsdPerMillion: 1.5,
        outputUsdPerMillion: 7.5,
        cachedInputRead: {
          status: 'priced',
          usdPerMillionTokens: 0.075,
          note: 'Implicit caching 95% read discount ($0.075/1M); minimum 4,096 tokens.',
        },
        cacheWrite: {
          behavior: 'billed_at_standard_input',
          ttlTiers: [
            {
              ttlLabel: 'Implicit cache write / miss',
              price: { status: 'priced', usdPerMillionTokens: 1.5 },
            },
          ],
          note: 'Explicit caches.create unsupported; implicit cache fills bill at 1.0x standard input ($1.50/1M). Unverified 2027-01-12 notice excluded.',
        },
        cacheStorage: {
          status: 'zero_price',
          usdPerMillionTokensPerHour: 0,
          reason: 'Zero upfront hourly cache storage fee documented for Gemini 4 durable implicit caching.',
        },
        executionModes: {
          batchApi: {
            status: 'available',
            discountFraction: 0.5,
            inputMultiplier: 0.5,
            outputMultiplier: 0.5,
            discountAppliesToCacheReads: 'not_documented',
            stacksWithCaching: 'not_documented',
            completionWindow: '24h',
            note: 'Gemini Batch API provides 50% discount.',
          },
        },
        regionalSurcharges: [],
        verificationStatus: 'verified',
        sourceUrls: [GOOGLE_PRICING_URL, GOOGLE_MODELS_URL],
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    unverifiedScheduleLimitations: [GEMINI_4_UNVERIFIED_CACHE_WRITE_LIMITATION],
    pricingConditionsSummary:
      'Free & Paid tiers; output includes thinking tokens; implicit caching only (>=4,096 tokens); Batch 50%; unverified 2027-01-12 cache-write notice excluded.',
    cachingPolicy: {
      implicitCaching: {
        supported: true,
        minimumTokens: 4096,
        defaultTtl: 'Up to 12h SSD fallback',
        note: 'Automatic implicit caching only (>=4,096 tokens).',
      },
      explicitCaching: { supported: false, note: 'Explicit caches.create is not supported.' },
    },
    taskEvidence: buildTaskEvidenceWithOverrides({
      code_generation: {
        providerReportedBenchmarks: [
          {
            benchmarkName: 'SWE-sweep',
            modelSnapshotEvaluated: 'gemini-4-hydrogen',
            scoreDisplay: '13.5%',
            numericScore: 13.5,
            unit: 'percentage',
            evaluationDate: '2026-11-18',
            evaluationHarness: 'Google DeepMind model card evaluation (SWE-sweep subtask-weighted)',
            sourceAttribution: 'provider_reported',
            sourceUrl: 'https://deepmind.google/models/gemini/',
          },
        ],
        rationale: 'Provider-reported SWE-sweep (13.5%) on code_generation; uncalibrated raw score.',
      },
      reasoning: {
        providerReportedBenchmarks: [
          {
            benchmarkName: 'HLE-Diamond',
            modelSnapshotEvaluated: 'gemini-4-hydrogen',
            scoreDisplay: '58.8%',
            numericScore: 58.8,
            unit: 'percentage',
            evaluationDate: '2026-11-18',
            evaluationHarness: 'Google DeepMind model card evaluation (no external tools)',
            sourceAttribution: 'provider_reported',
            sourceUrl: 'https://deepmind.google/models/gemini/',
          },
        ],
        rationale: 'Provider-reported HLE-Diamond (58.8%) on reasoning; uncalibrated raw score.',
      },
      terminal_agentic_coding: {
        providerReportedBenchmarks: [
          {
            benchmarkName: 'Terminal-Bench 4.1 (cheating-adjusted)',
            modelSnapshotEvaluated: 'gemini-4-hydrogen',
            scoreDisplay: '57.0%',
            numericScore: 57.0,
            unit: 'percentage',
            evaluationDate: '2026-11-18',
            evaluationHarness: 'Google DeepMind cheating-adjusted Terminal-Bench 4.1 harness',
            sourceAttribution: 'provider_reported',
            sourceUrl: 'https://deepmind.google/models/gemini/',
            notes: 'Mapped strictly to terminal_agentic_coding.',
          },
        ],
        rationale:
          'Provider-reported cheating-adjusted Terminal-Bench 4.1 (57.0%) on terminal_agentic_coding; uncalibrated raw score.',
      },
    }),
    compositeBenchmarks: [],
    provenanceSources: [
      { role: 'pricing', label: 'Gemini API Pricing', url: GOOGLE_PRICING_URL, verifiedAt: CATALOG_RESEARCH_DATE },
      { role: 'model_id_registry', label: 'Gemini API Models', url: GOOGLE_MODELS_URL, verifiedAt: CATALOG_RESEARCH_DATE },
      {
        role: 'benchmark_evidence',
        label: 'Google DeepMind Gemini 4 Hydrogen Evaluation',
        url: 'https://deepmind.google/models/gemini/',
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    researchedAt: CATALOG_RESEARCH_DATE,
  },
  {
    catalogId: 'google:gemini-3.8-flash',
    provider: 'google',
    providerName: 'Google Gemini',
    apiPlatform: 'Gemini Developer API (distinct from Vertex AI)',
    apiModelId: 'gemini-3.8-flash',
    modelVersionTag: '3.8',
    apiAliases: [],
    displayName: 'Gemini 3.8 Flash',
    providerCatalogPosition: 'mid_tier',
    lifecycleStatus: 'active',
    deprecatedAt: null,
    shutdownAt: null,
    replacementModelId: null,
    eligibleForActiveRecommendations: true,
    accessTierRestriction: 'General Availability (Paid API)',
    contextWindowTokens: 1_048_576,
    maxOutputTokens: null,
    modalities: ['text', 'image', 'audio', 'video'],
    currency: 'USD',
    pricingUnit: 'per_1m_tokens',
    pricingSchedules: [
      {
        scheduleId: 'google-gemini-3-8-flash-intro-2026',
        label: 'Introductory Rate (verified through 2026-12-31)',
        effectiveFrom: null,
        effectiveUntil: '2026-12-31',
        conditionType: 'introductory',
        inputUsdPerMillion: 0.75,
        outputUsdPerMillion: 3.75,
        cachedInputRead: {
          status: 'priced',
          usdPerMillionTokens: 0.075,
        },
        cacheWrite: {
          behavior: 'billed_at_standard_input',
          ttlTiers: [
            {
              ttlLabel: 'Cache fill / standard input (introductory)',
              price: { status: 'priced', usdPerMillionTokens: 0.75 },
            },
          ],
          note: 'Standard input token rate applies when populating explicit context caches.',
        },
        cacheStorage: {
          status: 'priced',
          usdPerMillionTokensPerHour: 0.5,
        },
        executionModes: {
          batchApi: {
            status: 'available',
            discountFraction: 0.5,
            inputMultiplier: 0.5,
            outputMultiplier: 0.5,
            discountAppliesToCacheReads: 'not_documented',
            stacksWithCaching: 'not_documented',
            completionWindow: '24h',
            note: 'Gemini Batch API provides 50% discount.',
          },
        },
        regionalSurcharges: [],
        verificationStatus: 'verified',
        sourceUrls: [GOOGLE_PRICING_URL],
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
      {
        scheduleId: 'google-gemini-3-8-flash-std-2027',
        label: 'Standard Rate (scheduled effective 2027-01-01)',
        effectiveFrom: '2027-01-01',
        effectiveUntil: null,
        conditionType: 'standard',
        inputUsdPerMillion: 1.5,
        outputUsdPerMillion: 7.5,
        cachedInputRead: {
          status: 'priced',
          usdPerMillionTokens: 0.15,
        },
        cacheWrite: {
          behavior: 'billed_at_standard_input',
          ttlTiers: [
            {
              ttlLabel: 'Cache fill / standard input (standard)',
              price: { status: 'priced', usdPerMillionTokens: 1.5 },
            },
          ],
          note: 'Standard input token rate applies when populating explicit context caches.',
        },
        cacheStorage: {
          status: 'priced',
          usdPerMillionTokensPerHour: 1.0,
        },
        executionModes: {
          batchApi: {
            status: 'available',
            discountFraction: 0.5,
            inputMultiplier: 0.5,
            outputMultiplier: 0.5,
            discountAppliesToCacheReads: 'not_documented',
            stacksWithCaching: 'not_documented',
            completionWindow: '24h',
            note: 'Gemini Batch API provides 50% discount.',
          },
        },
        regionalSurcharges: [],
        verificationStatus: 'verified',
        sourceUrls: [GOOGLE_PRICING_URL],
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    unverifiedScheduleLimitations: [],
    pricingConditionsSummary:
      'Introductory rate ($0.75/$3.75, storage $0.50/1M/hr) through 2026-12-31, stepping up to standard ($1.50/$7.50, storage $1.00/1M/hr) on 2027-01-01; Batch 50% off.',
    cachingPolicy: {
      implicitCaching: { supported: true, note: 'Explicit and implicit context caching supported.' },
      explicitCaching: { supported: true, note: 'Explicit cache storage billed hourly ($0.50 intro / $1.00 std).' },
    },
    taskEvidence: buildMissingOrBlockedTaskEvidence('missing'),
    compositeBenchmarks: [],
    provenanceSources: [
      { role: 'pricing', label: 'Gemini API Pricing', url: GOOGLE_PRICING_URL, verifiedAt: CATALOG_RESEARCH_DATE },
    ],
    researchedAt: CATALOG_RESEARCH_DATE,
  },
  {
    catalogId: 'google:gemini-3.5-flash-lite',
    provider: 'google',
    providerName: 'Google Gemini',
    apiPlatform: 'Gemini Developer API (distinct from Vertex AI)',
    apiModelId: 'gemini-3.5-flash-lite',
    modelVersionTag: '3.5',
    apiAliases: [],
    displayName: 'Gemini 3.5 Flash-Lite',
    providerCatalogPosition: 'small_low_cost',
    lifecycleStatus: 'active',
    deprecatedAt: null,
    shutdownAt: null,
    replacementModelId: null,
    eligibleForActiveRecommendations: true,
    accessTierRestriction: 'Free & Paid API Tiers',
    contextWindowTokens: 1_048_576,
    maxOutputTokens: null,
    modalities: ['text', 'image', 'audio', 'video'],
    currency: 'USD',
    pricingUnit: 'per_1m_tokens',
    pricingSchedules: [
      {
        scheduleId: 'google-gemini-3-5-flash-lite-std',
        label: 'Standard Paid Tier (Free tier also available)',
        effectiveFrom: null,
        effectiveUntil: null,
        conditionType: 'standard',
        inputUsdPerMillion: 0.3,
        outputUsdPerMillion: 2.5,
        cachedInputRead: {
          status: 'priced',
          usdPerMillionTokens: 0.03,
        },
        cacheWrite: {
          behavior: 'billed_at_standard_input',
          ttlTiers: [
            {
              ttlLabel: 'Cache fill / standard input',
              price: { status: 'priced', usdPerMillionTokens: 0.3 },
            },
          ],
          note: 'Standard input token rate applies when populating context caches.',
        },
        cacheStorage: {
          status: 'priced',
          usdPerMillionTokensPerHour: 1.0,
        },
        executionModes: {
          batchApi: {
            status: 'available',
            discountFraction: 0.5,
            inputMultiplier: 0.5,
            outputMultiplier: 0.5,
            discountAppliesToCacheReads: 'not_documented',
            stacksWithCaching: 'not_documented',
            completionWindow: '24h',
            note: 'Gemini Batch API provides 50% discount.',
          },
        },
        regionalSurcharges: [],
        verificationStatus: 'verified',
        sourceUrls: [GOOGLE_PRICING_URL, GOOGLE_MODELS_URL],
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    unverifiedScheduleLimitations: [],
    pricingConditionsSummary:
      'Active small/low-cost Gemini Developer API model; explicit cache storage $1.00/1M/hr; Batch 50% off; Free & Paid tiers.',
    cachingPolicy: {
      implicitCaching: { supported: true, note: 'Context caching read rate $0.03/1M.' },
      explicitCaching: { supported: true, note: 'Explicit context cache storage $1.00/1M tokens/hour.' },
    },
    taskEvidence: buildMissingOrBlockedTaskEvidence('missing'),
    compositeBenchmarks: [],
    provenanceSources: [
      { role: 'pricing', label: 'Gemini API Pricing', url: GOOGLE_PRICING_URL, verifiedAt: CATALOG_RESEARCH_DATE },
      { role: 'model_id_registry', label: 'Gemini API Models', url: GOOGLE_MODELS_URL, verifiedAt: CATALOG_RESEARCH_DATE },
    ],
    researchedAt: CATALOG_RESEARCH_DATE,
  },
  {
    catalogId: 'google:gemini-3.1-pro-preview',
    provider: 'google',
    providerName: 'Google Gemini',
    apiPlatform: 'Gemini Developer API (distinct from Vertex AI)',
    apiModelId: 'gemini-3.1-pro-preview',
    modelVersionTag: '3.1-preview',
    apiAliases: [],
    displayName: 'Gemini 3.1 Pro Preview',
    providerCatalogPosition: 'legacy_baseline',
    lifecycleStatus: 'preview',
    deprecatedAt: null,
    shutdownAt: null,
    replacementModelId: 'gemini-4-neon',
    eligibleForActiveRecommendations: false,
    accessTierRestriction: 'Preview (Paid tier only; opt-in baseline only, excluded from active recommendations)',
    contextWindowTokens: 1_048_576,
    maxOutputTokens: null,
    modalities: ['text', 'image', 'audio', 'video'],
    currency: 'USD',
    pricingUnit: 'per_1m_tokens',
    pricingSchedules: [
      {
        scheduleId: 'google-gemini-3-1-pro-preview-lte-200k',
        label: 'Preview Context <=200K input tokens',
        effectiveFrom: null,
        effectiveUntil: null,
        conditionType: 'context_threshold',
        contextThreshold: {
          thresholdTokens: 200_000,
          comparison: 'lte',
          scope: 'whole_request_input',
          note: 'Standard <=200K preview tier.',
        },
        inputUsdPerMillion: 2.0,
        outputUsdPerMillion: 12.0,
        cachedInputRead: {
          status: 'priced',
          usdPerMillionTokens: 0.2,
        },
        cacheWrite: {
          behavior: 'billed_at_standard_input',
          ttlTiers: [
            {
              ttlLabel: 'Cache fill <=200K',
              price: { status: 'priced', usdPerMillionTokens: 2.0 },
            },
          ],
          note: 'Standard input rate applies for cache population.',
        },
        cacheStorage: {
          status: 'not_verified',
          reason: 'Preview cache storage rate not verified on canonical schedule.',
        },
        executionModes: {
          batchApi: {
            status: 'available',
            discountFraction: 0.5,
            inputMultiplier: 0.5,
            outputMultiplier: 0.5,
            discountAppliesToCacheReads: 'not_documented',
            stacksWithCaching: 'not_documented',
            completionWindow: '24h',
            note: 'Batch 50% discount available on Paid preview.',
          },
        },
        regionalSurcharges: [],
        verificationStatus: 'verified',
        sourceUrls: [GOOGLE_PRICING_URL],
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
      {
        scheduleId: 'google-gemini-3-1-pro-preview-gt-200k',
        label: 'Preview Context >200K input tokens',
        effectiveFrom: null,
        effectiveUntil: null,
        conditionType: 'context_threshold',
        contextThreshold: {
          thresholdTokens: 200_000,
          comparison: 'gt',
          scope: 'whole_request_input',
          note: 'Long context >200K preview tier ($4.00 in / $18.00 out).',
        },
        inputUsdPerMillion: 4.0,
        outputUsdPerMillion: 18.0,
        cachedInputRead: {
          status: 'not_verified',
          reason: 'Cached input rate above 200K tokens is not verified.',
        },
        cacheWrite: {
          behavior: 'not_verified',
          ttlTiers: [],
          note: 'Long-context preview cache write rate not verified.',
        },
        cacheStorage: {
          status: 'not_verified',
          reason: 'Preview cache storage rate not verified.',
        },
        executionModes: {
          batchApi: {
            status: 'available',
            discountFraction: 0.5,
            inputMultiplier: 0.5,
            outputMultiplier: 0.5,
            discountAppliesToCacheReads: 'not_documented',
            stacksWithCaching: 'not_documented',
            completionWindow: '24h',
            note: 'Batch 50% discount available on Paid preview.',
          },
        },
        regionalSurcharges: [],
        verificationStatus: 'verified',
        sourceUrls: [GOOGLE_PRICING_URL],
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    unverifiedScheduleLimitations: [],
    pricingConditionsSummary:
      'Preview lifecycle model (Paid tier only): <=200K $2/$12, >200K $4/$18; excluded from active production recommendations.',
    cachingPolicy: {
      implicitCaching: { supported: true, note: 'Cached read $0.20/1M verified <=200K only.' },
      explicitCaching: { supported: 'not_documented', note: 'Storage fee not verified for preview.' },
    },
    taskEvidence: buildMissingOrBlockedTaskEvidence(
      'blocked_lifecycle',
      'Preview model blocked from active recommendations (opt-in baseline only).',
    ),
    compositeBenchmarks: [],
    provenanceSources: [
      { role: 'pricing', label: 'Gemini API Pricing', url: GOOGLE_PRICING_URL, verifiedAt: CATALOG_RESEARCH_DATE },
      { role: 'lifecycle_deprecation', label: 'Gemini API Models', url: GOOGLE_MODELS_URL, verifiedAt: CATALOG_RESEARCH_DATE },
    ],
    researchedAt: CATALOG_RESEARCH_DATE,
  },
  {
    catalogId: 'google:gemini-2.5-flash-lite',
    provider: 'google',
    providerName: 'Google Gemini',
    apiPlatform: 'Gemini Developer API (distinct from Vertex AI)',
    apiModelId: 'gemini-2.5-flash-lite',
    modelVersionTag: '2.5',
    apiAliases: [],
    displayName: 'Gemini 2.5 Flash-Lite (Restricted Legacy)',
    providerCatalogPosition: 'legacy_baseline',
    lifecycleStatus: 'restricted',
    deprecatedAt: null,
    shutdownAt: null,
    replacementModelId: 'gemini-3.5-flash-lite',
    eligibleForActiveRecommendations: false,
    accessTierRestriction: 'Restricted to prior Gemini 2.5 API users only (blocked for new project recommendations)',
    contextWindowTokens: 1_048_576,
    maxOutputTokens: null,
    modalities: ['text', 'image', 'audio', 'video'],
    currency: 'USD',
    pricingUnit: 'per_1m_tokens',
    pricingSchedules: [
      {
        scheduleId: 'google-gemini-2-5-flash-lite-std',
        label: 'Restricted Legacy Rate (Text/Image/Video $0.10; Audio $0.30)',
        effectiveFrom: null,
        effectiveUntil: null,
        conditionType: 'standard',
        inputUsdPerMillion: 0.1,
        outputUsdPerMillion: 0.4,
        cachedInputRead: {
          status: 'priced',
          usdPerMillionTokens: 0.01,
          note: '$0.01/1M text/image/video cached read; audio inputs bill $0.30/1M standard input.',
        },
        cacheWrite: {
          behavior: 'billed_at_standard_input',
          ttlTiers: [
            {
              ttlLabel: 'Cache fill / text-image-video input',
              price: { status: 'priced', usdPerMillionTokens: 0.1 },
            },
          ],
          note: 'Populating cache bills standard modality input rate ($0.10 text/img/video; $0.30 audio).',
        },
        cacheStorage: {
          status: 'priced',
          usdPerMillionTokensPerHour: 1.0,
        },
        executionModes: {
          batchApi: {
            status: 'available',
            discountFraction: 0.5,
            inputMultiplier: 0.5,
            outputMultiplier: 0.5,
            discountAppliesToCacheReads: 'not_documented',
            stacksWithCaching: 'not_documented',
            completionWindow: '24h',
            note: 'Batch API 50% discount for restricted legacy users.',
          },
        },
        regionalSurcharges: [],
        verificationStatus: 'verified',
        sourceUrls: [GOOGLE_PRICING_URL, GOOGLE_MODELS_URL],
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    unverifiedScheduleLimitations: [],
    pricingConditionsSummary:
      'Restricted to prior 2.5 users (new projects use gemini-3.5-flash-lite); $0.10 text/img/video or $0.30 audio input, $0.40 output, $0.01 cached, $1.00/hr storage.',
    cachingPolicy: {
      implicitCaching: { supported: true, note: 'Explicit/implicit caching available to prior 2.5 users.' },
      explicitCaching: { supported: true, note: 'Explicit cache storage $1.00/1M tokens/hour.' },
    },
    taskEvidence: buildMissingOrBlockedTaskEvidence(
      'blocked_lifecycle',
      'Restricted legacy model (prior 2.5 users only); blocked from active recommendations.',
    ),
    compositeBenchmarks: [],
    provenanceSources: [
      { role: 'pricing', label: 'Gemini API Pricing', url: GOOGLE_PRICING_URL, verifiedAt: CATALOG_RESEARCH_DATE },
      { role: 'lifecycle_deprecation', label: 'Gemini API Models', url: GOOGLE_MODELS_URL, verifiedAt: CATALOG_RESEARCH_DATE },
    ],
    researchedAt: CATALOG_RESEARCH_DATE,
  },

  // ========================
  // 4. MISTRAL AI (4 models)
  // ========================
  {
    catalogId: 'mistral:mistral-large-4-0',
    provider: 'mistral',
    providerName: 'Mistral AI',
    apiPlatform: 'Mistral La Plateforme API',
    apiModelId: 'mistral-large-4-0',
    modelVersionTag: 'v26.10',
    apiAliases: ['mistral-large', 'mistral-large-4', 'mistral-large-latest'],
    displayName: 'Mistral Large 4',
    providerCatalogPosition: 'flagship',
    lifecycleStatus: 'active',
    deprecatedAt: null,
    shutdownAt: null,
    replacementModelId: null,
    eligibleForActiveRecommendations: true,
    accessTierRestriction: 'General Availability (La Plateforme)',
    contextWindowTokens: 256_000,
    maxOutputTokens: null,
    modalities: ['text', 'image'],
    currency: 'USD',
    pricingUnit: 'per_1m_tokens',
    pricingSchedules: [
      {
        scheduleId: 'mistral-large-4-0-std',
        label: 'Standard Serverless Rate',
        effectiveFrom: null,
        effectiveUntil: null,
        conditionType: 'standard',
        inputUsdPerMillion: 0.7,
        outputUsdPerMillion: 2.1,
        cachedInputRead: {
          status: 'priced',
          usdPerMillionTokens: 0.07,
          note: 'Automatic prefix caching read rate ($0.07/1M).',
        },
        cacheWrite: {
          behavior: 'billed_at_standard_input',
          ttlTiers: [
            {
              ttlLabel: 'Automatic cache miss / populate',
              price: { status: 'priced', usdPerMillionTokens: 0.7 },
            },
          ],
          note: 'Automatic prefix caching charges standard input rate ($0.70/1M) on cache misses.',
        },
        cacheStorage: {
          status: 'not_documented',
          reason: 'Mistral La Plateforme pricing does not document a separate passive cache storage fee.',
        },
        executionModes: {
          batchApi: {
            status: 'available',
            discountFraction: 0.5,
            inputMultiplier: 0.5,
            outputMultiplier: 0.5,
            discountAppliesToCacheReads: 'not_documented',
            stacksWithCaching: 'not_documented',
            completionWindow: '24h',
            note: 'Mistral Batch API provides 50% discount vs. standard serverless rates.',
          },
        },
        regionalSurcharges: [
          {
            regionScope: 'EU regional inference endpoint',
            multiplier: 1.1,
            note: '+10% surcharge applies for EU regional endpoints.',
          },
        ],
        verificationStatus: 'verified',
        sourceUrls: [MISTRAL_PRICING_URL, MISTRAL_MODELS_DOC_URL],
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    unverifiedScheduleLimitations: [],
    pricingConditionsSummary:
      'Canonical ID mistral-large-4-0 (aliases mistral-large, mistral-large-4, mistral-large-latest); auto prefix caching $0.07/1M read; Batch 50%; EU regional +10%.',
    cachingPolicy: {
      implicitCaching: { supported: true, note: 'Automatic prefix caching at $0.07/1M cached read.' },
      explicitCaching: { supported: false, note: 'Uses automatic prefix caching rather than explicit TTL blocks.' },
    },
    taskEvidence: buildMissingOrBlockedTaskEvidence('missing'),
    compositeBenchmarks: [],
    provenanceSources: [
      { role: 'pricing', label: 'Mistral AI Pricing', url: MISTRAL_PRICING_URL, verifiedAt: CATALOG_RESEARCH_DATE },
      { role: 'model_id_registry', label: 'Mistral Models Overview', url: MISTRAL_MODELS_DOC_URL, verifiedAt: CATALOG_RESEARCH_DATE },
    ],
    researchedAt: CATALOG_RESEARCH_DATE,
  },
  {
    catalogId: 'mistral:mistral-small-2603',
    provider: 'mistral',
    providerName: 'Mistral AI',
    apiPlatform: 'Mistral La Plateforme API',
    apiModelId: 'mistral-small-2603',
    modelVersionTag: 'v26.03',
    apiAliases: ['mistral-small-4-0-26-03', 'mistral-small-latest'],
    displayName: 'Mistral Small 4',
    providerCatalogPosition: 'mid_tier',
    lifecycleStatus: 'active',
    deprecatedAt: null,
    shutdownAt: null,
    replacementModelId: null,
    eligibleForActiveRecommendations: true,
    accessTierRestriction: 'General Availability (La Plateforme)',
    contextWindowTokens: 256_000,
    maxOutputTokens: null,
    modalities: ['text', 'image'],
    currency: 'USD',
    pricingUnit: 'per_1m_tokens',
    pricingSchedules: [
      {
        scheduleId: 'mistral-small-2603-std',
        label: 'Standard Serverless Rate',
        effectiveFrom: '2026-03-01',
        effectiveUntil: null,
        conditionType: 'standard',
        inputUsdPerMillion: 0.15,
        outputUsdPerMillion: 0.6,
        cachedInputRead: {
          status: 'not_supported',
          reason: 'Prefix caching is not enabled for mistral-small-2603 on La Plateforme pricing.',
        },
        cacheWrite: {
          behavior: 'not_supported',
          ttlTiers: [],
          note: 'Prefix caching is not supported on mistral-small-2603.',
        },
        cacheStorage: {
          status: 'not_supported',
          reason: 'Prefix caching is not supported on mistral-small-2603.',
        },
        executionModes: {
          batchApi: {
            status: 'available',
            discountFraction: 0.5,
            inputMultiplier: 0.5,
            outputMultiplier: 0.5,
            discountAppliesToCacheReads: false,
            stacksWithCaching: false,
            completionWindow: '24h',
            note: 'Mistral Batch API provides 50% discount.',
          },
        },
        regionalSurcharges: [
          {
            regionScope: 'EU regional inference endpoint',
            multiplier: 1.1,
            note: '+10% surcharge applies for EU regional endpoints.',
          },
        ],
        verificationStatus: 'verified',
        sourceUrls: [MISTRAL_PRICING_URL, MISTRAL_MODELS_DOC_URL],
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    unverifiedScheduleLimitations: [],
    pricingConditionsSummary:
      'Canonical ID mistral-small-2603 (aliases mistral-small-4-0-26-03, mistral-small-latest); caching not supported; Batch 50%; EU regional +10%.',
    cachingPolicy: {
      implicitCaching: { supported: false, note: 'Not supported on Mistral Small 4.' },
      explicitCaching: { supported: false, note: 'Not supported.' },
    },
    taskEvidence: buildMissingOrBlockedTaskEvidence('missing'),
    compositeBenchmarks: [],
    provenanceSources: [
      { role: 'pricing', label: 'Mistral AI Pricing', url: MISTRAL_PRICING_URL, verifiedAt: CATALOG_RESEARCH_DATE },
      { role: 'model_id_registry', label: 'Mistral Models Overview', url: MISTRAL_MODELS_DOC_URL, verifiedAt: CATALOG_RESEARCH_DATE },
    ],
    researchedAt: CATALOG_RESEARCH_DATE,
  },
  {
    catalogId: 'mistral:ministral-8b-2512',
    provider: 'mistral',
    providerName: 'Mistral AI',
    apiPlatform: 'Mistral La Plateforme API',
    apiModelId: 'ministral-8b-2512',
    modelVersionTag: '2512',
    apiAliases: ['ministral-3-8b-2512', 'ministral-3-8b-25-12', 'ministral-8b-latest'],
    displayName: 'Ministral 3 8B',
    providerCatalogPosition: 'small_low_cost',
    lifecycleStatus: 'active',
    deprecatedAt: null,
    shutdownAt: null,
    replacementModelId: null,
    eligibleForActiveRecommendations: true,
    accessTierRestriction: 'General Availability (La Plateforme)',
    contextWindowTokens: 256_000,
    maxOutputTokens: null,
    modalities: ['text', 'image'],
    currency: 'USD',
    pricingUnit: 'per_1m_tokens',
    pricingSchedules: [
      {
        scheduleId: 'mistral-ministral-8b-2512-std',
        label: 'Standard Serverless Rate',
        effectiveFrom: '2025-12-01',
        effectiveUntil: null,
        conditionType: 'standard',
        inputUsdPerMillion: 0.15,
        outputUsdPerMillion: 0.15,
        cachedInputRead: {
          status: 'not_documented',
          reason: 'Official Mistral pricing does not confirm a separate cached read rate for Ministral 3 8B.',
        },
        cacheWrite: {
          behavior: 'not_documented',
          ttlTiers: [],
          note: 'No official cache-write pricing documented for Ministral 3 8B.',
        },
        cacheStorage: {
          status: 'not_documented',
          reason: 'No official cache storage pricing documented for Ministral 3 8B.',
        },
        executionModes: {
          batchApi: {
            status: 'available',
            discountFraction: 0.5,
            inputMultiplier: 0.5,
            outputMultiplier: 0.5,
            discountAppliesToCacheReads: 'not_documented',
            stacksWithCaching: 'not_documented',
            completionWindow: '24h',
            note: 'Mistral Batch API provides 50% discount.',
          },
        },
        regionalSurcharges: [
          {
            regionScope: 'EU regional inference endpoint',
            multiplier: 1.1,
            note: '+10% surcharge applies for EU regional endpoints.',
          },
        ],
        verificationStatus: 'verified',
        sourceUrls: [MISTRAL_PRICING_URL, MISTRAL_MODELS_DOC_URL],
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    unverifiedScheduleLimitations: [],
    pricingConditionsSummary:
      'Canonical ID ministral-8b-2512; symmetric $0.15/$0.15 rate; caching not documented on official pricing card; Batch 50%; EU regional +10%.',
    cachingPolicy: {
      implicitCaching: { supported: 'not_documented', note: 'Cached rates not confirmed on official pricing page.' },
      explicitCaching: { supported: 'not_documented', note: 'Not documented.' },
    },
    taskEvidence: buildMissingOrBlockedTaskEvidence('missing'),
    compositeBenchmarks: [],
    provenanceSources: [
      { role: 'pricing', label: 'Mistral AI Pricing', url: MISTRAL_PRICING_URL, verifiedAt: CATALOG_RESEARCH_DATE },
      { role: 'model_id_registry', label: 'Mistral Models Overview', url: MISTRAL_MODELS_DOC_URL, verifiedAt: CATALOG_RESEARCH_DATE },
    ],
    researchedAt: CATALOG_RESEARCH_DATE,
  },
  {
    catalogId: 'mistral:ministral-3b-2512',
    provider: 'mistral',
    providerName: 'Mistral AI',
    apiPlatform: 'Mistral La Plateforme API',
    apiModelId: 'ministral-3b-2512',
    modelVersionTag: '2512',
    apiAliases: ['ministral-3-3b-2512', 'ministral-3-3b-25-12', 'ministral-3b-latest'],
    displayName: 'Ministral 3 3B',
    providerCatalogPosition: 'small_low_cost',
    lifecycleStatus: 'active',
    deprecatedAt: null,
    shutdownAt: null,
    replacementModelId: null,
    eligibleForActiveRecommendations: true,
    accessTierRestriction: 'General Availability (La Plateforme)',
    contextWindowTokens: 256_000,
    maxOutputTokens: null,
    modalities: ['text', 'image'],
    currency: 'USD',
    pricingUnit: 'per_1m_tokens',
    pricingSchedules: [
      {
        scheduleId: 'mistral-ministral-3b-2512-std',
        label: 'Standard Serverless Rate',
        effectiveFrom: '2025-12-01',
        effectiveUntil: null,
        conditionType: 'standard',
        inputUsdPerMillion: 0.1,
        outputUsdPerMillion: 0.1,
        cachedInputRead: {
          status: 'not_documented',
          reason: 'Official Mistral pricing does not confirm a separate cached read rate for Ministral 3 3B.',
        },
        cacheWrite: {
          behavior: 'not_documented',
          ttlTiers: [],
          note: 'No official cache-write pricing documented for Ministral 3 3B.',
        },
        cacheStorage: {
          status: 'not_documented',
          reason: 'No official cache storage pricing documented for Ministral 3 3B.',
        },
        executionModes: {
          batchApi: {
            status: 'available',
            discountFraction: 0.5,
            inputMultiplier: 0.5,
            outputMultiplier: 0.5,
            discountAppliesToCacheReads: 'not_documented',
            stacksWithCaching: 'not_documented',
            completionWindow: '24h',
            note: 'Mistral Batch API provides 50% discount.',
          },
        },
        regionalSurcharges: [
          {
            regionScope: 'EU regional inference endpoint',
            multiplier: 1.1,
            note: '+10% surcharge applies for EU regional endpoints.',
          },
        ],
        verificationStatus: 'verified',
        sourceUrls: [MISTRAL_PRICING_URL, MISTRAL_MODELS_DOC_URL],
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    unverifiedScheduleLimitations: [],
    pricingConditionsSummary:
      'Canonical ID ministral-3b-2512; symmetric $0.10/$0.10 rate; caching not documented on official pricing card; Batch 50%; EU regional +10%.',
    cachingPolicy: {
      implicitCaching: { supported: 'not_documented', note: 'Cached rates not confirmed on official pricing page.' },
      explicitCaching: { supported: 'not_documented', note: 'Not documented.' },
    },
    taskEvidence: buildMissingOrBlockedTaskEvidence('missing'),
    compositeBenchmarks: [],
    provenanceSources: [
      { role: 'pricing', label: 'Mistral AI Pricing', url: MISTRAL_PRICING_URL, verifiedAt: CATALOG_RESEARCH_DATE },
      { role: 'model_id_registry', label: 'Mistral Models Overview', url: MISTRAL_MODELS_DOC_URL, verifiedAt: CATALOG_RESEARCH_DATE },
    ],
    researchedAt: CATALOG_RESEARCH_DATE,
  },

  // ===================================================
  // 5. DEEPSEEK (2 models — Documented Mid-Tier Gap)
  // ===================================================
  {
    catalogId: 'deepseek:deepseek-v4-pro',
    provider: 'deepseek',
    providerName: 'DeepSeek',
    apiPlatform: 'DeepSeek Official API',
    apiModelId: 'deepseek-v4-pro',
    modelVersionTag: 'DeepSeek-V4-Pro-0813',
    apiAliases: ['DeepSeek-V4-Pro-0813'],
    displayName: 'DeepSeek V4 Pro',
    providerCatalogPosition: 'flagship',
    lifecycleStatus: 'active',
    deprecatedAt: null,
    shutdownAt: null,
    replacementModelId: null,
    eligibleForActiveRecommendations: true,
    accessTierRestriction: 'General Availability (DeepSeek API)',
    contextWindowTokens: 1_000_000,
    maxOutputTokens: 384_000,
    modalities: ['text'],
    currency: 'USD',
    pricingUnit: 'per_1m_tokens',
    pricingSchedules: [
      {
        scheduleId: 'deepseek-v4-pro-peak',
        label: 'Peak UTC Hours (Mon-Fri 01:00-04:00 & 06:00-10:00 UTC excl. Chinese holidays)',
        effectiveFrom: null,
        effectiveUntil: null,
        conditionType: 'peak_hours',
        scheduleWindow: {
          timezone: 'UTC',
          windows: ['01:00-04:00 UTC', '06:00-10:00 UTC'],
          excludedDays: ['Saturday', 'Sunday'],
          excludedHolidays: 'Official Chinese public holidays follow off-peak pricing.',
          note: 'Standard peak rate applies during Mon-Fri peak UTC windows excluding Chinese holidays.',
        },
        inputUsdPerMillion: 1.32,
        outputUsdPerMillion: 3.96,
        cachedInputRead: {
          status: 'priced',
          usdPerMillionTokens: 0.044,
        },
        cacheWrite: {
          behavior: 'billed_at_standard_input',
          ttlTiers: [
            {
              ttlLabel: 'Automatic context cache miss (peak)',
              price: { status: 'priced', usdPerMillionTokens: 1.32 },
            },
          ],
          note: 'Automatic prefix caching charges cache-miss input rate ($1.32/1M peak).',
        },
        cacheStorage: {
          status: 'not_documented',
          reason: 'DeepSeek documents cache hit/miss rates without a separate passive storage fee.',
        },
        executionModes: {
          batchApi: {
            status: 'not_supported',
            reason: 'DeepSeek uses time-of-day Peak/Off-Peak pricing rather than a separate Batch API.',
          },
        },
        regionalSurcharges: [],
        verificationStatus: 'verified',
        sourceUrls: [DEEPSEEK_PRICING_URL],
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
      {
        scheduleId: 'deepseek-v4-pro-off-peak',
        label: 'Off-Peak UTC Hours (All other UTC hours, weekends & Chinese public holidays — 50% off)',
        effectiveFrom: null,
        effectiveUntil: null,
        conditionType: 'off_peak_hours',
        scheduleWindow: {
          timezone: 'UTC',
          windows: ['All hours outside 01:00-04:00 & 06:00-10:00 UTC Mon-Fri'],
          excludedDays: [],
          excludedHolidays: 'Official Chinese public holidays receive 50% off-peak rates all day.',
          note: 'Off-peak schedule cuts cache miss, cache hit, and output rates by 50%.',
        },
        inputUsdPerMillion: 0.66,
        outputUsdPerMillion: 1.98,
        cachedInputRead: {
          status: 'priced',
          usdPerMillionTokens: 0.022,
        },
        cacheWrite: {
          behavior: 'billed_at_standard_input',
          ttlTiers: [
            {
              ttlLabel: 'Automatic context cache miss (off-peak)',
              price: { status: 'priced', usdPerMillionTokens: 0.66 },
            },
          ],
          note: 'Automatic prefix caching charges off-peak cache-miss input rate ($0.66/1M).',
        },
        cacheStorage: {
          status: 'not_documented',
          reason: 'DeepSeek documents cache hit/miss rates without a separate passive storage fee.',
        },
        executionModes: {
          batchApi: {
            status: 'not_supported',
            reason: 'DeepSeek uses time-of-day Peak/Off-Peak pricing rather than a separate Batch API.',
          },
        },
        regionalSurcharges: [],
        verificationStatus: 'verified',
        sourceUrls: [DEEPSEEK_PRICING_URL],
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    unverifiedScheduleLimitations: [],
    pricingConditionsSummary:
      'Peak vs. Off-Peak (50% off) UTC schedule; automatic context caching ($0.044 peak / $0.022 off-peak hit); no separate Batch API; text-only.',
    cachingPolicy: {
      implicitCaching: { supported: true, note: 'Automatic context caching on disk.' },
      explicitCaching: { supported: false, note: 'Automatic caching only.' },
    },
    taskEvidence: buildMissingOrBlockedTaskEvidence('missing'),
    compositeBenchmarks: [],
    provenanceSources: [
      { role: 'pricing', label: 'DeepSeek API Pricing Docs', url: DEEPSEEK_PRICING_URL, verifiedAt: CATALOG_RESEARCH_DATE },
    ],
    researchedAt: CATALOG_RESEARCH_DATE,
  },
  {
    catalogId: 'deepseek:deepseek-flash',
    provider: 'deepseek',
    providerName: 'DeepSeek',
    apiPlatform: 'DeepSeek Official API',
    apiModelId: 'deepseek-flash',
    modelVersionTag: 'DeepSeek-V4.1-Flash-1214',
    apiAliases: ['deepseek-v4-flash', 'DeepSeek-V4.1-Flash-1214'],
    displayName: 'DeepSeek Flash (V4.1 Flash)',
    providerCatalogPosition: 'small_low_cost',
    lifecycleStatus: 'active',
    deprecatedAt: null,
    shutdownAt: null,
    replacementModelId: null,
    eligibleForActiveRecommendations: true,
    accessTierRestriction: 'General Availability (DeepSeek API)',
    contextWindowTokens: 1_000_000,
    maxOutputTokens: 384_000,
    modalities: ['text', 'image'],
    currency: 'USD',
    pricingUnit: 'per_1m_tokens',
    pricingSchedules: [
      {
        scheduleId: 'deepseek-flash-peak',
        label: 'Peak UTC Hours (Mon-Fri 01:00-04:00 & 06:00-10:00 UTC excl. Chinese holidays)',
        effectiveFrom: null,
        effectiveUntil: null,
        conditionType: 'peak_hours',
        scheduleWindow: {
          timezone: 'UTC',
          windows: ['01:00-04:00 UTC', '06:00-10:00 UTC'],
          excludedDays: ['Saturday', 'Sunday'],
          excludedHolidays: 'Official Chinese public holidays follow off-peak pricing.',
          note: 'Standard peak rate applies during Mon-Fri peak UTC windows excluding Chinese holidays.',
        },
        inputUsdPerMillion: 0.3,
        outputUsdPerMillion: 1.2,
        cachedInputRead: {
          status: 'priced',
          usdPerMillionTokens: 0.006,
        },
        cacheWrite: {
          behavior: 'billed_at_standard_input',
          ttlTiers: [
            {
              ttlLabel: 'Automatic context cache miss (peak)',
              price: { status: 'priced', usdPerMillionTokens: 0.3 },
            },
          ],
          note: 'Automatic prefix caching charges cache-miss input rate ($0.30/1M peak).',
        },
        cacheStorage: {
          status: 'not_documented',
          reason: 'DeepSeek documents cache hit/miss rates without a separate passive storage fee.',
        },
        executionModes: {
          batchApi: {
            status: 'not_supported',
            reason: 'DeepSeek uses time-of-day Peak/Off-Peak pricing rather than a separate Batch API.',
          },
        },
        regionalSurcharges: [],
        verificationStatus: 'verified',
        sourceUrls: [DEEPSEEK_PRICING_URL],
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
      {
        scheduleId: 'deepseek-flash-off-peak',
        label: 'Off-Peak UTC Hours (All other UTC hours, weekends & Chinese public holidays — 50% off)',
        effectiveFrom: null,
        effectiveUntil: null,
        conditionType: 'off_peak_hours',
        scheduleWindow: {
          timezone: 'UTC',
          windows: ['All hours outside 01:00-04:00 & 06:00-10:00 UTC Mon-Fri'],
          excludedDays: [],
          excludedHolidays: 'Official Chinese public holidays receive 50% off-peak rates all day.',
          note: 'Off-peak schedule cuts cache miss, cache hit, and output rates by 50%.',
        },
        inputUsdPerMillion: 0.15,
        outputUsdPerMillion: 0.6,
        cachedInputRead: {
          status: 'priced',
          usdPerMillionTokens: 0.003,
        },
        cacheWrite: {
          behavior: 'billed_at_standard_input',
          ttlTiers: [
            {
              ttlLabel: 'Automatic context cache miss (off-peak)',
              price: { status: 'priced', usdPerMillionTokens: 0.15 },
            },
          ],
          note: 'Automatic prefix caching charges off-peak cache-miss input rate ($0.15/1M).',
        },
        cacheStorage: {
          status: 'not_documented',
          reason: 'DeepSeek documents cache hit/miss rates without a separate passive storage fee.',
        },
        executionModes: {
          batchApi: {
            status: 'not_supported',
            reason: 'DeepSeek uses time-of-day Peak/Off-Peak pricing rather than a separate Batch API.',
          },
        },
        regionalSurcharges: [],
        verificationStatus: 'verified',
        sourceUrls: [DEEPSEEK_PRICING_URL],
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    unverifiedScheduleLimitations: [],
    pricingConditionsSummary:
      'Peak ($0.30/$1.20) vs. Off-Peak ($0.15/$0.60); auto cache hits $0.006/$0.003; no separate Batch API; native vision supported.',
    cachingPolicy: {
      implicitCaching: { supported: true, note: 'Automatic context caching ($0.006 peak / $0.003 off-peak read).' },
      explicitCaching: { supported: false, note: 'Automatic caching only.' },
    },
    taskEvidence: buildTaskEvidenceWithOverrides({
      reasoning: {
        providerReportedBenchmarks: [
          {
            benchmarkName: 'GPQA Diamond (Pass@1)',
            modelSnapshotEvaluated: 'DeepSeek-V4.1-Flash',
            scoreDisplay: '90.9%',
            numericScore: 90.9,
            unit: 'percentage',
            evaluationDate: '2026-12-14',
            evaluationHarness: 'DeepSeek official evaluation (reasoning_effort=100)',
            sourceAttribution: 'provider_reported',
            sourceUrl: DEEPSEEK_V41_FLASH_CARD_URL,
          },
        ],
        rationale:
          'Provider-reported GPQA Diamond (90.9% Pass@1) on reasoning; uncalibrated raw score.',
      },
      code_generation: {
        providerReportedBenchmarks: [
          {
            benchmarkName: 'DeepSWE v1.1 (Resolved)',
            modelSnapshotEvaluated: 'DeepSeek-V4.1-Flash',
            scoreDisplay: '74.2%',
            numericScore: 74.2,
            unit: 'percentage',
            evaluationDate: '2026-12-14',
            evaluationHarness: 'DeepSeek official evaluation (reasoning_effort=100)',
            sourceAttribution: 'provider_reported',
            sourceUrl: DEEPSEEK_V41_FLASH_CARD_URL,
          },
          {
            benchmarkName: 'Codeforces Rating',
            modelSnapshotEvaluated: 'DeepSeek-V4.1-Flash',
            scoreDisplay: '3471',
            numericScore: 3471,
            unit: 'elo_rating',
            evaluationDate: '2026-12-14',
            evaluationHarness: 'DeepSeek official evaluation (reasoning_effort=100)',
            sourceAttribution: 'provider_reported',
            sourceUrl: DEEPSEEK_V41_FLASH_CARD_URL,
          },
        ],
        rationale:
          'Provider-reported DeepSWE v1.1 (74.2%) and Codeforces (3471) on code_generation; uncalibrated raw scores.',
      },
    }),
    compositeBenchmarks: [],
    provenanceSources: [
      { role: 'pricing', label: 'DeepSeek API Pricing Docs', url: DEEPSEEK_PRICING_URL, verifiedAt: CATALOG_RESEARCH_DATE },
      {
        role: 'benchmark_evidence',
        label: 'DeepSeek-V4.1-Flash Model Card',
        url: DEEPSEEK_V41_FLASH_CARD_URL,
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    researchedAt: CATALOG_RESEARCH_DATE,
  },

  // ========================================================
  // 6. FIREWORKS AI — Hosted Open-Weight #6 (4 models)
  // ========================================================
  {
    catalogId: 'fireworks:accounts/fireworks/models/kimi-k3p1-pro',
    provider: 'fireworks',
    providerName: 'Fireworks AI (Hosted Open-Weight)',
    apiPlatform: 'Fireworks AI Serverless API',
    apiModelId: 'accounts/fireworks/models/kimi-k3p1-pro',
    modelVersionTag: 'k3.1-pro',
    apiAliases: ['kimi-k3p1-pro'],
    displayName: 'Kimi K3.1 Pro',
    providerCatalogPosition: 'flagship',
    lifecycleStatus: 'active',
    deprecatedAt: null,
    shutdownAt: null,
    replacementModelId: null,
    eligibleForActiveRecommendations: true,
    accessTierRestriction: 'General Availability (Fireworks Serverless)',
    contextWindowTokens: 256_000,
    maxOutputTokens: null,
    modalities: ['text'],
    currency: 'USD',
    pricingUnit: 'per_1m_tokens',
    pricingSchedules: [
      {
        scheduleId: 'fireworks-kimi-k3p1-pro-std',
        label: 'Fireworks Serverless (Standard, Priority, Spot)',
        effectiveFrom: null,
        effectiveUntil: null,
        conditionType: 'standard',
        inputUsdPerMillion: 2.0,
        outputUsdPerMillion: 10.0,
        cachedInputRead: { status: 'priced', usdPerMillionTokens: 0.2 },
        cacheWrite: {
          behavior: 'billed_at_standard_input',
          ttlTiers: [
            {
              ttlLabel: 'Automatic prompt cache fill',
              price: { status: 'priced', usdPerMillionTokens: 2.0 },
            },
          ],
          note: 'Automatic prefix cache fills bill at standard input rate ($2.00/1M).',
        },
        cacheStorage: {
          status: 'not_documented',
          reason: 'Fireworks serverless pricing does not document a separate passive storage fee.',
        },
        executionModes: {
          batchApi: {
            status: 'deprecated',
            reason: 'Dedicated Fireworks Batch API deprecated; do not map Spot or Flex onto batchEligibleShare.',
          },
          spot: {
            status: 'available',
            preemptionRisk: 'preemptible_spot',
            appliesToBatchEligibleShare: false,
            inputUsdPerMillion: 1.0,
            cachedInputRead: { status: 'priced', usdPerMillionTokens: 0.1 },
            outputUsdPerMillion: 5.0,
            note: 'Preemptible Spot execution at 50% off ($1.00/$5.00, cached $0.10); requires preemption retry tolerance.',
          },
          flex: {
            status: 'not_documented',
            reason: 'Flex queued execution is not documented for kimi-k3p1-pro on Fireworks pricing.',
          },
          priorityOrFast: {
            status: 'available',
            modeName: 'priority',
            inputUsdPerMillion: 3.0,
            cachedInputRead: { status: 'priced', usdPerMillionTokens: 0.3 },
            outputUsdPerMillion: 15.0,
            note: 'Priority tier ($3.00/$15.00, cached $0.30).',
          },
        },
        regionalSurcharges: [],
        verificationStatus: 'verified',
        sourceUrls: [FIREWORKS_PRICING_URL, FIREWORKS_SPOT_FLEX_URL],
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    unverifiedScheduleLimitations: [],
    pricingConditionsSummary:
      'Standard $2.00/$10.00 (cached $0.20); Priority $3.00/$15.00; Spot $1.00/$5.00 (preemptible, distinct from batch); Flex not documented; Batch deprecated.',
    cachingPolicy: {
      implicitCaching: { supported: true, note: 'Cached read $0.20/1M (Standard), $0.10/1M (Spot).' },
      explicitCaching: { supported: 'not_documented', note: 'Automatic caching only.' },
    },
    taskEvidence: buildMissingOrBlockedTaskEvidence('missing'),
    compositeBenchmarks: [],
    provenanceSources: [
      { role: 'pricing', label: 'Fireworks AI Serverless Pricing', url: FIREWORKS_PRICING_URL, verifiedAt: CATALOG_RESEARCH_DATE },
    ],
    researchedAt: CATALOG_RESEARCH_DATE,
  },
  {
    catalogId: 'fireworks:accounts/fireworks/models/glm-5p3',
    provider: 'fireworks',
    providerName: 'Fireworks AI (Hosted Open-Weight)',
    apiPlatform: 'Fireworks AI Serverless API',
    apiModelId: 'accounts/fireworks/models/glm-5p3',
    modelVersionTag: '5.3',
    apiAliases: ['glm-5p3'],
    displayName: 'GLM 5.3',
    providerCatalogPosition: 'mid_tier',
    lifecycleStatus: 'active',
    deprecatedAt: null,
    shutdownAt: null,
    replacementModelId: null,
    eligibleForActiveRecommendations: true,
    accessTierRestriction: 'General Availability (Fireworks Serverless)',
    contextWindowTokens: 200_000,
    maxOutputTokens: null,
    modalities: ['text'],
    currency: 'USD',
    pricingUnit: 'per_1m_tokens',
    pricingSchedules: [
      {
        scheduleId: 'fireworks-glm-5p3-std',
        label: 'Fireworks Serverless (Standard, Priority, Spot, Flex)',
        effectiveFrom: null,
        effectiveUntil: null,
        conditionType: 'standard',
        inputUsdPerMillion: 1.4,
        outputUsdPerMillion: 4.4,
        cachedInputRead: { status: 'priced', usdPerMillionTokens: 0.26 },
        cacheWrite: {
          behavior: 'billed_at_standard_input',
          ttlTiers: [
            {
              ttlLabel: 'Automatic prompt cache fill',
              price: { status: 'priced', usdPerMillionTokens: 1.4 },
            },
          ],
          note: 'Automatic prefix cache fills bill at standard input rate ($1.40/1M).',
        },
        cacheStorage: {
          status: 'not_documented',
          reason: 'Fireworks serverless pricing does not document a separate passive storage fee.',
        },
        executionModes: {
          batchApi: {
            status: 'deprecated',
            reason: 'Dedicated Fireworks Batch API deprecated; Spot and Flex modeled separately.',
          },
          spot: {
            status: 'available',
            preemptionRisk: 'preemptible_spot',
            appliesToBatchEligibleShare: false,
            inputUsdPerMillion: 0.7,
            cachedInputRead: { status: 'priced', usdPerMillionTokens: 0.13 },
            outputUsdPerMillion: 2.2,
            note: 'Preemptible Spot execution at 50% off ($0.70/$2.20, cached $0.13).',
          },
          flex: {
            status: 'available',
            executionBehavior: 'queued_slower_flex',
            discountFraction: 0.5,
            inputUsdPerMillion: 0.7,
            cachedInputRead: { status: 'priced', usdPerMillionTokens: 0.13 },
            outputUsdPerMillion: 2.2,
            note: 'Queued/slower Flex execution at 50% off ($0.70/$2.20, cached $0.13); explicitly verified for GLM 5.3.',
          },
          priorityOrFast: {
            status: 'available',
            modeName: 'priority',
            inputUsdPerMillion: 1.75,
            cachedInputRead: { status: 'priced', usdPerMillionTokens: 0.325 },
            outputUsdPerMillion: 5.5,
            note: 'Priority tier ($1.75/$5.50, cached $0.325).',
          },
        },
        regionalSurcharges: [],
        verificationStatus: 'verified',
        sourceUrls: [FIREWORKS_PRICING_URL, FIREWORKS_SPOT_FLEX_URL],
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    unverifiedScheduleLimitations: [],
    pricingConditionsSummary:
      'Standard $1.40/$4.40 (cached $0.26); Priority $1.75/$5.50; Spot $0.70/$2.20; Flex $0.70/$2.20; Batch deprecated.',
    cachingPolicy: {
      implicitCaching: { supported: true, note: 'Cached read $0.26/1M (Standard), $0.13/1M (Spot/Flex).' },
      explicitCaching: { supported: 'not_documented', note: 'Automatic caching only.' },
    },
    taskEvidence: buildMissingOrBlockedTaskEvidence('missing'),
    compositeBenchmarks: [],
    provenanceSources: [
      { role: 'pricing', label: 'Fireworks AI Serverless Pricing', url: FIREWORKS_PRICING_URL, verifiedAt: CATALOG_RESEARCH_DATE },
    ],
    researchedAt: CATALOG_RESEARCH_DATE,
  },
  {
    catalogId: 'fireworks:accounts/fireworks/models/deepseek-v4p1-flash',
    provider: 'fireworks',
    providerName: 'Fireworks AI (Hosted Open-Weight)',
    apiPlatform: 'Fireworks AI Serverless API',
    apiModelId: 'accounts/fireworks/models/deepseek-v4p1-flash',
    modelVersionTag: 'v4.1-flash',
    apiAliases: ['accounts/fireworks/models/deepseek-v4p1-flash-1017', 'deepseek-v4p1-flash'],
    displayName: 'DeepSeek V4.1 Flash (Fireworks)',
    providerCatalogPosition: 'mid_tier',
    lifecycleStatus: 'active',
    deprecatedAt: null,
    shutdownAt: null,
    replacementModelId: null,
    eligibleForActiveRecommendations: true,
    accessTierRestriction: 'General Availability (Fireworks Serverless)',
    contextWindowTokens: 1_000_000,
    maxOutputTokens: null,
    modalities: ['text', 'image'],
    currency: 'USD',
    pricingUnit: 'per_1m_tokens',
    pricingSchedules: [
      {
        scheduleId: 'fireworks-deepseek-v4p1-flash-std',
        label: 'Fireworks Serverless (Standard, Priority, Spot)',
        effectiveFrom: null,
        effectiveUntil: null,
        conditionType: 'standard',
        inputUsdPerMillion: 0.3,
        outputUsdPerMillion: 1.2,
        cachedInputRead: { status: 'priced', usdPerMillionTokens: 0.006 },
        cacheWrite: {
          behavior: 'billed_at_standard_input',
          ttlTiers: [
            {
              ttlLabel: 'Automatic prompt cache fill',
              price: { status: 'priced', usdPerMillionTokens: 0.3 },
            },
          ],
          note: 'Automatic prefix cache fills bill at standard input rate ($0.30/1M).',
        },
        cacheStorage: {
          status: 'not_documented',
          reason: 'Fireworks serverless pricing does not document a separate passive storage fee.',
        },
        executionModes: {
          batchApi: {
            status: 'deprecated',
            reason: 'Dedicated Fireworks Batch API deprecated; Spot mode is not equivalent to batch.',
          },
          spot: {
            status: 'available',
            preemptionRisk: 'preemptible_spot',
            appliesToBatchEligibleShare: false,
            inputUsdPerMillion: 0.15,
            cachedInputRead: { status: 'priced', usdPerMillionTokens: 0.003 },
            outputUsdPerMillion: 0.6,
            note: 'Preemptible Spot execution at 50% off ($0.15/$0.60, cached $0.003).',
          },
          flex: {
            status: 'not_documented',
            reason: 'Flex queued execution is not documented for deepseek-v4p1-flash on Fireworks pricing.',
          },
          priorityOrFast: {
            status: 'available',
            modeName: 'priority',
            inputUsdPerMillion: 0.375,
            cachedInputRead: { status: 'priced', usdPerMillionTokens: 0.0075 },
            outputUsdPerMillion: 1.5,
            note: 'Priority tier ($0.375/$1.50, cached $0.0075).',
          },
        },
        regionalSurcharges: [],
        verificationStatus: 'verified',
        sourceUrls: [FIREWORKS_PRICING_URL, FIREWORKS_SPOT_FLEX_URL],
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    unverifiedScheduleLimitations: [],
    pricingConditionsSummary:
      'Standard $0.30/$1.20 (cached $0.006); Priority $0.375/$1.50; Spot $0.15/$0.60; Flex not documented; Batch deprecated.',
    cachingPolicy: {
      implicitCaching: { supported: true, note: 'Cached read $0.006/1M (Standard), $0.003/1M (Spot).' },
      explicitCaching: { supported: 'not_documented', note: 'Automatic caching only.' },
    },
    taskEvidence: buildMissingOrBlockedTaskEvidence('missing'),
    compositeBenchmarks: [],
    provenanceSources: [
      { role: 'pricing', label: 'Fireworks AI Serverless Pricing', url: FIREWORKS_PRICING_URL, verifiedAt: CATALOG_RESEARCH_DATE },
    ],
    researchedAt: CATALOG_RESEARCH_DATE,
  },
  {
    catalogId: 'fireworks:accounts/fireworks/models/glm-5p3-flash',
    provider: 'fireworks',
    providerName: 'Fireworks AI (Hosted Open-Weight)',
    apiPlatform: 'Fireworks AI Serverless API',
    apiModelId: 'accounts/fireworks/models/glm-5p3-flash',
    modelVersionTag: '5.3-flash',
    apiAliases: ['glm-5p3-flash'],
    displayName: 'GLM 5.3 Flash',
    providerCatalogPosition: 'small_low_cost',
    lifecycleStatus: 'active',
    deprecatedAt: null,
    shutdownAt: null,
    replacementModelId: null,
    eligibleForActiveRecommendations: true,
    accessTierRestriction: 'General Availability (Fireworks Serverless)',
    contextWindowTokens: 200_000,
    maxOutputTokens: null,
    modalities: ['text'],
    currency: 'USD',
    pricingUnit: 'per_1m_tokens',
    pricingSchedules: [
      {
        scheduleId: 'fireworks-glm-5p3-flash-std',
        label: 'Fireworks Serverless (Standard, Priority, Spot, Flex)',
        effectiveFrom: null,
        effectiveUntil: null,
        conditionType: 'standard',
        inputUsdPerMillion: 0.15,
        outputUsdPerMillion: 0.5,
        cachedInputRead: { status: 'priced', usdPerMillionTokens: 0.03 },
        cacheWrite: {
          behavior: 'billed_at_standard_input',
          ttlTiers: [
            {
              ttlLabel: 'Automatic prompt cache fill',
              price: { status: 'priced', usdPerMillionTokens: 0.15 },
            },
          ],
          note: 'Automatic prefix cache fills bill at standard input rate ($0.15/1M).',
        },
        cacheStorage: {
          status: 'not_documented',
          reason: 'Fireworks serverless pricing does not document a separate passive storage fee.',
        },
        executionModes: {
          batchApi: {
            status: 'deprecated',
            reason: 'Dedicated Fireworks Batch API deprecated; Spot and Flex modeled separately.',
          },
          spot: {
            status: 'available',
            preemptionRisk: 'preemptible_spot',
            appliesToBatchEligibleShare: false,
            inputUsdPerMillion: 0.075,
            cachedInputRead: { status: 'priced', usdPerMillionTokens: 0.015 },
            outputUsdPerMillion: 0.25,
            note: 'Preemptible Spot execution at 50% off ($0.075/$0.25, cached $0.015).',
          },
          flex: {
            status: 'available',
            executionBehavior: 'queued_slower_flex',
            discountFraction: 0.5,
            inputUsdPerMillion: 0.075,
            cachedInputRead: { status: 'priced', usdPerMillionTokens: 0.015 },
            outputUsdPerMillion: 0.25,
            note: 'Queued/slower Flex execution at 50% off ($0.075/$0.25, cached $0.015); verified for GLM 5.3 Flash.',
          },
          priorityOrFast: {
            status: 'available',
            modeName: 'priority',
            inputUsdPerMillion: 0.1875,
            cachedInputRead: { status: 'priced', usdPerMillionTokens: 0.0375 },
            outputUsdPerMillion: 0.625,
            note: 'Priority tier ($0.1875/$0.625, cached $0.0375).',
          },
        },
        regionalSurcharges: [],
        verificationStatus: 'verified',
        sourceUrls: [FIREWORKS_PRICING_URL, FIREWORKS_SPOT_FLEX_URL],
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    unverifiedScheduleLimitations: [],
    pricingConditionsSummary:
      'Standard $0.15/$0.50 (cached $0.03); Priority $0.1875/$0.625; Spot $0.075/$0.25; Flex $0.075/$0.25; Batch deprecated.',
    cachingPolicy: {
      implicitCaching: { supported: true, note: 'Cached read $0.03/1M (Standard), $0.015/1M (Spot/Flex).' },
      explicitCaching: { supported: 'not_documented', note: 'Automatic caching only.' },
    },
    taskEvidence: buildMissingOrBlockedTaskEvidence('missing'),
    compositeBenchmarks: [],
    provenanceSources: [
      { role: 'pricing', label: 'Fireworks AI Serverless Pricing', url: FIREWORKS_PRICING_URL, verifiedAt: CATALOG_RESEARCH_DATE },
    ],
    researchedAt: CATALOG_RESEARCH_DATE,
  },

  // ===============================================================
  // 7. TOGETHER AI (Legacy Milestone 1 Compatibility — 1 model)
  // ===============================================================
  {
    catalogId: 'together:deepseek-ai/DeepSeek-V4.1-Flash',
    provider: 'together',
    providerName: 'Together AI (Legacy Workload Compatibility)',
    apiPlatform: 'Together AI Serverless API',
    apiModelId: 'deepseek-ai/DeepSeek-V4.1-Flash',
    modelVersionTag: 'V4.1-Flash',
    apiAliases: [
      'deepseek-ai/DeepSeek-V4.1-Flash-1017',
      'deepseek-ai/DeepSeek-V4.1-Flash-1214',
    ],
    displayName: 'DeepSeek V4.1 Flash (Together Serverless)',
    providerCatalogPosition: 'small_low_cost',
    lifecycleStatus: 'active',
    deprecatedAt: null,
    shutdownAt: null,
    replacementModelId: null,
    eligibleForActiveRecommendations: true,
    accessTierRestriction: 'General Availability (Together Serverless; retained for Milestone 1 compatibility)',
    contextWindowTokens: 1_000_000,
    maxOutputTokens: null,
    modalities: ['text', 'image'],
    currency: 'USD',
    pricingUnit: 'per_1m_tokens',
    pricingSchedules: [
      {
        scheduleId: 'together-deepseek-v4-1-flash-std',
        label: 'Together Serverless Standard & Fast Tier',
        effectiveFrom: null,
        effectiveUntil: null,
        conditionType: 'standard',
        inputUsdPerMillion: 0.3,
        outputUsdPerMillion: 1.2,
        cachedInputRead: { status: 'priced', usdPerMillionTokens: 0.006 },
        cacheWrite: {
          behavior: 'billed_at_standard_input',
          ttlTiers: [
            {
              ttlLabel: 'Cache fill / miss',
              price: { status: 'priced', usdPerMillionTokens: 0.3 },
            },
          ],
          note: 'Standard input rate ($0.30/1M) applies on cache misses.',
        },
        cacheStorage: {
          status: 'not_documented',
          reason: 'Together AI does not document a passive cache storage fee for serverless endpoints.',
        },
        executionModes: {
          batchApi: {
            status: 'not_documented',
            reason: 'Batch API discount rate is not documented for DeepSeek-V4.1-Flash on Together AI.',
          },
          priorityOrFast: {
            status: 'available',
            modeName: 'fast',
            inputUsdPerMillion: 0.6,
            cachedInputRead: { status: 'priced', usdPerMillionTokens: 0.012 },
            outputUsdPerMillion: 2.4,
            note: 'Together AI Fast tier priced at 2x ($0.60 in / $2.40 out).',
          },
        },
        regionalSurcharges: [],
        verificationStatus: 'verified',
        sourceUrls: [TOGETHER_PRICING_URL],
        verifiedAt: CATALOG_RESEARCH_DATE,
      },
    ],
    unverifiedScheduleLimitations: [],
    pricingConditionsSummary:
      'Retained for Milestone 1 together workloads; Standard $0.30/$1.20 (cached $0.006), Fast 2x ($0.60/$2.40). Together lacks a verified active flagship or Qwen3.5-9B canonical price.',
    cachingPolicy: {
      implicitCaching: { supported: true, note: 'Cached read $0.006/1M on standard tier.' },
      explicitCaching: { supported: 'not_documented', note: 'Not documented.' },
    },
    taskEvidence: buildMissingOrBlockedTaskEvidence('missing'),
    compositeBenchmarks: [],
    provenanceSources: [
      { role: 'pricing', label: 'Together AI Pricing', url: TOGETHER_PRICING_URL, verifiedAt: CATALOG_RESEARCH_DATE },
    ],
    researchedAt: CATALOG_RESEARCH_DATE,
  },
]

export const PROVIDER_COVERAGE_SUMMARIES: ProviderCoverageSummary[] = [
  {
    provider: 'openai',
    providerName: 'OpenAI',
    primaryAssignmentRole: 'primary_six',
    coverageStatus: 'complete_3_tiers',
    tiersPresent: ['flagship', 'mid_tier', 'small_low_cost', 'legacy_baseline'],
    activeRecommendedModelCount: 4,
    blockedOrNonRecommendedCount: 1,
    unresolvedGaps: [],
    excludedModels: [
      {
        provider: 'openai',
        apiModelId: 'gpt-5',
        displayName: 'GPT-5',
        status: 'retired',
        deprecatedAt: null,
        shutdownAt: '2026-12-11',
        exclusionReason: 'Shut down on 2026-12-11 prior to catalog research date 2026-12-17.',
        sourceUrl: OPENAI_DEPRECATIONS_URL,
      },
      {
        provider: 'openai',
        apiModelId: 'gpt-5-mini',
        displayName: 'GPT-5 mini',
        status: 'retired',
        deprecatedAt: null,
        shutdownAt: '2026-12-11',
        exclusionReason: 'Shut down on 2026-12-11 prior to catalog research date 2026-12-17.',
        sourceUrl: OPENAI_DEPRECATIONS_URL,
      },
      {
        provider: 'openai',
        apiModelId: 'o3',
        displayName: 'OpenAI o3',
        status: 'retired',
        deprecatedAt: null,
        shutdownAt: '2026-12-11',
        exclusionReason: 'Shut down on 2026-12-11 prior to catalog research date 2026-12-17.',
        sourceUrl: OPENAI_DEPRECATIONS_URL,
      },
    ],
    notes: 'All 3 active tiers covered (gpt-6.3-astra, gpt-6.2-sol/gpt-6.1-terra, gpt-6-luna); gpt-4.1 retained as deprecated baseline only.',
  },
  {
    provider: 'anthropic',
    providerName: 'Anthropic',
    primaryAssignmentRole: 'primary_six',
    coverageStatus: 'complete_3_tiers',
    tiersPresent: ['flagship', 'mid_tier', 'small_low_cost'],
    activeRecommendedModelCount: 3,
    blockedOrNonRecommendedCount: 0,
    unresolvedGaps: [],
    excludedModels: [],
    notes: 'All 3 active tiers covered (claude-opus-5-5, claude-sonnet-5-5, claude-haiku-5-5).',
  },
  {
    provider: 'google',
    providerName: 'Google Gemini',
    primaryAssignmentRole: 'primary_six',
    coverageStatus: 'complete_3_tiers',
    tiersPresent: ['flagship', 'mid_tier', 'small_low_cost', 'legacy_baseline'],
    activeRecommendedModelCount: 5,
    blockedOrNonRecommendedCount: 2,
    unresolvedGaps: [
      'Rumored 2027-01-12 Gemini 4 1.25x explicit cache-write surcharge is unverified on canonical ai.google.dev/gemini-api/docs/pricing and excluded from pricingSchedules.',
    ],
    excludedModels: [
      {
        provider: 'google',
        apiModelId: 'gemini-2.5-pro',
        displayName: 'Gemini 2.5 Pro',
        status: 'deprecated_excluded',
        deprecatedAt: null,
        shutdownAt: null,
        exclusionReason: 'Deprecated legacy tier superseded by Gemini 4 family.',
        sourceUrl: GOOGLE_MODELS_URL,
      },
    ],
    notes: 'Strictly Gemini Developer API pricing (distinct from Vertex AI). Preview (gemini-3.1-pro-preview) and restricted (gemini-2.5-flash-lite) excluded from recommendations.',
  },
  {
    provider: 'mistral',
    providerName: 'Mistral AI',
    primaryAssignmentRole: 'primary_six',
    coverageStatus: 'complete_3_tiers',
    tiersPresent: ['flagship', 'mid_tier', 'small_low_cost'],
    activeRecommendedModelCount: 4,
    blockedOrNonRecommendedCount: 0,
    unresolvedGaps: [],
    excludedModels: [
      {
        provider: 'mistral',
        apiModelId: 'codestral-2508',
        displayName: 'Codestral (25.08)',
        status: 'retiring_imminently',
        deprecatedAt: '2026-11-30',
        shutdownAt: '2026-12-31',
        exclusionReason: 'Deprecated 2026-11-30 and retiring 2026-12-31; excluded from active recommendations.',
        sourceUrl: MISTRAL_DEPRECATIONS_URL,
      },
      {
        provider: 'mistral',
        apiModelId: 'mistral-large-2512',
        displayName: 'Mistral Large 3 (25.12)',
        status: 'deprecated_excluded',
        deprecatedAt: '2026-10-31',
        shutdownAt: '2027-04-30',
        exclusionReason: 'Deprecated 2026-10-31 in favor of mistral-large-4-0; retiring 2027-04-30.',
        sourceUrl: MISTRAL_DEPRECATIONS_URL,
      },
      {
        provider: 'mistral',
        apiModelId: 'mistral-medium-3-5',
        displayName: 'Mistral Medium 3.5',
        status: 'deprecated_excluded',
        deprecatedAt: '2026-10-31',
        shutdownAt: '2027-04-30',
        exclusionReason: 'Deprecated 2026-10-31 with retirement on 2027-04-30; excluded per Milestone 2 rules.',
        sourceUrl: MISTRAL_DEPRECATIONS_URL,
      },
    ],
    notes: 'All 3 active tiers verified with canonical API IDs separated from aliases.',
  },
  {
    provider: 'deepseek',
    providerName: 'DeepSeek',
    primaryAssignmentRole: 'primary_six',
    coverageStatus: 'incomplete_documented_gap',
    tiersPresent: ['flagship', 'small_low_cost'],
    activeRecommendedModelCount: 2,
    blockedOrNonRecommendedCount: 0,
    unresolvedGaps: [
      'UNRESOLVED REQUIREMENT: Official DeepSeek pricing docs (api-docs.deepseek.com/quick_start/pricing) list only 2 active endpoints (deepseek-v4-pro flagship and deepseek-flash small_low_cost). No verified mid-tier DeepSeek model exists.',
    ],
    excludedModels: [
      {
        provider: 'deepseek',
        apiModelId: 'deepseek-chat',
        displayName: 'DeepSeek Chat (legacy alias)',
        status: 'retired',
        deprecatedAt: null,
        shutdownAt: null,
        exclusionReason: 'Retired endpoint replaced by deepseek-v4-pro and deepseek-flash.',
        sourceUrl: DEEPSEEK_PRICING_URL,
      },
      {
        provider: 'deepseek',
        apiModelId: 'deepseek-reasoner',
        displayName: 'DeepSeek Reasoner (legacy alias)',
        status: 'retired',
        deprecatedAt: null,
        shutdownAt: null,
        exclusionReason: 'Retired endpoint replaced by deepseek-v4-pro and deepseek-flash.',
        sourceUrl: DEEPSEEK_PRICING_URL,
      },
    ],
    notes: 'Honest documented gap: 2/3 tiers available. No tier mislabeling applied.',
  },
  {
    provider: 'fireworks',
    providerName: 'Fireworks AI (Hosted Open-Weight)',
    primaryAssignmentRole: 'primary_six',
    coverageStatus: 'complete_3_tiers',
    tiersPresent: ['flagship', 'mid_tier', 'small_low_cost'],
    activeRecommendedModelCount: 4,
    blockedOrNonRecommendedCount: 0,
    unresolvedGaps: [],
    excludedModels: [],
    notes: 'Selected as #6 hosted open-weight provider over Groq (Contact Sales / no flagship) and Together AI (missing verified flagship). Spot and Flex execution modes modeled separately from deprecated Batch API.',
  },
  {
    provider: 'together',
    providerName: 'Together AI (Legacy Workload Compatibility)',
    primaryAssignmentRole: 'legacy_milestone_1_compatibility',
    coverageStatus: 'legacy_partial_compatibility',
    tiersPresent: ['small_low_cost'],
    activeRecommendedModelCount: 1,
    blockedOrNonRecommendedCount: 0,
    unresolvedGaps: [
      'Together AI lacks a verified active flagship model in its current serverless table (DeepSeek-V4-Pro-0813 / Qwen3.7-Max removed or deprecating).',
      'Qwen/Qwen3.5-9B excluded from verified catalog pricing because candidate $0.17/$0.25 rates were not directly verified on canonical together.ai/pricing.',
    ],
    excludedModels: [
      {
        provider: 'together',
        apiModelId: 'Qwen/Qwen3.5-9B',
        displayName: 'Qwen 3.5 9B',
        status: 'unverified_pricing_or_id',
        deprecatedAt: null,
        shutdownAt: null,
        exclusionReason: 'Third-party aggregator discrepancy ($0.17/$0.25 vs stale $1.00/$1.50); unverified directly on official together.ai pricing.',
        sourceUrl: TOGETHER_PRICING_URL,
      },
    ],
    notes: 'Retained solely so existing Milestone 1 together workloads remain resolvable without altering WorkloadProvider.',
  },
]

export function validateModelCatalog(
  entries: readonly ModelCatalogEntry[] = MODEL_CATALOG,
  summaries: readonly ProviderCoverageSummary[] = PROVIDER_COVERAGE_SUMMARIES,
) {
  const catalogResult = modelCatalogCollectionSchema.safeParse(entries)
  const summaryResult = z.array(providerCoverageSummarySchema).safeParse(summaries)

  return {
    ok: catalogResult.success && summaryResult.success,
    catalogIssues: catalogResult.success ? [] : catalogResult.error.issues,
    summaryIssues: summaryResult.success ? [] : summaryResult.error.issues,
  }
}

export function resolveEffectivePricingSchedules(
  entry: ModelCatalogEntry,
  asOfDate: string = CATALOG_RESEARCH_DATE,
): PricingSchedule[] {
  return entry.pricingSchedules.filter((schedule) => {
    if (schedule.verificationStatus !== 'verified') {
      return false
    }
    if (schedule.effectiveFrom && asOfDate < schedule.effectiveFrom) {
      return false
    }
    if (schedule.effectiveUntil && asOfDate > schedule.effectiveUntil) {
      return false
    }
    return true
  })
}

export function getModelsByProvider(provider: CatalogProviderId): ModelCatalogEntry[] {
  return MODEL_CATALOG.filter((entry) => entry.provider === provider)
}

export function getActiveRecommendableModels(provider?: CatalogProviderId): ModelCatalogEntry[] {
  return MODEL_CATALOG.filter((entry) => {
    if (!entry.eligibleForActiveRecommendations || entry.lifecycleStatus !== 'active') {
      return false
    }
    if (provider && entry.provider !== provider) {
      return false
    }
    return true
  })
}

export function getCatalogEntryByModelId(
  provider: CatalogProviderId,
  apiModelIdOrAlias: string,
): ModelCatalogEntry | undefined {
  const normalized = apiModelIdOrAlias.trim()
  return MODEL_CATALOG.find(
    (entry) =>
      entry.provider === provider &&
      (entry.apiModelId === normalized || entry.apiAliases.includes(normalized)),
  )
}

export function getTaskCategoryForWorkloadTask(taskType: TaskType): CatalogTaskCategory {
  return WORKLOAD_TASK_TO_CATALOG_CATEGORY[taskType]
}
