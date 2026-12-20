import { z } from 'zod'
import { summarizePortfolioDisplay, sumLeverSavings } from '../components/views/sharedHelpers.ts'
import type { PortfolioCostSummary } from '../types/costEngine.ts'

export const MONTHLY_SPEND_BANDS = [
  'under_1k',
  '1k_10k',
  '10k_50k',
  '50k_plus',
  'prefer_not_to_say',
] as const

export type MonthlySpendBand = (typeof MONTHLY_SPEND_BANDS)[number]

export const MONTHLY_SPEND_BAND_LABELS: Record<MonthlySpendBand, string> = {
  under_1k: 'Under $1,000 / month',
  '1k_10k': '$1,000 – $10,000 / month',
  '10k_50k': '$10,000 – $50,000 / month',
  '50k_plus': '$50,000+ / month',
  prefer_not_to_say: 'Prefer not to say',
}

export const PUBLIC_REPORT_ID_REGEX = /^[A-Za-z0-9_-]{16,40}$/

export const MAX_LEAD_BODY_BYTES = 8 * 1024 // 8 KB
export const MAX_PUBLIC_REPORT_BODY_BYTES = 32 * 1024 // 32 KB

export type StorageMode = 'supabase' | 'memory_dev_only' | 'unconfigured_production'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

function optionalTrimmedString(maxLength: number) {
  return z
    .union([z.string(), z.null(), z.undefined()])
    .transform((val) => {
      if (typeof val !== 'string') return null
      const trimmed = val.trim()
      return trimmed.length === 0 ? null : trimmed
    })
    .refine((val) => val === null || val.length <= maxLength, {
      message: `Must be ${maxLength} characters or fewer.`,
    })
}

export const leadSubmissionSchema = z
  .object({
    email: z
      .string({ error: 'Work email is required.' })
      .trim()
      .min(3, 'Please enter a valid email address.')
      .max(254, 'Email address must be 254 characters or fewer.')
      .transform((val) => val.toLowerCase())
      .refine((val) => EMAIL_PATTERN.test(val), {
        message: 'Please enter a valid email address.',
      }),
    company: optionalTrimmedString(120).optional().default(null),
    role: optionalTrimmedString(80).optional().default(null),
    monthlySpendBand: z
      .union([z.enum(MONTHLY_SPEND_BANDS), z.literal(''), z.null(), z.undefined()])
      .transform((val) => (!val ? null : val))
      .optional()
      .default(null),
    reportId: z
      .union([z.string(), z.null(), z.undefined()])
      .transform((val) => {
        if (typeof val !== 'string') return null
        const trimmed = val.trim()
        return trimmed.length === 0 ? null : trimmed
      })
      .refine((val) => val === null || PUBLIC_REPORT_ID_REGEX.test(val), {
        message: 'Invalid report reference.',
      })
      .optional()
      .default(null),
  })
  .strict()

export type LeadSubmissionInput = z.infer<typeof leadSubmissionSchema>

export const publicLeverBreakdownItemSchema = z
  .object({
    key: z.enum(['caching', 'batch', 'execution', 'committed_assumption']),
    label: z.string().trim().min(1).max(80),
    appliedWorkloadsCount: z.number().int().min(0).max(500),
    monthlySavingsUsd: z.number().finite().min(0).max(100_000_000),
    detail: z.string().trim().min(1).max(240),
  })
  .strict()

export const publicWorkloadBreakdownItemSchema = z
  .object({
    workloadName: z.string().trim().min(1).max(120),
    providerLabel: z.string().trim().min(1).max(60),
    modelId: z.string().trim().min(1).max(120),
    statusLabel: z.string().trim().min(1).max(60),
    currentMonthlyUsd: z.number().finite().min(0).max(100_000_000).nullable(),
    optimizedMonthlyUsd: z.number().finite().min(0).max(100_000_000).nullable(),
    monthlySavingsUsd: z.number().finite().min(0).max(100_000_000).nullable(),
    topRecommendation: z.string().trim().min(1).max(240).nullable(),
  })
  .strict()

export const publicReportPayloadSchema = z
  .object({
    title: z.string().trim().min(1).max(140),
    asOfDate: z.string().trim().min(4).max(32),
    workloadsCount: z.number().int().min(0).max(200),
    resolvedCount: z.number().int().min(0).max(200),
    unresolvedCount: z.number().int().min(0).max(200),
    currentMonthlySpendUsd: z.number().finite().min(0).max(100_000_000).nullable(),
    optimizedMonthlySpendUsd: z.number().finite().min(0).max(100_000_000).nullable(),
    estimatedMonthlySavingsUsd: z.number().finite().min(0).max(100_000_000).nullable(),
    savingsPct: z.number().finite().min(0).max(100).nullable(),
    summaryNote: z.string().trim().min(1).max(400),
    leverBreakdowns: z.array(publicLeverBreakdownItemSchema).max(6),
    recommendations: z.array(z.string().trim().min(1).max(260)).max(20),
    workloadBreakdowns: z.array(publicWorkloadBreakdownItemSchema).max(50),
  })
  .strict()

export type PublicReportPayload = z.infer<typeof publicReportPayloadSchema>

export const publicReportRecordSchema = publicReportPayloadSchema
  .extend({
    reportId: z.string().regex(PUBLIC_REPORT_ID_REGEX),
    createdAt: z.string().trim().min(1).max(64),
  })
  .strict()

export type PublicReportRecord = z.infer<typeof publicReportRecordSchema>

/**
 * Explicit allowlist projection so private lead fields, DB keys, or extra JSON
 * keys can never be emitted in GET /api/reports/:reportId or HTML meta tags.
 */
export function projectPublicReportRecord(raw: unknown): PublicReportRecord | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>

  const candidate = {
    reportId: r.reportId,
    createdAt: r.createdAt,
    title: r.title,
    asOfDate: r.asOfDate,
    workloadsCount: r.workloadsCount,
    resolvedCount: r.resolvedCount,
    unresolvedCount: r.unresolvedCount,
    currentMonthlySpendUsd: r.currentMonthlySpendUsd,
    optimizedMonthlySpendUsd: r.optimizedMonthlySpendUsd,
    estimatedMonthlySavingsUsd: r.estimatedMonthlySavingsUsd,
    savingsPct: r.savingsPct,
    summaryNote: r.summaryNote,
    leverBreakdowns: Array.isArray(r.leverBreakdowns)
      ? r.leverBreakdowns.map((item) => {
          if (!item || typeof item !== 'object') return item
          const l = item as Record<string, unknown>
          return {
            key: l.key,
            label: l.label,
            appliedWorkloadsCount: l.appliedWorkloadsCount,
            monthlySavingsUsd: l.monthlySavingsUsd,
            detail: l.detail,
          }
        })
      : r.leverBreakdowns,
    recommendations: Array.isArray(r.recommendations) ? [...r.recommendations] : r.recommendations,
    workloadBreakdowns: Array.isArray(r.workloadBreakdowns)
      ? r.workloadBreakdowns.map((item) => {
          if (!item || typeof item !== 'object') return item
          const w = item as Record<string, unknown>
          return {
            workloadName: w.workloadName,
            providerLabel: w.providerLabel,
            modelId: w.modelId,
            statusLabel: w.statusLabel,
            currentMonthlyUsd: w.currentMonthlyUsd,
            optimizedMonthlyUsd: w.optimizedMonthlyUsd,
            monthlySavingsUsd: w.monthlySavingsUsd,
            topRecommendation: w.topRecommendation,
          }
        })
      : r.workloadBreakdowns,
  }

  const parsed = publicReportRecordSchema.safeParse(candidate)
  return parsed.success ? parsed.data : null
}

function roundMoney(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null
  return Number(Math.max(0, value).toFixed(4))
}

const PROVIDER_DISPLAY_MAP: Record<string, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google Gemini',
  mistral: 'Mistral',
  deepseek: 'DeepSeek',
  fireworks: 'Fireworks AI',
  together: 'Together AI',
}

function formatStatusForPublicReport(status: string): string {
  switch (status) {
    case 'complete_verified':
      return 'Verified complete'
    case 'conservative_estimate_with_range':
      return 'Conservative range'
    case 'missing_user_assumptions':
      return 'Needs assumptions'
    case 'incomplete_or_unverified_pricing':
      return 'Partial pricing'
    case 'invalid_workload_context_limit':
      return 'Exceeds context limit'
    case 'unresolved_model':
      return 'Unresolved model'
    default:
      return 'Assessed'
  }
}

export function buildPublicReportPayloadFromPortfolio(
  portfolio: PortfolioCostSummary,
  title = 'TokenTrim Cost Optimization Report',
): PublicReportPayload {
  const summary = summarizePortfolioDisplay(portfolio)
  const caching = sumLeverSavings(portfolio, ['prefix_caching'])
  const batch = sumLeverSavings(portfolio, ['batch_api'])
  const execution = sumLeverSavings(portfolio, [
    'deepseek_off_peak',
    'fireworks_spot',
    'fireworks_flex',
    'openai_background',
  ])
  const committed = portfolio.hypotheticalCommittedCapacitySubtotal

  const leverBreakdowns: PublicReportPayload['leverBreakdowns'] = [
    {
      key: 'caching',
      label: 'Prompt Caching',
      appliedWorkloadsCount: caching.appliedCount,
      monthlySavingsUsd: roundMoney(caching.totalSavingsUsd) ?? 0,
      detail: 'Deterministic savings from cache reads vs. writes across shared prefixes.',
    },
    {
      key: 'batch',
      label: 'Batch Processing',
      appliedWorkloadsCount: batch.appliedCount,
      monthlySavingsUsd: roundMoney(batch.totalSavingsUsd) ?? 0,
      detail: 'Verified Batch API discount applied to async batch-eligible volume.',
    },
    {
      key: 'execution',
      label: 'Execution Modes & Off-Peak',
      appliedWorkloadsCount: execution.appliedCount,
      monthlySavingsUsd: roundMoney(execution.totalSavingsUsd) ?? 0,
      detail: 'Spot, Flex, Background, or DeepSeek UTC off-peak schedule adjustments.',
    },
    {
      key: 'committed_assumption',
      label: 'Committed Capacity (Assumption)',
      appliedWorkloadsCount: committed.enabledWorkloadsCount,
      monthlySavingsUsd: roundMoney(committed.assumedMonthlySavingsUsd) ?? 0,
      detail: 'Hypothetical 20% discount modeled only when explicitly enabled.',
    },
  ]

  const recommendations: string[] = []
  for (const a of portfolio.workloadAssessments) {
    const cheaper = a.costOnlyAlternativeComparisons
      .filter(
        (c) =>
          c.costDeltaVsCurrentBaselineUsd !== null &&
          c.costDeltaVsCurrentBaselineUsd < 0,
      )
      .sort(
        (x, y) =>
          (x.costDeltaVsCurrentBaselineUsd ?? 0) -
          (y.costDeltaVsCurrentBaselineUsd ?? 0),
      )[0]

    if (cheaper && cheaper.costDeltaVsCurrentBaselineUsd !== null) {
      recommendations.push(
        `${a.workloadName}: Cost-only catalog alternative ${cheaper.displayName} (${cheaper.apiModelId}) saves ~$${Math.abs(cheaper.costDeltaVsCurrentBaselineUsd).toFixed(2)}/mo at baseline (manual quality review required).`,
      )
    } else if (a.resolutionStatus === 'unresolvable_model') {
      recommendations.push(
        `${a.workloadName}: Map "${a.currentModelInput}" to a verified catalog API ID to calculate deterministic pricing.`,
      )
    } else if (a.explanationSummary.length > 0) {
      recommendations.push(`${a.workloadName}: ${a.explanationSummary[0]}`.slice(0, 260))
    }
    if (recommendations.length >= 20) break
  }

  const workloadBreakdowns: PublicReportPayload['workloadBreakdowns'] =
    portfolio.workloadAssessments.slice(0, 50).map((a) => {
      const cheaper = a.costOnlyAlternativeComparisons
        .filter(
          (c) =>
            c.costDeltaVsCurrentBaselineUsd !== null &&
            c.costDeltaVsCurrentBaselineUsd < 0,
        )
        .sort(
          (x, y) =>
            (x.costDeltaVsCurrentBaselineUsd ?? 0) -
            (y.costDeltaVsCurrentBaselineUsd ?? 0),
        )[0]

      const topRecommendation = cheaper
        ? `Cost-only option: ${cheaper.displayName} (-$${Math.abs(cheaper.costDeltaVsCurrentBaselineUsd ?? 0).toFixed(2)}/mo)`
        : a.resolutionStatus === 'unresolvable_model'
          ? 'Map model name to a verified catalog API ID'
          : a.explanationSummary[0]?.slice(0, 240) ?? null

      return {
        workloadName: a.workloadName.slice(0, 120),
        providerLabel: PROVIDER_DISPLAY_MAP[a.workloadProvider] ?? a.workloadProvider,
        modelId: (a.resolvedApiModelId ?? a.currentModelInput).slice(0, 120),
        statusLabel: formatStatusForPublicReport(a.optimizedStatus),
        currentMonthlyUsd: roundMoney(a.unoptimizedBaselineMonthlyUsd),
        optimizedMonthlyUsd: roundMoney(a.optimizedCompleteMonthlyUsd),
        monthlySavingsUsd: roundMoney(a.verifiedCompleteMonthlySavingsUsd),
        topRecommendation,
      }
    })

  return {
    title: title.trim().slice(0, 140) || 'TokenTrim Cost Optimization Report',
    asOfDate: portfolio.asOfDate,
    workloadsCount: summary.totalWorkloads,
    resolvedCount: summary.resolvedCount,
    unresolvedCount: summary.unresolvedCount,
    currentMonthlySpendUsd: roundMoney(
      summary.verifiedBaselineUsd ?? summary.resolvedBaselineUsd,
    ),
    optimizedMonthlySpendUsd: roundMoney(summary.verifiedOptimizedUsd),
    estimatedMonthlySavingsUsd: roundMoney(summary.verifiedSavingsUsd),
    savingsPct: summary.verifiedSavingsPct,
    summaryNote: `${summary.resolvedCount} resolved in catalog (${summary.completeVerifiedCount} complete verified); ${summary.unresolvedCount} unresolved model(s).`.slice(
      0,
      400,
    ),
    leverBreakdowns,
    recommendations,
    workloadBreakdowns,
  }
}

export interface LeadSubmissionSuccess {
  ok: true
  id: string
  createdAt: string
  storageMode: Exclude<StorageMode, 'unconfigured_production'>
  emailNotificationSent: false
}

export interface LeadOrReportApiError {
  ok: false
  code:
    | 'INVALID_INPUT'
    | 'DUPLICATE_LEAD'
    | 'RATE_LIMITED'
    | 'DB_NOT_CONFIGURED'
    | 'DB_ERROR'
    | 'INVALID_REPORT_ID'
    | 'REPORT_NOT_FOUND'
  error: string
}

export interface CreatePublicReportSuccess {
  ok: true
  reportId: string
  sharePath: string
  storageMode: Exclude<StorageMode, 'unconfigured_production'>
  report: PublicReportRecord
}

export interface GetPublicReportSuccess {
  ok: true
  storageMode: Exclude<StorageMode, 'unconfigured_production'>
  report: PublicReportRecord
}
