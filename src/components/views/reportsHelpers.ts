import type { PortfolioCostSummary } from '../../types/costEngine'

export interface ReportRecord {
  id: string
  name: string
  dateGenerated: string
  workloadsCount: number
  resolvedCount: number
  unresolvedCount: number
  currentSpendUsd: number | null
  optimizedSpendUsd: number | null
  savingsUsd: number | null
  savingsPct: number | null
  summaryNote: string
  isSnapshot?: boolean
  portfolioSnapshot?: PortfolioCostSummary
}

export const REPORTS_STORAGE_KEY = 'tokentrim.reports.v1'

export function loadSavedReports(): ReportRecord[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(REPORTS_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is ReportRecord =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as ReportRecord).id === 'string' &&
        typeof (item as ReportRecord).name === 'string',
    )
  } catch {
    return []
  }
}

export function saveReports(reports: ReportRecord[]): boolean {
  if (typeof window === 'undefined') return false
  try {
    window.localStorage.setItem(REPORTS_STORAGE_KEY, JSON.stringify(reports))
    return true
  } catch {
    return false
  }
}
