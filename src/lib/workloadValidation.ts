import { z } from 'zod'
import {
  PROVIDER_META,
  QUALITY_REQUIREMENTS,
  TASK_TYPES,
  WORKLOAD_PROVIDERS,
  type Workload,
  type WorkloadInput,
} from '../types/workload'

export const workloadInputSchema = z.object({
  name: z
    .string({ error: 'Workload name is required.' })
    .trim()
    .min(1, 'Workload name is required.')
    .max(120, 'Workload name must be 120 characters or fewer.'),
  provider: z.enum(WORKLOAD_PROVIDERS, {
    error: 'Please select a valid provider.',
  }),
  currentModel: z
    .string({ error: 'Current model is required.' })
    .trim()
    .min(1, 'Current model is required.')
    .max(120, 'Model name must be 120 characters or fewer.'),
  monthlyRequests: z
    .number({ error: 'Monthly requests is required.' })
    .finite('Monthly requests must be a valid number.')
    .int('Monthly requests must be a whole number.')
    .min(0, 'Monthly requests cannot be negative.'),
  avgInputTokens: z
    .number({ error: 'Average input tokens is required.' })
    .finite('Average input tokens must be a valid number.')
    .int('Average input tokens must be a whole number.')
    .min(0, 'Average input tokens cannot be negative.'),
  avgOutputTokens: z
    .number({ error: 'Average output tokens is required.' })
    .finite('Average output tokens must be a valid number.')
    .int('Average output tokens must be a whole number.')
    .min(0, 'Average output tokens cannot be negative.'),
  taskType: z.enum(TASK_TYPES, {
    error: 'Please select a valid task type.',
  }),
  qualityRequirement: z.enum(QUALITY_REQUIREMENTS, {
    error: 'Please select a valid quality requirement.',
  }),
  cacheablePrefixShare: z
    .number({ error: 'Cacheable prefix share is required.' })
    .finite('Cacheable prefix share must be a valid number.')
    .min(0, 'Cacheable prefix share must be between 0 and 100.')
    .max(100, 'Cacheable prefix share must be between 0 and 100.'),
  batchEligibleShare: z
    .number({ error: 'Batch-eligible share is required.' })
    .finite('Batch-eligible share must be a valid number.')
    .min(0, 'Batch-eligible share must be between 0 and 100.')
    .max(100, 'Batch-eligible share must be between 0 and 100.'),
})

export const workloadRecordSchema = workloadInputSchema.extend({
  id: z.string().min(1),
  color: z.string().min(1),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  source: z
    .enum(['manual_workload', 'ai_extracted_workload', 'provider_linked'])
    .optional(),
  reconciliationMode: z
    .enum(['active_standalone', 'shadow_linked', 'manual_override'])
    .optional(),
  linkedConnectionId: z.string().nullable().optional(),
  linkedScopeKey: z.string().nullable().optional(),
})

export const storedWorkloadsSchema = z.array(workloadRecordSchema)

export type WorkloadFieldName = keyof WorkloadInput
export type WorkloadFieldErrors = Partial<Record<WorkloadFieldName, string>>

export type ValidationResult<T> =
  | { success: true; data: T }
  | { success: false; fieldErrors: WorkloadFieldErrors }

export interface WorkloadFormValues {
  name: string
  provider: string
  currentModel: string
  monthlyRequests: string
  avgInputTokens: string
  avgOutputTokens: string
  taskType: string
  qualityRequirement: string
  cacheablePrefixShare: string
  batchEligibleShare: string
}

export function generateWorkloadId(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID()
  }
  return `wl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

function parseOptionalNumber(raw: string): number | undefined {
  const trimmed = raw.trim()
  if (trimmed === '') {
    return undefined
  }
  return Number(trimmed)
}

export function validateWorkloadInput(input: unknown): ValidationResult<WorkloadInput> {
  const parsed = workloadInputSchema.safeParse(input)
  if (parsed.success) {
    return { success: true, data: parsed.data }
  }

  const fieldErrors: WorkloadFieldErrors = {}
  for (const issue of parsed.error.issues) {
    const field = issue.path[0]
    if (typeof field === 'string' && !(field in fieldErrors)) {
      fieldErrors[field as WorkloadFieldName] = issue.message
    }
  }

  return { success: false, fieldErrors }
}

export function validateWorkloadForm(form: WorkloadFormValues): ValidationResult<WorkloadInput> {
  return validateWorkloadInput({
    name: form.name,
    provider: form.provider,
    currentModel: form.currentModel,
    monthlyRequests: parseOptionalNumber(form.monthlyRequests),
    avgInputTokens: parseOptionalNumber(form.avgInputTokens),
    avgOutputTokens: parseOptionalNumber(form.avgOutputTokens),
    taskType: form.taskType,
    qualityRequirement: form.qualityRequirement,
    cacheablePrefixShare: parseOptionalNumber(form.cacheablePrefixShare),
    batchEligibleShare: parseOptionalNumber(form.batchEligibleShare),
  })
}

export function toWorkloadFormValues(workload?: Workload | null): WorkloadFormValues {
  if (!workload) {
    return {
      name: '',
      provider: 'openai',
      currentModel: '',
      monthlyRequests: '',
      avgInputTokens: '',
      avgOutputTokens: '',
      taskType: 'chat_support',
      qualityRequirement: 'balanced',
      cacheablePrefixShare: '0',
      batchEligibleShare: '0',
    }
  }

  return {
    name: workload.name,
    provider: workload.provider,
    currentModel: workload.currentModel,
    monthlyRequests: String(workload.monthlyRequests),
    avgInputTokens: String(workload.avgInputTokens),
    avgOutputTokens: String(workload.avgOutputTokens),
    taskType: workload.taskType,
    qualityRequirement: workload.qualityRequirement,
    cacheablePrefixShare: String(workload.cacheablePrefixShare),
    batchEligibleShare: String(workload.batchEligibleShare),
  }
}

export type CrudResult =
  | { ok: true; workloads: Workload[]; workload?: Workload }
  | { ok: false; fieldErrors: WorkloadFieldErrors; error?: string }

export function createWorkloadRecord(
  workloads: Workload[],
  input: unknown,
  now: Date = new Date(),
  idFactory: () => string = generateWorkloadId,
): CrudResult {
  const validation = validateWorkloadInput(input)
  if (!validation.success) {
    return { ok: false, fieldErrors: validation.fieldErrors }
  }

  const timestamp = now.toISOString()
  const newWorkload: Workload = {
    ...validation.data,
    id: idFactory(),
    color: PROVIDER_META[validation.data.provider].color,
    createdAt: timestamp,
    updatedAt: timestamp,
  }

  return {
    ok: true,
    workload: newWorkload,
    workloads: [...workloads, newWorkload],
  }
}

export function updateWorkloadRecord(
  workloads: Workload[],
  id: string,
  input: unknown,
  now: Date = new Date(),
): CrudResult {
  const index = workloads.findIndex((item) => item.id === id)
  if (index === -1) {
    return { ok: false, fieldErrors: {}, error: 'Workload not found.' }
  }

  const validation = validateWorkloadInput(input)
  if (!validation.success) {
    return { ok: false, fieldErrors: validation.fieldErrors }
  }

  const existing = workloads[index]
  const updated: Workload = {
    ...validation.data,
    id: existing.id,
    color: PROVIDER_META[validation.data.provider].color,
    createdAt: existing.createdAt,
    updatedAt: now.toISOString(),
  }

  const nextWorkloads = [...workloads]
  nextWorkloads[index] = updated

  return {
    ok: true,
    workload: updated,
    workloads: nextWorkloads,
  }
}

export function deleteWorkloadRecord(workloads: Workload[], id: string): Workload[] {
  return workloads.filter((item) => item.id !== id)
}
