import { GoogleGenAI } from '@google/genai'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { RequestHandler } from 'express'
import {
  EXTRACTION_MODEL_ID,
  WORKLOAD_EXTRACTION_RESPONSE_SCHEMA,
  WORKLOAD_EXTRACTION_SYSTEM_INSTRUCTION,
  parseAndValidateAiExtractionPayload,
  workloadIntakeRequestSchema,
  type WorkloadIntakeApiError,
  type WorkloadIntakeApiSuccess,
} from '../src/lib/workloadIntake.ts'
import {
  DailyBudgetGuard,
  EXTRACTION_MAX_OUTPUT_TOKENS,
  type GeminiExtractionUsage,
} from './abuseProtection.ts'
import {
  resolveDailyBudgetUsdFromEnv,
  tryReservePersistentAiBudget,
} from './persistentGuards.ts'

export interface GeminiRawExtractionResponse {
  text: string
  usage?: GeminiExtractionUsage
}

export type GeminiRawTextExtractor = (
  description: string,
  apiKey: string,
) => Promise<string | GeminiRawExtractionResponse>

export interface WorkloadExtractHandlerOptions {
  getApiKey?: () => string | undefined
  extractRawText?: GeminiRawTextExtractor
  timeoutMs?: number
  budgetGuard?: DailyBudgetGuard
  supabaseClient?: SupabaseClient | null
  dailyBudgetUsd?: number
  isProduction?: boolean
}

const DEFAULT_TIMEOUT_MS = 25_000

export async function callGeminiWorkloadExtractor(
  description: string,
  apiKey: string,
): Promise<GeminiRawExtractionResponse> {
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  })

  const interaction = await ai.interactions.create({
    model: EXTRACTION_MODEL_ID,
    input: description,
    system_instruction: WORKLOAD_EXTRACTION_SYSTEM_INSTRUCTION,
    store: false,
    automatic_continuation: false,
    generation_config: {
      thinking_level: 'low',
      max_output_tokens: EXTRACTION_MAX_OUTPUT_TOKENS,
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: WORKLOAD_EXTRACTION_RESPONSE_SCHEMA,
    },
  })

  const usage: GeminiExtractionUsage | undefined = interaction.usage
    ? {
        totalInputTokens: interaction.usage.total_input_tokens,
        totalCachedTokens: interaction.usage.total_cached_tokens,
        totalOutputTokens: interaction.usage.total_output_tokens,
        totalThoughtTokens: interaction.usage.total_thought_tokens,
        totalTokens: interaction.usage.total_tokens,
      }
    : undefined

  return {
    text: interaction.output_text ?? '',
    usage,
  }
}

function classifyProviderFailure(error: unknown): {
  status: number
  body: WorkloadIntakeApiError
} {
  const record = error && typeof error === 'object' ? (error as Record<string, unknown>) : null
  const numericStatus =
    typeof record?.status === 'number'
      ? record.status
      : typeof record?.statusCode === 'number'
        ? record.statusCode
        : null
  const message =
    typeof record?.message === 'string' ? record.message.toLowerCase() : ''

  if (
    numericStatus === 429 ||
    message.includes('resource_exhausted') ||
    message.includes('rate limit') ||
    message.includes('quota')
  ) {
    return {
      status: 429,
      body: {
        ok: false,
        code: 'AI_RATE_LIMITED',
        error:
          'Gemini API rate limit reached. Please wait a moment or continue with manual workload entry.',
      },
    }
  }

  return {
    status: 502,
    body: {
      ok: false,
      code: 'AI_PROVIDER_ERROR',
      error:
        'Unable to extract workload fields from the Gemini API right now. Continue with manual workload entry.',
    },
  }
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error('Gemini extraction request timed out'))
        }, timeoutMs)
      }),
    ])
  } finally {
    if (timer) {
      clearTimeout(timer)
    }
  }
}

interface ActiveBudgetReservation {
  settle: (usage?: GeminiExtractionUsage) => Promise<number>
  release: () => Promise<void>
}

export function createWorkloadExtractHandler(
  options: WorkloadExtractHandlerOptions = {},
): RequestHandler {
  const getApiKey = options.getApiKey ?? (() => process.env.GEMINI_API_KEY)
  const extractRawText = options.extractRawText ?? callGeminiWorkloadExtractor
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const dailyBudgetUsd = options.dailyBudgetUsd ?? resolveDailyBudgetUsdFromEnv()
  const supabaseClient = options.supabaseClient ?? null
  const isProduction = options.isProduction ?? process.env.NODE_ENV === 'production'
  const devMemoryBudgetGuard =
    options.budgetGuard ?? new DailyBudgetGuard({ dailyBudgetUsd })

  return async (req, res) => {
    const requestValidation = workloadIntakeRequestSchema.safeParse(req.body)
    if (!requestValidation.success) {
      const firstIssue =
        requestValidation.error.issues[0]?.message ?? 'Invalid workload description.'
      const errorBody: WorkloadIntakeApiError = {
        ok: false,
        code: 'INVALID_INPUT',
        error: firstIssue,
      }
      res.status(400).json(errorBody)
      return
    }

    const apiKey = getApiKey()?.trim()
    if (!apiKey) {
      const errorBody: WorkloadIntakeApiError = {
        ok: false,
        code: 'AI_NOT_CONFIGURED',
        error:
          'AI extraction is unavailable because GEMINI_API_KEY is not configured on the server. Continue with manual workload entry.',
      }
      res.status(503).json(errorBody)
      return
    }

    let reservation: ActiveBudgetReservation
    if (options.budgetGuard) {
      const mem = options.budgetGuard.tryReserve()
      if (!mem) {
        const snapshot = options.budgetGuard.getSnapshot()
        const errorBody: WorkloadIntakeApiError = {
          ok: false,
          code: 'AI_BUDGET_EXHAUSTED',
          error: `Daily AI extraction budget cap ($${snapshot.dailyBudgetUsd.toFixed(2)} UTC) reached for ${snapshot.dayKey}. Continue with manual workload entry.`,
        }
        res.status(503).json(errorBody)
        return
      }
      reservation = {
        settle: async (usage) => mem.settle(usage),
        release: async () => {
          mem.release()
        },
      }
    } else if (supabaseClient) {
      const persistent = await tryReservePersistentAiBudget({
        client: supabaseClient,
        dailyBudgetUsd,
      })
      if (persistent.status === 'unavailable') {
        res.status(503).json({
          ok: false,
          code: 'AI_BUDGET_UNAVAILABLE',
          error: `${persistent.reason} Continue with manual workload entry.`,
        })
        return
      }
      if (persistent.status === 'exhausted') {
        const errorBody: WorkloadIntakeApiError = {
          ok: false,
          code: 'AI_BUDGET_EXHAUSTED',
          error: `Daily AI extraction budget cap ($${persistent.dailyBudgetUsd.toFixed(2)} UTC) reached for ${persistent.dayKey}. Continue with manual workload entry.`,
        }
        res.status(503).json(errorBody)
        return
      }
      reservation = {
        settle: (usage) => persistent.reservation.settleAsync(usage),
        release: () => persistent.reservation.releaseAsync(),
      }
    } else if (isProduction) {
      // Never silently fall back to an in-memory budget guard in production
      res.status(503).json({
        ok: false,
        code: 'AI_BUDGET_UNAVAILABLE',
        error:
          'Persistent AI daily budget guard is required in production (configure SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and migration 002). Continue with manual workload entry.',
      })
      return
    } else {
      const mem = devMemoryBudgetGuard.tryReserve()
      if (!mem) {
        const snapshot = devMemoryBudgetGuard.getSnapshot()
        const errorBody: WorkloadIntakeApiError = {
          ok: false,
          code: 'AI_BUDGET_EXHAUSTED',
          error: `Daily AI extraction budget cap ($${snapshot.dailyBudgetUsd.toFixed(2)} UTC) reached for ${snapshot.dayKey}. Continue with manual workload entry.`,
        }
        res.status(503).json(errorBody)
        return
      }
      reservation = {
        settle: async (usage) => mem.settle(usage),
        release: async () => {
          mem.release()
        },
      }
    }

    let rawResult: string | GeminiRawExtractionResponse
    try {
      rawResult = await withTimeout(
        extractRawText(requestValidation.data.description, apiKey),
        timeoutMs,
      )
    } catch (error) {
      await reservation.release()
      const classified = classifyProviderFailure(error)
      res.status(classified.status).json(classified.body)
      return
    }

    const rawText = typeof rawResult === 'string' ? rawResult : rawResult.text
    const usage = typeof rawResult === 'string' ? undefined : rawResult.usage
    await reservation.settle(usage)

    const parsed = parseAndValidateAiExtractionPayload(rawText)
    if (!parsed.ok) {
      const errorBody: WorkloadIntakeApiError = {
        ok: false,
        code: parsed.code,
        error: parsed.error,
      }
      res.status(502).json(errorBody)
      return
    }

    const successBody: WorkloadIntakeApiSuccess = {
      ok: true,
      modelUsed: EXTRACTION_MODEL_ID,
      extraction: parsed.extraction,
      review: parsed.review,
    }
    res.status(200).json(successBody)
  }
}
