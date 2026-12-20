import { useMemo } from 'react'
import { ArrowRight } from 'lucide-react'
import { formatUsd } from './views/sharedHelpers'
import { ParticleBarChart } from './ParticleBarChart'
import {
  PARTICLE_SERIES_COLORS,
  type ParticleCategoryDatum,
  type ParticleSeriesDef,
  type ParticleSpendDatum,
} from './particleChartLayout'

interface ParticleSpendChartProps {
  data: ParticleSpendDatum[]
  onInspectWorkloads?: () => void
}

const USD_SERIES: readonly ParticleSeriesDef[] = [
  {
    key: 'baselineUsd',
    label: 'Current',
    ...PARTICLE_SERIES_COLORS.violet,
  },
  {
    key: 'optimizedUsd',
    label: 'Optimized',
    ...PARTICLE_SERIES_COLORS.lime,
  },
]

function formatUsdAxisTick(value: number): string {
  return value >= 1000
    ? `$${(value / 1000).toFixed(value % 1000 === 0 ? 0 : 1)}k`
    : `$${Math.round(value)}`
}

export function ParticleSpendChart({
  data,
  onInspectWorkloads,
}: ParticleSpendChartProps) {
  const categoryData: ParticleCategoryDatum[] = useMemo(
    () =>
      data.map((d) => ({
        name: d.name,
        fullName: d.fullName,
        values: {
          baselineUsd: d.baselineUsd,
          optimizedUsd: d.optimizedUsd,
        },
        subtitle: `${formatUsd(d.baselineUsd, 2)} → ${formatUsd(d.optimizedUsd, 2)}/mo`,
      })),
    [data],
  )

  const accessibleSummary = useMemo(
    () =>
      data
        .map(
          (d) =>
            `${d.fullName}: current ${formatUsd(d.baselineUsd, 2)} per month, optimized ${formatUsd(d.optimizedUsd, 2)} per month`,
        )
        .join('; '),
    [data],
  )

  return (
    <ParticleBarChart
      data={categoryData}
      series={USD_SERIES}
      variant="grouped"
      heightPx={256}
      ariaLabel={`Animated particle spend chart comparing baseline and optimized monthly USD spend across ${data.length} resolved workloads. ${accessibleSummary}`}
      caption={`Monthly baseline versus optimized LLM spend particle bar chart. ${accessibleSummary}`}
      formatValue={(v) => formatUsd(v, 2)}
      formatTick={formatUsdAxisTick}
      valueSuffix="/mo"
      selectorGroupAriaLabel="Select workload bar to inspect"
      renderReadoutSummary={(item) => {
        const baseline = item.values.baselineUsd ?? 0
        const optimized = item.values.optimizedUsd ?? 0
        const delta = Math.max(0, baseline - optimized)
        const pct = baseline > 0 ? Math.round((delta / baseline) * 100) : 0
        return delta > 0
          ? `-${formatUsd(delta, 2)}/mo (${pct}% saved)`
          : 'No lever reduction applied'
      }}
      renderCardRight={(item) => {
        const baseline = item.values.baselineUsd ?? 0
        const optimized = item.values.optimizedUsd ?? 0
        const delta = Math.max(0, baseline - optimized)
        return (
          <span
            className={`shrink-0 font-mono text-[11px] font-semibold tabular-nums ${
              delta > 0 ? 'text-[#b7f357]' : 'text-[#6b7280]'
            }`}
          >
            {delta > 0 ? `-${formatUsd(delta, 2)}` : '$0.00'}
          </span>
        )
      }}
      emptyState={
        <div className="mt-6 flex h-[264px] flex-col items-center justify-center rounded-lg border border-dashed border-white/[0.1] bg-[#0b0d12]/50 px-4 text-center">
          <p className="text-sm font-medium text-[#f3f5f8]">
            No resolved workload pricing to chart yet
          </p>
          <p className="mt-1 max-w-md text-xs leading-5 text-[#9ca3af]">
            Map a workload&apos;s current model to a verified catalog API ID (for example{' '}
            <code className="font-mono text-[#d1d5db]">gpt-6.2-sol</code> or{' '}
            <code className="font-mono text-[#d1d5db]">claude-sonnet-5-5</code>) to plot
            monthly USD spend.
          </p>
          {onInspectWorkloads && (
            <button
              type="button"
              onClick={onInspectWorkloads}
              className="mt-4 inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#171b24] px-3.5 py-2 text-xs font-medium text-[#f3f5f8] hover:border-[#b7f357]/40 hover:text-[#b7f357]"
            >
              <span>Update workload models</span>
              <ArrowRight size={13} aria-hidden="true" />
            </button>
          )}
        </div>
      }
    />
  )
}
