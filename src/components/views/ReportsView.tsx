import { useMemo, useState } from 'react'
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileBarChart2,
  Layers,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import type { PortfolioCostSummary } from '../../types/costEngine'
import type { PageId } from '../../types/navigation'
import type { Workload } from '../../types/workload'
import type { ReportRecord } from './reportsHelpers'
import { formatUsd, sumLeverSavings, summarizePortfolioDisplay } from './sharedHelpers'
import { KpiCard } from './sharedMetrics'

interface ReportsViewProps {
  workloads: Workload[]
  portfolio: PortfolioCostSummary
  savedReports: ReportRecord[]
  onSaveSnapshot: (snapshot: ReportRecord) => void
  onDeleteSnapshot: (id: string) => void
  onOpenAuditReport: (report: ReportRecord) => void
  onNavigate: (page: PageId) => void
}

export function ReportsView({
  workloads,
  portfolio,
  savedReports,
  onSaveSnapshot,
  onDeleteSnapshot,
  onOpenAuditReport,
  onNavigate,
}: ReportsViewProps) {
  const [selectedReportId, setSelectedReportId] = useState<string>('LOCAL-WORKSPACE-LIVE')
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const summary = useMemo(() => summarizePortfolioDisplay(portfolio), [portfolio])

  const liveReport: ReportRecord = useMemo(() => {
    return {
      id: 'LOCAL-WORKSPACE-LIVE',
      name: 'Live Local Workspace Assessment',
      dateGenerated: portfolio.asOfDate,
      workloadsCount: workloads.length,
      resolvedCount: summary.resolvedCount,
      unresolvedCount: summary.unresolvedCount,
      currentSpendUsd: summary.verifiedBaselineUsd ?? summary.resolvedBaselineUsd,
      optimizedSpendUsd: summary.verifiedOptimizedUsd,
      savingsUsd: summary.verifiedSavingsUsd,
      savingsPct: summary.verifiedSavingsPct,
      summaryNote: `${summary.resolvedCount} resolved in catalog (${summary.completeVerifiedCount} complete verified); ${summary.unresolvedCount} unresolved model(s).`,
      isSnapshot: false,
      portfolioSnapshot: portfolio,
    }
  }, [workloads.length, portfolio, summary])

  const allReports = useMemo(
    () => [liveReport, ...savedReports],
    [liveReport, savedReports],
  )

  const featuredReport = useMemo(
    () => allReports.find((r) => r.id === selectedReportId) ?? liveReport,
    [allReports, selectedReportId, liveReport],
  )

  const activePortfolio = featuredReport.portfolioSnapshot ?? portfolio
  const topLever = useMemo(() => {
    const candidates = [
      {
        label: 'Prompt Caching',
        ...sumLeverSavings(activePortfolio, ['prefix_caching']),
      },
      {
        label: 'Batch Processing',
        ...sumLeverSavings(activePortfolio, ['batch_api']),
      },
      {
        label: 'Execution Modes & Off-Peak',
        ...sumLeverSavings(activePortfolio, [
          'deepseek_off_peak',
          'fireworks_spot',
          'fireworks_flex',
          'openai_background',
        ]),
      },
    ].sort((a, b) => b.totalSavingsUsd - a.totalSavingsUsd)
    return candidates[0]
  }, [activePortfolio])

  const currentBarWidthPct = featuredReport.currentSpendUsd ? 100 : 0
  const optimizedBarWidthPct =
    featuredReport.currentSpendUsd &&
    featuredReport.optimizedSpendUsd !== null &&
    featuredReport.currentSpendUsd > 0
      ? Math.max(
          8,
          Math.min(
            100,
            Math.round(
              (featuredReport.optimizedSpendUsd / featuredReport.currentSpendUsd) * 100,
            ),
          ),
        )
      : 0

  const handleGenerateSnapshot = () => {
    const timestamp = new Date()
    const formattedTime = timestamp.toISOString().slice(0, 16).replace('T', ' ')
    const snapshot: ReportRecord = {
      ...liveReport,
      id: `TT-${timestamp.getTime().toString().slice(-6)}`,
      name: `Cost Audit Snapshot (${formattedTime} UTC)`,
      dateGenerated: timestamp.toISOString().slice(0, 10),
      isSnapshot: true,
      portfolioSnapshot: portfolio,
    }
    onSaveSnapshot(snapshot)
    setSelectedReportId(snapshot.id)
  }

  const handleDownloadJson = (report: ReportRecord) => {
    const payload = {
      report: { ...report, portfolioSnapshot: undefined },
      generatedAt: new Date().toISOString(),
      portfolioSummary: report.portfolioSnapshot ?? portfolio,
      source: 'Computed deterministically from local browser workloads via TokenTrim cost engine.',
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${report.id.toLowerCase()}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleCopySummary = async (report: ReportRecord) => {
    const text = [
      `${report.name} (${report.id})`,
      `Date: ${report.dateGenerated}`,
      `Workloads: ${report.workloadsCount} (${report.resolvedCount} resolved)`,
      `Current Spend: ${formatUsd(report.currentSpendUsd, 2)} / mo`,
      `Optimized Spend: ${formatUsd(report.optimizedSpendUsd, 2)} / mo`,
      `Savings: ${formatUsd(report.savingsUsd, 2)} / mo`,
    ].join('\n')

    try {
      await navigator.clipboard.writeText(text)
      setCopiedKey(report.id)
      window.setTimeout(() => setCopiedKey((prev) => (prev === report.id ? null : prev)), 1500)
    } catch {
      setCopiedKey(null)
    }
  }

  return (
    <div className="space-y-6">
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#f3f5f8] text-balance sm:text-3xl">
            Your cost reports.
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-6 text-[#9ca3af]">
            Deterministic cost-engine snapshots generated directly from your local workloads.
            Save snapshots or export clean JSON audits anytime.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenAuditReport(featuredReport)}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/[0.12] bg-[#171b24] px-4 py-2 text-xs font-medium text-[#f3f5f8] transition-colors hover:border-white/[0.22] whitespace-nowrap shrink-0"
          >
            <ExternalLink size={14} aria-hidden="true" />
            <span>Open Full Report</span>
          </button>

          <button
            type="button"
            onClick={handleGenerateSnapshot}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#b7f357] px-4 py-2 text-xs font-semibold text-[#0b0e11] transition-colors hover:bg-[#c6f874] whitespace-nowrap shrink-0"
          >
            <Plus size={14} aria-hidden="true" />
            <span>Generate Report</span>
          </button>
        </div>
      </section>

      {/* 3 KPI Strip matching Reference 1 */}
      <section className="grid gap-4 sm:grid-cols-3">
        <KpiCard
          title="Total reports"
          value={String(allReports.length)}
          detail={`1 live assessment · ${savedReports.length} saved snapshot(s)`}
          icon={FileBarChart2}
        />
        <KpiCard
          title="Workloads analyzed"
          value={String(featuredReport.workloadsCount)}
          detail={`${featuredReport.resolvedCount} resolved in catalog · ${featuredReport.unresolvedCount} unresolved`}
          icon={Layers}
        />
        <KpiCard
          title="Catalog baseline date"
          value={featuredReport.dateGenerated}
          detail={
            portfolio.portfolioStatus === 'all_complete_verified'
              ? 'All workloads complete verified'
              : 'Partial or unresolved subset present'
          }
          icon={ShieldCheck}
        />
      </section>

      {/* Featured Audit Card matching Reference 1 */}
      <section className="rounded-xl border border-white/[0.08] bg-[#12151c] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-display text-base font-semibold text-[#f3f5f8]">
              {featuredReport.name}
            </h2>
            <span className="rounded border border-[#b7f357]/30 bg-[#b7f357]/10 px-2 py-0.5 text-[11px] font-medium text-[#b7f357]">
              {featuredReport.isSnapshot ? 'Saved Snapshot' : 'Live Workspace'}
            </span>
          </div>

          <button
            type="button"
            onClick={() => handleDownloadJson(featuredReport)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#171b24] px-3 py-1.5 text-xs font-medium text-[#e5e7eb] hover:text-white whitespace-nowrap"
          >
            <Download size={13} aria-hidden="true" />
            <span>Export JSON</span>
          </button>
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-[1.35fr_1fr]">
          {/* Horizontal Bar Spend Comparison matching Reference 1 */}
          <div className="rounded-xl border border-white/[0.07] bg-[#0d1016] p-5">
            <h3 className="font-display text-sm font-semibold text-[#f3f5f8]">
              Current vs. Optimized Monthly Cost
            </h3>
            <p className="mt-0.5 text-xs text-[#9ca3af]">
              Verified monthly run-rate across resolved catalog workloads
            </p>

            {featuredReport.currentSpendUsd === null ? (
              <div className="mt-6 rounded-lg border border-dashed border-white/[0.1] px-4 py-8 text-center">
                <p className="text-xs font-medium text-[#f3f5f8]">
                  No resolved baseline spend computed yet
                </p>
                <p className="mt-1 text-xs text-[#9ca3af]">
                  Map workload model names to verified catalog API IDs to calculate baseline and
                  optimized monthly run-rates.
                </p>
              </div>
            ) : (
              <div className="mt-6 space-y-5">
                <div className="grid grid-cols-[110px_1fr_auto] items-center gap-3">
                  <span className="text-xs text-[#9ca3af]">Current Spend</span>
                  <div className="h-7 overflow-hidden rounded bg-white/[0.04]">
                    <div
                      className="h-full rounded bg-[#8b7cf6]"
                      style={{ width: `${currentBarWidthPct}%` }}
                    />
                  </div>
                  <span className="font-mono text-xs font-semibold text-[#f3f5f8] tabular-nums">
                    {formatUsd(featuredReport.currentSpendUsd, 2)} / mo
                  </span>
                </div>

                <div className="grid grid-cols-[110px_1fr_auto] items-center gap-3">
                  <span className="text-xs text-[#9ca3af]">Optimized Spend</span>
                  <div className="h-7 overflow-hidden rounded bg-white/[0.04]">
                    <div
                      className="h-full rounded bg-[#b7f357]"
                      style={{
                        width: `${
                          featuredReport.optimizedSpendUsd !== null
                            ? optimizedBarWidthPct
                            : currentBarWidthPct
                        }%`,
                      }}
                    />
                  </div>
                  <span className="font-mono text-xs font-semibold text-[#b7f357] tabular-nums">
                    {featuredReport.optimizedSpendUsd !== null
                      ? `${formatUsd(featuredReport.optimizedSpendUsd, 2)} / mo`
                      : 'Configure Simulator'}
                  </span>
                </div>

                <div className="flex items-center justify-between border-t border-white/[0.06] pt-3 text-xs">
                  <span className="text-[#9ca3af]">Verified Monthly Savings</span>
                  <span className="font-mono font-semibold text-[#b7f357] tabular-nums">
                    {featuredReport.savingsUsd !== null
                      ? `${formatUsd(featuredReport.savingsUsd, 2)} / mo${
                          featuredReport.savingsPct !== null
                            ? ` (${featuredReport.savingsPct}%)`
                            : ''
                        }`
                      : '—'}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Right Summary + Copy Box matching Reference 1 */}
          <div className="flex flex-col justify-between space-y-4">
            <div>
              <p className="text-xs font-medium text-[#9ca3af]">Top Deterministic Lever</p>
              <p className="mt-1 text-sm font-medium text-[#f3f5f8]">
                {topLever && topLever.totalSavingsUsd > 0
                  ? `${topLever.label} — -${formatUsd(topLever.totalSavingsUsd, 2)} / mo`
                  : 'No active simulator reductions applied yet'}
              </p>
              <p className="mt-1 text-xs leading-5 text-[#9ca3af]">
                {featuredReport.summaryNote}
              </p>
            </div>

            <div className="rounded-lg border border-white/[0.08] bg-[#0b0d12] p-3.5">
              <p className="text-xs font-medium text-[#f3f5f8]">Shareable Local Summary</p>
              <p className="mt-0.5 text-[11px] text-[#6b7280]">
                Local-only workspace — copies formatted metrics without private credentials.
              </p>
              <div className="mt-3 flex items-center gap-2">
                <code className="flex-1 truncate rounded border border-white/[0.08] bg-[#12151c] px-2.5 py-1.5 font-mono text-xs text-[#9ca3af]">
                  tokentrim://report/{featuredReport.id.toLowerCase()}
                </code>
                <button
                  type="button"
                  onClick={() => handleCopySummary(featuredReport)}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#171b24] px-3 py-1.5 text-xs font-medium text-[#f3f5f8] hover:border-white/[0.2] whitespace-nowrap shrink-0"
                >
                  {copiedKey === featuredReport.id ? (
                    <>
                      <Check size={12} className="text-[#b7f357]" aria-hidden="true" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy size={12} aria-hidden="true" />
                      <span>Copy summary</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onOpenAuditReport(featuredReport)}
                className="inline-flex min-h-9 flex-1 items-center justify-center rounded-lg border border-white/[0.12] bg-[#171b24] px-3.5 py-2 text-xs font-medium text-[#f3f5f8] hover:border-[#b7f357]/40 hover:text-[#b7f357] whitespace-nowrap"
              >
                Open Full Audit Report
              </button>
              <button
                type="button"
                onClick={() => onNavigate('Cost Simulator')}
                className="inline-flex min-h-9 items-center justify-center rounded-lg border border-white/[0.08] bg-transparent px-3.5 py-2 text-xs font-medium text-[#9ca3af] hover:text-white whitespace-nowrap"
              >
                Configure Levers
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Reports Table matching Reference 1 */}
      <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#12151c]">
        <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-4">
          <h2 className="font-display text-sm font-semibold text-[#f3f5f8]">
            Workspace Cost Reports
          </h2>
          <span className="text-xs text-[#6b7280] tabular-nums">{allReports.length} entries</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-white/[0.07] bg-[#0f1218] text-[11px] font-medium uppercase tracking-wider text-[#6b7280]">
                <th scope="col" className="px-5 py-3">
                  Report Name
                </th>
                <th scope="col" className="px-4 py-3">
                  Date
                </th>
                <th scope="col" className="px-4 py-3">
                  Workloads
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Current Spend
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Optimized Spend
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Savings
                </th>
                <th scope="col" className="px-5 py-3 text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {allReports.map((report) => {
                const isSelected = featuredReport.id === report.id
                return (
                  <tr
                    key={report.id}
                    className={`transition-colors ${
                      isSelected ? 'bg-[#b7f357]/[0.05]' : 'hover:bg-white/[0.025]'
                    }`}
                  >
                    <td className="px-5 py-3.5 font-medium text-[#f3f5f8]">
                      <button
                        type="button"
                        onClick={() => setSelectedReportId(report.id)}
                        className="text-left hover:text-[#b7f357]"
                      >
                        {report.name}
                      </button>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#9ca3af] whitespace-nowrap">
                      {report.dateGenerated}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-[#e5e7eb] tabular-nums">
                      {report.workloadsCount}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs text-[#e5e7eb] tabular-nums">
                      {formatUsd(report.currentSpendUsd, 2)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs text-[#e5e7eb] tabular-nums">
                      {formatUsd(report.optimizedSpendUsd, 2)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums">
                      {report.savingsUsd !== null ? (
                        <span className="font-semibold text-[#b7f357]">
                          {formatUsd(report.savingsUsd, 2)}
                          {report.savingsPct !== null ? ` (${report.savingsPct}%)` : ''}
                        </span>
                      ) : (
                        <span className="text-[#6b7280]">—</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenAuditReport(report)}
                          className="rounded-lg border border-white/[0.1] bg-[#171b24] px-2.5 py-1 text-xs font-medium text-[#e5e7eb] hover:text-white"
                        >
                          View
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadJson(report)}
                          aria-label={`Download ${report.name}`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] bg-[#171b24] text-[#9ca3af] hover:text-white"
                        >
                          <Download size={12} aria-hidden="true" />
                        </button>
                        {report.isSnapshot && (
                          <button
                            type="button"
                            onClick={() => onDeleteSnapshot(report.id)}
                            aria-label={`Delete ${report.name}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-rose-500/20 bg-rose-500/[0.08] text-rose-300 hover:bg-rose-500/15"
                          >
                            <Trash2 size={12} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
