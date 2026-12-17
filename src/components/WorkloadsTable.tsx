import { useEffect, useId, useState } from 'react'
import { Cpu, Pencil, Plus, Trash2 } from 'lucide-react'
import {
  PROVIDER_META,
  QUALITY_REQUIREMENT_LABELS,
  TASK_TYPE_LABELS,
  type Workload,
} from '../types/workload'

interface WorkloadsTableProps {
  workloads: Workload[]
  onAddClick: () => void
  onEditClick: (workload: Workload) => void
  onDeleteConfirm: (id: string) => void
  title?: string
  subtitle?: string
}

const numberFormatter = new Intl.NumberFormat('en-US')

export function WorkloadsTable({
  workloads,
  onAddClick,
  onEditClick,
  onDeleteConfirm,
  title = 'Your workloads',
  subtitle = 'AI applications and their current model configuration',
}: WorkloadsTableProps) {
  const [pendingDelete, setPendingDelete] = useState<Workload | null>(null)
  const deleteDialogTitleId = useId()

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
      <section className="overflow-hidden rounded-2xl border border-white/[0.07] bg-[#101119]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] px-5 py-5 sm:px-6">
          <div>
            <h3 className="font-semibold text-white">{title}</h3>
            <p className="mt-1 text-xs text-gray-500">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onAddClick}
            className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs text-gray-300 transition hover:bg-white/[0.05] hover:text-white"
          >
            <Plus size={14} />
            Add new
          </button>
        </div>

        {workloads.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-500/10 text-violet-300">
              <Cpu size={22} />
            </div>
            <h4 className="text-sm font-semibold text-white">No workloads configured yet</h4>
            <p className="mt-2 max-w-sm text-xs leading-5 text-gray-500">
              Add your first AI workload with provider, model, token volume, and quality
              requirements to start tracking your AI footprint.
            </p>
            <button
              type="button"
              onClick={onAddClick}
              className="mt-5 flex items-center gap-2 rounded-xl bg-violet-500 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-violet-400"
            >
              <Plus size={14} />
              Add your first workload
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead>
                <tr className="border-b border-white/[0.06] text-[10px] uppercase tracking-wider text-gray-600">
                  <th className="px-6 py-4 font-medium">Workload</th>
                  <th className="px-4 py-4 font-medium">Provider &amp; Model</th>
                  <th className="px-4 py-4 font-medium">Monthly volume</th>
                  <th className="px-4 py-4 font-medium">Optimization profile</th>
                  <th className="px-4 py-4 font-medium">Monthly cost</th>
                  <th className="px-6 py-4 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {workloads.map((workload) => (
                  <tr
                    key={workload.id}
                    className="border-b border-white/[0.04] last:border-0 hover:bg-white/[0.02]"
                  >
                    <td className="px-6 py-5 align-top">
                      <div className="flex items-start gap-3">
                        <span
                          className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: workload.color }}
                        />
                        <div>
                          <div className="font-medium text-gray-200">{workload.name}</div>
                          <div className="mt-1 text-xs text-gray-500">
                            {TASK_TYPE_LABELS[workload.taskType]} ·{' '}
                            {QUALITY_REQUIREMENT_LABELS[workload.qualityRequirement]}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-5 align-top">
                      <div className="text-gray-200">
                        {PROVIDER_META[workload.provider]?.label ?? workload.provider}
                      </div>
                      <div className="mt-1 text-xs text-gray-500">{workload.currentModel}</div>
                    </td>
                    <td className="px-4 py-5 align-top">
                      <div className="text-gray-200">
                        {numberFormatter.format(workload.monthlyRequests)} req/mo
                      </div>
                      <div className="mt-1 whitespace-nowrap text-xs text-gray-500">
                        {numberFormatter.format(workload.avgInputTokens)} in /{' '}
                        {numberFormatter.format(workload.avgOutputTokens)} out tok
                      </div>
                    </td>
                    <td className="px-4 py-5 align-top text-xs text-gray-400">
                      <div>Cacheable: {workload.cacheablePrefixShare}%</div>
                      <div className="mt-1">Batchable: {workload.batchEligibleShare}%</div>
                    </td>
                    <td className="px-4 py-5 align-top text-xs text-gray-500">
                      — <span className="block text-[10px] text-gray-600">Pending engine</span>
                    </td>
                    <td className="px-6 py-5 align-top text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => onEditClick(workload)}
                          aria-label={`Edit ${workload.name}`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-gray-300 transition hover:bg-white/[0.06] hover:text-white"
                        >
                          <Pencil size={13} />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDelete(workload)}
                          aria-label={`Delete ${workload.name}`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/20 bg-rose-500/[0.06] px-2.5 py-1.5 text-xs text-rose-300 transition hover:bg-rose-500/15 hover:text-rose-200"
                        >
                          <Trash2 size={13} />
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="border-t border-white/[0.06] px-6 py-4 text-[11px] text-gray-600">
          {workloads.length} {workloads.length === 1 ? 'workload entry' : 'workload entries'} · Saved
          locally in your browser
        </div>
      </section>

      {pendingDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby={deleteDialogTitleId}
        >
          <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#14151f] p-6 shadow-2xl">
            <h3 id={deleteDialogTitleId} className="text-base font-semibold text-white">
              Delete workload?
            </h3>
            <p className="mt-2 text-sm leading-6 text-gray-400">
              Are you sure you want to remove{' '}
              <span className="font-medium text-white">{pendingDelete.name}</span>? This action
              cannot be undone.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setPendingDelete(null)}
                className="rounded-xl border border-white/10 px-4 py-2 text-sm text-gray-300 transition hover:bg-white/5 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="rounded-xl bg-rose-500 px-4 py-2 text-sm font-semibold text-white transition hover:bg-rose-400"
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
