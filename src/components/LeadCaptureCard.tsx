import { useEffect, useState, type FormEvent } from 'react'
import { CheckCircle2, Database, Lock, Mail, ShieldAlert } from 'lucide-react'
import {
  MONTHLY_SPEND_BANDS,
  MONTHLY_SPEND_BAND_LABELS,
  leadSubmissionSchema,
  type MonthlySpendBand,
  type StorageMode,
} from '../lib/leadAndReportSchemas'
import { fetchStorageStatus, submitLead } from '../lib/publicApi'

interface LeadCaptureCardProps {
  activeReportId?: string | null
}

function formatStorageStatusText(mode: StorageMode | null): string {
  switch (mode) {
    case 'supabase':
      return 'Persistent backend storage active (Supabase PostgreSQL)'
    case 'memory_dev_only':
      return 'Development mode: stored in non-persistent server memory'
    case 'unconfigured_production':
      return 'Backend storage unavailable: Supabase credentials not configured'
    default:
      return 'Checking backend storage configuration…'
  }
}

export function LeadCaptureCard({ activeReportId = null }: LeadCaptureCardProps) {
  const [email, setEmail] = useState('')
  const [company, setCompany] = useState('')
  const [role, setRole] = useState('')
  const [monthlySpendBand, setMonthlySpendBand] = useState<MonthlySpendBand | ''>('')

  const [storageMode, setStorageMode] = useState<StorageMode | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [successInfo, setSuccessInfo] = useState<{
    id: string
    storageMode: Exclude<StorageMode, 'unconfigured_production'>
  } | null>(null)

  useEffect(() => {
    let cancelled = false
    void fetchStorageStatus().then((res) => {
      if (!cancelled && res) {
        setStorageMode(res.storageMode)
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setErrorMessage(null)

    const clientCheck = leadSubmissionSchema.safeParse({
      email,
      company: company || null,
      role: role || null,
      monthlySpendBand: monthlySpendBand || null,
      reportId: activeReportId ?? null,
    })

    if (!clientCheck.success) {
      setErrorMessage(
        clientCheck.error.issues[0]?.message ??
          'Please check the entered email and optional fields.',
      )
      return
    }

    setSubmitting(true)
    const response = await submitLead({
      email: clientCheck.data.email,
      company: clientCheck.data.company,
      role: clientCheck.data.role,
      monthlySpendBand: clientCheck.data.monthlySpendBand,
      reportId: clientCheck.data.reportId,
    })
    setSubmitting(false)

    if (!response.ok) {
      if (response.code === 'DB_NOT_CONFIGURED') {
        setStorageMode('unconfigured_production')
      }
      setErrorMessage(response.error)
      return
    }

    setStorageMode(response.storageMode)
    setSuccessInfo({
      id: response.id,
      storageMode: response.storageMode,
    })
  }

  return (
    <section
      aria-labelledby="lead-capture-heading"
      className="rounded-xl border border-white/[0.08] bg-[#12151c] p-5 sm:p-6"
    >
      <div className="grid gap-6 lg:grid-cols-[1.15fr_1fr] lg:items-start">
        <div className="space-y-4">
          <div>
            <p className="text-xs font-medium text-[#b7f357]">
              Optimization Follow-Up
            </p>
            <h2
              id="lead-capture-heading"
              className="font-display mt-1 text-lg font-bold tracking-tight text-[#f3f5f8] text-balance"
            >
              Request an engineering review of these results
            </h2>
            <p className="mt-1.5 text-xs leading-5 text-[#9ca3af]">
              Share a contact email after reviewing your deterministic savings breakdown to
              receive tailored migration guidance for caching, batch routing, or model selection.
            </p>
          </div>

          <div className="rounded-lg border border-white/[0.08] bg-[#0d1016] p-4">
            <div className="flex items-start gap-2.5">
              <Lock
                size={15}
                className="mt-0.5 shrink-0 text-[#8b7cf6]"
                aria-hidden="true"
              />
              <div className="space-y-1.5 text-xs leading-5 text-[#9ca3af]">
                <p className="font-medium text-[#e5e7eb]">Privacy notice</p>
                <p>
                  We collect your email solely to respond to this optimization follow-up
                  request. You are not added to marketing lists or newsletters without
                  separate explicit opt-in, and your contact details are never exposed in
                  public shareable reports.
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-[#9ca3af]">
            <Database size={14} className="shrink-0 text-[#6b7280]" aria-hidden="true" />
            <span>{formatStorageStatusText(storageMode)}</span>
          </div>
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-[#0d1016] p-4 sm:p-5">
          {successInfo ? (
            <div
              role="status"
              className="space-y-3 py-2 text-xs leading-5 text-[#d1d5db]"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-[#b7f357]">
                <CheckCircle2 size={16} aria-hidden="true" />
                <span>Request recorded</span>
              </div>
              <p>
                Your follow-up details have been saved{' '}
                {successInfo.storageMode === 'supabase'
                  ? 'to our backend database (Supabase PostgreSQL).'
                  : 'to non-persistent local development server memory.'}
              </p>
              <p className="text-[#9ca3af]">
                Reference ID: <span className="font-mono text-[#e5e7eb]">{successInfo.id}</span>
                . Automated email delivery is not active in this deployment; requests are
                reviewed directly from backend storage.
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
              {errorMessage && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200"
                >
                  <ShieldAlert
                    size={15}
                    className="mt-0.5 shrink-0 text-rose-400"
                    aria-hidden="true"
                  />
                  <span>{errorMessage}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="lead-email"
                  className="mb-1 block text-xs font-medium text-[#e5e7eb]"
                >
                  Work email <span className="text-rose-400">*</span>
                </label>
                <div className="relative">
                  <Mail
                    size={14}
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#6b7280]"
                  />
                  <input
                    id="lead-email"
                    name="email"
                    type="email"
                    required
                    maxLength={254}
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com"
                    className="h-10 w-full rounded-lg border border-white/[0.1] bg-[#12151c] pl-9 pr-3 text-sm text-[#f3f5f8] outline-none placeholder:text-[#6b7280] focus-visible:border-[#b7f357]"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="lead-company"
                    className="mb-1 block text-xs font-medium text-[#e5e7eb]"
                  >
                    Company <span className="text-[#6b7280]">(optional)</span>
                  </label>
                  <input
                    id="lead-company"
                    name="company"
                    type="text"
                    maxLength={120}
                    autoComplete="organization"
                    value={company}
                    onChange={(e) => setCompany(e.target.value)}
                    placeholder="Acme Corp"
                    className="h-10 w-full rounded-lg border border-white/[0.1] bg-[#12151c] px-3 text-sm text-[#f3f5f8] outline-none placeholder:text-[#6b7280] focus-visible:border-[#b7f357]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="lead-role"
                    className="mb-1 block text-xs font-medium text-[#e5e7eb]"
                  >
                    Role <span className="text-[#6b7280]">(optional)</span>
                  </label>
                  <input
                    id="lead-role"
                    name="role"
                    type="text"
                    maxLength={80}
                    autoComplete="organization-title"
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                    placeholder="Head of AI / Engineering"
                    className="h-10 w-full rounded-lg border border-white/[0.1] bg-[#12151c] px-3 text-sm text-[#f3f5f8] outline-none placeholder:text-[#6b7280] focus-visible:border-[#b7f357]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="lead-spend-band"
                  className="mb-1 block text-xs font-medium text-[#e5e7eb]"
                >
                  Monthly LLM spend band <span className="text-[#6b7280]">(optional)</span>
                </label>
                <select
                  id="lead-spend-band"
                  name="monthlySpendBand"
                  value={monthlySpendBand}
                  onChange={(e) =>
                    setMonthlySpendBand(e.target.value as MonthlySpendBand | '')
                  }
                  className="h-10 w-full rounded-lg border border-white/[0.1] bg-[#12151c] px-3 text-sm text-[#f3f5f8] outline-none focus-visible:border-[#b7f357]"
                >
                  <option value="">Select spend range (optional)</option>
                  {MONTHLY_SPEND_BANDS.map((band) => (
                    <option key={band} value={band}>
                      {MONTHLY_SPEND_BAND_LABELS[band]}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                disabled={submitting || storageMode === 'unconfigured_production'}
                className="inline-flex min-h-10 w-full items-center justify-center rounded-lg bg-[#b7f357] px-4 py-2 text-xs font-semibold text-[#0b0e11] transition-colors hover:bg-[#c6f874] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f357] disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap"
              >
                {submitting ? 'Submitting request…' : 'Request optimization follow-up'}
              </button>
            </form>
          )}
        </div>
      </div>
    </section>
  )
}
