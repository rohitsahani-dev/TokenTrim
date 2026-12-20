import { PROVIDER_META, type Workload } from '../types/workload'
import { storedWorkloadsSchema } from './workloadValidation'

export const WORKLOADS_STORAGE_KEY = 'tokentrim.workloads.v1'

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

const DEFAULT_TIMESTAMP = '2026-12-16T00:00:00.000Z'

export const DEFAULT_SEED_WORKLOADS: Workload[] = [
  {
    id: 'seed-support-chatbot',
    name: 'Customer support chatbot',
    provider: 'openai',
    currentModel: 'GPT-4.1',
    monthlyRequests: 120000,
    avgInputTokens: 1200,
    avgOutputTokens: 350,
    taskType: 'chat_support',
    qualityRequirement: 'balanced',
    cacheablePrefixShare: 60,
    batchEligibleShare: 0,
    color: PROVIDER_META.openai.color,
    createdAt: DEFAULT_TIMESTAMP,
    updatedAt: DEFAULT_TIMESTAMP,
  },
  {
    id: 'seed-doc-summarization',
    name: 'Document summarization',
    provider: 'anthropic',
    currentModel: 'claude-sonnet-5-5',
    monthlyRequests: 45000,
    avgInputTokens: 3800,
    avgOutputTokens: 500,
    taskType: 'summarization',
    qualityRequirement: 'high',
    cacheablePrefixShare: 35,
    batchEligibleShare: 70,
    color: PROVIDER_META.anthropic.color,
    createdAt: DEFAULT_TIMESTAMP,
    updatedAt: DEFAULT_TIMESTAMP,
  },
  {
    id: 'seed-product-classification',
    name: 'Product classification',
    provider: 'google',
    currentModel: 'gemini-3.5-flash-lite',
    monthlyRequests: 80000,
    avgInputTokens: 600,
    avgOutputTokens: 60,
    taskType: 'classification',
    qualityRequirement: 'economy',
    cacheablePrefixShare: 50,
    batchEligibleShare: 90,
    color: PROVIDER_META.google.color,
    createdAt: DEFAULT_TIMESTAMP,
    updatedAt: DEFAULT_TIMESTAMP,
  },
]

function getDefaultStorage(): StorageLike | null {
  const maybeWindow = (globalThis as { window?: { localStorage?: StorageLike } }).window
  if (!maybeWindow) {
    return null
  }
  try {
    return maybeWindow.localStorage ?? null
  } catch {
    return null
  }
}

export function loadWorkloads(storage: StorageLike | null = getDefaultStorage()): Workload[] {
  if (!storage) {
    return [...DEFAULT_SEED_WORKLOADS]
  }

  try {
    const raw = storage.getItem(WORKLOADS_STORAGE_KEY)
    if (raw === null) {
      storage.setItem(WORKLOADS_STORAGE_KEY, JSON.stringify(DEFAULT_SEED_WORKLOADS))
      return [...DEFAULT_SEED_WORKLOADS]
    }

    const parsedJson: unknown = JSON.parse(raw)
    const validated = storedWorkloadsSchema.safeParse(parsedJson)
    if (validated.success) {
      return validated.data
    }

    return [...DEFAULT_SEED_WORKLOADS]
  } catch {
    return [...DEFAULT_SEED_WORKLOADS]
  }
}

export function saveWorkloads(
  workloads: Workload[],
  storage: StorageLike | null = getDefaultStorage(),
): boolean {
  if (!storage) {
    return false
  }

  try {
    storage.setItem(WORKLOADS_STORAGE_KEY, JSON.stringify(workloads))
    return true
  } catch {
    return false
  }
}
