import { useEffect, useId, useState } from 'react'
import { Cpu, Pencil, Plus, RotateCcw, SearchX, Trash2 } from 'lucide-react'
import type { WorkloadCostAssessment } from '../types/costEngine'
import {
  PROVIDER_META,
  QUALITY_REQUIREMENT_LABELS,
  TASK_TYPE_LABELS,
  type Workload,
} from '../types/workload'
import {
  formatEngineStatusLabel,
  formatUsd,
  numberFormatter,
} from './views/sharedHelpers'
import { ProviderBadge } from './views/sharedMetrics'

interface WorkloadsTableProps {
  workloads: Workload[]
  assessmentsByWorkloadId?: Record<string, WorkloadCostAssessment>
  density?: 'high' | 'comfortable'
  onAddClick: () => void
  onEditClick: (workload: Workload) => void
  onDeleteConfirm: (id: string) => void
  title?: string
  subtitle?: string
  isLoading?: boolean
  hasActiveFilters?: boolean
  onResetFilters?: () => void
}

export function WorkloadsTable({
  workloads,
  assessmentsByWorkloadId = {},
  density = 'high',
  onAddClick,
  onEditClick,
  onDeleteConfirm,
  title = 'Your workloads',
  subtitle = 'AI applications and their current model configuration',
  isLoading = false,
  hasActiveFilters = false,
  onResetFilters,
}: WorkloadsTableProps) {
  const [pendingDelete, setPendingDelete] = useState<Workload | null>(null)
  const deleteDialogTitleId = useId()
  const cellPadY = density === 'comfortable' ? 'xl:py-5' : 'xl:py-3.5'

  useEffect(() => {
    if (!pendingDelete) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPendingDelete(null)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [pendingDelete])

  const handleConfirmDelete = () => {
    if (!pendingDelete) return
    onDeleteConfirm(pendingDelete.id)
    setPendingDelete(null)
  }

  return (
    <>
      <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#12151c]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] px-5 py-4 sm:px-6">
          <div>
            <h3 className="font-display text-base font-semibold tracking-tight text-[#f3f5f8]">
              {title}
            </h3>
            <p className="mt-0.5 text-xs text-[#9ca3af]">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onAddClick}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#171b24] px-3.5 py-2 text-xs font-medium text-[#e5e7eb] transition-colors hover:border-[#b7f357]/40 hover:text-[#b7f357] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f357] whitespace-nowrap shrink-0"
          >
            <Plus size={14} aria-hidden="true" />
            Add new
          </button>
        </div>

        {isLoading ? (
          <div
            className="divide-y divide-white/[0.05] px-6 py-3"
            aria-busy="true"
            aria-label="Loading workloads"
          >
            {[0, 1, 2].map((rowIndex) => (
              <div key={rowIndex} className="flex items-center justify-between gap-4 py-4">
                <div className="h-4 w-44 animate-pulse rounded bg-white/[0.06]" />
                <div className="h-4 w-28 animate-pulse rounded bg-white/[0.06]" />
                <div className="h-4 w-32 animate-pulse rounded bg-white/[0.06]" />
                <div className="h-4 w-24 animate-pulse rounded bg-white/[0.06]" />
              </div>
            ))}
          </div>
        ) : workloads.length === 0 ? (
          hasActiveFilters && onResetFilters ? (
            <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-white/[0.08] bg-[#171b24] text-[#9ca3af]">
                <SearchX size={20} aria-hidden="true" />
              </div>
              <h4 className="font-display text-sm font-semibold text-[#f3f5f8]">
                No workloads match your filters
              </h4>
              <p className="mt-1.5 max-w-sm text-xs leading-5 text-[#9ca3af]">
                Try adjusting your search query, provider, or task type selection.
              </p>
              <button
                type="button"
                onClick={onResetFilters}
                className="mt-5 inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/[0.12] bg-[#171b24] px-4 py-2 text-xs font-medium text-[#f3f5f8] transition-colors hover:border-white/[0.22] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f357] whitespace-nowrap shrink-0"
              >
                <RotateCcw size={14} aria-hidden="true" />
                Reset filters
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-[#b7f357]/20 bg-[#b7f357]/10 text-[#b7f357]">
                <Cpu size={22} aria-hidden="true" />
              </div>
              <h4 className="font-display text-sm font-semibold text-[#f3f5f8]">
                No workloads configured yet
              </h4>
              <p className="mt-2 max-w-sm text-xs leading-5 text-[#9ca3af]">
                Add your first AI workload with provider, model, token volume, and quality
                requirements to calculate baseline costs and optimization opportunities.
              </p>
              <button
                type="button"
                onClick={onAddClick}
                className="mt-5 inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#b7f357] px-4 py-2.5 text-xs font-semibold text-[#0b0e11] transition-colors hover:bg-[#c6f874] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f357] whitespace-nowrap shrink-0"
              >
                <Plus size={14} aria-hidden="true" />
                Add your first workload
              </button>
            </div>
          )
        ) : (
          <div className="overflow-x-auto">
            <table className="block w-full border-collapse text-left text-sm xl:table">
              <thead className="hidden xl:table-header-group">
                <tr className="border-b border-white/[0.07] bg-[#0f1218] text-[11px] font-medium uppercase tracking-wider text-[#6b7280]">
                  <th scope="col" className="px-6 py-3.5">
                    Workload
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Provider
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Current model
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Monthly volume
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Optimization profile
                  </th>
                  <th scope="col" className="px-4 py-3.5 text-right">
                    Monthly cost
                  </th>
                  <th scope="col" className="px-6 py-3.5 text-right">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="block divide-y divide-white/[0.06] xl:table-row-group xl:divide-white/[0.05]">
                {workloads.map((workload) => {
                  const assessment = assessmentsByWorkloadId[workload.id]
                  const hasBaselineCost =
                    assessment !== undefined &&
                    assessment.unoptimizedBaselineMonthlyUsd !== null
                  const isUnresolved = assessment?.resolutionStatus === 'unresolvable_model'
                  const isLimitError =
                    assessment?.optimizedStatus === 'invalid_workload_context_limit'

                  return (
                    <tr
                      key={workload.id}
                      className="block p-4 transition-colors hover:bg-white/[0.025] sm:p-5 xl:table-row xl:p-0"
                    >
                      <td className={`block pb-2.5 align-middle xl:table-cell xl:px-6 ${cellPadY}`}>
                        <div className="font-medium text-[#f3f5f8]">{workload.name}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#9ca3af]">
                          <span>
                            {TASK_TYPE_LABELS[workload.taskType]} ·{' '}
                            {QUALITY_REQUIREMENT_LABELS[workload.qualityRequirement]}
                          </span>
                          {assessment && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  isLimitError
                                    ? 'text-rose-300'
                                    : isUnresolved
                                      ? 'text-amber-300'
                                      : 'text-[#b7f357]'
                                }
                              >
                                {formatEngineStatusLabel(assessment.optimizedStatus)}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="text-[#6b7280]">
                            {workload.source === 'ai_extracted_workload'
                              ? 'AI intake'
                              : workload.source === 'provider_linked'
                                ? 'Provider API'
                                : 'Manual'}
                            {workload.reconciliationMode === 'shadow_linked'
                              ? ' (shadow)'
                              : ''}
                          </span>
                        </div>
                      </td>

                      <td
                        className={`flex items-center justify-between py-1 align-middle text-xs text-[#e5e7eb] xl:table-cell xl:px-4 ${cellPadY} xl:text-sm xl:whitespace-nowrap`}
                      >
                        <span className="text-[11px] uppercase tracking-wider text-[#6b7280] xl:hidden">
                          Provider
                        </span>
                        <span className="inline-flex items-center gap-2.5">
                          <ProviderBadge provider={workload.provider} size="sm" />
                          <span>
                            {PROVIDER_META[workload.provider]?.label ?? workload.provider}
                          </span>
                        </span>
                      </td>

                      <td className={`flex items-center justify-between py-1 align-middle xl:table-cell xl:px-4 ${cellPadY}`}>
                        <span className="text-[11px] uppercase tracking-wider text-[#6b7280] xl:hidden">
                          Current model
                        </span>
                        <span className="inline-block rounded-md border border-white/[0.1] bg-[#171b24] px-2.5 py-1 font-mono text-xs text-[#e5e7eb] whitespace-nowrap">
                          {workload.currentModel}
                        </span>
                      </td>

                      <td className={`flex items-start justify-between py-1 align-middle xl:table-cell xl:px-4 ${cellPadY}`}>
                        <span className="text-[11px] uppercase tracking-wider text-[#6b7280] xl:hidden">
                          Monthly volume
                        </span>
                        <div className="text-right xl:text-left">
                          <div className="font-mono text-xs font-medium text-[#f3f5f8] tabular-nums whitespace-nowrap">
                            {numberFormatter.format(workload.monthlyRequests)} req/mo
                          </div>
                          <div className="mt-0.5 font-mono text-xs text-[#9ca3af] tabular-nums whitespace-nowrap">
                            {numberFormatter.format(workload.avgInputTokens)} in /{' '}
                            {numberFormatter.format(workload.avgOutputTokens)} out tok
                          </div>
                        </div>
                      </td>

                      <td
                        className={`flex items-start justify-between py-1 align-middle font-mono text-xs text-[#9ca3af] tabular-nums xl:table-cell xl:px-4 ${cellPadY}`}
                      >
                        <span className="font-sans text-[11px] uppercase tracking-wider text-[#6b7280] xl:hidden">
                          Optimization
                        </span>
                        <div className="text-right xl:text-left">
                          <div>Cacheable: {workload.cacheablePrefixShare}%</div>
                          <div className="mt-0.5">Batchable: {workload.batchEligibleShare}%</div>
                        </div>
                      </td>

                      <td
                        className={`flex items-center justify-between py-1 align-middle font-mono tabular-nums xl:table-cell xl:px-4 ${cellPadY} xl:text-right`}
                      >
                        <span className="font-sans text-[11px] uppercase tracking-wider text-[#6b7280] xl:hidden">
                          Monthly cost
                        </span>
                        <div className="text-right">
                          <span className="text-sm font-semibold text-[#f3f5f8]">
                            {hasBaselineCost
                              ? formatUsd(assessment.unoptimizedBaselineMonthlyUsd, 2)
                              : '—'}
                          </span>
                          <span
                            className={`ml-1.5 whitespace-nowrap font-sans text-[11px] xl:ml-0 xl:mt-0.5 xl:block ${
                              isUnresolved ? 'text-amber-300' : 'text-[#6b7280]'
                            }`}
                          >
                            {hasBaselineCost
                              ? assessment.optimizedCompleteMonthlyUsd !== null &&
                                assessment.verifiedCompleteMonthlySavingsUsd !== null &&
                                assessment.verifiedCompleteMonthlySavingsUsd > 0
                                ? `Opt: ${formatUsd(assessment.optimizedCompleteMonthlyUsd, 2)}`
                                : 'Baseline / mo'
                              : isUnresolved
                                ? 'Needs catalog ID'
                                : 'Not computed'}
                          </span>
                        </div>
                      </td>

                      <td className={`block pt-3 align-middle xl:table-cell xl:px-6 ${cellPadY} xl:text-right`}>
                        <div className="flex items-center justify-end gap-2 xl:inline-flex">
                          <button
                            type="button"
                            onClick={() => onEditClick(workload)}
                            aria-label={`Edit ${workload.name}`}
                            className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#171b24] px-3 py-1.5 text-xs font-medium text-[#d1d5db] transition-colors hover:border-white/[0.22] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f357] whitespace-nowrap shrink-0 sm:flex-initial"
                          >
                            <Pencil size={13} aria-hidden="true" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDelete(workload)}
                            aria-label={`Delete ${workload.name}`}
                            className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border border-rose-500/20 bg-rose-500/[0.08] px-3 py-1.5 text-xs font-medium text-rose-300 transition-colors hover:border-rose-500/35 hover:bg-rose-500/15 hover:text-rose-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-400 whitespace-nowrap shrink-0 sm:flex-initial"
                          >
                            <Trash2 size={13} aria-hidden="true" />
                            <span>Delete</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] bg-[#0f1218] px-6 py-3.5 text-xs text-[#6b7280]">
          <span className="tabular-nums">
            {workloads.length} {workloads.length === 1 ? 'workload entry' : 'workload entries'}
          </span>
          <span>Persisted locally in browser storage</span>
        </div>
      </section>

      {pendingDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#06080c]/80 p-4 backdrop-blur-sm"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby={deleteDialogTitleId}
        >
          <div className="w-full max-w-md rounded-xl border border-white/[0.1] bg-[#12151c] p-6 shadow-[0_24px_64px_rgba(0,0,0,0.65)]">
            <h3
              id={deleteDialogTitleId}
              className="font-display text-base font-semibold text-[#f3f5f8]"
            >
              Delete workload?
            </h3>
            <p className="mt-2 text-sm leading-6 text-[#9ca3af]">
              Are you sure you want to remove{' '}
              <span className="font-medium text-[#f3f5f8]">{pendingDelete.name}</span>? This action
              cannot be undone.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setPendingDelete(null)}
                className="min-h-10 rounded-lg border border-white/[0.1] bg-[#171b24] px-4 py-2 text-sm font-medium text-[#d1d5db] transition-colors hover:border-white/[0.2] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f357]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="min-h-10 rounded-lg bg-rose-500 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-rose-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-400"
              >
                Delete workload
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
