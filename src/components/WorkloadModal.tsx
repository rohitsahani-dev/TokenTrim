import { useEffect, useId, useMemo, useState, type FormEvent } from 'react'
import { AlertCircle, X } from 'lucide-react'
import { MODEL_CATALOG } from '../data/modelCatalog'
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

const inputBaseClass =
  'w-full rounded-lg border bg-[#0b0d12] px-3.5 py-2.5 text-sm text-[#f3f5f8] outline-none transition-colors placeholder:text-[#4b5563] focus-visible:border-[#b7f357] focus-visible:ring-1 focus-visible:ring-[#b7f357]/40'

export function WorkloadModal({
  isOpen,
  workloadToEdit,
  onClose,
  onSubmit,
}: WorkloadModalProps) {
  const isEditing = Boolean(workloadToEdit)
  const titleId = useId()
  const datalistId = useId()
  const [form, setForm] = useState<WorkloadFormValues>(() =>
    toWorkloadFormValues(workloadToEdit),
  )
  const [errors, setErrors] = useState<WorkloadFieldErrors>({})

  const providerCatalogSuggestions = useMemo(() => {
    const matches = MODEL_CATALOG.filter(
      (entry) =>
        entry.provider === form.provider &&
        entry.lifecycleStatus === 'active',
    )
    return matches.length > 0
      ? matches
      : MODEL_CATALOG.filter((entry) => entry.provider === form.provider)
  }, [form.provider])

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

  const getFieldBorder = (field: WorkloadFieldName) =>
    errors[field]
      ? 'border-rose-500/70 focus-visible:border-rose-400 focus-visible:ring-rose-400/30'
      : 'border-white/[0.1] hover:border-white/[0.18]'

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#06080c]/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div className="my-auto w-full max-w-2xl rounded-xl border border-white/[0.1] bg-[#12151c] shadow-[0_24px_64px_rgba(0,0,0,0.65)]">
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.07] px-6 py-5">
          <div>
            <h3
              id={titleId}
              className="font-display text-lg font-semibold tracking-tight text-[#f3f5f8]"
            >
              {isEditing ? 'Edit workload' : 'Add workload'}
            </h3>
            <p className="mt-1 text-sm text-[#9ca3af]">
              Configure workload parameters and token footprint for deterministic cost analysis.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close workload dialog"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-[#171b24] text-[#9ca3af] transition-colors hover:border-white/[0.18] hover:text-[#f3f5f8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f357]"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="divide-y divide-white/[0.06] px-6">
          {/* Section 1: Workload identity & model */}
          <div className="py-5">
            <p className="mb-3 text-xs font-semibold text-[#9ca3af]">
              01. Model Identity
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label
                  htmlFor="workload-name"
                  className="mb-1.5 block text-xs font-medium text-[#d1d5db]"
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
                  className={`${inputBaseClass} ${getFieldBorder('name')}`}
                />
                {errors.name && (
                  <FieldError id="workload-name-error" message={errors.name} />
                )}
              </div>

              <div>
                <label
                  htmlFor="workload-provider"
                  className="mb-1.5 block text-xs font-medium text-[#d1d5db]"
                >
                  Provider <span className="text-rose-400">*</span>
                </label>
                <select
                  id="workload-provider"
                  value={form.provider}
                  onChange={(e) => updateField('provider', e.target.value)}
                  aria-invalid={Boolean(errors.provider)}
                  aria-describedby={errors.provider ? 'workload-provider-error' : undefined}
                  className={`${inputBaseClass} ${getFieldBorder('provider')}`}
                >
                  {WORKLOAD_PROVIDERS.map((providerKey) => (
                    <option key={providerKey} value={providerKey}>
                      {PROVIDER_META[providerKey].label}
                    </option>
                  ))}
                </select>
                {errors.provider && (
                  <FieldError id="workload-provider-error" message={errors.provider} />
                )}
              </div>

              <div>
                <label
                  htmlFor="workload-model"
                  className="mb-1.5 block text-xs font-medium text-[#d1d5db]"
                >
                  Current model <span className="text-rose-400">*</span>
                </label>
                <input
                  id="workload-model"
                  type="text"
                  list={datalistId}
                  value={form.currentModel}
                  onChange={(e) => updateField('currentModel', e.target.value)}
                  placeholder={`e.g. ${selectedProviderMeta.exampleModel}`}
                  aria-invalid={Boolean(errors.currentModel)}
                  aria-describedby={errors.currentModel ? 'workload-model-error' : undefined}
                  className={`${inputBaseClass} font-mono text-[13px] ${getFieldBorder('currentModel')}`}
                />
                <datalist id={datalistId}>
                  {providerCatalogSuggestions.map((entry) => (
                    <option key={entry.catalogId} value={entry.apiModelId}>
                      {entry.displayName}
                    </option>
                  ))}
                </datalist>
                {errors.currentModel && (
                  <FieldError id="workload-model-error" message={errors.currentModel} />
                )}
              </div>
            </div>
          </div>

          {/* Section 2: Volume & token footprint */}
          <div className="py-5">
            <p className="mb-3 text-xs font-semibold text-[#9ca3af]">
              02. Monthly Volume &amp; Token Footprint
            </p>
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="workload-requests"
                  className="mb-1.5 block text-xs font-medium text-[#d1d5db]"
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
                  className={`${inputBaseClass} font-mono tabular-nums ${getFieldBorder('monthlyRequests')}`}
                />
                {errors.monthlyRequests && (
                  <FieldError id="workload-requests-error" message={errors.monthlyRequests} />
                )}
              </div>

              <div>
                <label
                  htmlFor="workload-input-tokens"
                  className="mb-1.5 block text-xs font-medium text-[#d1d5db]"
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
                  aria-describedby={
                    errors.avgInputTokens ? 'workload-input-tokens-error' : undefined
                  }
                  className={`${inputBaseClass} font-mono tabular-nums ${getFieldBorder('avgInputTokens')}`}
                />
                {errors.avgInputTokens && (
                  <FieldError id="workload-input-tokens-error" message={errors.avgInputTokens} />
                )}
              </div>

              <div>
                <label
                  htmlFor="workload-output-tokens"
                  className="mb-1.5 block text-xs font-medium text-[#d1d5db]"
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
                  aria-describedby={
                    errors.avgOutputTokens ? 'workload-output-tokens-error' : undefined
                  }
                  className={`${inputBaseClass} font-mono tabular-nums ${getFieldBorder('avgOutputTokens')}`}
                />
                {errors.avgOutputTokens && (
                  <FieldError id="workload-output-tokens-error" message={errors.avgOutputTokens} />
                )}
              </div>
            </div>
          </div>

          {/* Section 3: Task classification & optimization eligibility */}
          <div className="py-5">
            <p className="mb-3 text-xs font-semibold text-[#9ca3af]">
              03. Task &amp; Optimization Profile
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="workload-task-type"
                  className="mb-1.5 block text-xs font-medium text-[#d1d5db]"
                >
                  Task type <span className="text-rose-400">*</span>
                </label>
                <select
                  id="workload-task-type"
                  value={form.taskType}
                  onChange={(e) => updateField('taskType', e.target.value)}
                  aria-invalid={Boolean(errors.taskType)}
                  aria-describedby={errors.taskType ? 'workload-task-type-error' : undefined}
                  className={`${inputBaseClass} ${getFieldBorder('taskType')}`}
                >
                  {TASK_TYPES.map((taskKey) => (
                    <option key={taskKey} value={taskKey}>
                      {TASK_TYPE_LABELS[taskKey]}
                    </option>
                  ))}
                </select>
                {errors.taskType && (
                  <FieldError id="workload-task-type-error" message={errors.taskType} />
                )}
              </div>

              <div>
                <label
                  htmlFor="workload-quality"
                  className="mb-1.5 block text-xs font-medium text-[#d1d5db]"
                >
                  Quality requirement <span className="text-rose-400">*</span>
                </label>
                <select
                  id="workload-quality"
                  value={form.qualityRequirement}
                  onChange={(e) => updateField('qualityRequirement', e.target.value)}
                  aria-invalid={Boolean(errors.qualityRequirement)}
                  aria-describedby={errors.qualityRequirement ? 'workload-quality-error' : undefined}
                  className={`${inputBaseClass} ${getFieldBorder('qualityRequirement')}`}
                >
                  {QUALITY_REQUIREMENTS.map((tier) => (
                    <option key={tier} value={tier}>
                      {QUALITY_REQUIREMENT_LABELS[tier]}
                    </option>
                  ))}
                </select>
                {errors.qualityRequirement && (
                  <FieldError id="workload-quality-error" message={errors.qualityRequirement} />
                )}
              </div>

              <div>
                <label
                  htmlFor="workload-cache-share"
                  className="mb-1.5 block text-xs font-medium text-[#d1d5db]"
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
                  className={`${inputBaseClass} font-mono tabular-nums ${getFieldBorder('cacheablePrefixShare')}`}
                />
                {errors.cacheablePrefixShare && (
                  <FieldError id="workload-cache-share-error" message={errors.cacheablePrefixShare} />
                )}
              </div>

              <div>
                <label
                  htmlFor="workload-batch-share"
                  className="mb-1.5 block text-xs font-medium text-[#d1d5db]"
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
                  className={`${inputBaseClass} font-mono tabular-nums ${getFieldBorder('batchEligibleShare')}`}
                />
                {errors.batchEligibleShare && (
                  <FieldError id="workload-batch-share-error" message={errors.batchEligibleShare} />
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 py-5">
            <p className="text-xs text-[#6b7280]">
              Saved locally in browser storage with automatic Zod validation.
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onClose}
                className="min-h-10 rounded-lg border border-white/[0.1] bg-[#171b24] px-4 py-2 text-sm font-medium text-[#d1d5db] transition-colors hover:border-white/[0.2] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f357] whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-10 rounded-lg bg-[#b7f357] px-5 py-2 text-sm font-semibold text-[#0b0e11] transition-colors hover:bg-[#c6f874] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f357] whitespace-nowrap shrink-0"
              >
                {isEditing ? 'Save changes' : 'Add workload'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}

function FieldError({ id, message }: { id: string; message: string }) {
  return (
    <p id={id} role="alert" className="mt-1.5 flex items-center gap-1.5 text-xs text-rose-400">
      <AlertCircle size={13} className="shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </p>
  )
}
