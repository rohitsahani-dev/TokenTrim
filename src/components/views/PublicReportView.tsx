import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Copy,
  Cpu,
  Database,
  Download,
  Layers,
  TrendingDown,
  Wallet,
} from 'lucide-react'
import type { PublicReportRecord, StorageMode } from '../../lib/leadAndReportSchemas'
import { fetchPublicReport } from '../../lib/publicApi'
import { formatUsd } from './sharedHelpers'
import { KpiCard } from './sharedMetrics'

interface PublicReportViewProps {
  reportId: string
  onOpenWorkspace: () => void
}

export function PublicReportView({
  reportId,
  onOpenWorkspace,
}: PublicReportViewProps) {
  const [fetchState, setFetchState] = useState<{
    reportId: string
    report: PublicReportRecord | null
    storageMode: Exclude<StorageMode, 'unconfigured_production'> | null
    errorState: {
      code: string
      message: string
    } | null
  } | null>(null)
  const [copiedLink, setCopiedLink] = useState(false)

  useEffect(() => {
    let cancelled = false

    void fetchPublicReport(reportId).then((res) => {
      if (cancelled) return
      if (!res.ok) {
        setFetchState({
          reportId,
          report: null,
          storageMode: null,
          errorState: { code: res.code, message: res.error },
        })
        return
      }
      setFetchState({
        reportId,
        report: res.report,
        storageMode: res.storageMode,
        errorState: null,
      })
    })

    return () => {
      cancelled = true
    }
  }, [reportId])

  const loading = fetchState === null || fetchState.reportId !== reportId
  const report = !loading ? fetchState.report : null
  const storageMode = !loading ? fetchState.storageMode : null
  const errorState = !loading ? fetchState.errorState : null

  const handleCopyUrl = async () => {
    if (typeof window === 'undefined') return
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopiedLink(true)
      window.setTimeout(() => setCopiedLink(false), 1600)
    } catch {
      setCopiedLink(false)
    }
  }

  const handleDownloadJson = () => {
    if (!report) return
    const blob = new Blob([JSON.stringify(report, null, 2)], {
      type: 'application/json',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `tokentrim-report-${report.reportId}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="min-h-screen bg-[#0b0d12] text-[#f3f5f8]">
      <header className="border-b border-white/[0.07] bg-[#0b0d12]/95 px-4 py-4 sm:px-8">
        <div className="mx-auto flex max-w-[1160px] flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onOpenWorkspace}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/[0.1] bg-[#12151c] px-3.5 py-2 text-xs font-medium text-[#e5e7eb] transition-colors hover:border-white/[0.2] hover:text-white whitespace-nowrap shrink-0"
          >
            <ArrowLeft size={14} aria-hidden="true" />
            <span>Open TokenTrim Workspace</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {report && (
              <>
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#12151c] px-3.5 py-2 text-xs font-medium text-[#e5e7eb] hover:text-white whitespace-nowrap shrink-0"
                >
                  {copiedLink ? (
                    <>
                      <Check size={13} className="text-[#b7f357]" aria-hidden="true" />
                      <span>Link copied</span>
                    </>
                  ) : (
                    <>
                      <Copy size={13} aria-hidden="true" />
                      <span>Copy link</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadJson}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-[#b7f357] px-3.5 py-2 text-xs font-semibold text-[#0b0e11] hover:bg-[#c6f874] whitespace-nowrap shrink-0"
                >
                  <Download size={13} aria-hidden="true" />
                  <span>Export JSON</span>
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1160px] px-4 py-8 sm:px-8">
        {loading ? (
          <div className="space-y-6" aria-busy="true" aria-label="Loading shared report">
            <div className="mx-auto h-20 max-w-xl animate-pulse rounded-xl bg-[#12151c]" />
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div key={idx} className="h-28 animate-pulse rounded-xl bg-[#12151c]" />
              ))}
            </div>
            <div className="h-64 animate-pulse rounded-xl bg-[#12151c]" />
          </div>
        ) : errorState || !report ? (
          <section
            role="alert"
            className="mx-auto max-w-xl rounded-xl border border-white/[0.08] bg-[#12151c] p-6 text-center sm:p-8"
          >
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-300">
              <AlertTriangle size={20} aria-hidden="true" />
            </div>
            <h1 className="font-display mt-4 text-xl font-bold text-[#f3f5f8]">
              {errorState?.code === 'INVALID_REPORT_ID'
                ? 'Invalid shared report link'
                : errorState?.code === 'REPORT_NOT_FOUND'
                  ? 'Shared report not found'
                  : 'Unable to load shared report'}
            </h1>
            <p className="mt-2 text-sm leading-6 text-[#9ca3af]">
              {errorState?.message ??
                'This report link may have expired or was created in non-persistent development memory.'}
            </p>
            <button
              type="button"
              onClick={onOpenWorkspace}
              className="mt-6 inline-flex min-h-10 items-center justify-center rounded-lg bg-[#b7f357] px-5 py-2 text-xs font-semibold text-[#0b0e11] hover:bg-[#c6f874]"
            >
              Go to TokenTrim Calculator
            </button>
          </section>
        ) : (
          <div className="space-y-6">
            <section className="space-y-2.5 text-center">
              <p className="text-xs font-medium text-[#b7f357]">
                TokenTrim Public Cost Optimization Report
              </p>
              <h1 className="font-display mx-auto max-w-2xl text-2xl font-bold tracking-tight text-[#f3f5f8] text-balance sm:text-4xl">
                {report.title}
              </h1>
              <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-xs text-[#9ca3af] tabular-nums">
                <span>Report {report.reportId}</span>
                <span aria-hidden="true">·</span>
                <span>Baseline {report.asOfDate}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {report.resolvedCount} of {report.workloadsCount} workloads resolved
                </span>
                {storageMode && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      {storageMode === 'supabase'
                        ? 'Persisted in Supabase'
                        : 'Dev memory snapshot'}
                    </span>
                  </>
                )}
              </div>
              <p className="mx-auto max-w-2xl text-xs leading-5 text-[#9ca3af]">
                {report.summaryNote}
              </p>
            </section>

            {/* 4 KPI Strip */}
            <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <KpiCard
                title="Current Monthly Spend"
                value={formatUsd(report.currentMonthlySpendUsd, 2)}
                detail={`${report.resolvedCount} catalog-resolved workloads`}
                icon={Wallet}
              />
              <KpiCard
                title="Optimized Monthly Spend"
                value={formatUsd(report.optimizedMonthlySpendUsd, 2)}
                detail="After verified deterministic levers"
                icon={TrendingDown}
              />
              <KpiCard
                title="Estimated Monthly Savings"
                value={formatUsd(report.estimatedMonthlySavingsUsd, 2)}
                badge={
                  report.savingsPct !== null && report.savingsPct > 0
                    ? `${report.savingsPct}% reduction`
                    : undefined
                }
                accentTone={
                  report.estimatedMonthlySavingsUsd !== null &&
                  report.estimatedMonthlySavingsUsd > 0
                    ? 'lime'
                    : 'default'
                }
                detail="Monthly baseline delta"
                icon={Layers}
              />
              <KpiCard
                title="Annualized Projection"
                value={
                  report.estimatedMonthlySavingsUsd !== null
                    ? formatUsd(report.estimatedMonthlySavingsUsd * 12, 0)
                    : '—'
                }
                detail="12-month linear run-rate"
                icon={Cpu}
              />
            </section>

            {/* Lever Breakdowns */}
            <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {report.leverBreakdowns.map((lever) => (
                <div
                  key={lever.key}
                  className="rounded-xl border border-white/[0.08] bg-[#12151c] p-5"
                >
                  <div className="flex items-center gap-2 text-xs font-medium text-[#d1d5db]">
                    <Database size={14} className="text-[#8b7cf6]" aria-hidden="true" />
                    <span>{lever.label}</span>
                  </div>
                  <div className="mt-3 flex items-baseline gap-2">
                    <span className="font-display text-xl font-bold text-[#f3f5f8] tabular-nums">
                      {lever.monthlySavingsUsd > 0
                        ? `-${formatUsd(lever.monthlySavingsUsd, 2)}/mo`
                        : '$0.00/mo'}
                    </span>
                    <span className="text-xs text-[#6b7280] tabular-nums">
                      {lever.appliedWorkloadsCount} workload(s)
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-5 text-[#9ca3af]">{lever.detail}</p>
                </div>
              ))}
            </section>

            {/* Recommendations */}
            {report.recommendations.length > 0 && (
              <section className="rounded-xl border border-white/[0.08] bg-[#12151c] p-5 sm:p-6">
                <h2 className="font-display text-sm font-semibold text-[#f3f5f8]">
                  Optimization Recommendations
                </h2>
                <ul className="mt-3 space-y-2 text-xs leading-5 text-[#d1d5db]">
                  {report.recommendations.map((rec, index) => (
                    <li
                      key={`${index}-${rec.slice(0, 24)}`}
                      className="rounded-lg border border-white/[0.06] bg-[#0d1016] px-3.5 py-2.5"
                    >
                      {rec}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Workload Breakdown Table */}
            <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#12151c]">
              <div className="border-b border-white/[0.07] px-5 py-4">
                <h2 className="font-display text-sm font-semibold text-[#f3f5f8]">
                  Workload Cost Breakdown
                </h2>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[740px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/[0.07] bg-[#0f1218] text-[11px] font-medium uppercase tracking-wider text-[#6b7280]">
                      <th scope="col" className="px-5 py-3">
                        Workload
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Model
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Status
                      </th>
                      <th scope="col" className="px-4 py-3 text-right">
                        Current
                      </th>
                      <th scope="col" className="px-4 py-3 text-right">
                        Optimized
                      </th>
                      <th scope="col" className="px-5 py-3 text-right">
                        Savings
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {report.workloadBreakdowns.map((item, idx) => (
                      <tr key={`${item.workloadName}-${idx}`}>
                        <td className="px-5 py-3.5">
                          <div className="font-medium text-[#f3f5f8]">
                            {item.workloadName}
                          </div>
                          <div className="text-xs text-[#6b7280]">{item.providerLabel}</div>
                        </td>
                        <td className="px-4 py-3.5 font-mono text-xs text-[#9ca3af]">
                          {item.modelId}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-[#e5e7eb]">
                          {item.statusLabel}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono text-xs text-[#e5e7eb] tabular-nums">
                          {formatUsd(item.currentMonthlyUsd, 2)}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono text-xs text-[#e5e7eb] tabular-nums">
                          {formatUsd(item.optimizedMonthlyUsd, 2)}
                        </td>
                        <td className="px-5 py-3.5 text-right font-mono text-xs font-semibold text-[#b7f357] tabular-nums">
                          {formatUsd(item.monthlySavingsUsd, 2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  )
}
