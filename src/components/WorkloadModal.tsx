import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react'
import { MODEL_CATALOG } from '../data/modelCatalog'
import {
  MAX_INTAKE_DESCRIPTION_LENGTH,
  MIN_INTAKE_DESCRIPTION_LENGTH,
  WORKLOAD_FIELD_LABELS,
  type WorkloadIntakeApiError,
  type WorkloadIntakeApiSuccess,
  type WorkloadIntakeReview,
} from '../lib/workloadIntake'
import {
  toWorkloadFormValues,
  validateWorkloadForm,
  type WorkloadFieldErrors,
  type WorkloadFieldName,
  type WorkloadFormValues,
} from '../lib/workloadValidation'
import {
  PROVIDER_META,
  QUALITY_REQUIREMENTS,
  QUALITY_REQUIREMENT_LABELS,
  TASK_TYPES,
  TASK_TYPE_LABELS,
  WORKLOAD_PROVIDERS,
  type Workload,
  type WorkloadInput,
  type WorkloadProvider,
} from '../types/workload'

interface WorkloadModalProps {
  isOpen: boolean
  workloadToEdit?: Workload | null
  onClose: () => void
  onSubmit: (input: WorkloadInput, existingId?: string) => void
}

const SAMPLE_PROMPTS = [
  {
    label: 'Support chatbot',
    text: 'I operate a customer support chatbot with 100,000 requests per month, averaging 1,500 input tokens and 300 output tokens per request. It currently uses GPT-4.1.',
  },
  {
    label: 'Partial batch pipeline',
    text: 'Nightly document summarization pipeline on claude-sonnet-5-5 handling about 25,000 requests per month with 80% batch-eligible traffic.',
  },
] as const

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
  const nameInputRef = useRef<HTMLInputElement | null>(null)

  const [form, setForm] = useState<WorkloadFormValues>(() =>
    toWorkloadFormValues(workloadToEdit),
  )
  const [errors, setErrors] = useState<WorkloadFieldErrors>({})

  const [aiExpanded, setAiExpanded] = useState(!isEditing)
  const [aiDescription, setAiDescription] = useState('')
  const [aiLoading, setAiLoading] = useState(false)
  const [aiError, setAiError] = useState<string | null>(null)
  const [aiReview, setAiReview] = useState<WorkloadIntakeReview | null>(null)

  const providerCatalogSuggestions = useMemo(() => {
    const providerKey = form.provider as WorkloadProvider
    if (!WORKLOAD_PROVIDERS.includes(providerKey)) {
      return MODEL_CATALOG.filter((entry) => entry.lifecycleStatus === 'active')
    }
    const matches = MODEL_CATALOG.filter(
      (entry) =>
        entry.provider === providerKey &&
        entry.lifecycleStatus === 'active',
    )
    return matches.length > 0
      ? matches
      : MODEL_CATALOG.filter((entry) => entry.provider === providerKey)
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

  const isFieldStillMissing = (field: WorkloadFieldName): boolean => {
    if (!aiReview) return false
    return aiReview.missingFields.includes(field) && form[field].trim() === ''
  }

  const handleExtractFromDescription = async () => {
    const trimmed = aiDescription.trim()
    if (trimmed.length < MIN_INTAKE_DESCRIPTION_LENGTH) {
      setAiError(
        `Please enter at least ${MIN_INTAKE_DESCRIPTION_LENGTH} characters describing your workload.`,
      )
      return
    }
    if (trimmed.length > MAX_INTAKE_DESCRIPTION_LENGTH) {
      setAiError(
        `Workload description must be ${MAX_INTAKE_DESCRIPTION_LENGTH} characters or fewer.`,
      )
      return
    }

    setAiLoading(true)
    setAiError(null)

    try {
      const response = await fetch('/api/workloads/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description: trimmed }),
      })

      let payload: WorkloadIntakeApiSuccess | WorkloadIntakeApiError | null = null
      try {
        payload = (await response.json()) as
          | WorkloadIntakeApiSuccess
          | WorkloadIntakeApiError
      } catch {
        payload = null
      }

      if (!response.ok || !payload || !payload.ok) {
        const fallbackMessage =
          payload && !payload.ok && payload.error
            ? payload.error
            : 'AI workload extraction is unavailable right now. Continue filling the manual form below.'
        setAiError(fallbackMessage)
        return
      }

      setAiReview(payload.review)
      setForm(payload.review.draftValues)
      setErrors({})
    } catch {
      setAiError(
        'Could not reach the AI extraction service. Continue filling the manual form below.',
      )
    } finally {
      setAiLoading(false)
    }
  }

  const handleResetToManual = () => {
    setAiReview(null)
    setAiError(null)
    setForm(toWorkloadFormValues(null))
    setErrors({})
    nameInputRef.current?.focus()
  }

  const handleContinueManually = () => {
    setAiError(null)
    setAiExpanded(false)
    nameInputRef.current?.focus()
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

  const getFieldBorder = (field: WorkloadFieldName) => {
    if (errors[field]) {
      return 'border-rose-500/70 focus-visible:border-rose-400 focus-visible:ring-rose-400/30'
    }
    if (isFieldStillMissing(field)) {
      return 'border-amber-400/50 hover:border-amber-400/75'
    }
    return 'border-white/[0.1] hover:border-white/[0.18]'
  }

  const remainingMissingFields = aiReview
    ? aiReview.missingFields.filter((field) => form[field].trim() === '')
    : []

  const catalogMatchTone =
    aiReview?.catalogMatch.status === 'matched_exact' ||
    aiReview?.catalogMatch.status === 'matched_alias'
      ? 'border-[#b7f357]/30 bg-[#b7f357]/[0.07] text-[#d9f99d]'
      : 'border-amber-400/30 bg-amber-500/[0.08] text-amber-200'

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#06080c]/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div className="my-auto max-h-[calc(100vh-2rem)] w-full max-w-2xl overflow-y-auto rounded-xl border border-white/[0.1] bg-[#12151c] shadow-[0_24px_64px_rgba(0,0,0,0.65)]">
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-white/[0.07] bg-[#12151c] px-6 py-5">
          <div>
            <h3
              id={titleId}
              className="font-display text-lg font-semibold tracking-tight text-[#f3f5f8]"
            >
              {isEditing ? 'Edit workload' : 'Add workload'}
            </h3>
            <p className="mt-1 text-sm text-[#9ca3af]">
              {isEditing
                ? 'Configure workload parameters and token footprint for deterministic cost analysis.'
                : 'Describe your workload in plain English or fill the structured parameters manually.'}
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

        {!isEditing && (
          <div className="border-b border-white/[0.07] bg-[#0e1118] px-6 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles size={15} className="text-[#b7f357]" aria-hidden="true" />
                <span className="text-xs font-semibold text-[#f3f5f8]">
                  AI Workload Intake
                </span>
                <span className="text-xs text-[#6b7280]">
                  · Review &amp; edit before saving
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAiExpanded((prev) => !prev)}
                aria-expanded={aiExpanded}
                className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#171b24] px-2.5 py-1 text-xs font-medium text-[#d1d5db] transition-colors hover:border-white/[0.18] hover:text-white"
              >
                <span>{aiExpanded ? 'Hide AI intake' : 'Describe with AI'}</span>
                {aiExpanded ? (
                  <ChevronUp size={13} aria-hidden="true" />
                ) : (
                  <ChevronDown size={13} aria-hidden="true" />
                )}
              </button>
            </div>

            {aiExpanded && (
              <div className="mt-3 space-y-3">
                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label
                      htmlFor="ai-workload-description"
                      className="block text-xs font-medium text-[#d1d5db]"
                    >
                      Workload description (plain English)
                    </label>
                    <span className="font-mono text-[11px] tabular-nums text-[#6b7280]">
                      {aiDescription.length}/{MAX_INTAKE_DESCRIPTION_LENGTH}
                    </span>
                  </div>
                  <textarea
                    id="ai-workload-description"
                    rows={3}
                    maxLength={MAX_INTAKE_DESCRIPTION_LENGTH}
                    value={aiDescription}
                    onChange={(e) => {
                      setAiDescription(e.target.value)
                      if (aiError) setAiError(null)
                    }}
                    placeholder="e.g. I operate a customer support chatbot with 100,000 requests per month, averaging 1,500 input tokens and 300 output tokens per request. It currently uses GPT-4.1."
                    className={`${inputBaseClass} resize-y border-white/[0.1] leading-relaxed`}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-[#6b7280]">Examples:</span>
                    {SAMPLE_PROMPTS.map((sample) => (
                      <button
                        key={sample.label}
                        type="button"
                        onClick={() => {
                          setAiDescription(sample.text)
                          setAiError(null)
                        }}
                        className="rounded-md border border-white/[0.08] bg-[#171b24] px-2 py-1 text-[11px] text-[#d1d5db] transition-colors hover:border-white/[0.18] hover:text-white"
                      >
                        {sample.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={handleExtractFromDescription}
                    disabled={aiLoading}
                    className="inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-[#b7f357]/35 bg-[#b7f357]/12 px-3.5 py-1.5 text-xs font-semibold text-[#b7f357] transition-colors hover:bg-[#b7f357]/20 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {aiLoading ? (
                      <>
                        <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                        <span>Extracting fields...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles size={14} aria-hidden="true" />
                        <span>Extract fields</span>
                      </>
                    )}
                  </button>
                </div>

                {aiError && (
                  <div
                    role="alert"
                    className="flex flex-col gap-2 rounded-lg border border-rose-500/30 bg-rose-500/[0.08] px-3.5 py-2.5 text-xs text-rose-200 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex items-start gap-2">
                      <AlertCircle
                        size={14}
                        className="mt-0.5 shrink-0 text-rose-400"
                        aria-hidden="true"
                      />
                      <span>{aiError}</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleContinueManually}
                      className="shrink-0 self-start rounded-md border border-white/[0.14] bg-[#171b24] px-2.5 py-1 text-[11px] font-medium text-[#f3f5f8] transition-colors hover:border-white/[0.28] sm:self-center"
                    >
                      Continue manually
                    </button>
                  </div>
                )}

                {aiReview && (
                  <div
                    aria-live="polite"
                    className="space-y-2.5 rounded-lg border border-white/[0.09] bg-[#12151c] p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {remainingMissingFields.length === 0 ? (
                          <CheckCircle2
                            size={15}
                            className="text-[#b7f357]"
                            aria-hidden="true"
                          />
                        ) : (
                          <AlertTriangle
                            size={15}
                            className="text-amber-300"
                            aria-hidden="true"
                          />
                        )}
                        <span className="text-xs font-semibold text-[#f3f5f8]">
                          AI Draft Populated — Review &amp; Confirm Below
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={handleResetToManual}
                        className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#171b24] px-2 py-1 text-[11px] text-[#d1d5db] transition-colors hover:border-white/[0.2] hover:text-white"
                      >
                        <RotateCcw size={11} aria-hidden="true" />
                        <span>Reset form</span>
                      </button>
                    </div>

                    <div className={`rounded-md border px-2.5 py-2 text-xs ${catalogMatchTone}`}>
                      {aiReview.catalogMatch.message}
                    </div>

                    {remainingMissingFields.length > 0 && (
                      <div className="text-xs text-amber-200">
                        <span className="font-medium">
                          Missing or unconfirmed ({remainingMissingFields.length}):
                        </span>{' '}
                        {remainingMissingFields
                          .map((field) => WORKLOAD_FIELD_LABELS[field])
                          .join(', ')}
                      </div>
                    )}

                    {aiReview.uncertainties.length > 0 && (
                      <ul className="list-disc space-y-1 pl-4 text-xs text-[#9ca3af]">
                        {aiReview.uncertainties.map((note) => (
                          <li key={note}>{note}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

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
                  className="mb-1.5 flex items-center justify-between gap-2 text-xs font-medium text-[#d1d5db]"
                >
                  <span>
                    Workload name <span className="text-rose-400">*</span>
                  </span>
                  {isFieldStillMissing('name') && <MissingTag />}
                </label>
                <input
                  ref={nameInputRef}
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
                  className="mb-1.5 flex items-center justify-between gap-2 text-xs font-medium text-[#d1d5db]"
                >
                  <span>
                    Provider <span className="text-rose-400">*</span>
                  </span>
                  {isFieldStillMissing('provider') && <MissingTag />}
                </label>
                <select
                  id="workload-provider"
                  value={form.provider}
                  onChange={(e) => updateField('provider', e.target.value)}
                  aria-invalid={Boolean(errors.provider)}
                  aria-describedby={errors.provider ? 'workload-provider-error' : undefined}
                  className={`${inputBaseClass} ${getFieldBorder('provider')}`}
                >
                  {form.provider === '' && (
                    <option value="">Select provider (required)</option>
                  )}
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
                  className="mb-1.5 flex items-center justify-between gap-2 text-xs font-medium text-[#d1d5db]"
                >
                  <span>
                    Current model <span className="text-rose-400">*</span>
                  </span>
                  {isFieldStillMissing('currentModel') && <MissingTag />}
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
                  className="mb-1.5 flex items-center justify-between gap-2 text-xs font-medium text-[#d1d5db]"
                >
                  <span>
                    Monthly requests <span className="text-rose-400">*</span>
                  </span>
                  {isFieldStillMissing('monthlyRequests') && <MissingTag />}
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
                  className="mb-1.5 flex items-center justify-between gap-2 text-xs font-medium text-[#d1d5db]"
                >
                  <span>
                    Avg input tokens / req <span className="text-rose-400">*</span>
                  </span>
                  {isFieldStillMissing('avgInputTokens') && <MissingTag />}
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
                  className="mb-1.5 flex items-center justify-between gap-2 text-xs font-medium text-[#d1d5db]"
                >
                  <span>
                    Avg output tokens / req <span className="text-rose-400">*</span>
                  </span>
                  {isFieldStillMissing('avgOutputTokens') && <MissingTag />}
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
                  className="mb-1.5 flex items-center justify-between gap-2 text-xs font-medium text-[#d1d5db]"
                >
                  <span>
                    Task type <span className="text-rose-400">*</span>
                  </span>
                  {isFieldStillMissing('taskType') && <MissingTag />}
                </label>
                <select
                  id="workload-task-type"
                  value={form.taskType}
                  onChange={(e) => updateField('taskType', e.target.value)}
                  aria-invalid={Boolean(errors.taskType)}
                  aria-describedby={errors.taskType ? 'workload-task-type-error' : undefined}
                  className={`${inputBaseClass} ${getFieldBorder('taskType')}`}
                >
                  {form.taskType === '' && (
                    <option value="">Select task type (required)</option>
                  )}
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
                  className="mb-1.5 flex items-center justify-between gap-2 text-xs font-medium text-[#d1d5db]"
                >
                  <span>
                    Quality requirement <span className="text-rose-400">*</span>
                  </span>
                  {isFieldStillMissing('qualityRequirement') && <MissingTag />}
                </label>
                <select
                  id="workload-quality"
                  value={form.qualityRequirement}
                  onChange={(e) => updateField('qualityRequirement', e.target.value)}
                  aria-invalid={Boolean(errors.qualityRequirement)}
                  aria-describedby={errors.qualityRequirement ? 'workload-quality-error' : undefined}
                  className={`${inputBaseClass} ${getFieldBorder('qualityRequirement')}`}
                >
                  {form.qualityRequirement === '' && (
                    <option value="">Select quality tier (required)</option>
                  )}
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
                  className="mb-1.5 flex items-center justify-between gap-2 text-xs font-medium text-[#d1d5db]"
                >
                  <span>
                    Cacheable prefix share (%) <span className="text-rose-400">*</span>
                  </span>
                  {isFieldStillMissing('cacheablePrefixShare') && <MissingTag />}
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
                  className="mb-1.5 flex items-center justify-between gap-2 text-xs font-medium text-[#d1d5db]"
                >
                  <span>
                    Batch-eligible share (%) <span className="text-rose-400">*</span>
                  </span>
                  {isFieldStillMissing('batchEligibleShare') && <MissingTag />}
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
              Saved locally in browser storage only after you confirm and submit.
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

function MissingTag() {
  return (
    <span className="rounded border border-amber-400/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-200">
      Missing
    </span>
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
