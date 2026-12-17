import { describe, expect, it } from 'vitest'
import {
  CATALOG_PROVIDERS,
  CATALOG_TASK_CATEGORIES,
  PRIMARY_CATALOG_PROVIDERS,
  WORKLOAD_TASK_TO_CATALOG_CATEGORY,
  type ModelCatalogEntry,
} from '../types/modelCatalog'
import { TASK_TYPES, WORKLOAD_PROVIDERS } from '../types/workload'
import {
  CATALOG_RESEARCH_DATE,
  MODEL_CATALOG,
  PROVIDER_COVERAGE_SUMMARIES,
  getActiveRecommendableModels,
  getCatalogEntryByModelId,
  getModelsByProvider,
  getTaskCategoryForWorkloadTask,
  modelCatalogEntrySchema,
  resolveEffectivePricingSchedules,
  validateModelCatalog,
} from './modelCatalog'

describe('Milestone 2 Model Catalog Integrity & Validation', () => {
  it('passes strict Zod validation across all catalog entries and provider coverage summaries', () => {
    const result = validateModelCatalog()
    expect(result.catalogIssues).toEqual([])
    expect(result.summaryIssues).toEqual([])
    expect(result.ok).toBe(true)
  })

  it('contains unique catalogIds, unique (provider, apiModelId) pairs, and valid provenance URLs', () => {
    expect(MODEL_CATALOG.length).toBe(26)

    const catalogIds = new Set<string>()
    const providerModelPairs = new Set<string>()

    for (const entry of MODEL_CATALOG) {
      expect(catalogIds.has(entry.catalogId)).toBe(false)
      catalogIds.add(entry.catalogId)

      const pair = `${entry.provider}::${entry.apiModelId}`
      expect(providerModelPairs.has(pair)).toBe(false)
      providerModelPairs.add(pair)

      expect(entry.currency).toBe('USD')
      expect(entry.pricingUnit).toBe('per_1m_tokens')
      expect(entry.researchedAt).toBe(CATALOG_RESEARCH_DATE)
      expect(entry.provenanceSources.length).toBeGreaterThanOrEqual(1)
      expect(entry.pricingSchedules.length).toBeGreaterThanOrEqual(1)

      for (const src of entry.provenanceSources) {
        expect(() => new URL(src.url)).not.toThrow()
      }
      for (const schedule of entry.pricingSchedules) {
        expect(schedule.verificationStatus).toBe('verified')
        expect(schedule.sourceUrls.length).toBeGreaterThanOrEqual(1)
      }
    }
  })

  it('represents all eight catalog task categories on every model', () => {
    expect(CATALOG_TASK_CATEGORIES).toHaveLength(8)
    expect(CATALOG_TASK_CATEGORIES).toContain('terminal_agentic_coding')
    expect(CATALOG_TASK_CATEGORIES).toContain('other_unclassified')

    for (const entry of MODEL_CATALOG) {
      const keys = Object.keys(entry.taskEvidence).sort()
      expect(keys).toEqual([...CATALOG_TASK_CATEGORIES].sort())

      for (const category of CATALOG_TASK_CATEGORIES) {
        expect(entry.taskEvidence[category].taskCategory).toBe(category)
      }
    }
  })
})

describe('Task Mapping & other_unclassified Isolation', () => {
  it('preserves Milestone 1 TASK_TYPES and maps TaskType.other strictly to other_unclassified', () => {
    expect(TASK_TYPES).toEqual([
      'chat_support',
      'summarization',
      'classification',
      'code_generation',
      'extraction',
      'reasoning',
      'other',
    ])

    expect(WORKLOAD_TASK_TO_CATALOG_CATEGORY.other).toBe('other_unclassified')
    expect(WORKLOAD_TASK_TO_CATALOG_CATEGORY.other).not.toBe('chat')
    expect(getTaskCategoryForWorkloadTask('other')).toBe('other_unclassified')
    expect(getTaskCategoryForWorkloadTask('chat_support')).toBe('chat')
    expect(getTaskCategoryForWorkloadTask('classification')).toBe('classification_extraction')
    expect(getTaskCategoryForWorkloadTask('extraction')).toBe('classification_extraction')
    expect(getTaskCategoryForWorkloadTask('summarization')).toBe('summarization')
    expect(getTaskCategoryForWorkloadTask('code_generation')).toBe('code_generation')
    expect(getTaskCategoryForWorkloadTask('reasoning')).toBe('reasoning')
  })

  it('never allows benchmark evidence or recommendation eligibility on other_unclassified', () => {
    for (const entry of MODEL_CATALOG) {
      const otherRecord = entry.taskEvidence.other_unclassified
      expect(otherRecord.independentBenchmarks).toEqual([])
      expect(otherRecord.providerReportedBenchmarks).toEqual([])
      expect(otherRecord.recommendationEligibility).not.toBe('verified_calibrated_eligible')
      expect(otherRecord.recommendationEligibility).not.toBe('not_approved_uncalibrated')
      expect(otherRecord.recommendationEligibility).not.toBe(
        'not_approved_provider_only_uncalibrated',
      )

      if (entry.lifecycleStatus === 'active') {
        expect(otherRecord.evidenceStatus).toBe('missing_evidence')
        expect(otherRecord.recommendationEligibility).toBe('blocked_missing_evidence')
      } else {
        expect(otherRecord.evidenceStatus).toBe('blocked_lifecycle')
        expect(otherRecord.recommendationEligibility).toBe('blocked_lifecycle')
      }
    }
  })

  it('rejects catalog entries via Zod if other_unclassified contains benchmark evidence', () => {
    const sample = structuredClone(MODEL_CATALOG[0]) as ModelCatalogEntry
    sample.taskEvidence.other_unclassified = {
      taskCategory: 'other_unclassified',
      evidenceStatus: 'independent_evidence',
      calibrationStatus: 'uncalibrated_raw_scores_only',
      recommendationEligibility: 'verified_calibrated_eligible',
      independentBenchmarks: [
        {
          benchmarkName: 'Synthetic Invalid Benchmark',
          modelSnapshotEvaluated: sample.apiModelId,
          scoreDisplay: '99%',
          numericScore: 99,
          unit: 'percentage',
          evaluationDate: '2026-12-17',
          evaluationHarness: 'Invalid harness',
          sourceAttribution: 'independent',
          sourceUrl: 'https://example.com/invalid',
        },
      ],
      providerReportedBenchmarks: [],
      rationale: 'Invalid test mutation',
    }

    const parsed = modelCatalogEntrySchema.safeParse(sample)
    expect(parsed.success).toBe(false)
  })
})

describe('Benchmark Attribution, Terminal-Bench Isolation & Uncalibrated Safety', () => {
  it('maps Terminal-Bench observations strictly to terminal_agentic_coding', () => {
    let terminalBenchCount = 0

    for (const entry of MODEL_CATALOG) {
      for (const category of CATALOG_TASK_CATEGORIES) {
        const record = entry.taskEvidence[category]
        const allObs = [...record.independentBenchmarks, ...record.providerReportedBenchmarks]

        for (const obs of allObs) {
          if (obs.benchmarkName.toLowerCase().includes('terminal-bench')) {
            expect(category).toBe('terminal_agentic_coding')
            terminalBenchCount += 1
          }
        }
      }
    }

    expect(terminalBenchCount).toBe(6)
  })

  it('rejects Terminal-Bench placement outside terminal_agentic_coding', () => {
    const sample = structuredClone(MODEL_CATALOG[0]) as ModelCatalogEntry
    const tbObs = sample.taskEvidence.terminal_agentic_coding.providerReportedBenchmarks[0]
    sample.taskEvidence.chat = {
      taskCategory: 'chat',
      evidenceStatus: 'provider_reported_evidence',
      calibrationStatus: 'uncalibrated_raw_scores_only',
      recommendationEligibility: 'not_approved_provider_only_uncalibrated',
      independentBenchmarks: [],
      providerReportedBenchmarks: [tbObs],
      rationale: 'Invalid cross-mapping',
    }

    const parsed = modelCatalogEntrySchema.safeParse(sample)
    expect(parsed.success).toBe(false)
  })

  it('keeps independent and provider-reported benchmarks separated and composite Vals Index isolated on gpt-6.3-astra', () => {
    const astra = getCatalogEntryByModelId('openai', 'gpt-6.3-astra')
    expect(astra).toBeDefined()
    expect(astra!.compositeBenchmarks).toHaveLength(1)
    expect(astra!.compositeBenchmarks[0].benchmarkName).toBe('Vals Index')
    expect(astra!.compositeBenchmarks[0].canProofIndividualTaskCategory).toBe(false)
    expect(astra!.taskEvidence.terminal_agentic_coding.evidenceStatus).toBe(
      'provider_reported_evidence',
    )
    expect(astra!.taskEvidence.terminal_agentic_coding.independentBenchmarks).toEqual([])
    expect(astra!.taskEvidence.terminal_agentic_coding.recommendationEligibility).toBe(
      'not_approved_provider_only_uncalibrated',
    )

    const carbon = getCatalogEntryByModelId('google', 'gemini-4-carbon')
    expect(carbon).toBeDefined()
    expect(carbon!.taskEvidence.code_generation.evidenceStatus).toBe('independent_evidence')
    expect(carbon!.taskEvidence.terminal_agentic_coding.evidenceStatus).toBe(
      'independent_evidence',
    )
    expect(carbon!.taskEvidence.terminal_agentic_coding.recommendationEligibility).toBe(
      'not_approved_uncalibrated',
    )
    expect(carbon!.taskEvidence.chat.evidenceStatus).toBe('missing_evidence')
    expect(carbon!.taskEvidence.classification_extraction.evidenceStatus).toBe('missing_evidence')
    expect(carbon!.taskEvidence.summarization.evidenceStatus).toBe('missing_evidence')
    expect(carbon!.taskEvidence.rag_qa.evidenceStatus).toBe('missing_evidence')
    expect(carbon!.taskEvidence.reasoning.evidenceStatus).toBe('missing_evidence')

    for (const entry of MODEL_CATALOG) {
      for (const category of CATALOG_TASK_CATEGORIES) {
        const rec = entry.taskEvidence[category]
        expect(rec.calibrationStatus).toBe('uncalibrated_raw_scores_only')
        expect(rec.recommendationEligibility).not.toBe('verified_calibrated_eligible')
        for (const obs of rec.independentBenchmarks) {
          expect(obs.sourceAttribution).toBe('independent')
        }
        for (const obs of rec.providerReportedBenchmarks) {
          expect(obs.sourceAttribution).toBe('provider_reported')
        }
      }
    }
  })
})

describe('Provider Coverage, Canonical IDs, Exclusions & Lifecycle Enforcement', () => {
  it('preserves Milestone 1 WorkloadProvider and adds Fireworks via CatalogProviderId', () => {
    for (const provider of WORKLOAD_PROVIDERS) {
      expect(CATALOG_PROVIDERS).toContain(provider)
    }
    expect(CATALOG_PROVIDERS).toContain('fireworks')
    expect(PRIMARY_CATALOG_PROVIDERS).toHaveLength(6)
    expect(PROVIDER_COVERAGE_SUMMARIES).toHaveLength(CATALOG_PROVIDERS.length)
  })

  it('confirms 3-tier coverage for 5 primary providers and honest 2-tier gap for DeepSeek', () => {
    for (const provider of ['openai', 'anthropic', 'google', 'mistral', 'fireworks'] as const) {
      const summary = PROVIDER_COVERAGE_SUMMARIES.find((s) => s.provider === provider)
      expect(summary?.coverageStatus).toBe('complete_3_tiers')

      const active = getActiveRecommendableModels(provider)
      const positions = new Set(active.map((m) => m.providerCatalogPosition))
      expect(positions.has('flagship')).toBe(true)
      expect(positions.has('mid_tier')).toBe(true)
      expect(positions.has('small_low_cost')).toBe(true)
    }

    const deepseekSummary = PROVIDER_COVERAGE_SUMMARIES.find((s) => s.provider === 'deepseek')
    expect(deepseekSummary?.coverageStatus).toBe('incomplete_documented_gap')
    expect(deepseekSummary?.unresolvedGaps.length).toBeGreaterThan(0)
    const deepseekActive = getActiveRecommendableModels('deepseek')
    expect(deepseekActive.map((m) => m.providerCatalogPosition).sort()).toEqual([
      'flagship',
      'small_low_cost',
    ])
  })

  it('separates Mistral canonical API IDs from aliases and resolves both', () => {
    const large4 = getCatalogEntryByModelId('mistral', 'mistral-large-4-0')
    expect(large4).toBeDefined()
    expect(large4!.apiAliases).toEqual(['mistral-large', 'mistral-large-4', 'mistral-large-latest'])
    expect(getCatalogEntryByModelId('mistral', 'mistral-large')?.catalogId).toBe(large4!.catalogId)

    const small4 = getCatalogEntryByModelId('mistral', 'mistral-small-2603')
    expect(small4).toBeDefined()
    expect(small4!.apiAliases).toContain('mistral-small-4-0-26-03')

    expect(getCatalogEntryByModelId('mistral', 'ministral-8b-2512')).toBeDefined()
    expect(getCatalogEntryByModelId('mistral', 'ministral-3b-2512')).toBeDefined()
  })

  it('excludes retired/retiring/unverified models and blocks deprecated/preview/restricted entries', () => {
    const excludedIds = [
      'gpt-5',
      'gpt-5-mini',
      'o3',
      'codestral-2508',
      'mistral-large-2512',
      'mistral-medium-3-5',
      'gemini-2.5-pro',
      'deepseek-chat',
      'deepseek-reasoner',
      'Qwen/Qwen3.5-9B',
    ]

    for (const entry of MODEL_CATALOG) {
      expect(excludedIds).not.toContain(entry.apiModelId)
    }

    const blockedIds = ['gpt-4.1', 'gemini-3.1-pro-preview', 'gemini-2.5-flash-lite']
    const activeIds = new Set(getActiveRecommendableModels().map((m) => m.apiModelId))

    for (const id of blockedIds) {
      expect(activeIds.has(id)).toBe(false)
      const entry = MODEL_CATALOG.find((m) => m.apiModelId === id)
      expect(entry).toBeDefined()
      expect(entry!.eligibleForActiveRecommendations).toBe(false)
      for (const category of CATALOG_TASK_CATEGORIES) {
        expect(entry!.taskEvidence[category].evidenceStatus).toBe('blocked_lifecycle')
        expect(entry!.taskEvidence[category].recommendationEligibility).toBe('blocked_lifecycle')
      }
    }
  })
})

describe('Pricing Statuses, Context Cliffs, Time Windows & Execution Modes', () => {
  it('distinguishes explicit zero_price from not_documented, not_supported, and not_verified', () => {
    const opus = getCatalogEntryByModelId('anthropic', 'claude-opus-5-5')!
    expect(opus.pricingSchedules[0].cacheStorage.status).toBe('zero_price')

    const large4 = getCatalogEntryByModelId('mistral', 'mistral-large-4-0')!
    expect(large4.pricingSchedules[0].cacheStorage.status).toBe('not_documented')
    expect(large4.pricingSchedules[0].cacheWrite.behavior).toBe('billed_at_standard_input')

    const small4 = getCatalogEntryByModelId('mistral', 'mistral-small-2603')!
    expect(small4.pricingSchedules[0].cachedInputRead.status).toBe('not_supported')
    expect(small4.pricingSchedules[0].cacheStorage.status).toBe('not_supported')

    const gpt41 = getCatalogEntryByModelId('openai', 'gpt-4.1')!
    expect(gpt41.pricingSchedules[0].cachedInputRead.status).toBe('not_verified')

    const preview31 = getCatalogEntryByModelId('google', 'gemini-3.1-pro-preview')!
    expect(preview31.pricingSchedules[1].cachedInputRead.status).toBe('not_verified')
  })

  it('excludes unverified Gemini 4 2027-01-12 cache-write notice from pricingSchedules and resolves 3.8 Flash dates', () => {
    for (const id of ['gemini-4-carbon', 'gemini-4-neon', 'gemini-4-hydrogen']) {
      const entry = getCatalogEntryByModelId('google', id)!
      expect(entry.apiPlatform).toBe('Gemini Developer API (distinct from Vertex AI)')
      expect(entry.unverifiedScheduleLimitations).toHaveLength(1)
      expect(entry.unverifiedScheduleLimitations[0].verificationStatus).toBe('not_verified')
      expect(entry.unverifiedScheduleLimitations[0].excludedFromDeterministicCalculations).toBe(
        true,
      )
      expect(entry.pricingSchedules[0].cacheWrite.behavior).toBe('billed_at_standard_input')
    }

    const flash38 = getCatalogEntryByModelId('google', 'gemini-3.8-flash')!
    const dec2026 = resolveEffectivePricingSchedules(flash38, '2026-12-17')
    expect(dec2026).toHaveLength(1)
    expect(dec2026[0].inputUsdPerMillion).toBe(0.75)
    expect(dec2026[0].outputUsdPerMillion).toBe(3.75)

    const jan2027 = resolveEffectivePricingSchedules(flash38, '2027-01-01')
    expect(jan2027).toHaveLength(1)
    expect(jan2027[0].inputUsdPerMillion).toBe(1.5)
    expect(jan2027[0].outputUsdPerMillion).toBe(7.5)
  })

  it('enforces Fireworks Spot vs Flex separation and deprecated Batch API restrictions', () => {
    const fireworksModels = getModelsByProvider('fireworks')
    expect(fireworksModels).toHaveLength(4)

    for (const entry of fireworksModels) {
      const modes = entry.pricingSchedules[0].executionModes
      expect(modes.batchApi.status).toBe('deprecated')
      expect(modes.spot?.status).toBe('available')
      if (modes.spot?.status === 'available') {
        expect(modes.spot.preemptionRisk).toBe('preemptible_spot')
        expect(modes.spot.appliesToBatchEligibleShare).toBe(false)
      }
    }

    const kimi = getCatalogEntryByModelId('fireworks', 'accounts/fireworks/models/kimi-k3p1-pro')!
    expect(kimi.pricingSchedules[0].executionModes.flex?.status).toBe('not_documented')

    const dsFireworks = getCatalogEntryByModelId(
      'fireworks',
      'accounts/fireworks/models/deepseek-v4p1-flash',
    )!
    expect(dsFireworks.pricingSchedules[0].executionModes.flex?.status).toBe('not_documented')

    const glm53 = getCatalogEntryByModelId('fireworks', 'accounts/fireworks/models/glm-5p3')!
    expect(glm53.pricingSchedules[0].executionModes.flex?.status).toBe('available')

    const glmFlash = getCatalogEntryByModelId(
      'fireworks',
      'accounts/fireworks/models/glm-5p3-flash',
    )!
    expect(glmFlash.pricingSchedules[0].executionModes.flex?.status).toBe('available')
  })

  it('models DeepSeek Peak/Off-Peak UTC schedules and OpenAI/Haiku whole-request context thresholds', () => {
    const dsPro = getCatalogEntryByModelId('deepseek', 'deepseek-v4-pro')!
    expect(dsPro.pricingSchedules).toHaveLength(2)
    expect(dsPro.pricingSchedules.map((s) => s.conditionType)).toEqual([
      'peak_hours',
      'off_peak_hours',
    ])
    expect(dsPro.pricingSchedules[0].executionModes.batchApi.status).toBe('not_supported')

    const haiku = getCatalogEntryByModelId('anthropic', 'claude-haiku-5-5')!
    expect(haiku.pricingSchedules).toHaveLength(2)
    expect(haiku.pricingSchedules[0].contextThreshold?.thresholdTokens).toBe(100_000)
    expect(haiku.pricingSchedules[1].inputUsdPerMillion).toBe(0.5)

    const astra = getCatalogEntryByModelId('openai', 'gpt-6.3-astra')!
    expect(astra.pricingSchedules).toHaveLength(2)
    expect(astra.pricingSchedules[0].contextThreshold?.thresholdTokens).toBe(272_000)
    expect(astra.pricingSchedules[1].inputUsdPerMillion).toBe(16.0)
    expect(astra.pricingSchedules[1].outputUsdPerMillion).toBe(60.0)
  })
})
