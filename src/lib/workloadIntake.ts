import { z } from 'zod'
import { MODEL_CATALOG } from '../data/modelCatalog.ts'
import type { CatalogProviderId, LifecycleStatus, ModelCatalogEntry } from '../types/modelCatalog.ts'
import {
  PROVIDER_META,
  QUALITY_REQUIREMENTS,
  TASK_TYPES,
  WORKLOAD_PROVIDERS,
  type QualityRequirement,
  type TaskType,
  type WorkloadProvider,
} from '../types/workload.ts'
import type { WorkloadFieldName, WorkloadFormValues } from './workloadValidation.ts'

export const EXTRACTION_MODEL_ID = 'gemini-helium' as const
export const MIN_INTAKE_DESCRIPTION_LENGTH = 10
export const MAX_INTAKE_DESCRIPTION_LENGTH = 2000

export const WORKLOAD_FIELD_NAMES = [
  'name',
  'provider',
  'currentModel',
  'monthlyRequests',
  'avgInputTokens',
  'avgOutputTokens',
  'taskType',
  'qualityRequirement',
  'cacheablePrefixShare',
  'batchEligibleShare',
] as const satisfies readonly WorkloadFieldName[]

export const WORKLOAD_FIELD_LABELS: Record<WorkloadFieldName, string> = {
  name: 'Workload name',
  provider: 'Provider',
  currentModel: 'Current model',
  monthlyRequests: 'Monthly requests',
  avgInputTokens: 'Avg input tokens / req',
  avgOutputTokens: 'Avg output tokens / req',
  taskType: 'Task type',
  qualityRequirement: 'Quality requirement',
  cacheablePrefixShare: 'Cacheable prefix share (%)',
  batchEligibleShare: 'Batch-eligible share (%)',
}

export const workloadIntakeRequestSchema = z.object({
  description: z
    .string({ error: 'Workload description must be text.' })
    .trim()
    .min(
      MIN_INTAKE_DESCRIPTION_LENGTH,
      `Please enter at least ${MIN_INTAKE_DESCRIPTION_LENGTH} characters describing your workload.`,
    )
    .max(
      MAX_INTAKE_DESCRIPTION_LENGTH,
      `Workload description must be ${MAX_INTAKE_DESCRIPTION_LENGTH} characters or fewer.`,
    ),
})

export const rawWorkloadExtractionSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .nullish()
    .transform((value) => value ?? null),
  provider: z
    .enum(WORKLOAD_PROVIDERS)
    .nullish()
    .transform((value) => value ?? null),
  currentModel: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .nullish()
    .transform((value) => value ?? null),
  monthlyRequests: z
    .number()
    .finite()
    .int()
    .min(0)
    .nullish()
    .transform((value) => value ?? null),
  avgInputTokens: z
    .number()
    .finite()
    .int()
    .min(0)
    .nullish()
    .transform((value) => value ?? null),
  avgOutputTokens: z
    .number()
    .finite()
    .int()
    .min(0)
    .nullish()
    .transform((value) => value ?? null),
  taskType: z
    .enum(TASK_TYPES)
    .nullish()
    .transform((value) => value ?? null),
  qualityRequirement: z
    .enum(QUALITY_REQUIREMENTS)
    .nullish()
    .transform((value) => value ?? null),
  cacheablePrefixShare: z
    .number()
    .finite()
    .min(0)
    .max(100)
    .nullish()
    .transform((value) => value ?? null),
  batchEligibleShare: z
    .number()
    .finite()
    .min(0)
    .max(100)
    .nullish()
    .transform((value) => value ?? null),
  missingFields: z
    .array(z.enum(WORKLOAD_FIELD_NAMES))
    .max(WORKLOAD_FIELD_NAMES.length)
    .optional()
    .default([]),
  uncertainties: z
    .array(z.string().trim().min(1).max(300))
    .max(12)
    .optional()
    .default([]),
})

export type RawWorkloadExtraction = z.infer<typeof rawWorkloadExtractionSchema>

export const WORKLOAD_EXTRACTION_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    name: {
      type: 'string',
      description:
        'Short workload name explicitly stated or cleanly summarized from the described pipeline (max 120 chars). Null or omitted if unclear.',
    },
    provider: {
      type: 'string',
      enum: [...WORKLOAD_PROVIDERS],
      description:
        'Workload provider key if explicitly stated or unambiguously implied by the named model; otherwise null or omitted.',
    },
    currentModel: {
      type: 'string',
      description:
        'Exact model name or API model ID mentioned by the user (do not invent or swap to a different model). Null or omitted if not mentioned.',
    },
    monthlyRequests: {
      type: 'integer',
      minimum: 0,
      description:
        'Exact integer monthly request count if stated or directly convertible from stated per-day/per-hour rates (note conversion in uncertainties). Null or omitted if not stated.',
    },
    avgInputTokens: {
      type: 'integer',
      minimum: 0,
      description:
        'Average input tokens per request as an integer. Null or omitted if not stated.',
    },
    avgOutputTokens: {
      type: 'integer',
      minimum: 0,
      description:
        'Average output tokens per request as an integer. Null or omitted if not stated.',
    },
    taskType: {
      type: 'string',
      enum: [...TASK_TYPES],
      description:
        'Task classification matching the description; null or omitted if unclear.',
    },
    qualityRequirement: {
      type: 'string',
      enum: [...QUALITY_REQUIREMENTS],
      description:
        'Quality tier ONLY if explicitly stated or strongly signaled (e.g. cost-first, frontier accuracy); null or omitted otherwise.',
    },
    cacheablePrefixShare: {
      type: 'number',
      minimum: 0,
      maximum: 100,
      description:
        'Percentage (0-100) of input tokens that are shared/cacheable prefix ONLY if mentioned; null or omitted if not mentioned.',
    },
    batchEligibleShare: {
      type: 'number',
      minimum: 0,
      maximum: 100,
      description:
        'Percentage (0-100) of traffic eligible for async batch processing ONLY if mentioned; null or omitted if not mentioned.',
    },
    missingFields: {
      type: 'array',
      items: { type: 'string', enum: [...WORKLOAD_FIELD_NAMES] },
      description: 'List of workload fields that were omitted or left null.',
    },
    uncertainties: {
      type: 'array',
      items: { type: 'string' },
      description:
        'Short plain-language notes flagging ambiguities, unit conversions, unsupported providers/models, or fields needing user confirmation.',
    },
  },
  required: ['missingFields', 'uncertainties'],
} as const

export const WORKLOAD_EXTRACTION_SYSTEM_INSTRUCTION = `You extract structured LLM workload configuration fields from a user's plain-English description for TokenTrim.

STRICT ANTI-FABRICATION RULES:
1. Extract ONLY facts explicitly stated or unambiguously implied by the user text.
2. NEVER invent, guess, or default missing numbers. If monthlyRequests, avgInputTokens, avgOutputTokens, cacheablePrefixShare, or batchEligibleShare are not explicitly mentioned, omit them or set them to null and list them in missingFields.
3. NEVER substitute or upgrade a model name (for example, keep "GPT-4.1" as "GPT-4.1" or "Claude Sonnet 4" as "Claude Sonnet 4" — never invent a newer version). If no model is mentioned, leave currentModel null.
4. For provider, use one of: "openai", "anthropic", "google", "mistral", "deepseek", "together" ONLY when explicitly stated or unambiguously implied by the named model; if an unsupported provider (such as AWS Bedrock or Azure OpenAI) is named, set provider to null and explain in uncertainties.
5. For taskType, use one of: "chat_support", "summarization", "classification", "code_generation", "extraction", "reasoning", "other" only when supported by the text; otherwise null.
6. For qualityRequirement, use "economy", "balanced", "high", or "frontier" ONLY when explicitly requested or clearly signaled; otherwise leave null.
7. If the user provides daily/weekly traffic (e.g., "10k requests/day") rather than monthly, convert cleanly using a 30-day month and record that conversion assumption in uncertainties.
8. Return valid JSON matching the requested schema.`

export type CatalogMatchStatus =
  | 'missing'
  | 'matched_exact'
  | 'matched_alias'
  | 'matched_deprecated'
  | 'provider_mismatch'
  | 'unsupported_or_unknown'

export interface CatalogMatchResult {
  status: CatalogMatchStatus
  catalogId: string | null
  apiModelId: string | null
  displayName: string | null
  catalogProvider: CatalogProviderId | null
  resolvedWorkloadProvider: WorkloadProvider | null
  lifecycleStatus: LifecycleStatus | null
  replacementModelId: string | null
  canonicalModelValue: string | null
  message: string
}

export interface WorkloadIntakeReview {
  draftValues: WorkloadFormValues
  extractedFields: WorkloadFieldName[]
  missingFields: WorkloadFieldName[]
  uncertainties: string[]
  catalogMatch: CatalogMatchResult
}

export interface WorkloadIntakeApiSuccess {
  ok: true
  modelUsed: typeof EXTRACTION_MODEL_ID
  extraction: RawWorkloadExtraction
  review: WorkloadIntakeReview
}

export interface WorkloadIntakeApiError {
  ok: false
  code:
    | 'INVALID_INPUT'
    | 'AI_NOT_CONFIGURED'
    | 'AI_BUDGET_EXHAUSTED'
    | 'AI_BUDGET_UNAVAILABLE'
    | 'MALFORMED_AI_RESPONSE'
    | 'INVALID_AI_SCHEMA'
    | 'AI_RATE_LIMITED'
    | 'AI_PROVIDER_ERROR'
  error: string
}

function isWorkloadProvider(value: string): value is WorkloadProvider {
  return (WORKLOAD_PROVIDERS as readonly string[]).includes(value)
}

function findEntryMatches(
  entries: readonly ModelCatalogEntry[],
  rawModel: string,
): { entry: ModelCatalogEntry; matchKind: 'exact_id' | 'case_id' | 'alias_or_display' } | null {
  const exactId = entries.find((item) => item.apiModelId === rawModel)
  if (exactId) {
    return { entry: exactId, matchKind: 'exact_id' }
  }

  const lower = rawModel.toLowerCase()
  const caseId = entries.find((item) => item.apiModelId.toLowerCase() === lower)
  if (caseId) {
    return { entry: caseId, matchKind: 'case_id' }
  }

  const aliasOrDisplay = entries.find(
    (item) =>
      item.apiAliases.some((alias) => alias.toLowerCase() === lower) ||
      item.displayName.toLowerCase() === lower,
  )
  if (aliasOrDisplay) {
    return { entry: aliasOrDisplay, matchKind: 'alias_or_display' }
  }

  return null
}

export function matchWorkloadModelInCatalog(
  providerHint: WorkloadProvider | null,
  modelText: string | null,
  catalog: readonly ModelCatalogEntry[] = MODEL_CATALOG,
): CatalogMatchResult {
  const trimmed = modelText?.trim() ?? ''
  if (!trimmed) {
    return {
      status: 'missing',
      catalogId: null,
      apiModelId: null,
      displayName: null,
      catalogProvider: null,
      resolvedWorkloadProvider: providerHint,
      lifecycleStatus: null,
      replacementModelId: null,
      canonicalModelValue: null,
      message: 'No model ID or model name was provided in the description.',
    }
  }

  const providerEntries = providerHint
    ? catalog.filter((entry) => entry.provider === providerHint)
    : catalog

  const directMatch = findEntryMatches(providerEntries, trimmed)
  if (directMatch) {
    const { entry, matchKind } = directMatch
    const resolvedWorkloadProvider = isWorkloadProvider(entry.provider)
      ? entry.provider
      : providerHint

    if (entry.lifecycleStatus === 'deprecated') {
      return {
        status: 'matched_deprecated',
        catalogId: entry.catalogId,
        apiModelId: entry.apiModelId,
        displayName: entry.displayName,
        catalogProvider: entry.provider,
        resolvedWorkloadProvider,
        lifecycleStatus: entry.lifecycleStatus,
        replacementModelId: entry.replacementModelId,
        canonicalModelValue: entry.apiModelId,
        message: entry.replacementModelId
          ? `Matched legacy catalog model "${entry.displayName}" (${entry.apiModelId}, deprecated — migration target: ${entry.replacementModelId}).`
          : `Matched legacy catalog model "${entry.displayName}" (${entry.apiModelId}, deprecated).`,
      }
    }

    if (matchKind === 'exact_id') {
      return {
        status: 'matched_exact',
        catalogId: entry.catalogId,
        apiModelId: entry.apiModelId,
        displayName: entry.displayName,
        catalogProvider: entry.provider,
        resolvedWorkloadProvider,
        lifecycleStatus: entry.lifecycleStatus,
        replacementModelId: entry.replacementModelId,
        canonicalModelValue: entry.apiModelId,
        message: `Matched verified catalog model ${entry.displayName} (${entry.apiModelId}).`,
      }
    }

    return {
      status: 'matched_alias',
      catalogId: entry.catalogId,
      apiModelId: entry.apiModelId,
      displayName: entry.displayName,
      catalogProvider: entry.provider,
      resolvedWorkloadProvider,
      lifecycleStatus: entry.lifecycleStatus,
      replacementModelId: entry.replacementModelId,
      canonicalModelValue: entry.apiModelId,
      message: `Normalized "${trimmed}" to verified catalog model ${entry.displayName} (${entry.apiModelId}).`,
    }
  }

  // Check across all catalog entries if providerHint was set and differed, or providerHint was null
  if (providerHint) {
    const globalMatch = findEntryMatches(catalog, trimmed)
    if (globalMatch) {
      const { entry } = globalMatch
      const workloadProviderMatch = isWorkloadProvider(entry.provider) ? entry.provider : null
      if (workloadProviderMatch && workloadProviderMatch !== providerHint) {
        return {
          status: 'provider_mismatch',
          catalogId: entry.catalogId,
          apiModelId: entry.apiModelId,
          displayName: entry.displayName,
          catalogProvider: entry.provider,
          resolvedWorkloadProvider: workloadProviderMatch,
          lifecycleStatus: entry.lifecycleStatus,
          replacementModelId: entry.replacementModelId,
          canonicalModelValue: entry.apiModelId,
          message: `Model "${trimmed}" belongs to ${PROVIDER_META[workloadProviderMatch].label} (${entry.apiModelId}) rather than ${PROVIDER_META[providerHint].label}. Please verify the provider and model before saving.`,
        }
      }

      if (entry.provider === 'fireworks') {
        return {
          status: 'unsupported_or_unknown',
          catalogId: entry.catalogId,
          apiModelId: entry.apiModelId,
          displayName: entry.displayName,
          catalogProvider: entry.provider,
          resolvedWorkloadProvider: providerHint,
          lifecycleStatus: entry.lifecycleStatus,
          replacementModelId: entry.replacementModelId,
          canonicalModelValue: trimmed,
          message: `"${entry.displayName}" is listed under catalog provider "fireworks", which is not a direct workload provider option in the workload schema. Keep or select the matching hosted open-weight model manually.`,
        }
      }
    }
  }

  const lower = trimmed.toLowerCase()
  const partialCandidates = catalog
    .filter((entry) => {
      if (providerHint && entry.provider !== providerHint) return false
      return (
        entry.apiModelId.toLowerCase().includes(lower) ||
        entry.displayName.toLowerCase().includes(lower) ||
        entry.apiAliases.some((alias) => alias.toLowerCase().includes(lower))
      )
    })
    .slice(0, 3)

  const candidateHint =
    partialCandidates.length > 0
      ? ` Closest catalog IDs: ${partialCandidates.map((c) => c.apiModelId).join(', ')}.`
      : ''

  return {
    status: 'unsupported_or_unknown',
    catalogId: null,
    apiModelId: null,
    displayName: null,
    catalogProvider: null,
    resolvedWorkloadProvider: providerHint,
    lifecycleStatus: null,
    replacementModelId: null,
    canonicalModelValue: trimmed,
    message: `Model "${trimmed}" was not found in TokenTrim's verified pricing catalog.${candidateHint} You can still save it as entered (pricing will remain unresolved) or pick a verified catalog ID.`,
  }
}

export function buildWorkloadIntakeReview(
  extraction: RawWorkloadExtraction,
  catalog: readonly ModelCatalogEntry[] = MODEL_CATALOG,
): WorkloadIntakeReview {
  const catalogMatch = matchWorkloadModelInCatalog(
    extraction.provider,
    extraction.currentModel,
    catalog,
  )

  const effectiveProvider: WorkloadProvider | null =
    extraction.provider ?? catalogMatch.resolvedWorkloadProvider

  const effectiveModel = catalogMatch.canonicalModelValue ?? extraction.currentModel

  const draftValues: WorkloadFormValues = {
    name: extraction.name ?? '',
    provider: effectiveProvider ?? '',
    currentModel: effectiveModel ?? '',
    monthlyRequests:
      extraction.monthlyRequests !== null ? String(extraction.monthlyRequests) : '',
    avgInputTokens:
      extraction.avgInputTokens !== null ? String(extraction.avgInputTokens) : '',
    avgOutputTokens:
      extraction.avgOutputTokens !== null ? String(extraction.avgOutputTokens) : '',
    taskType: extraction.taskType ?? '',
    qualityRequirement: extraction.qualityRequirement ?? '',
    cacheablePrefixShare:
      extraction.cacheablePrefixShare !== null
        ? String(extraction.cacheablePrefixShare)
        : '',
    batchEligibleShare:
      extraction.batchEligibleShare !== null ? String(extraction.batchEligibleShare) : '',
  }

  const extractedFields: WorkloadFieldName[] = []
  const missingSet = new Set<WorkloadFieldName>(extraction.missingFields)

  const recordFieldPresence = (field: WorkloadFieldName, isPresent: boolean) => {
    if (isPresent) {
      extractedFields.push(field)
      missingSet.delete(field)
    } else {
      missingSet.add(field)
    }
  }

  recordFieldPresence('name', draftValues.name.trim().length > 0)
  recordFieldPresence('provider', draftValues.provider.trim().length > 0)
  recordFieldPresence('currentModel', draftValues.currentModel.trim().length > 0)
  recordFieldPresence('monthlyRequests', draftValues.monthlyRequests.trim().length > 0)
  recordFieldPresence('avgInputTokens', draftValues.avgInputTokens.trim().length > 0)
  recordFieldPresence('avgOutputTokens', draftValues.avgOutputTokens.trim().length > 0)
  recordFieldPresence('taskType', draftValues.taskType.trim().length > 0)
  recordFieldPresence('qualityRequirement', draftValues.qualityRequirement.trim().length > 0)
  recordFieldPresence('cacheablePrefixShare', draftValues.cacheablePrefixShare.trim().length > 0)
  recordFieldPresence('batchEligibleShare', draftValues.batchEligibleShare.trim().length > 0)

  const missingFields = WORKLOAD_FIELD_NAMES.filter((field) => missingSet.has(field))

  const uncertaintySet = new Set<string>(extraction.uncertainties)
  if (
    catalogMatch.status === 'matched_deprecated' ||
    catalogMatch.status === 'provider_mismatch' ||
    catalogMatch.status === 'unsupported_or_unknown'
  ) {
    uncertaintySet.add(catalogMatch.message)
  }

  if (
    extraction.cacheablePrefixShare === null &&
    extraction.batchEligibleShare === null
  ) {
    uncertaintySet.add(
      'Cacheable prefix share and batch-eligible share were not mentioned; enter 0–100% before saving.',
    )
  } else if (extraction.cacheablePrefixShare === null) {
    uncertaintySet.add('Cacheable prefix share was not mentioned; enter 0–100% before saving.')
  } else if (extraction.batchEligibleShare === null) {
    uncertaintySet.add('Batch-eligible share was not mentioned; enter 0–100% before saving.')
  }

  return {
    draftValues,
    extractedFields,
    missingFields,
    uncertainties: Array.from(uncertaintySet),
    catalogMatch,
  }
}

export function extractJsonTextFromModelOutput(rawText: string | undefined | null): string {
  const trimmed = rawText?.trim() ?? ''
  if (!trimmed) {
    return ''
  }
  const fencedMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
  return fencedMatch ? fencedMatch[1].trim() : trimmed
}

export function parseAndValidateAiExtractionPayload(
  rawText: string | undefined | null,
  catalog: readonly ModelCatalogEntry[] = MODEL_CATALOG,
):
  | {
      ok: true
      extraction: RawWorkloadExtraction
      review: WorkloadIntakeReview
    }
  | {
      ok: false
      code: 'MALFORMED_AI_RESPONSE' | 'INVALID_AI_SCHEMA'
      error: string
    } {
  const cleaned = extractJsonTextFromModelOutput(rawText)
  if (!cleaned) {
    return {
      ok: false,
      code: 'MALFORMED_AI_RESPONSE',
      error: 'The AI extractor returned an empty response. Please try again or use manual entry.',
    }
  }

  let parsedJson: unknown
  try {
    parsedJson = JSON.parse(cleaned)
  } catch {
    return {
      ok: false,
      code: 'MALFORMED_AI_RESPONSE',
      error: 'The AI extractor returned malformed JSON. Please try again or use manual entry.',
    }
  }

  if (!parsedJson || typeof parsedJson !== 'object' || Array.isArray(parsedJson)) {
    return {
      ok: false,
      code: 'INVALID_AI_SCHEMA',
      error: 'The AI extractor response did not match the expected object structure.',
    }
  }

  const validated = rawWorkloadExtractionSchema.safeParse(parsedJson)
  if (!validated.success) {
    return {
      ok: false,
      code: 'INVALID_AI_SCHEMA',
      error: 'The AI extractor returned invalid field types or out-of-range values.',
    }
  }

  const review = buildWorkloadIntakeReview(validated.data, catalog)
  return {
    ok: true,
    extraction: validated.data,
    review,
  }
}

export function isValidQualityRequirement(value: string): value is QualityRequirement {
  return (QUALITY_REQUIREMENTS as readonly string[]).includes(value)
}

export function isValidTaskType(value: string): value is TaskType {
  return (TASK_TYPES as readonly string[]).includes(value)
}
