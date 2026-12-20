import { useState } from 'react'
import { ArrowLeft, Check, Copy, Cpu, Database, Download, ExternalLink, GitBranch, Layers, Share2, TrendingDown, Wallet } from 'lucide-react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { buildPublicReportPayloadFromPortfolio } from '../../lib/leadAndReportSchemas'
import { createShareablePublicReport } from '../../lib/publicApi'
import type { PortfolioCostSummary } from '../../types/costEngine'
import type { PageId } from '../../types/navigation'
import type { ReportRecord } from './reportsHelpers'
import {
  CATALOG_PROVIDER_LABELS,
  formatEngineStatusLabel,
  formatUsd,
  sumLeverSavings,
} from './sharedHelpers'
import { KpiCard, ProviderBadge } from './sharedMetrics'

interface AuditReportViewProps {
  report: ReportRecord
  portfolio: PortfolioCostSummary
  onBackToReports: () => void
  onOpenPublicReport: (reportId: string) => void
  onNavigate: (page: PageId) => void
}

export function AuditReportView({
  report,
  portfolio,
  onBackToReports,
  onOpenPublicReport,
  onNavigate,
}: AuditReportViewProps) {
  const [sharing, setSharing] = useState(false)
  const [shareError, setShareError] = useState<string | null>(null)
  const [sharedLink, setSharedLink] = useState<{ reportId: string; sharePath: string } | null>(null)
  const [copiedUrl, setCopiedUrl] = useState(false)
  const baseUsd = report.currentSpendUsd
  const optUsd = report.optimizedSpendUsd
  const savingsUsd = report.savingsUsd
  const annualSavings = savingsUsd !== null ? savingsUsd * 12 : null

  // Exact linear 30-day cumulative pro-rata trajectory derived strictly from verified monthly totals
  const chartData =
    baseUsd !== null
      ? [1, 5, 10, 15, 20, 25, 30].map((day) => {
          const fraction = day / 30
          return {
            day: `Day ${day}`,
            baseline: Number((baseUsd * fraction).toFixed(2)),
            optimized:
              optUsd !== null ? Number((optUsd * fraction).toFixed(2)) : undefined,
          }
        })
      : []

  const caching = sumLeverSavings(portfolio, ['prefix_caching'])
  const batch = sumLeverSavings(portfolio, ['batch_api'])
  const execution = sumLeverSavings(portfolio, [
    'deepseek_off_peak',
    'fireworks_spot',
    'fireworks_flex',
    'openai_background',
  ])
  const committed = portfolio.hypotheticalCommittedCapacitySubtotal

  const leverCards = [
    {
      icon: Database,
      title: 'Prompt Caching',
      amount:
        caching.totalSavingsUsd > 0
          ? `-${formatUsd(caching.totalSavingsUsd, 2)} / mo`
          : '$0.00 / mo',
      share: `${caching.appliedCount} workload(s)`,
      detail: 'Deterministic savings from cache reads vs writes across configured prefix shares.',
    },
    {
      icon: Cpu,
      title: 'Batch Processing',
      amount:
        batch.totalSavingsUsd > 0 ? `-${formatUsd(batch.totalSavingsUsd, 2)} / mo` : '$0.00 / mo',
      share: `${batch.appliedCount} workload(s)`,
      detail: 'Verified Batch API discount applied strictly to asynchronous batch-eligible share.',
    },
    {
      icon: GitBranch,
      title: 'Execution & Off-Peak',
      amount:
        execution.totalSavingsUsd > 0
          ? `-${formatUsd(execution.totalSavingsUsd, 2)} / mo`
          : '$0.00 / mo',
      share: `${execution.appliedCount} workload(s)`,
      detail: 'Provider-specific execution modes (Fireworks Spot/Flex, Background, DeepSeek UTC).',
    },
    {
      icon: Layers,
      title: 'Committed Capacity',
      amount:
        committed.assumedMonthlySavingsUsd > 0
          ? `-${formatUsd(committed.assumedMonthlySavingsUsd, 2)} / mo`
          : 'Not enabled',
      share: 'Assumption only',
      detail: 'Hypothetical 20% discount modeled only when explicitly enabled in Cost Simulator.',
    },
  ]

  const handleExportJson = () => {
    const blob = new Blob(
      [
        JSON.stringify(
          {
            report: { ...report, portfolioSnapshot: undefined },
            portfolio,
          },
          null,
          2,
        ),
      ],
      { type: 'application/json' },
    )
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${report.id.toLowerCase()}-audit.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleShare = async () => {
    setShareError(null)
    setSharing(true)
    const payload = buildPublicReportPayloadFromPortfolio(portfolio, report.name)
    const res = await createShareablePublicReport(payload)
    setSharing(false)
    if (!res.ok) {
      setShareError(res.error)
      return
    }
    setSharedLink({ reportId: res.reportId, sharePath: res.sharePath })
  }

  return (
    <div className="mx-auto max-w-[1160px] space-y-6">
      {/* Top Action Strip matching Reference 4 */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-4">
        <button
          type="button"
          onClick={onBackToReports}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#12151c] px-3 py-1.5 text-xs font-medium text-[#d1d5db] hover:text-white"
        >
          <ArrowLeft size={14} aria-hidden="true" />
          <span>Back to Reports</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={sharing}
            onClick={handleShare}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#12151c] px-3 py-1.5 text-xs font-medium text-[#e5e7eb] hover:text-white disabled:opacity-60"
          >
            <Share2 size={13} aria-hidden="true" />
            <span>{sharing ? 'Publishing…' : 'Share Public Link'}</span>
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#12151c] px-3 py-1.5 text-xs font-medium text-[#e5e7eb] hover:text-white"
          >
            <Download size={13} aria-hidden="true" />
            <span>Export JSON</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('Cost Simulator')}
            className="inline-flex min-h-9 items-center rounded-lg bg-[#b7f357] px-3.5 py-1.5 text-xs font-semibold text-[#0b0e11] hover:bg-[#c6f874]"
          >
            Open Cost Simulator
          </button>
        </div>
      </div>

      {shareError && (
        <div role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          {shareError}
        </div>
      )}

      {sharedLink && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#b7f357]/30 bg-[#12151c] px-4 py-3 text-xs">
          <code className="truncate font-mono text-[#b7f357]">
            {typeof window !== 'undefined'
              ? `${window.location.origin}${sharedLink.sharePath}`
              : sharedLink.sharePath}
          </code>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                if (typeof window === 'undefined') return
                try {
                  await navigator.clipboard.writeText(`${window.location.origin}${sharedLink.sharePath}`)
                  setCopiedUrl(true)
                  window.setTimeout(() => setCopiedUrl(false), 1500)
                } catch {
                  setCopiedUrl(false)
                }
              }}
              className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-white/[0.1] bg-[#171b24] px-3 py-1 text-xs font-medium text-[#e5e7eb]"
            >
              {copiedUrl ? <Check size={12} className="text-[#b7f357]" /> : <Copy size={12} />}
              <span>{copiedUrl ? 'Copied' : 'Copy link'}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenPublicReport(sharedLink.reportId)}
              className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-[#b7f357] px-3 py-1 text-xs font-semibold text-[#0b0e11]"
            >
              <ExternalLink size={12} />
              <span>View public page</span>
            </button>
          </div>
        </div>
      )}

      {/* Centered Editorial Hero matching Reference 4 */}
      <section className="space-y-3 py-2 text-center">
        <p className="text-xs font-medium uppercase tracking-wider text-[#b7f357]">
          Verified Local Cost Optimization Report
        </p>
        <h1 className="font-display mx-auto max-w-2xl text-3xl font-bold tracking-tight text-[#f3f5f8] text-balance sm:text-4xl">
          A clearer picture of your AI spending.
        </h1>
        <p className="mx-auto max-w-2xl text-sm leading-6 text-[#9ca3af]">
          Deterministic evaluation comparing baseline LLM spend against prompt caching, batch
          execution, and cost-only catalog comparisons across your configured workloads.
        </p>
        <p className="text-xs text-[#6b7280] tabular-nums">
          Report ID: {report.id} · {report.dateGenerated} · {report.workloadsCount} workloads evaluated
        </p>
      </section>

      {/* 4 KPI Strip matching Reference 4 */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          title="Current Monthly Spend"
          value={formatUsd(baseUsd, 2)}
          detail={`${report.resolvedCount} of ${report.workloadsCount} resolved`}
          icon={Wallet}
        />
        <KpiCard
          title="Optimized Monthly Spend"
          value={formatUsd(optUsd, 2)}
          detail="After verified optimization levers"
          icon={TrendingDown}
        />
        <KpiCard
          title="Verified Monthly Savings"
          value={formatUsd(savingsUsd, 2)}
          badge={
            report.savingsPct !== null && report.savingsPct > 0
              ? `${report.savingsPct}% reduction`
              : undefined
          }
          accentTone={savingsUsd !== null && savingsUsd > 0 ? 'lime' : 'default'}
          detail="Projected monthly difference"
          icon={Layers}
        />
        <KpiCard
          title="Annualized Savings"
          value={formatUsd(annualSavings, 0)}
          detail="12-month linear run-rate projection"
          icon={Cpu}
        />
      </section>

      {/* Spending Projection AreaChart matching Reference 4 */}
      <section className="rounded-xl border border-white/[0.08] bg-[#12151c] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-[#f3f5f8]">
              Cumulative 30-Day Run-Rate Projection
            </h2>
            <p className="mt-0.5 text-xs text-[#9ca3af]">
              Pro-rata cumulative trajectory derived directly from verified monthly totals
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs text-[#9ca3af]">
            <span className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-xs bg-[#8b7cf6]" aria-hidden="true" />
              Current Baseline ({formatUsd(baseUsd, 2)}/mo)
            </span>
            {optUsd !== null && (
              <span className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-xs bg-[#b7f357]" aria-hidden="true" />
                TokenTrim Optimized ({formatUsd(optUsd, 2)}/mo)
              </span>
            )}
          </div>
        </div>

        {chartData.length === 0 ? (
          <div className="mt-6 rounded-lg border border-dashed border-white/[0.1] px-4 py-14 text-center text-xs text-[#9ca3af]">
            No resolved baseline/optimized spend figures available in this workspace snapshot.
          </div>
        ) : (
          <div className="mt-6 h-[250px] w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <AreaChart data={chartData} margin={{ top: 8, right: 8, left: -12, bottom: 4 }}>
                <defs>
                  <linearGradient id="auditBase" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#8b7cf6" stopOpacity={0.22} />
                    <stop offset="100%" stopColor="#8b7cf6" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="auditOpt" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#b7f357" stopOpacity={0.22} />
                    <stop offset="100%" stopColor="#b7f357" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis
                  dataKey="day"
                  stroke="#4b5563"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: '#6b7280', fontSize: 11 }}
                />
                <YAxis
                  stroke="#4b5563"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: '#6b7280', fontSize: 11 }}
                  tickFormatter={(v) => `$${v}`}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#12151c',
                    border: '1px solid rgba(255,255,255,0.12)',
                    borderRadius: '8px',
                    color: '#f3f5f8',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="baseline"
                  name="Current Baseline"
                  stroke="#8b7cf6"
                  strokeWidth={2}
                  fill="url(#auditBase)"
                />
                {optUsd !== null && (
                  <Area
                    type="monotone"
                    dataKey="optimized"
                    name="TokenTrim Optimized"
                    stroke="#b7f357"
                    strokeWidth={2}
                    fill="url(#auditOpt)"
                  />
                )}
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* 4 Breakdown Cards matching Reference 4 */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {leverCards.map((card) => {
          const Icon = card.icon
          return (
            <div
              key={card.title}
              className="rounded-xl border border-white/[0.08] bg-[#12151c] p-5"
            >
              <div className="flex items-center gap-2 text-xs font-medium text-[#d1d5db]">
                <Icon size={14} className="text-[#8b7cf6]" aria-hidden="true" />
                <span>{card.title}</span>
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <span className="font-display text-xl font-bold text-[#f3f5f8] tabular-nums">
                  {card.amount}
                </span>
                <span className="text-xs text-[#6b7280] tabular-nums">{card.share}</span>
              </div>
              <p className="mt-2 text-xs leading-5 text-[#9ca3af]">{card.detail}</p>
            </div>
          )
        })}
      </section>

      {/* Assessment Breakdown Table matching Reference 4 */}
      <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#12151c]">
        <div className="border-b border-white/[0.07] px-5 py-4">
          <h2 className="font-display text-sm font-semibold text-[#f3f5f8]">
            Workload Assessment Breakdown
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
                  Current Model
                </th>
                <th scope="col" className="px-4 py-3">
                  Engine Status
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Current Cost
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Optimized Cost
                </th>
                <th scope="col" className="px-5 py-3 text-right">
                  Monthly Savings
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {portfolio.workloadAssessments.map((item) => (
                <tr key={item.workloadId}>
                  <td className="px-5 py-3.5 font-medium text-[#f3f5f8]">
                    <div className="flex items-center gap-2.5">
                      <ProviderBadge provider={item.workloadProvider} size="sm" />
                      <div>
                        <div>{item.workloadName}</div>
                        <div className="text-xs text-[#6b7280]">
                          {CATALOG_PROVIDER_LABELS[item.workloadProvider]}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3.5 font-mono text-xs text-[#9ca3af]">
                    {item.resolvedApiModelId ?? item.currentModelInput}
                  </td>
                  <td className="px-4 py-3.5 text-xs text-[#e5e7eb]">
                    {formatEngineStatusLabel(item.optimizedStatus)}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono text-xs text-[#e5e7eb] tabular-nums">
                    {formatUsd(item.unoptimizedBaselineMonthlyUsd, 2)}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono text-xs text-[#e5e7eb] tabular-nums">
                    {formatUsd(item.optimizedCompleteMonthlyUsd, 2)}
                  </td>
                  <td className="px-5 py-3.5 text-right font-mono text-xs font-semibold text-[#b7f357] tabular-nums">
                    {formatUsd(item.verifiedCompleteMonthlySavingsUsd, 2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Bottom CTA Banner matching Reference 4 */}
      <section className="flex flex-col items-start justify-between gap-4 rounded-xl border border-white/[0.08] bg-[#12151c] p-5 sm:flex-row sm:items-center sm:p-6">
        <div>
          <h2 className="font-display text-sm font-semibold text-[#f3f5f8]">
            Want to refine your LLM cost assumptions?
          </h2>
          <p className="mt-1 text-xs text-[#9ca3af]">
            Adjust workload token volumes, caching reuse rates, or batch execution shares locally.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onNavigate('Workloads')}
            className="inline-flex min-h-9 items-center rounded-lg bg-[#b7f357] px-4 py-2 text-xs font-semibold text-[#0b0e11] hover:bg-[#c6f874]"
          >
            Manage workloads
          </button>
          <button
            type="button"
            onClick={onBackToReports}
            className="inline-flex min-h-9 items-center rounded-lg border border-white/[0.1] bg-[#171b24] px-4 py-2 text-xs font-medium text-[#e5e7eb] hover:text-white"
          >
            All reports
          </button>
        </div>
      </section>
    </div>
  )
}
