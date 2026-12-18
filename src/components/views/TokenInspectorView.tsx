import { useMemo } from 'react'
import { BarChart3, Cpu, Database, Layers } from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { PortfolioCostSummary } from '../../types/costEngine'
import { PROVIDER_META, type Workload } from '../../types/workload'
import {
  compactFormatter,
  getCatalogEntryForAssessment,
  numberFormatter,
} from './sharedHelpers'
import { KpiCard, ProviderBadge } from './sharedMetrics'

interface TokenInspectorViewProps {
  workloads: Workload[]
  portfolio: PortfolioCostSummary
}

export function TokenInspectorView({ workloads, portfolio }: TokenInspectorViewProps) {
  const inspectionRows = useMemo(() => {
    return workloads.map((w) => {
      const monthlyInputTokens = w.monthlyRequests * w.avgInputTokens
      const monthlyOutputTokens = w.monthlyRequests * w.avgOutputTokens
      const cacheablePrefixTokens = Math.round(
        monthlyInputTokens * (w.cacheablePrefixShare / 100),
      )
      const batchRequests = Math.round(w.monthlyRequests * (w.batchEligibleShare / 100))
      const assessment = portfolio.workloadAssessments.find((a) => a.workloadId === w.id)
      const catalogEntry = assessment ? getCatalogEntryForAssessment(assessment) : undefined

      return {
        workload: w,
        monthlyInputTokens,
        monthlyOutputTokens,
        totalTokens: monthlyInputTokens + monthlyOutputTokens,
        cacheablePrefixTokens,
        batchRequests,
        contextLimit: catalogEntry?.contextWindowTokens ?? null,
        exceedsContext:
          catalogEntry?.contextWindowTokens !== null &&
          catalogEntry?.contextWindowTokens !== undefined
            ? w.avgInputTokens > catalogEntry.contextWindowTokens
            : false,
      }
    })
  }, [workloads, portfolio.workloadAssessments])

  const totals = useMemo(() => {
    return inspectionRows.reduce(
      (acc, r) => ({
        input: acc.input + r.monthlyInputTokens,
        output: acc.output + r.monthlyOutputTokens,
        cacheable: acc.cacheable + r.cacheablePrefixTokens,
        batchReq: acc.batchReq + r.batchRequests,
      }),
      { input: 0, output: 0, cacheable: 0, batchReq: 0 },
    )
  }, [inspectionRows])

  const chartData = useMemo(
    () =>
      inspectionRows.map((r) => ({
        name: r.workload.name.length > 13 ? `${r.workload.name.slice(0, 12)}…` : r.workload.name,
        fullName: r.workload.name,
        uncachedInputM: Number(
          ((r.monthlyInputTokens - r.cacheablePrefixTokens) / 1_000_000).toFixed(2),
        ),
        cacheablePrefixM: Number((r.cacheablePrefixTokens / 1_000_000).toFixed(2)),
        outputM: Number((r.monthlyOutputTokens / 1_000_000).toFixed(2)),
      })),
    [inspectionRows],
  )

  return (
    <div className="space-y-6">
      <section>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#f3f5f8] text-balance sm:text-3xl">
          Token Inspector
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-6 text-[#9ca3af]">
          Inspect exact monthly input, cacheable prefix, output, and asynchronous batch
          token footprints across your configured workloads.
        </p>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          title="Monthly Input Tokens"
          value={compactFormatter.format(totals.input)}
          detail={`${numberFormatter.format(totals.input)} exact input tokens`}
          icon={BarChart3}
        />
        <KpiCard
          title="Monthly Output Tokens"
          value={compactFormatter.format(totals.output)}
          detail={`${numberFormatter.format(totals.output)} exact output tokens`}
          icon={Layers}
        />
        <KpiCard
          title="Cacheable Prefix Pool"
          value={compactFormatter.format(totals.cacheable)}
          detail="Prefix tokens eligible for caching"
          icon={Database}
        />
        <KpiCard
          title="Batch-Eligible Requests"
          value={compactFormatter.format(totals.batchReq)}
          detail={`${numberFormatter.format(totals.batchReq)} asynchronous req/mo`}
          icon={Cpu}
        />
      </section>

      {/* Stacked Token Distribution Chart */}
      <section className="rounded-xl border border-white/[0.08] bg-[#12151c] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-[#f3f5f8]">
              Monthly Token Composition by Workload
            </h2>
            <p className="mt-0.5 text-xs text-[#9ca3af]">
              Millions of uncached input, cacheable prefix, and output tokens per 30 days
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs text-[#9ca3af]">
            <span className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-xs bg-[#8b7cf6]" aria-hidden="true" />
              Uncached Input (M)
            </span>
            <span className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-xs bg-[#65c9a6]" aria-hidden="true" />
              Cacheable Prefix (M)
            </span>
            <span className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-xs bg-[#b7f357]" aria-hidden="true" />
              Output (M)
            </span>
          </div>
        </div>

        {chartData.length === 0 ? (
          <div className="mt-6 rounded-lg border border-dashed border-white/[0.1] px-4 py-12 text-center text-xs text-[#9ca3af]">
            Add workloads to inspect monthly token composition.
          </div>
        ) : (
          <div className="mt-6 h-[250px] w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={chartData} margin={{ top: 8, right: 8, left: -12, bottom: 4 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis
                  dataKey="name"
                  interval={0}
                  minTickGap={2}
                  stroke="#4b5563"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: '#9ca3af', fontSize: 10 }}
                />
                <YAxis
                  stroke="#4b5563"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: '#6b7280', fontSize: 11 }}
                  tickFormatter={(v) => `${v}M`}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#12151c',
                    border: '1px solid rgba(255,255,255,0.12)',
                    borderRadius: '8px',
                    color: '#f3f5f8',
                    fontSize: '12px',
                  }}
                  labelFormatter={(_, payload) => payload?.[0]?.payload?.fullName ?? ''}
                />
                <Bar
                  dataKey="uncachedInputM"
                  name="Uncached Input (M)"
                  stackId="tok"
                  fill="#8b7cf6"
                />
                <Bar
                  dataKey="cacheablePrefixM"
                  name="Cacheable Prefix (M)"
                  stackId="tok"
                  fill="#65c9a6"
                />
                <Bar
                  dataKey="outputM"
                  name="Output (M)"
                  stackId="tok"
                  fill="#b7f357"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* Token Audit Table */}
      <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#12151c]">
        <div className="border-b border-white/[0.07] px-5 py-4">
          <h2 className="font-display text-sm font-semibold text-[#f3f5f8]">
            Per-Workload Token Math
          </h2>
        </div>

        {inspectionRows.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-[#9ca3af]">
            No workloads configured yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-white/[0.07] bg-[#0f1218] text-[11px] font-medium uppercase tracking-wider text-[#6b7280]">
                  <th scope="col" className="px-5 py-3">
                    Workload
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Input / mo
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Cacheable Prefix
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Output / mo
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Total Tokens
                  </th>
                  <th scope="col" className="px-5 py-3 text-right">
                    Context Check
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {inspectionRows.map((r) => (
                  <tr key={r.workload.id} className="hover:bg-white/[0.025]">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <ProviderBadge provider={r.workload.provider} size="sm" />
                        <div>
                          <div className="font-medium text-[#f3f5f8]">{r.workload.name}</div>
                          <div className="text-xs text-[#6b7280]">
                            {PROVIDER_META[r.workload.provider]?.label} · {r.workload.currentModel}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs text-[#e5e7eb] tabular-nums">
                      {compactFormatter.format(r.monthlyInputTokens)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs text-[#e5e7eb] tabular-nums">
                      {compactFormatter.format(r.cacheablePrefixTokens)} (
                      {r.workload.cacheablePrefixShare}%)
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs text-[#e5e7eb] tabular-nums">
                      {compactFormatter.format(r.monthlyOutputTokens)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs font-semibold text-[#f3f5f8] tabular-nums">
                      {compactFormatter.format(r.totalTokens)}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums">
                      {r.contextLimit === null ? (
                        <span className="text-[#6b7280]">Model unresolved</span>
                      ) : r.exceedsContext ? (
                        <span className="text-rose-300">
                          Exceeds ({numberFormatter.format(r.contextLimit)})
                        </span>
                      ) : (
                        <span className="text-[#b7f357]">
                          Fits ({numberFormatter.format(r.contextLimit)})
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
