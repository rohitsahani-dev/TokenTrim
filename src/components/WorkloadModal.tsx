import { useEffect, useId, useState, type FormEvent } from 'react'
import { X } from 'lucide-react'
import {
  PROVIDER_META,
  QUALITY_REQUIREMENTS,
  QUALITY_REQUIREMENT_LABELS,
  TASK_TYPES,
  TASK_TYPE_LABELS,
  WORKLOAD_PROVIDERS,
  type Workload,
  type WorkloadInput,
} from '../types/workload'
import {
  toWorkloadFormValues,
  validateWorkloadForm,
  type WorkloadFieldErrors,
  type WorkloadFieldName,
  type WorkloadFormValues,
} from '../lib/workloadValidation'

interface WorkloadModalProps {
  isOpen: boolean
  workloadToEdit?: Workload | null
  onClose: () => void
  onSubmit: (input: WorkloadInput, existingId?: string) => void
}

export function WorkloadModal({
  isOpen,
  workloadToEdit,
  onClose,
  onSubmit,
}: WorkloadModalProps) {
  const isEditing = Boolean(workloadToEdit)
  const titleId = useId()
  const [form, setForm] = useState<WorkloadFormValues>(() =>
    toWorkloadFormValues(workloadToEdit),
  )
  const [errors, setErrors] = useState<WorkloadFieldErrors>({})

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  if (!isOpen) {
    return null
  }

  const updateField = (field: WorkloadFieldName, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }))
    if (errors[field]) {
      setErrors((prev) => {
        const next = { ...prev }
        delete next[field]
        return next
      })
    }
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const result = validateWorkloadForm(form)
    if (!result.success) {
      setErrors(result.fieldErrors)
      return
    }
    onSubmit(result.data, workloadToEdit?.id)
  }

  const selectedProviderMeta =
    PROVIDER_META[form.provider as keyof typeof PROVIDER_META] ?? PROVIDER_META.openai

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div className="my-auto w-full max-w-2xl rounded-2xl border border-white/10 bg-[#14151f] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 id={titleId} className="text-lg font-semibold text-white">
              {isEditing ? 'Edit workload' : 'Add workload'}
            </h3>
            <p className="mt-1 text-sm text-gray-400">
              Configure workload parameters and usage profile for cost analysis.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close workload dialog"
            className="rounded-lg p-2 text-gray-400 transition hover:bg-white/5 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            {/* 1. Workload name */}
            <div className="sm:col-span-2">
              <label
                htmlFor="workload-name"
                className="mb-1.5 block text-xs font-medium text-gray-300"
              >
                Workload name <span className="text-rose-400">*</span>
              </label>
              <input
                id="workload-name"
                type="text"
                autoFocus
                value={form.name}
                onChange={(e) => updateField('name', e.target.value)}
                placeholder="e.g. Customer support chatbot"
                aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? 'workload-name-error' : undefined}
                className="w-full rounded-xl border border-white/10 bg-[#0b0c12] px-4 py-2.5 text-sm text-white outline-none placeholder:text-gray-600 focus:border-violet-500"
              />
              {errors.name && (
                <p id="workload-name-error" role="alert" className="mt-1.5 text-xs text-rose-400">
                  {errors.name}
                </p>
              )}
            </div>

            {/* 2. Provider */}
            <div>
              <label
                htmlFor="workload-provider"
                className="mb-1.5 block text-xs font-medium text-gray-300"
              >
                Provider <span className="text-rose-400">*</span>
              </label>
              <select
                id="workload-provider"
                value={form.provider}
                onChange={(e) => updateField('provider', e.target.value)}
                aria-invalid={Boolean(errors.provider)}
                aria-describedby={errors.provider ? 'workload-provider-error' : undefined}
                className="w-full rounded-xl border border-white/10 bg-[#0b0c12] px-4 py-2.5 text-sm text-white outline-none focus:border-violet-500"
              >
                {WORKLOAD_PROVIDERS.map((providerKey) => (
                  <option key={providerKey} value={providerKey}>
                    {PROVIDER_META[providerKey].label}
                  </option>
                ))}
              </select>
              {errors.provider && (
                <p id="workload-provider-error" role="alert" className="mt-1.5 text-xs text-rose-400">
                  {errors.provider}
                </p>
              )}
            </div>

            {/* 3. Current model */}
            <div>
              <label
                htmlFor="workload-model"
                className="mb-1.5 block text-xs font-medium text-gray-300"
              >
                Current model <span className="text-rose-400">*</span>
              </label>
              <input
                id="workload-model"
                type="text"
                value={form.currentModel}
                onChange={(e) => updateField('currentModel', e.target.value)}
                placeholder={`e.g. ${selectedProviderMeta.exampleModel}`}
                aria-invalid={Boolean(errors.currentModel)}
                aria-describedby={errors.currentModel ? 'workload-model-error' : undefined}
                className="w-full rounded-xl border border-white/10 bg-[#0b0c12] px-4 py-2.5 text-sm text-white outline-none placeholder:text-gray-600 focus:border-violet-500"
              />
              {errors.currentModel && (
                <p id="workload-model-error" role="alert" className="mt-1.5 text-xs text-rose-400">
                  {errors.currentModel}
                </p>
              )}
            </div>

            {/* 4-6. Volume & token footprint */}
            <div className="grid gap-4 sm:col-span-2 sm:grid-cols-3">
              {/* 4. Monthly requests */}
              <div>
                <label
                  htmlFor="workload-requests"
                  className="mb-1.5 block text-xs font-medium text-gray-300"
                >
                  Monthly requests <span className="text-rose-400">*</span>
                </label>
                <input
                  id="workload-requests"
                  type="number"
                  min={0}
                  step={1}
                  value={form.monthlyRequests}
                  onChange={(e) => updateField('monthlyRequests', e.target.value)}
                  placeholder="e.g. 120000"
                  aria-invalid={Boolean(errors.monthlyRequests)}
                  aria-describedby={errors.monthlyRequests ? 'workload-requests-error' : undefined}
                  className="w-full rounded-xl border border-white/10 bg-[#0b0c12] px-4 py-2.5 text-sm text-white outline-none placeholder:text-gray-600 focus:border-violet-500"
                />
                {errors.monthlyRequests && (
                  <p id="workload-requests-error" role="alert" className="mt-1.5 text-xs text-rose-400">
                    {errors.monthlyRequests}
                  </p>
                )}
              </div>

              {/* 5. Average input tokens */}
              <div>
                <label
                  htmlFor="workload-input-tokens"
                  className="mb-1.5 block text-xs font-medium text-gray-300"
                >
                  Avg input tokens / req <span className="text-rose-400">*</span>
                </label>
                <input
                  id="workload-input-tokens"
                  type="number"
                  min={0}
                  step={1}
                  value={form.avgInputTokens}
                  onChange={(e) => updateField('avgInputTokens', e.target.value)}
                  placeholder="e.g. 1200"
                  aria-invalid={Boolean(errors.avgInputTokens)}
                  aria-describedby={errors.avgInputTokens ? 'workload-input-tokens-error' : undefined}
                  className="w-full rounded-xl border border-white/10 bg-[#0b0c12] px-4 py-2.5 text-sm text-white outline-none placeholder:text-gray-600 focus:border-violet-500"
                />
                {errors.avgInputTokens && (
                  <p
                    id="workload-input-tokens-error"
                    role="alert"
                    className="mt-1.5 text-xs text-rose-400"
                  >
                    {errors.avgInputTokens}
                  </p>
                )}
              </div>

              {/* 6. Average output tokens */}
              <div>
                <label
                  htmlFor="workload-output-tokens"
                  className="mb-1.5 block text-xs font-medium text-gray-300"
                >
                  Avg output tokens / req <span className="text-rose-400">*</span>
                </label>
                <input
                  id="workload-output-tokens"
                  type="number"
                  min={0}
                  step={1}
                  value={form.avgOutputTokens}
                  onChange={(e) => updateField('avgOutputTokens', e.target.value)}
                  placeholder="e.g. 350"
                  aria-invalid={Boolean(errors.avgOutputTokens)}
                  aria-describedby={errors.avgOutputTokens ? 'workload-output-tokens-error' : undefined}
                  className="w-full rounded-xl border border-white/10 bg-[#0b0c12] px-4 py-2.5 text-sm text-white outline-none placeholder:text-gray-600 focus:border-violet-500"
                />
                {errors.avgOutputTokens && (
                  <p
                    id="workload-output-tokens-error"
                    role="alert"
                    className="mt-1.5 text-xs text-rose-400"
                  >
                    {errors.avgOutputTokens}
                  </p>
                )}
              </div>
            </div>

            {/* 7. Task type */}
            <div>
              <label
                htmlFor="workload-task-type"
                className="mb-1.5 block text-xs font-medium text-gray-300"
              >
                Task type <span className="text-rose-400">*</span>
              </label>
              <select
                id="workload-task-type"
                value={form.taskType}
                onChange={(e) => updateField('taskType', e.target.value)}
                aria-invalid={Boolean(errors.taskType)}
                aria-describedby={errors.taskType ? 'workload-task-type-error' : undefined}
                className="w-full rounded-xl border border-white/10 bg-[#0b0c12] px-4 py-2.5 text-sm text-white outline-none focus:border-violet-500"
              >
                {TASK_TYPES.map((taskKey) => (
                  <option key={taskKey} value={taskKey}>
                    {TASK_TYPE_LABELS[taskKey]}
                  </option>
                ))}
              </select>
              {errors.taskType && (
                <p id="workload-task-type-error" role="alert" className="mt-1.5 text-xs text-rose-400">
                  {errors.taskType}
                </p>
              )}
            </div>

            {/* 8. Quality requirement */}
            <div>
              <label
                htmlFor="workload-quality"
                className="mb-1.5 block text-xs font-medium text-gray-300"
              >
                Quality requirement <span className="text-rose-400">*</span>
              </label>
              <select
                id="workload-quality"
                value={form.qualityRequirement}
                onChange={(e) => updateField('qualityRequirement', e.target.value)}
                aria-invalid={Boolean(errors.qualityRequirement)}
                aria-describedby={errors.qualityRequirement ? 'workload-quality-error' : undefined}
                className="w-full rounded-xl border border-white/10 bg-[#0b0c12] px-4 py-2.5 text-sm text-white outline-none focus:border-violet-500"
              >
                {QUALITY_REQUIREMENTS.map((tier) => (
                  <option key={tier} value={tier}>
                    {QUALITY_REQUIREMENT_LABELS[tier]}
                  </option>
                ))}
              </select>
              {errors.qualityRequirement && (
                <p id="workload-quality-error" role="alert" className="mt-1.5 text-xs text-rose-400">
                  {errors.qualityRequirement}
                </p>
              )}
            </div>

            {/* 9. Cacheable prefix share */}
            <div>
              <label
                htmlFor="workload-cache-share"
                className="mb-1.5 block text-xs font-medium text-gray-300"
              >
                Cacheable prefix share (%) <span className="text-rose-400">*</span>
              </label>
              <input
                id="workload-cache-share"
                type="number"
                min={0}
                max={100}
                step="any"
                value={form.cacheablePrefixShare}
                onChange={(e) => updateField('cacheablePrefixShare', e.target.value)}
                placeholder="0 to 100"
                aria-invalid={Boolean(errors.cacheablePrefixShare)}
                aria-describedby={
                  errors.cacheablePrefixShare ? 'workload-cache-share-error' : undefined
                }
                className="w-full rounded-xl border border-white/10 bg-[#0b0c12] px-4 py-2.5 text-sm text-white outline-none placeholder:text-gray-600 focus:border-violet-500"
              />
              {errors.cacheablePrefixShare && (
                <p
                  id="workload-cache-share-error"
                  role="alert"
                  className="mt-1.5 text-xs text-rose-400"
                >
                  {errors.cacheablePrefixShare}
                </p>
              )}
            </div>

            {/* 10. Batch-eligible share */}
            <div>
              <label
                htmlFor="workload-batch-share"
                className="mb-1.5 block text-xs font-medium text-gray-300"
              >
                Batch-eligible share (%) <span className="text-rose-400">*</span>
              </label>
              <input
                id="workload-batch-share"
                type="number"
                min={0}
                max={100}
                step="any"
                value={form.batchEligibleShare}
                onChange={(e) => updateField('batchEligibleShare', e.target.value)}
                placeholder="0 to 100"
                aria-invalid={Boolean(errors.batchEligibleShare)}
                aria-describedby={
                  errors.batchEligibleShare ? 'workload-batch-share-error' : undefined
                }
                className="w-full rounded-xl border border-white/10 bg-[#0b0c12] px-4 py-2.5 text-sm text-white outline-none placeholder:text-gray-600 focus:border-violet-500"
              />
              {errors.batchEligibleShare && (
                <p
                  id="workload-batch-share-error"
                  role="alert"
                  className="mt-1.5 text-xs text-rose-400"
                >
                  {errors.batchEligibleShare}
                </p>
              )}
            </div>
          </div>

          <div className="flex justify-end gap-3 border-t border-white/[0.07] pt-5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-white/10 px-4 py-2.5 text-sm text-gray-400 transition hover:bg-white/5 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-violet-500 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-400"
            >
              {isEditing ? 'Save changes' : 'Add workload'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
