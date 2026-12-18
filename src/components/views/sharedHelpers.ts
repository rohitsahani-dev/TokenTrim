import { MODEL_CATALOG } from '../../data/modelCatalog'
import type {
  CostCalculationStatus,
  OptimizationLeverStep,
  PortfolioCostSummary,
  WorkloadCostAssessment,
} from '../../types/costEngine'
import type { CatalogProviderId, ModelCatalogEntry } from '../../types/modelCatalog'

export const CATALOG_PROVIDER_LABELS: Record<CatalogProviderId, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google Gemini',
  mistral: 'Mistral',
  deepseek: 'DeepSeek',
  fireworks: 'Fireworks AI',
  together: 'Together AI',
}

export const CATALOG_PROVIDER_SHORT: Record<CatalogProviderId, string> = {
  openai: 'OAI',
  anthropic: 'ANT',
  google: 'GEM',
  mistral: 'MST',
  deepseek: 'DSK',
  fireworks: 'FWK',
  together: 'TGH',
}

export const CATALOG_PROVIDER_ACCENTS: Record<CatalogProviderId, string> = {
  openai: '#10a37f',
  anthropic: '#d97757',
  google: '#60a5fa',
  mistral: '#f59e0b',
  deepseek: '#6366f1',
  fireworks: '#ec4899',
  together: '#8b7cf6',
}

export const numberFormatter = new Intl.NumberFormat('en-US')

export const compactFormatter = new Intl.NumberFormat('en-US', {
  notation: 'compact',
  maximumFractionDigits: 1,
})

export function formatUsd(value: number | null | undefined, maximumFractionDigits = 0): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '—'
  }
  const abs = Math.abs(value)
  const digits = abs > 0 && abs < 10 ? 2 : maximumFractionDigits
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value)
}

export function getPrimarySchedule(entry: ModelCatalogEntry) {
  return (
    entry.pricingSchedules.find((s) => s.conditionType === 'standard') ??
    entry.pricingSchedules.find((s) => s.conditionType === 'peak_hours') ??
    entry.pricingSchedules[0]
  )
}

export function getCatalogEntryForAssessment(
  assessment: WorkloadCostAssessment,
): ModelCatalogEntry | undefined {
  if (!assessment.resolvedCatalogId) return undefined
  return MODEL_CATALOG.find((m) => m.catalogId === assessment.resolvedCatalogId)
}

export function formatEngineStatusLabel(status: CostCalculationStatus): string {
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
  }
}

export interface PortfolioDisplayTotals {
  resolvedCount: number
  unresolvedCount: number
  completeVerifiedCount: number
  totalWorkloads: number
  resolvedBaselineUsd: number | null
  verifiedBaselineUsd: number | null
  verifiedOptimizedUsd: number | null
  verifiedSavingsUsd: number | null
  verifiedSavingsPct: number | null
}

export function summarizePortfolioDisplay(
  portfolio: PortfolioCostSummary,
): PortfolioDisplayTotals {
  const assessments = portfolio.workloadAssessments
  const resolvedAssessments = assessments.filter(
    (a) => a.unoptimizedBaselineMonthlyUsd !== null,
  )
  const resolvedCount = resolvedAssessments.length
  const unresolvedCount = portfolio.unresolvedModelWorkloads.workloadsCount
  const completeVerifiedCount = portfolio.completeVerifiedWorkloads.workloadsCount

  const resolvedBaselineUsd =
    resolvedCount > 0
      ? resolvedAssessments.reduce(
          (sum, a) => sum + (a.unoptimizedBaselineMonthlyUsd ?? 0),
          0,
        )
      : null

  const verifiedBaselineUsd =
    completeVerifiedCount > 0
      ? portfolio.completeVerifiedWorkloads.unoptimizedBaselineMonthlyUsd
      : null

  const verifiedOptimizedUsd =
    completeVerifiedCount > 0
      ? portfolio.completeVerifiedWorkloads.optimizedVerifiedMonthlyUsd
      : null

  const verifiedSavingsUsd =
    completeVerifiedCount > 0
      ? portfolio.completeVerifiedWorkloads.verifiedMonthlySavingsUsd
      : null

  const verifiedSavingsPct =
    verifiedBaselineUsd !== null &&
    verifiedSavingsUsd !== null &&
    verifiedBaselineUsd > 0
      ? Number(((verifiedSavingsUsd / verifiedBaselineUsd) * 100).toFixed(1))
      : null

  return {
    resolvedCount,
    unresolvedCount,
    completeVerifiedCount,
    totalWorkloads: assessments.length,
    resolvedBaselineUsd,
    verifiedBaselineUsd,
    verifiedOptimizedUsd,
    verifiedSavingsUsd,
    verifiedSavingsPct,
  }
}

export function sumLeverSavings(
  portfolio: PortfolioCostSummary,
  leverIds: Array<OptimizationLeverStep['leverId']>,
): { totalSavingsUsd: number; appliedCount: number } {
  let totalSavingsUsd = 0
  let appliedCount = 0

  for (const assessment of portfolio.workloadAssessments) {
    for (const step of assessment.leverWaterfall) {
      if (
        leverIds.includes(step.leverId) &&
        step.monthlySavingsUsd !== null &&
        step.monthlySavingsUsd > 0
      ) {
        totalSavingsUsd += step.monthlySavingsUsd
        appliedCount += 1
      }
    }
  }

  return { totalSavingsUsd, appliedCount }
}
