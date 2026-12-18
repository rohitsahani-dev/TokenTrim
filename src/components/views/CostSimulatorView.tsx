import { useMemo, useState } from 'react'
import { RotateCcw, SlidersHorizontal } from 'lucide-react'
import type {
  ExecutionPreference,
  PortfolioCostSummary,
} from '../../types/costEngine'
import type { Workload } from '../../types/workload'
import {
  formatEngineStatusLabel,
  formatUsd,
  numberFormatter,
  summarizePortfolioDisplay,
} from './sharedHelpers'
import { ToggleSwitch } from './sharedMetrics'
import type { GlobalSimulatorConfig } from './simulatorHelpers'

interface CostSimulatorViewProps {
  workloads: Workload[]
  portfolio: PortfolioCostSummary
  config: GlobalSimulatorConfig
  onChangeConfig: (next: GlobalSimulatorConfig) => void
  onResetConfig: () => void
}

export function CostSimulatorView({
  workloads,
  portfolio,
  config,
  onChangeConfig,
  onResetConfig,
}: CostSimulatorViewProps) {
  const [selectedWorkloadId, setSelectedWorkloadId] = useState<string>(
    workloads[0]?.id ?? '',
  )

  const summary = useMemo(() => summarizePortfolioDisplay(portfolio), [portfolio])

  const selectedAssessment = useMemo(
    () =>
      portfolio.workloadAssessments.find((a) => a.workloadId === selectedWorkloadId) ??
      portfolio.workloadAssessments[0],
    [portfolio.workloadAssessments, selectedWorkloadId],
  )

  return (
    <div className="space-y-6">
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#f3f5f8] text-balance sm:text-3xl">
            Cost Simulator
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-6 text-[#9ca3af]">
            Configure explicit caching, execution mode, DeepSeek UTC scheduling, and
            committed-capacity assumptions to run deterministic portfolio calculations.
          </p>
        </div>

        <button
          type="button"
          onClick={onResetConfig}
          className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/[0.1] bg-[#171b24] px-4 py-2 text-xs font-medium text-[#d1d5db] transition-colors hover:border-white/[0.2] hover:text-white whitespace-nowrap shrink-0"
        >
          <RotateCcw size={13} aria-hidden="true" />
          <span>Reset assumptions</span>
        </button>
      </section>

      <section className="grid gap-5 xl:grid-cols-[1fr_1.45fr]">
        {/* Left: Controls */}
        <div className="space-y-5 rounded-xl border border-white/[0.08] bg-[#12151c] p-5">
          <div className="flex items-center gap-2 border-b border-white/[0.07] pb-3">
            <SlidersHorizontal size={15} className="text-[#b7f357]" aria-hidden="true" />
            <h2 className="font-display text-sm font-semibold text-[#f3f5f8]">
              Deterministic Lever Assumptions
            </h2>
          </div>

          {/* Prefix Caching Toggle */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <label
                htmlFor="sim-toggle-cache"
                className="cursor-pointer text-xs font-medium text-[#f3f5f8]"
              >
                Apply prompt caching reuse assumption
              </label>
              <ToggleSwitch
                id="sim-toggle-cache"
                ariaLabel="Apply prompt caching reuse assumption"
                checked={config.enableCacheAssumptions}
                onChange={(checked) =>
                  onChangeConfig({ ...config, enableCacheAssumptions: checked })
                }
              />
            </div>

            {config.enableCacheAssumptions && (
              <div className="grid gap-3 rounded-lg border border-white/[0.07] bg-[#0b0d12] p-3.5 sm:grid-cols-2">
                <div>
                  <label htmlFor="sim-cache-hit" className="block text-[11px] text-[#9ca3af]">
                    Cache hit rate ({config.cacheHitRatePct}%)
                  </label>
                  <input
                    id="sim-cache-hit"
                    type="range"
                    min={0}
                    max={100}
                    value={config.cacheHitRatePct}
                    onChange={(e) =>
                      onChangeConfig({
                        ...config,
                        cacheHitRatePct: Number(e.target.value),
                      })
                    }
                    className="mt-2 w-full accent-[#b7f357]"
                  />
                </div>
                <div>
                  <label htmlFor="sim-ttl" className="block text-[11px] text-[#9ca3af]">
                    Cache write TTL tier
                  </label>
                  <select
                    id="sim-ttl"
                    value={config.ttlTier}
                    onChange={(e) =>
                      onChangeConfig({
                        ...config,
                        ttlTier: e.target.value as '5m' | '1h',
                      })
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-white/[0.08] bg-[#12151c] px-2.5 text-xs text-[#f3f5f8] outline-none focus-visible:border-[#b7f357]"
                  >
                    <option value="5m">5m (Standard TTL)</option>
                    <option value="1h">1h (Extended TTL)</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Execution Preference */}
          <div className="space-y-1.5">
            <label htmlFor="sim-exec-mode" className="block text-xs font-medium text-[#f3f5f8]">
              Execution preference
            </label>
            <select
              id="sim-exec-mode"
              value={config.executionPreference}
              onChange={(e) =>
                onChangeConfig({
                  ...config,
                  executionPreference: e.target.value as ExecutionPreference,
                })
              }
              className="h-10 w-full rounded-lg border border-white/[0.08] bg-[#0b0d12] px-3 text-xs text-[#f3f5f8] outline-none focus-visible:border-[#b7f357]"
            >
              <option value="standard">Standard Synchronous API</option>
              <option value="batch_api">Provider Batch API (on batch-eligible share)</option>
              <option value="fireworks_spot">Fireworks Spot (Preemptible)</option>
              <option value="fireworks_flex">Fireworks Flex (Queued)</option>
              <option value="background_2h">OpenAI Background (2h window)</option>
              <option value="background_8h">OpenAI Background (8h window)</option>
            </select>
          </div>

          {/* DeepSeek UTC distribution */}
          <div className="space-y-1.5">
            <label
              htmlFor="sim-deepseek-utc"
              className="block text-xs font-medium text-[#f3f5f8]"
            >
              DeepSeek Off-Peak UTC Share % (optional, 0–100)
            </label>
            <input
              id="sim-deepseek-utc"
              type="number"
              min={0}
              max={100}
              placeholder="Leave blank for conservative Peak-OffPeak range"
              value={config.offPeakUtcSharePct}
              onChange={(e) =>
                onChangeConfig({ ...config, offPeakUtcSharePct: e.target.value })
              }
              className="h-10 w-full rounded-lg border border-white/[0.08] bg-[#0b0d12] px-3 text-xs text-[#f3f5f8] outline-none placeholder:text-[#6b7280] focus-visible:border-[#b7f357]"
            />
          </div>

          {/* Hypothetical Committed Capacity */}
          <div className="space-y-3 border-t border-white/[0.07] pt-4">
            <div className="flex items-center justify-between gap-3">
              <label
                htmlFor="sim-toggle-committed"
                className="cursor-pointer text-xs font-medium text-[#f3f5f8]"
              >
                Hypothetical 20% committed capacity
              </label>
              <ToggleSwitch
                id="sim-toggle-committed"
                ariaLabel="Hypothetical 20% committed capacity"
                checked={config.committedEnabled}
                onChange={(checked) =>
                  onChangeConfig({ ...config, committedEnabled: checked })
                }
              />
            </div>

            {config.committedEnabled && (
              <div className="space-y-3 rounded-lg border border-white/[0.07] bg-[#0b0d12] p-3.5 text-xs">
                <div>
                  <label htmlFor="sim-commit-share" className="block text-[11px] text-[#9ca3af]">
                    Eligible spend share ({config.committedSharePct}%)
                  </label>
                  <input
                    id="sim-commit-share"
                    type="range"
                    min={0}
                    max={100}
                    value={config.committedSharePct}
                    onChange={(e) =>
                      onChangeConfig({
                        ...config,
                        committedSharePct: Number(e.target.value),
                      })
                    }
                    className="mt-2 w-full accent-[#b7f357]"
                  />
                </div>
                <label className="flex cursor-pointer items-start gap-2 text-[11px] text-[#9ca3af]">
                  <input
                    type="checkbox"
                    checked={config.committedAcknowledged}
                    onChange={(e) =>
                      onChangeConfig({
                        ...config,
                        committedAcknowledged: e.target.checked,
                      })
                    }
                    className="mt-0.5 h-3.5 w-3.5 accent-[#b7f357]"
                  />
                  <span>
                    I acknowledge this 20% discount is a hypothetical assumption only and does
                    not imply provider qualification.
                  </span>
                </label>
              </div>
            )}
          </div>
        </div>

        {/* Right: Deterministic Engine Output */}
        <div className="space-y-5">
          {/* Portfolio Summary Strip */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-white/[0.08] bg-[#12151c] p-4">
              <p className="text-[11px] text-[#9ca3af]">Assessed Baseline Spend</p>
              <p className="font-display mt-1.5 text-xl font-bold text-[#f3f5f8] tabular-nums">
                {formatUsd(summary.resolvedBaselineUsd, 2)}
              </p>
              <p className="mt-1 text-[11px] text-[#6b7280]">
                {summary.resolvedCount} resolved workload(s)
              </p>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-[#12151c] p-4">
              <p className="text-[11px] text-[#9ca3af]">Verified Optimized Total</p>
              <p className="font-display mt-1.5 text-xl font-bold text-[#b7f357] tabular-nums">
                {formatUsd(summary.verifiedOptimizedUsd, 2)}
              </p>
              <p className="mt-1 text-[11px] text-[#6b7280]">
                Excludes unresolved &amp; partial items
              </p>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-[#12151c] p-4">
              <p className="text-[11px] text-[#9ca3af]">Unresolved / Partial / Blocked</p>
              <p className="font-display mt-1.5 text-xl font-bold text-[#f3f5f8] tabular-nums">
                {portfolio.unresolvedModelWorkloads.workloadsCount +
                  portfolio.incompletePricingWorkloads.workloadsCount +
                  portfolio.missingAssumptionBlockedWorkloads.workloadsCount}
              </p>
              <p className="mt-1 text-[11px] text-[#6b7280]">
                Kept separate from verified totals
              </p>
            </div>
          </div>

          {/* Per-Workload Waterfall Inspector */}
          <div className="rounded-xl border border-white/[0.08] bg-[#12151c] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-4">
              <div>
                <h2 className="font-display text-sm font-semibold text-[#f3f5f8]">
                  Workload Lever Waterfall
                </h2>
                <p className="mt-0.5 text-xs text-[#9ca3af]">
                  Step-by-step deterministic calculation trace without double-counting
                </p>
              </div>
              {portfolio.workloadAssessments.length > 0 && (
                <select
                  aria-label="Select workload in simulator"
                  value={selectedAssessment?.workloadId ?? ''}
                  onChange={(e) => setSelectedWorkloadId(e.target.value)}
                  className="h-9 rounded-lg border border-white/[0.08] bg-[#0b0d12] px-3 text-xs text-[#f3f5f8] outline-none focus-visible:border-[#b7f357]"
                >
                  {portfolio.workloadAssessments.map((item) => (
                    <option key={item.workloadId} value={item.workloadId}>
                      {item.workloadName}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {!selectedAssessment ? (
              <p className="py-10 text-center text-xs text-[#9ca3af]">
                Add a workload to inspect its simulation waterfall.
              </p>
            ) : (
              <div className="mt-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[#9ca3af]">
                    Engine status:{' '}
                    <strong className="text-[#f3f5f8]">
                      {formatEngineStatusLabel(selectedAssessment.optimizedStatus)}
                    </strong>
                  </span>
                  <span className="font-mono text-[#e5e7eb] tabular-nums">
                    Baseline: {formatUsd(selectedAssessment.unoptimizedBaselineMonthlyUsd, 4)} / mo
                  </span>
                </div>

                {selectedAssessment.leverWaterfall.length > 0 ? (
                  <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.07] bg-[#0b0d12]">
                    {selectedAssessment.leverWaterfall.map((step) => (
                      <div
                        key={step.leverId}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                      >
                        <div>
                          <p className="font-medium text-[#f3f5f8]">{step.label}</p>
                          <p className="mt-0.5 text-[11px] text-[#6b7280]">
                            {step.status.replaceAll('_', ' ')} · {step.trafficShareAffectedPct}%
                            traffic share
                          </p>
                        </div>
                        <div className="text-right font-mono tabular-nums">
                          <div
                            className={
                              step.monthlySavingsUsd !== null && step.monthlySavingsUsd > 0
                                ? 'font-semibold text-[#b7f357]'
                                : 'text-[#9ca3af]'
                            }
                          >
                            {step.monthlySavingsUsd !== null
                              ? `-${formatUsd(step.monthlySavingsUsd, 4)}`
                              : 'Not applied'}
                          </div>
                          <div className="text-[11px] text-[#6b7280]">
                            After: {formatUsd(step.spendAfterUsd, 4)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}

                {selectedAssessment.separatedCacheBreakdown && (
                  <div className="rounded-lg border border-white/[0.07] bg-[#0b0d12] p-3.5 text-xs">
                    <p className="font-medium text-[#f3f5f8]">
                      Separated Cache Phase Breakdown (
                      {selectedAssessment.separatedCacheBreakdown.savingsCertainty.replaceAll(
                        '_',
                        ' ',
                      )}
                      )
                    </p>
                    <div className="mt-2 grid grid-cols-2 gap-2 font-mono text-[11px] text-[#9ca3af] tabular-nums sm:grid-cols-4">
                      <div>
                        Write:{' '}
                        {numberFormatter.format(
                          selectedAssessment.separatedCacheBreakdown.cacheWriteTokens,
                        )}{' '}
                        tok
                      </div>
                      <div>
                        Read:{' '}
                        {numberFormatter.format(
                          selectedAssessment.separatedCacheBreakdown.cacheReadTokens,
                        )}{' '}
                        tok
                      </div>
                      <div>
                        Uncached:{' '}
                        {numberFormatter.format(
                          selectedAssessment.separatedCacheBreakdown.uncachedTailTokens,
                        )}{' '}
                        tok
                      </div>
                      <div>
                        Storage:{' '}
                        {selectedAssessment.separatedCacheBreakdown.cacheStorageStatus.replaceAll(
                          '_',
                          ' ',
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <ul className="space-y-1 text-xs text-[#9ca3af]">
                  {selectedAssessment.explanationSummary.map((line, idx) => (
                    <li key={idx}>• {line}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
