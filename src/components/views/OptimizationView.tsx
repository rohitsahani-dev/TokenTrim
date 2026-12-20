import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Award,
  CheckCircle2,
  Cpu,
  Database,
  GitBranch,
  Layers,
  SlidersHorizontal,
  TrendingDown,
  Wallet,
} from 'lucide-react'
import { MODEL_CATALOG } from '../../data/modelCatalog'
import type { PortfolioCostSummary, WorkloadCostAssessment } from '../../types/costEngine'
import type { PageId } from '../../types/navigation'
import type { Workload } from '../../types/workload'
import {
  CATALOG_PROVIDER_LABELS,
  formatEngineStatusLabel,
  formatUsd,
  getPrimarySchedule,
  sumLeverSavings,
  summarizePortfolioDisplay,
} from './sharedHelpers'
import { LeadCaptureCard } from '../LeadCaptureCard'
import { ParticleBarChart } from '../ParticleBarChart'
import { PARTICLE_SERIES_COLORS } from '../particleChartLayout'
import { KpiCard, ProviderBadge } from './sharedMetrics'

interface OptimizationViewProps {
  workloads: Workload[]
  portfolio: PortfolioCostSummary
  onNavigate: (page: PageId) => void
  onEditWorkload: (workload: Workload) => void
  onInspectCatalogModel: (catalogId: string) => void
}

const EVIDENCE_LABEL: Record<string, string> = {
  independent_evidence: 'Independent benchmarks',
  provider_reported_evidence: 'Provider-reported only',
  missing_evidence: 'No benchmark evidence',
  blocked_lifecycle: 'Blocked lifecycle',
}

export function OptimizationView({
  workloads,
  portfolio,
  onNavigate,
  onEditWorkload,
  onInspectCatalogModel,
}: OptimizationViewProps) {
  const [selectedWorkloadId, setSelectedWorkloadId] = useState<string>(
    workloads[0]?.id ?? '',
  )

  const assessments = portfolio.workloadAssessments
  const summary = useMemo(() => summarizePortfolioDisplay(portfolio), [portfolio])

  const activeAssessment: WorkloadCostAssessment | undefined = useMemo(
    () =>
      assessments.find((a) => a.workloadId === selectedWorkloadId) ??
      assessments.find((a) => a.costOnlyAlternativeComparisons.length > 0) ??
      assessments[0],
    [assessments, selectedWorkloadId],
  )

  const activeWorkload = useMemo(
    () => workloads.find((w) => w.id === activeAssessment?.workloadId),
    [workloads, activeAssessment],
  )

  const cacheReadyCount = workloads.filter((w) => w.cacheablePrefixShare > 0).length
  const batchReadyCount = workloads.filter((w) => w.batchEligibleShare > 0).length

  const cheapestCandidate = useMemo(() => {
    if (!activeAssessment) return null
    const lowerCost = activeAssessment.costOnlyAlternativeComparisons
      .filter(
        (c) =>
          c.projectedBaselineMonthlyUsd !== null &&
          c.costDeltaVsCurrentBaselineUsd !== null &&
          c.costDeltaVsCurrentBaselineUsd < 0,
      )
      .sort(
        (a, b) =>
          (a.costDeltaVsCurrentBaselineUsd ?? 0) - (b.costDeltaVsCurrentBaselineUsd ?? 0),
      )
    return lowerCost[0] ?? activeAssessment.costOnlyAlternativeComparisons[0] ?? null
  }, [activeAssessment])

  const cachingSavings = useMemo(
    () => sumLeverSavings(portfolio, ['prefix_caching']),
    [portfolio],
  )
  const batchSavings = useMemo(
    () => sumLeverSavings(portfolio, ['batch_api']),
    [portfolio],
  )
  const executionModeSavings = useMemo(
    () =>
      sumLeverSavings(portfolio, [
        'deepseek_off_peak',
        'fireworks_spot',
        'fireworks_flex',
        'openai_background',
      ]),
    [portfolio],
  )

  const levers = [
    {
      icon: Layers,
      title: 'Model Substitution (Cost-Only Comparison)',
      description:
        'Lower-cost active catalog alternatives matched by task category. Manual quality review is required because raw benchmarks are uncalibrated.',
      badge: summary.resolvedCount > 0 ? `${summary.resolvedCount} resolved` : 'Needs catalog IDs',
      metric:
        cheapestCandidate && cheapestCandidate.costDeltaVsCurrentBaselineUsd !== null
          ? `${formatUsd(cheapestCandidate.costDeltaVsCurrentBaselineUsd, 2)}/mo`
          : '—',
      detail: cheapestCandidate
        ? `Lowest-cost option: ${cheapestCandidate.displayName}`
        : 'Resolve workload model IDs to compute deltas.',
      highlight:
        cheapestCandidate !== null &&
        cheapestCandidate.costDeltaVsCurrentBaselineUsd !== null &&
        cheapestCandidate.costDeltaVsCurrentBaselineUsd < 0,
    },
    {
      icon: Database,
      title: 'Prompt Caching',
      description:
        'Reduce repeated prefix billing on high-frequency system prompts and shared document context.',
      badge: `${cacheReadyCount} eligible`,
      metric:
        cachingSavings.totalSavingsUsd > 0
          ? `-${formatUsd(cachingSavings.totalSavingsUsd, 2)}/mo`
          : cacheReadyCount > 0
            ? 'Configure in Simulator'
            : '0% prefix share',
      detail: `${cacheReadyCount} of ${workloads.length} workloads report cacheable prefix share (>0%).`,
      highlight: cachingSavings.totalSavingsUsd > 0,
    },
    {
      icon: Cpu,
      title: 'Batch Processing',
      description:
        'Route asynchronous non-realtime traffic to verified provider Batch API queues.',
      badge: `${batchReadyCount} eligible`,
      metric:
        batchSavings.totalSavingsUsd > 0
          ? `-${formatUsd(batchSavings.totalSavingsUsd, 2)}/mo`
          : batchReadyCount > 0
            ? 'Configure in Simulator'
            : '0% batch share',
      detail: `${batchReadyCount} of ${workloads.length} workloads specify async batch-eligible share.`,
      highlight: batchSavings.totalSavingsUsd > 0,
    },
    {
      icon: GitBranch,
      title: 'Execution Modes & Off-Peak Scheduling',
      description:
        'Evaluate Fireworks Spot/Flex tiers, OpenAI Background windows, or DeepSeek UTC off-peak schedules.',
      badge: executionModeSavings.appliedCount > 0 ? `${executionModeSavings.appliedCount} active` : 'Mode-specific',
      metric:
        executionModeSavings.totalSavingsUsd > 0
          ? `-${formatUsd(executionModeSavings.totalSavingsUsd, 2)}/mo`
          : 'Standard sync active',
      detail: 'Strict separation of Batch API vs Spot/Flex and DeepSeek UTC windows.',
      highlight: executionModeSavings.totalSavingsUsd > 0,
    },
    {
      icon: Award,
      title: 'Committed Capacity (Hypothetical Assumption)',
      description:
        'Optional 20% discount modeled purely as an assignment assumption on remaining eligible spend.',
      badge: 'Assumption only',
      metric:
        portfolio.hypotheticalCommittedCapacitySubtotal.enabledWorkloadsCount > 0
          ? `-${formatUsd(portfolio.hypotheticalCommittedCapacitySubtotal.assumedMonthlySavingsUsd, 2)}/mo`
          : 'Not enabled',
      detail: 'Assumed only; never guarantees provider or model qualification.',
      highlight:
        portfolio.hypotheticalCommittedCapacitySubtotal.assumedMonthlySavingsUsd > 0,
    },
  ]

  const comparisonRows = useMemo(() => {
    if (!activeAssessment) return []
    const currentEntry = MODEL_CATALOG.find(
      (m) => m.catalogId === activeAssessment.resolvedCatalogId,
    )
    const currentSchedule = currentEntry ? getPrimarySchedule(currentEntry) : null

    const baseRow = currentEntry
      ? [
          {
            catalogId: currentEntry.catalogId,
            displayName: currentEntry.displayName,
            providerId: currentEntry.provider,
            provider: CATALOG_PROVIDER_LABELS[currentEntry.provider],
            inputRate: currentSchedule ? formatUsd(currentSchedule.inputUsdPerMillion, 2) : '—',
            outputRate: currentSchedule ? formatUsd(currentSchedule.outputUsdPerMillion, 2) : '—',
            evidenceText: 'Current workload baseline',
            monthlyUsd: formatUsd(activeAssessment.unoptimizedBaselineMonthlyUsd, 2),
            deltaText: 'Current Baseline',
            isBaseline: true,
            isPositiveDelta: false,
          },
        ]
      : []

    const altRows = activeAssessment.costOnlyAlternativeComparisons.map((alt) => {
      const entry = MODEL_CATALOG.find((m) => m.catalogId === alt.candidateCatalogId)
      const schedule = entry ? getPrimarySchedule(entry) : null
      const delta = alt.costDeltaVsCurrentBaselineUsd
      return {
        catalogId: alt.candidateCatalogId,
        displayName: alt.displayName,
        providerId: alt.provider,
        provider: CATALOG_PROVIDER_LABELS[alt.provider],
        inputRate: schedule ? formatUsd(schedule.inputUsdPerMillion, 2) : '—',
        outputRate: schedule ? formatUsd(schedule.outputUsdPerMillion, 2) : '—',
        evidenceText: EVIDENCE_LABEL[alt.evidenceStatus] ?? alt.evidenceStatus,
        monthlyUsd: formatUsd(alt.projectedBaselineMonthlyUsd, 2),
        deltaText:
          delta === null
            ? 'Partial / N/A'
            : `${delta > 0 ? '+' : ''}${formatUsd(delta, 2)} / mo`,
        isBaseline: false,
        isPositiveDelta: delta !== null && delta < 0,
      }
    })

    return [...baseRow, ...altRows]
  }, [activeAssessment])

  const spotlightBase = activeAssessment?.unoptimizedBaselineMonthlyUsd ?? null
  const spotlightCand = cheapestCandidate?.projectedBaselineMonthlyUsd ?? null

  return (
    <div className="space-y-6">
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#f3f5f8] text-balance sm:text-3xl">
            Find your savings.
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-6 text-[#9ca3af]">
            Smarter model choices. Lower API costs. Verified deterministic rules with explicit
            evidence and assumption transparency.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('Cost Simulator')}
          className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/[0.12] bg-[#171b24] px-4 py-2 text-xs font-medium text-[#f3f5f8] transition-colors hover:border-[#b7f357]/40 hover:text-[#b7f357] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f357] whitespace-nowrap shrink-0"
        >
          <SlidersHorizontal size={14} aria-hidden="true" />
          <span>Run Simulation</span>
        </button>
      </section>

      {/* 4 KPI Strip matching Reference 6 */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          title="Assessed Baseline Spend"
          value={formatUsd(summary.resolvedBaselineUsd, 2)}
          detail={`Across ${summary.resolvedCount} of ${workloads.length} resolved workload(s)`}
          icon={Wallet}
        />
        <KpiCard
          title="Verified Optimized Spend"
          value={formatUsd(summary.verifiedOptimizedUsd, 2)}
          detail={
            summary.completeVerifiedCount > 0
              ? `${summary.completeVerifiedCount} complete verified workload(s)`
              : 'Configure levers in Simulator'
          }
          icon={TrendingDown}
        />
        <KpiCard
          title="Verified Monthly Savings"
          value={formatUsd(summary.verifiedSavingsUsd, 2)}
          badge={
            summary.verifiedSavingsPct !== null && summary.verifiedSavingsPct > 0
              ? `${summary.verifiedSavingsPct}% reduction`
              : undefined
          }
          accentTone={
            summary.verifiedSavingsUsd !== null && summary.verifiedSavingsUsd > 0
              ? 'lime'
              : 'default'
          }
          detail={
            summary.unresolvedCount > 0
              ? `${summary.unresolvedCount} workload(s) unresolved in catalog`
              : 'Verified cost-engine total'
          }
          icon={CheckCircle2}
        />
        <KpiCard
          title="Catalog Resolution"
          value={`${summary.resolvedCount}/${workloads.length}`}
          detail={
            summary.unresolvedCount > 0
              ? `${summary.unresolvedCount} unresolved model ID(s)`
              : 'All models verified in catalog'
          }
          icon={Cpu}
        />
      </section>

      {summary.unresolvedCount > 0 && (
        <div className="flex flex-col justify-between gap-3 rounded-xl border border-amber-400/25 bg-amber-500/[0.06] px-5 py-3.5 sm:flex-row sm:items-center">
          <div className="flex items-start gap-2.5 text-xs text-amber-200">
            <AlertTriangle
              size={16}
              className="mt-0.5 shrink-0 text-amber-300"
              aria-hidden="true"
            />
            <span>
              {summary.unresolvedCount} configured{' '}
              {summary.unresolvedCount === 1 ? 'workload uses' : 'workloads use'} a model name
              not matched in the verified catalog. Edit the workload model to a catalog API ID
              or browse verified IDs in Model Catalog.
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('Model Catalog')}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-amber-300/30 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-200 transition-colors hover:bg-amber-500/20 whitespace-nowrap shrink-0"
          >
            <span>Browse verified IDs</span>
            <ArrowRight size={13} aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Main Split: Left Opportunities + Right Model Comparison */}
      <section className="grid gap-5 xl:grid-cols-[1.3fr_1fr]">
        {/* Left: Optimization Opportunities */}
        <div className="min-w-0 rounded-xl border border-white/[0.08] bg-[#12151c]">
          <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-4">
            <h2 className="font-display text-sm font-semibold text-[#f3f5f8]">
              Optimization Opportunities
            </h2>
            <span className="text-xs text-[#6b7280]">{levers.length} deterministic levers</span>
          </div>

          <div className="divide-y divide-white/[0.06] px-5">
            {levers.map((lever) => {
              const Icon = lever.icon
              return (
                <div
                  key={lever.title}
                  className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-3.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-[#171b24] text-[#9ca3af]">
                      <Icon size={16} aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#f3f5f8]">{lever.title}</p>
                      <p className="mt-0.5 text-xs leading-5 text-[#9ca3af]">{lever.description}</p>
                    </div>
                  </div>
                  <div className="shrink-0 pl-12 text-left sm:pl-0 sm:text-right">
                    <div className="flex items-center gap-2 sm:justify-end">
                      <span className="rounded border border-white/[0.1] bg-[#171b24] px-2 py-0.5 text-[11px] font-medium text-[#d1d5db] whitespace-nowrap">
                        {lever.badge}
                      </span>
                      <span
                        className={`font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${
                          lever.highlight ? 'text-[#b7f357]' : 'text-[#e5e7eb]'
                        }`}
                      >
                        {lever.metric}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[#6b7280]">{lever.detail}</p>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Right: Cost-Only Comparison Card matching Reference 6 */}
        <div className="flex min-w-0 flex-col rounded-xl border border-white/[0.08] bg-[#12151c] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-[#f3f5f8]">
              Cost-Only Comparison
            </h2>
            {assessments.length > 0 && (
              <select
                aria-label="Inspect workload model comparison"
                value={activeAssessment?.workloadId ?? ''}
                onChange={(e) => setSelectedWorkloadId(e.target.value)}
                className="h-8 max-w-[210px] rounded-lg border border-white/[0.1] bg-[#0b0d12] px-2.5 text-xs text-[#e5e7eb] outline-none focus-visible:border-[#b7f357]"
              >
                {assessments.map((a) => (
                  <option key={a.workloadId} value={a.workloadId}>
                    {a.workloadName}
                  </option>
                ))}
              </select>
            )}
          </div>

          {!activeAssessment ? (
            <div className="flex flex-1 flex-col items-center justify-center py-12 text-center">
              <p className="text-sm font-medium text-[#f3f5f8]">No workloads to evaluate</p>
              <p className="mt-1 text-xs text-[#9ca3af]">
                Add a workload first to compare catalog models.
              </p>
            </div>
          ) : (
            <div className="mt-4 flex flex-1 flex-col space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-[#b7f357]/30 bg-[#0d1016] p-3.5">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[#b7f357]">
                    Lowest-Cost Candidate
                  </p>
                  <p className="mt-1.5 font-display text-sm font-semibold text-[#f3f5f8]">
                    {cheapestCandidate ? cheapestCandidate.displayName : 'No resolved alternative'}
                  </p>
                  <p className="mt-0.5 truncate font-mono text-[11px] text-[#9ca3af]">
                    {cheapestCandidate
                      ? `${CATALOG_PROVIDER_LABELS[cheapestCandidate.provider]} · ${cheapestCandidate.apiModelId}`
                      : 'Map current model to a verified API ID'}
                  </p>
                </div>

                <div className="rounded-lg border border-white/[0.08] bg-[#0d1016] p-3.5">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[#6b7280]">
                    Current Configuration
                  </p>
                  <p className="mt-1.5 font-display text-sm font-semibold text-[#f3f5f8]">
                    {activeAssessment.currentModelInput}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#9ca3af]">
                    {formatEngineStatusLabel(activeAssessment.optimizedStatus)}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 border-y border-white/[0.06] py-3 text-center">
                <div>
                  <p className="text-[11px] text-[#6b7280]">Evidence</p>
                  <p className="mt-1 text-xs font-medium text-[#e5e7eb]">
                    {cheapestCandidate
                      ? cheapestCandidate.evidenceStatus === 'independent_evidence'
                        ? 'Independent'
                        : 'Uncalibrated'
                      : '—'}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[#6b7280]">Monthly Delta</p>
                  <p className="mt-1 font-mono text-xs font-semibold text-[#b7f357] tabular-nums">
                    {cheapestCandidate && cheapestCandidate.costDeltaVsCurrentBaselineUsd !== null
                      ? formatUsd(cheapestCandidate.costDeltaVsCurrentBaselineUsd, 2)
                      : '—'}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[#6b7280]">Baseline vs Alt</p>
                  <p className="mt-1 font-mono text-xs text-[#e5e7eb] tabular-nums">
                    {formatUsd(spotlightBase, 2)} vs {formatUsd(spotlightCand, 2)}
                  </p>
                </div>
              </div>

              {spotlightBase !== null && spotlightCand !== null && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-mono text-[#9ca3af] tabular-nums">
                    <span>Current: {formatUsd(spotlightBase, 2)}/mo</span>
                    <span className="text-[#b7f357]">
                      Candidate: {formatUsd(spotlightCand, 2)}/mo
                    </span>
                  </div>
                  <ParticleBarChart
                    data={[
                      {
                        name: 'Current',
                        fullName: activeAssessment.currentModelInput,
                        values: { currentUsd: spotlightBase },
                      },
                      {
                        name: 'Candidate',
                        fullName: cheapestCandidate?.displayName ?? 'Lowest-Cost Candidate',
                        values: { candidateUsd: spotlightCand },
                      },
                    ]}
                    series={[
                      {
                        key: 'currentUsd',
                        label: 'Current',
                        ...PARTICLE_SERIES_COLORS.violet,
                      },
                      {
                        key: 'candidateUsd',
                        label: 'Candidate',
                        ...PARTICLE_SERIES_COLORS.lime,
                      },
                    ]}
                    variant="horizontal"
                    heightPx={88}
                    showReadout={false}
                    showSelectorCards={false}
                    ariaLabel={`Cost comparison particle bars for ${activeAssessment.workloadName}: Current ${formatUsd(spotlightBase, 2)} per month, Candidate ${formatUsd(spotlightCand, 2)} per month`}
                    caption="Current baseline versus lowest-cost model candidate monthly cost."
                    formatValue={(v) => formatUsd(v, 2)}
                    valueSuffix="/mo"
                  />
                </div>
              )}

              <p className="text-xs leading-5 text-[#9ca3af]">
                {cheapestCandidate
                  ? 'Candidate pricing compares baseline token cost only. Raw benchmarks are uncalibrated across providers, so verify output quality manually before migrating.'
                  : activeAssessment.explanationSummary[0]}
              </p>

              <div className="mt-auto flex flex-wrap gap-2.5 pt-2">
                {cheapestCandidate ? (
                  <button
                    type="button"
                    onClick={() => onInspectCatalogModel(cheapestCandidate.candidateCatalogId)}
                    className="inline-flex min-h-10 flex-1 items-center justify-center rounded-lg bg-[#b7f357] px-4 py-2 text-xs font-semibold text-[#0b0e11] transition-colors hover:bg-[#c6f874] whitespace-nowrap"
                  >
                    Inspect Candidate in Catalog
                  </button>
                ) : (
                  activeWorkload && (
                    <button
                      type="button"
                      onClick={() => onEditWorkload(activeWorkload)}
                      className="inline-flex min-h-10 flex-1 items-center justify-center rounded-lg bg-[#b7f357] px-4 py-2 text-xs font-semibold text-[#0b0e11] transition-colors hover:bg-[#c6f874] whitespace-nowrap"
                    >
                      Edit Workload Model ID
                    </button>
                  )
                )}
                <button
                  type="button"
                  onClick={() => onNavigate('Cost Simulator')}
                  className="inline-flex min-h-10 items-center justify-center rounded-lg border border-white/[0.12] bg-[#171b24] px-4 py-2 text-xs font-medium text-[#e5e7eb] transition-colors hover:text-white whitespace-nowrap"
                >
                  Open Simulator
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Bottom Comparison Table matching Reference 6 */}
      <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#12151c]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-5 py-4">
          <div>
            <h2 className="font-display text-sm font-semibold text-[#f3f5f8]">
              Model Cost &amp; Evidence Comparison
            </h2>
            <p className="mt-0.5 text-xs text-[#9ca3af]">
              {activeAssessment
                ? `Active catalog candidates for "${activeAssessment.workloadName}" (manual quality verification required)`
                : 'Select a resolved workload above to compare catalog alternatives'}
            </p>
          </div>
        </div>

        {comparisonRows.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-[#9ca3af]">
            Resolve this workload&apos;s model ID to a catalog entry (for example{' '}
            <code className="font-mono text-[#e5e7eb]">gpt-6.2-sol</code>,{' '}
            <code className="font-mono text-[#e5e7eb]">claude-sonnet-5-5</code>, or{' '}
            <code className="font-mono text-[#e5e7eb]">gemini-4-hydrogen</code>) to inspect
            deterministic alternative costs.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-white/[0.07] bg-[#0f1218] text-[11px] font-medium uppercase tracking-wider text-[#6b7280]">
                  <th scope="col" className="px-5 py-3">
                    Model
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Provider
                  </th>
                  <th scope="col" className="px-4 py-3 font-mono">
                    Input / 1M
                  </th>
                  <th scope="col" className="px-4 py-3 font-mono">
                    Output / 1M
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Benchmark Evidence
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Est. Monthly Cost
                  </th>
                  <th scope="col" className="px-5 py-3 text-right">
                    Cost Delta
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {comparisonRows.slice(0, 8).map((row) => (
                  <tr
                    key={row.catalogId}
                    className={`transition-colors hover:bg-white/[0.025] ${
                      row.isBaseline ? 'bg-white/[0.02]' : ''
                    }`}
                  >
                    <td className="px-5 py-3.5 font-medium text-[#f3f5f8]">
                      <button
                        type="button"
                        onClick={() => onInspectCatalogModel(row.catalogId)}
                        className="text-left hover:text-[#b7f357]"
                      >
                        {row.displayName}
                      </button>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#9ca3af]">
                      <span className="inline-flex items-center gap-2">
                        <ProviderBadge provider={row.providerId} size="sm" />
                        <span>{row.provider}</span>
                      </span>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-[#e5e7eb] tabular-nums">
                      {row.inputRate}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-[#e5e7eb] tabular-nums">
                      {row.outputRate}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#9ca3af]">{row.evidenceText}</td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs font-medium text-[#f3f5f8] tabular-nums">
                      {row.monthlyUsd} / mo
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums">
                      <span
                        className={
                          row.isBaseline
                            ? 'text-[#6b7280]'
                            : row.isPositiveDelta
                              ? 'font-semibold text-[#b7f357]'
                              : 'text-[#9ca3af]'
                        }
                      >
                        {row.deltaText}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <LeadCaptureCard />
    </div>
  )
}
