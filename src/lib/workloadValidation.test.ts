import { describe, expect, it } from 'vitest'
import {
  createWorkloadRecord,
  deleteWorkloadRecord,
  updateWorkloadRecord,
  validateWorkloadForm,
  validateWorkloadInput,
  type WorkloadFormValues,
} from './workloadValidation'
import {
  DEFAULT_SEED_WORKLOADS,
  WORKLOADS_STORAGE_KEY,
  loadWorkloads,
  saveWorkloads,
  type StorageLike,
} from './workloadStorage'
import { MODEL_CATALOG } from '../data/modelCatalog'
import { assessPortfolioCosts } from './costEngine'
import {
  PROVIDER_META,
  WORKLOAD_PROVIDERS,
  type WorkloadInput,
} from '../types/workload'

function makeValidInput(overrides: Partial<WorkloadInput> = {}): WorkloadInput {
  return {
    name: 'Invoice extractor',
    provider: 'anthropic',
    currentModel: 'Claude Sonnet 4',
    monthlyRequests: 25000,
    avgInputTokens: 1800,
    avgOutputTokens: 400,
    taskType: 'extraction',
    qualityRequirement: 'high',
    cacheablePrefixShare: 40,
    batchEligibleShare: 80,
    ...overrides,
  }
}

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial))
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value)
    },
  }
}

describe('workloadValidation', () => {
  it('accepts a valid workload input and creates a record with a stable unique ID', () => {
    const first = createWorkloadRecord(
      [],
      makeValidInput(),
      new Date('2026-12-17T10:00:00.000Z'),
      () => 'wl-101',
    )
    const second = createWorkloadRecord(
      first.ok ? first.workloads : [],
      makeValidInput({ name: 'Support triage' }),
      new Date('2026-12-17T10:01:00.000Z'),
      () => 'wl-102',
    )

    expect(first.ok).toBe(true)
    expect(second.ok).toBe(true)
    if (first.ok && second.ok) {
      expect(first.workload?.id).toBe('wl-101')
      expect(second.workload?.id).toBe('wl-102')
      expect(second.workloads).toHaveLength(2)
      expect(second.workload?.provider).toBe('anthropic')
      expect(second.workload?.cacheablePrefixShare).toBe(40)
      expect(second.workload?.batchEligibleShare).toBe(80)
    }
  })

  it('rejects missing required fields', () => {
    const emptyForm: WorkloadFormValues = {
      name: '   ',
      provider: 'openai',
      currentModel: '',
      monthlyRequests: '',
      avgInputTokens: '',
      avgOutputTokens: '',
      taskType: 'chat_support',
      qualityRequirement: 'balanced',
      cacheablePrefixShare: '',
      batchEligibleShare: '',
    }

    const result = validateWorkloadForm(emptyForm)
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.fieldErrors.name).toBe('Workload name is required.')
      expect(result.fieldErrors.currentModel).toBe('Current model is required.')
      expect(result.fieldErrors.monthlyRequests).toBe('Monthly requests is required.')
      expect(result.fieldErrors.avgInputTokens).toBe('Average input tokens is required.')
      expect(result.fieldErrors.avgOutputTokens).toBe('Average output tokens is required.')
      expect(result.fieldErrors.cacheablePrefixShare).toBe('Cacheable prefix share is required.')
      expect(result.fieldErrors.batchEligibleShare).toBe('Batch-eligible share is required.')
    }
  })

  it('rejects invalid provider, task type, and quality tier values', () => {
    const result = validateWorkloadInput({
      ...makeValidInput(),
      provider: 'unknown_provider',
      taskType: 'unknown_task',
      qualityRequirement: 'ultra_mega',
    })

    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.fieldErrors.provider).toBeDefined()
      expect(result.fieldErrors.taskType).toBeDefined()
      expect(result.fieldErrors.qualityRequirement).toBeDefined()
    }
  })

  it('rejects negative monthly request counts', () => {
    const result = validateWorkloadInput(makeValidInput({ monthlyRequests: -10 }))
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.fieldErrors.monthlyRequests).toBe('Monthly requests cannot be negative.')
    }
  })

  it('rejects negative input and output token counts', () => {
    const result = validateWorkloadInput(
      makeValidInput({ avgInputTokens: -50, avgOutputTokens: -1 }),
    )
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.fieldErrors.avgInputTokens).toBe('Average input tokens cannot be negative.')
      expect(result.fieldErrors.avgOutputTokens).toBe('Average output tokens cannot be negative.')
    }
  })

  it('rejects cache and batch percentages outside 0-100', () => {
    const belowZero = validateWorkloadInput(
      makeValidInput({ cacheablePrefixShare: -1, batchEligibleShare: -0.5 }),
    )
    expect(belowZero.success).toBe(false)
    if (!belowZero.success) {
      expect(belowZero.fieldErrors.cacheablePrefixShare).toBe(
        'Cacheable prefix share must be between 0 and 100.',
      )
      expect(belowZero.fieldErrors.batchEligibleShare).toBe(
        'Batch-eligible share must be between 0 and 100.',
      )
    }

    const aboveHundred = validateWorkloadInput(
      makeValidInput({ cacheablePrefixShare: 101, batchEligibleShare: 150 }),
    )
    expect(aboveHundred.success).toBe(false)
    if (!aboveHundred.success) {
      expect(aboveHundred.fieldErrors.cacheablePrefixShare).toBe(
        'Cacheable prefix share must be between 0 and 100.',
      )
      expect(aboveHundred.fieldErrors.batchEligibleShare).toBe(
        'Batch-eligible share must be between 0 and 100.',
      )
    }
  })

  it('updates an existing workload while preserving its ID and createdAt timestamp', () => {
    const created = createWorkloadRecord(
      [],
      makeValidInput(),
      new Date('2026-12-17T08:00:00.000Z'),
      () => 'wl-edit-1',
    )
    expect(created.ok).toBe(true)
    if (!created.ok) return

    const updated = updateWorkloadRecord(
      created.workloads,
      'wl-edit-1',
      makeValidInput({
        name: 'Invoice extractor v2',
        provider: 'deepseek',
        currentModel: 'DeepSeek Chat',
        monthlyRequests: 50000,
        cacheablePrefixShare: 75,
        batchEligibleShare: 25,
      }),
      new Date('2026-12-17T09:00:00.000Z'),
    )

    expect(updated.ok).toBe(true)
    if (updated.ok) {
      expect(updated.workloads).toHaveLength(1)
      expect(updated.workload?.id).toBe('wl-edit-1')
      expect(updated.workload?.createdAt).toBe('2026-12-17T08:00:00.000Z')
      expect(updated.workload?.updatedAt).toBe('2026-12-17T09:00:00.000Z')
      expect(updated.workload?.name).toBe('Invoice extractor v2')
      expect(updated.workload?.provider).toBe('deepseek')
      expect(updated.workload?.monthlyRequests).toBe(50000)
    }
  })

  it('deletes a workload by ID without affecting other records', () => {
    const remaining = deleteWorkloadRecord(
      DEFAULT_SEED_WORKLOADS,
      DEFAULT_SEED_WORKLOADS[1].id,
    )
    expect(remaining).toHaveLength(DEFAULT_SEED_WORKLOADS.length - 1)
    expect(remaining.some((item) => item.id === DEFAULT_SEED_WORKLOADS[1].id)).toBe(false)
    expect(remaining.some((item) => item.id === DEFAULT_SEED_WORKLOADS[0].id)).toBe(true)
  })
})

describe('workloadStorage', () => {
  it('seeds default workloads only on initial empty storage and restores saved state across reloads', () => {
    const storage = createMemoryStorage()

    const initial = loadWorkloads(storage)
    expect(initial).toHaveLength(DEFAULT_SEED_WORKLOADS.length)
    expect(storage.getItem(WORKLOADS_STORAGE_KEY)).not.toBeNull()

    const created = createWorkloadRecord(
      initial,
      makeValidInput({ name: 'Persisted workload' }),
      new Date('2026-12-17T11:00:00.000Z'),
      () => 'wl-persisted',
    )
    expect(created.ok).toBe(true)
    if (!created.ok) return

    expect(saveWorkloads(created.workloads, storage)).toBe(true)

    const restored = loadWorkloads(storage)
    expect(restored).toHaveLength(DEFAULT_SEED_WORKLOADS.length + 1)
    expect(restored.find((item) => item.id === 'wl-persisted')?.name).toBe(
      'Persisted workload',
    )
  })

  it('preserves an empty array after all workloads are deleted instead of re-seeding', () => {
    const storage = createMemoryStorage()
    saveWorkloads([], storage)

    const restored = loadWorkloads(storage)
    expect(restored).toEqual([])
  })

  it('falls back safely to seed workloads when persisted JSON is corrupted', () => {
    const storage = createMemoryStorage({
      [WORKLOADS_STORAGE_KEY]: '{invalid-json',
    })

    const restored = loadWorkloads(storage)
    expect(restored).toEqual(DEFAULT_SEED_WORKLOADS)
  })

  it('resolves all three starter seed workloads against the verified model catalog without migrating existing storage', () => {
    const portfolio = assessPortfolioCosts(DEFAULT_SEED_WORKLOADS)

    expect(portfolio.unresolvedModelWorkloads.workloadsCount).toBe(0)
    expect(portfolio.completeVerifiedWorkloads.workloadsCount).toBe(3)
    expect(portfolio.workloadAssessments.map((a) => a.resolvedCatalogId)).toEqual([
      'openai:gpt-4.1',
      'anthropic:claude-sonnet-5-5',
      'google:gemini-3.5-flash-lite',
    ])
    for (const assessment of portfolio.workloadAssessments) {
      expect(assessment.unoptimizedBaselineMonthlyUsd).not.toBeNull()
      expect(assessment.unoptimizedBaselineMonthlyUsd).toBeGreaterThan(0)
    }

    for (const providerKey of WORKLOAD_PROVIDERS) {
      const example = PROVIDER_META[providerKey].exampleModel
      const matched = MODEL_CATALOG.find(
        (entry) => entry.provider === providerKey && entry.apiModelId === example,
      )
      expect(matched).toBeDefined()
      expect(matched?.lifecycleStatus).toBe('active')
    }

    // Existing persisted workloads (including legacy user records) must remain untouched
    const legacyRecord = {
      ...DEFAULT_SEED_WORKLOADS[1],
      id: 'user-custom-1',
      name: 'Existing User Pipeline',
      currentModel: 'Claude Sonnet 4',
    }
    const existingStorage = createMemoryStorage({
      [WORKLOADS_STORAGE_KEY]: JSON.stringify([legacyRecord]),
    })
    const loaded = loadWorkloads(existingStorage)
    expect(loaded).toEqual([legacyRecord])
    expect(JSON.parse(existingStorage.getItem(WORKLOADS_STORAGE_KEY) ?? '[]')).toEqual([
      legacyRecord,
    ])
  })
})
