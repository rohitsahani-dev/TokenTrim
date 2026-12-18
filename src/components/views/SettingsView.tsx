import { useState } from 'react'
import {
  Bell,
  Building2,
  Check,
  Database,
  Lock,
  Settings as SettingsIcon,
  ShieldAlert,
} from 'lucide-react'
import { PROVIDER_COVERAGE_SUMMARIES } from '../../data/modelCatalog'
import type { CatalogProviderId } from '../../types/modelCatalog'
import type { WorkspacePreferences } from '../../types/navigation'
import { CATALOG_PROVIDER_LABELS } from './sharedHelpers'
import { ProviderBadge, ToggleSwitch } from './sharedMetrics'

interface SettingsViewProps {
  preferences: WorkspacePreferences
  onSavePreferences: (next: WorkspacePreferences) => void
  onResetWorkloadsToDemo: () => void
  onClearAllWorkloads: () => void
  onInspectProvider: (provider: CatalogProviderId) => void
}

type SettingsSection = 'general' | 'privacy' | 'providers' | 'notifications'

export function SettingsView({
  preferences,
  onSavePreferences,
  onResetWorkloadsToDemo,
  onClearAllWorkloads,
  onInspectProvider,
}: SettingsViewProps) {
  const [activeSection, setActiveSection] = useState<SettingsSection>('general')
  const [draft, setDraft] = useState<WorkspacePreferences>(preferences)
  const [savedNotice, setSavedNotice] = useState<string | null>(null)
  const [dangerConfirm, setDangerConfirm] = useState<'reset_demo' | 'clear_all' | null>(null)

  const handleSave = () => {
    const cleanName = draft.workspaceName.trim() || 'Local Workspace'
    const next = { ...draft, workspaceName: cleanName }
    setDraft(next)
    onSavePreferences(next)
    setSavedNotice('Preferences saved locally.')
    window.setTimeout(() => setSavedNotice(null), 2000)
  }

  const handleCancel = () => {
    setDraft(preferences)
    setSavedNotice(null)
  }

  const scrollToSection = (id: SettingsSection) => {
    setActiveSection(id)
    const el = document.getElementById(`settings-section-${id}`)
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="space-y-6">
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#f3f5f8] text-balance sm:text-3xl">
            Workspace settings
          </h1>
          <p className="mt-1.5 text-sm leading-6 text-[#9ca3af]">
            Manage your workspace preferences, local storage, and catalog notification rules.
          </p>
        </div>

        {savedNotice && (
          <div
            role="status"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#b7f357]/30 bg-[#b7f357]/10 px-3 py-1.5 text-xs font-medium text-[#b7f357]"
          >
            <Check size={13} aria-hidden="true" />
            <span>{savedNotice}</span>
          </div>
        )}
      </section>

      {/* Left Sub-nav + Right Sections matching Reference 7 */}
      <div className="grid gap-6 lg:grid-cols-[224px_1fr]">
        <nav
          aria-label="Settings sections"
          className="flex flex-row gap-1 overflow-x-auto rounded-xl border border-white/[0.08] bg-[#12151c] p-2 lg:sticky lg:top-24 lg:flex-col lg:self-start"
        >
          {(
            [
              ['general', 'General', SettingsIcon],
              ['privacy', 'Data & Privacy', Database],
              ['providers', 'Providers', Building2],
              ['notifications', 'Notifications', Bell],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => scrollToSection(id)}
              className={`flex min-h-9 items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeSection === id
                  ? 'bg-[#171b24] text-[#b7f357]'
                  : 'text-[#9ca3af] hover:bg-white/[0.04] hover:text-[#f3f5f8]'
              }`}
            >
              <Icon size={14} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <div className="space-y-5">
          {/* General Preferences */}
          <section
            id="settings-section-general"
            className="rounded-xl border border-white/[0.08] bg-[#12151c] p-5 sm:p-6"
          >
            <h2 className="font-display text-sm font-semibold text-[#f3f5f8]">
              General Preferences
            </h2>
            <p className="mt-0.5 text-xs text-[#9ca3af]">
              Configure workspace name, currency, and display settings.
            </p>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="settings-workspace-name"
                  className="block text-xs font-medium text-[#d1d5db]"
                >
                  Workspace name
                </label>
                <input
                  id="settings-workspace-name"
                  type="text"
                  value={draft.workspaceName}
                  onChange={(e) => setDraft({ ...draft, workspaceName: e.target.value })}
                  className="mt-1.5 h-10 w-full rounded-lg border border-white/[0.08] bg-[#0b0d12] px-3 text-xs text-[#f3f5f8] outline-none focus-visible:border-[#b7f357]"
                />
              </div>

              <div>
                <label
                  htmlFor="settings-currency"
                  className="block text-xs font-medium text-[#d1d5db]"
                >
                  Default currency
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="settings-currency"
                    type="text"
                    value="USD ($) — United States Dollar"
                    readOnly
                    className="h-10 w-full cursor-not-allowed rounded-lg border border-white/[0.08] bg-[#0b0d12] pl-3 pr-9 text-xs text-[#6b7280]"
                  />
                  <Lock
                    size={13}
                    aria-hidden="true"
                    className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#4b5563]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="settings-density"
                  className="block text-xs font-medium text-[#d1d5db]"
                >
                  Display preferences
                </label>
                <select
                  id="settings-density"
                  value={draft.density}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      density: e.target.value as 'high' | 'comfortable',
                    })
                  }
                  className="mt-1.5 h-10 w-full rounded-lg border border-white/[0.08] bg-[#0b0d12] px-3 text-xs text-[#f3f5f8] outline-none focus-visible:border-[#b7f357]"
                >
                  <option value="high">Dark (Graphite) · High density</option>
                  <option value="comfortable">Dark (Graphite) · Comfortable</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="settings-timezone"
                  className="block text-xs font-medium text-[#d1d5db]"
                >
                  Time zone (for DeepSeek UTC windows)
                </label>
                <select
                  id="settings-timezone"
                  value={draft.timezone}
                  onChange={(e) => setDraft({ ...draft, timezone: e.target.value })}
                  className="mt-1.5 h-10 w-full rounded-lg border border-white/[0.08] bg-[#0b0d12] px-3 text-xs text-[#f3f5f8] outline-none focus-visible:border-[#b7f357]"
                >
                  <option value="UTC">(UTC+00:00) Coordinated Universal Time</option>
                  <option value="America/Los_Angeles">America/Los_Angeles</option>
                  <option value="America/New_York">America/New_York</option>
                  <option value="Europe/London">Europe/London</option>
                </select>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={handleSave}
                className="inline-flex min-h-9 items-center rounded-lg bg-[#b7f357] px-4 py-2 text-xs font-semibold text-[#0b0e11] transition-colors hover:bg-[#c6f874]"
              >
                Save changes
              </button>
              <button
                type="button"
                onClick={handleCancel}
                className="inline-flex min-h-9 items-center rounded-lg border border-white/[0.1] bg-[#171b24] px-4 py-2 text-xs font-medium text-[#d1d5db] hover:text-white"
              >
                Cancel
              </button>
            </div>
          </section>

          {/* Data & Privacy + Danger Zone matching Reference 7 */}
          <section
            id="settings-section-privacy"
            className="space-y-4 rounded-xl border border-white/[0.08] bg-[#12151c] p-5 sm:p-6"
          >
            <div>
              <h2 className="font-display text-sm font-semibold text-[#f3f5f8]">
                Data &amp; Privacy
              </h2>
              <p className="mt-0.5 text-xs text-[#9ca3af]">
                Control local browser storage, snapshot retention, and dataset resets.
              </p>
            </div>

            <div className="divide-y divide-white/[0.06]">
              <div className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="text-xs font-medium text-[#f3f5f8]">Local workload storage</p>
                  <p className="mt-0.5 text-xs text-[#9ca3af]">
                    Workloads and assumptions remain exclusively in browser localStorage; no API
                    keys or raw prompts leave your device.
                  </p>
                </div>
                <span className="rounded border border-[#b7f357]/30 bg-[#b7f357]/10 px-2.5 py-1 text-[11px] font-medium text-[#b7f357] whitespace-nowrap">
                  Browser Local Only
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="text-xs font-medium text-[#f3f5f8]">
                    Snapshot retention preference
                  </p>
                  <p className="mt-0.5 text-xs text-[#9ca3af]">
                    Tracks preferred retention period for exported local audit reports.
                  </p>
                </div>
                <select
                  aria-label="Snapshot retention period"
                  value={draft.retainRawSnapshotsDays}
                  onChange={(e) => {
                    const next = {
                      ...draft,
                      retainRawSnapshotsDays: e.target.value as '30' | '90' | 'local_session',
                    }
                    setDraft(next)
                    onSavePreferences(next)
                  }}
                  className="h-9 rounded-lg border border-white/[0.08] bg-[#0b0d12] px-3 text-xs text-[#e5e7eb] outline-none focus-visible:border-[#b7f357]"
                >
                  <option value="30">30 days (Recommended)</option>
                  <option value="90">90 days</option>
                  <option value="local_session">Session only</option>
                </select>
              </div>
            </div>

            {/* Danger Zone matching Reference 7 */}
            <div className="rounded-xl border border-rose-500/25 bg-rose-500/[0.06] p-4">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-rose-300">
                    Danger Zone
                  </p>
                  <p className="mt-1 text-xs font-medium text-[#f3f5f8]">
                    Reset or clear browser workload data
                  </p>
                  <p className="mt-0.5 text-xs text-[#9ca3af]">
                    Restore the 3 starter workloads or permanently remove stored workloads from
                    this browser.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setDangerConfirm('reset_demo')}
                    className="inline-flex min-h-9 items-center rounded-lg border border-white/[0.12] bg-[#171b24] px-3 py-1.5 text-xs font-medium text-[#f3f5f8] hover:text-white whitespace-nowrap"
                  >
                    Restore starter workloads
                  </button>
                  <button
                    type="button"
                    onClick={() => setDangerConfirm('clear_all')}
                    className="inline-flex min-h-9 items-center rounded-lg border border-rose-500/35 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/25 whitespace-nowrap"
                  >
                    Clear All Workloads
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Cataloged AI Providers matching Reference 7 */}
          <section
            id="settings-section-providers"
            className="rounded-xl border border-white/[0.08] bg-[#12151c] p-5 sm:p-6"
          >
            <h2 className="font-display text-sm font-semibold text-[#f3f5f8]">
              Cataloged AI Providers
            </h2>
            <p className="mt-0.5 text-xs text-[#9ca3af]">
              Official pricing and lifecycle schedules embedded in TokenTrim.
            </p>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {PROVIDER_COVERAGE_SUMMARIES.slice(0, 6).map((provider) => (
                <div
                  key={provider.provider}
                  className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.07] bg-[#0b0d12] px-3.5 py-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <ProviderBadge provider={provider.provider} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-[#f3f5f8]">
                        {CATALOG_PROVIDER_LABELS[provider.provider]}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#6b7280]">
                        {provider.activeRecommendedModelCount} active models
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onInspectProvider(provider.provider)}
                    className="rounded-md border border-white/[0.1] bg-[#171b24] px-2.5 py-1 text-[11px] font-medium text-[#e5e7eb] hover:text-white whitespace-nowrap"
                  >
                    Inspect
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* Display & Audit Preferences matching Reference 7 */}
          <section
            id="settings-section-notifications"
            className="rounded-xl border border-white/[0.08] bg-[#12151c] p-5 sm:p-6"
          >
            <h2 className="font-display text-sm font-semibold text-[#f3f5f8]">
              Notification &amp; Audit Rules
            </h2>
            <p className="mt-0.5 text-xs text-[#9ca3af]">
              Toggle local workspace audit indicators and lifecycle callouts.
            </p>

            <div className="mt-4 divide-y divide-white/[0.06]">
              {(
                [
                  [
                    'notifyPriceChanges',
                    'Forward pricing schedule notices',
                    'Surface unverified upcoming provider pricing notes in workload inspections.',
                  ],
                  [
                    'notifyDeprecations',
                    'Lifecycle deprecation warnings',
                    'Warn when a configured workload references a deprecated or retiring model.',
                  ],
                  [
                    'notifyIncompleteAssumptions',
                    'Missing assumption callouts',
                    'Highlight DeepSeek UTC or caching reuse inputs that remain unconfigured.',
                  ],
                ] as const
              ).map(([field, label, desc]) => (
                <div
                  key={field}
                  className="flex items-center justify-between gap-4 py-3.5"
                >
                  <div>
                    <label
                      htmlFor={`settings-toggle-${field}`}
                      className="cursor-pointer text-xs font-medium text-[#f3f5f8]"
                    >
                      {label}
                    </label>
                    <p className="mt-0.5 text-xs text-[#9ca3af]">{desc}</p>
                  </div>
                  <ToggleSwitch
                    id={`settings-toggle-${field}`}
                    ariaLabel={label}
                    checked={draft[field]}
                    onChange={(checked) => {
                      const next = { ...draft, [field]: checked }
                      setDraft(next)
                      onSavePreferences(next)
                    }}
                  />
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      {dangerConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#06080c]/80 p-4 backdrop-blur-sm"
          role="alertdialog"
          aria-modal="true"
          aria-label="Confirm workspace data action"
        >
          <div className="w-full max-w-md rounded-xl border border-white/[0.1] bg-[#12151c] p-6 shadow-2xl">
            <div className="flex items-center gap-2 text-rose-300">
              <ShieldAlert size={18} aria-hidden="true" />
              <h3 className="font-display text-base font-semibold text-[#f3f5f8]">
                {dangerConfirm === 'clear_all'
                  ? 'Clear all local workloads?'
                  : 'Restore starter workloads?'}
              </h3>
            </div>
            <p className="mt-2 text-xs leading-5 text-[#9ca3af]">
              {dangerConfirm === 'clear_all'
                ? 'This removes all configured workloads from your browser localStorage.'
                : 'This replaces your current local workloads with the 3 default starter entries.'}
            </p>
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDangerConfirm(null)}
                className="min-h-9 rounded-lg border border-white/[0.1] bg-[#171b24] px-3.5 py-1.5 text-xs font-medium text-[#d1d5db]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (dangerConfirm === 'clear_all') {
                    onClearAllWorkloads()
                  } else {
                    onResetWorkloadsToDemo()
                  }
                  setDangerConfirm(null)
                }}
                className="min-h-9 rounded-lg bg-rose-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-400"
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
