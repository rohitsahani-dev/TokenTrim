import { ArrowRight, Layers, ShieldAlert, ShieldCheck } from 'lucide-react'
import { MODEL_CATALOG, PROVIDER_COVERAGE_SUMMARIES } from '../../data/modelCatalog'
import type { CatalogProviderId } from '../../types/modelCatalog'
import type { Workload } from '../../types/workload'
import { CATALOG_PROVIDER_LABELS } from './sharedHelpers'
import { KpiCard, ProviderBadge } from './sharedMetrics'

interface ApiGatewaysViewProps {
  workloads: Workload[]
  onInspectProvider: (provider: CatalogProviderId) => void
  onOpenConnections?: () => void
}

export function ApiGatewaysView({
  workloads,
  onInspectProvider,
  onOpenConnections,
}: ApiGatewaysViewProps) {
  const completeProviders = PROVIDER_COVERAGE_SUMMARIES.filter(
    (p) => p.coverageStatus === 'complete_3_tiers',
  ).length

  return (
    <div className="space-y-6">
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#f3f5f8] text-balance sm:text-3xl">
            Provider Gateways &amp; Coverage
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-6 text-[#9ca3af]">
            Verified pricing coverage, tier availability, and documented exclusions across
            cataloged LLM providers. Connect read-only usage APIs for actual spend tracking.
          </p>
        </div>
        {onOpenConnections && (
          <button
            type="button"
            onClick={onOpenConnections}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#b7f357] px-4 py-2 text-xs font-semibold text-[#0b0e11] transition-colors hover:bg-[#c6f874] whitespace-nowrap shrink-0"
          >
            <span>Open Provider Connections</span>
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        )}
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        <KpiCard
          title="Cataloged Providers"
          value={String(PROVIDER_COVERAGE_SUMMARIES.length)}
          detail="6 primary providers + 1 legacy compatibility"
          icon={Layers}
        />
        <KpiCard
          title="Complete 3-Tier Coverage"
          value={String(completeProviders)}
          detail="Flagship, mid-tier, and low-cost endpoints verified"
          icon={ShieldCheck}
        />
        <KpiCard
          title="Cataloged Endpoints"
          value={String(MODEL_CATALOG.length)}
          detail="All pricing & lifecycle provenance verified"
          icon={ShieldAlert}
        />
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        {PROVIDER_COVERAGE_SUMMARIES.map((summary) => {
          const matchingWorkloads = workloads.filter((w) => w.provider === summary.provider)
          return (
            <div
              key={summary.provider}
              className="flex flex-col rounded-xl border border-white/[0.08] bg-[#12151c] p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <ProviderBadge provider={summary.provider} />
                  <div>
                    <h2 className="font-display text-base font-semibold text-[#f3f5f8]">
                      {summary.providerName}
                    </h2>
                    <p className="mt-0.5 text-xs text-[#6b7280]">
                      {summary.primaryAssignmentRole === 'primary_six'
                        ? 'Primary assignment provider'
                        : 'Legacy compatibility provider'}{' '}
                      · {matchingWorkloads.length} configured workload(s)
                    </p>
                  </div>
                </div>

                <span
                  className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                    summary.coverageStatus === 'complete_3_tiers'
                      ? 'bg-[#b7f357]/15 text-[#b7f357]'
                      : 'bg-amber-500/15 text-amber-200'
                  }`}
                >
                  {summary.coverageStatus === 'complete_3_tiers'
                    ? '3/3 tiers verified'
                    : summary.coverageStatus === 'incomplete_documented_gap'
                      ? 'Documented gap'
                      : 'Legacy partial'}
                </span>
              </div>

              <p className="mt-3 text-xs leading-5 text-[#9ca3af]">{summary.notes}</p>

              {summary.unresolvedGaps.length > 0 && (
                <div className="mt-3 rounded-lg border border-amber-400/20 bg-amber-500/[0.05] px-3 py-2 text-xs text-amber-200">
                  {summary.unresolvedGaps[0]}
                </div>
              )}

              <div className="mt-auto flex items-center justify-between border-t border-white/[0.06] pt-3.5 text-xs">
                <span className="text-[#6b7280] tabular-nums">
                  {summary.activeRecommendedModelCount} active ·{' '}
                  {summary.excludedModels.length} excluded/deprecated
                </span>
                <button
                  type="button"
                  onClick={() => onInspectProvider(summary.provider)}
                  className="inline-flex items-center gap-1.5 font-medium text-[#b7f357] hover:text-[#c6f874]"
                >
                  <span>Inspect {CATALOG_PROVIDER_LABELS[summary.provider]}</span>
                  <ArrowRight size={13} aria-hidden="true" />
                </button>
              </div>
            </div>
          )
        })}
      </section>
    </div>
  )
}
