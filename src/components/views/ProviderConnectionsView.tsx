import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  History,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import {
  createWorkspace,
  createWorkspaceConnection,
  disconnectWorkspaceConnection,
  fetchConnectionSyncRuns,
  fetchServerReadiness,
  fetchWorkspaceConnections,
  fetchWorkspaces,
  subscribeAuthState,
  triggerWorkspaceConnectionSync,
  verifyProviderCredential,
  type ServerReadinessSnapshot,
  type WorkspaceSummary,
} from '../../lib/authApi'
import type { PageId } from '../../types/navigation'
import {
  PROVIDER_CAPABILITY_MATRIX,
  type ProviderConnectionSummary,
  type SupportedConnectionProvider,
  type SyncRunRecord,
} from '../../types/usageIntelligence'
import type { User } from '@supabase/supabase-js'

interface ProviderConnectionsViewProps {
  onNavigate: (page: PageId) => void
}

function statusLabel(status: ProviderConnectionSummary['status']): string {
  switch (status) {
    case 'active':
      return 'Active'
    case 'auth_error':
      return 'Auth error'
    case 'rate_limited':
      return 'Rate limited'
    case 'disconnected':
      return 'Disconnected'
    case 'revoked':
      return 'Revoked'
    default:
      return 'Pending'
  }
}

function statusTextTone(status: ProviderConnectionSummary['status']): string {
  switch (status) {
    case 'active':
      return 'text-[#b7f357]'
    case 'auth_error':
    case 'revoked':
      return 'text-rose-300'
    case 'rate_limited':
      return 'text-amber-300'
    default:
      return 'text-[#9ca3af]'
  }
}

export function ProviderConnectionsView({ onNavigate }: ProviderConnectionsViewProps) {
  const [authUser, setAuthUser] = useState<User | null>(null)
  const [readiness, setReadiness] = useState<ServerReadinessSnapshot | null>(null)
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([])
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string>('')
  const [newWorkspaceName, setNewWorkspaceName] = useState('')
  const [connections, setConnections] = useState<ProviderConnectionSummary[]>([])
  const [syncRunsByConn, setSyncRunsByConn] = useState<Record<string, SyncRunRecord[]>>({})
  const [expandedRunsConnId, setExpandedRunsConnId] = useState<string | null>(null)

  const [formProvider, setFormProvider] = useState<SupportedConnectionProvider>('openai')
  const [formLabel, setFormLabel] = useState('')
  const [formCredential, setFormCredential] = useState('')

  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  useEffect(() => {
    const unsub = subscribeAuthState(setAuthUser)
    void fetchServerReadiness().then(setReadiness)
    return unsub
  }, [])

  const loadConnections = useCallback(async (wsId: string) => {
    if (!wsId) {
      setConnections([])
      return
    }
    const res = await fetchWorkspaceConnections(wsId)
    if (!res.ok) {
      setFeedback({ tone: 'error', text: res.error })
      return
    }
    setConnections(res.data.connections)
  }, [])

  useEffect(() => {
    let cancelled = false
    if (!authUser) return
    void fetchWorkspaces().then((res) => {
      if (cancelled) return
      if (!res.ok) {
        setFeedback({ tone: 'error', text: res.error })
        return
      }
      setWorkspaces(res.data.workspaces)
      setSelectedWorkspaceId((prev) => prev || res.data.workspaces[0]?.id || '')
    })
    return () => {
      cancelled = true
    }
  }, [authUser])

  useEffect(() => {
    let cancelled = false
    if (!selectedWorkspaceId || !authUser) return
    void fetchWorkspaceConnections(selectedWorkspaceId).then((res) => {
      if (cancelled) return
      if (!res.ok) {
        setFeedback({ tone: 'error', text: res.error })
        return
      }
      setConnections(res.data.connections)
    })
    return () => {
      cancelled = true
    }
  }, [selectedWorkspaceId, authUser])

  const selectedSpec = PROVIDER_CAPABILITY_MATRIX.find((p) => p.provider === formProvider)!

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newWorkspaceName.trim()) return
    setBusyAction('create_ws')
    setFeedback(null)
    const res = await createWorkspace(newWorkspaceName.trim())
    setBusyAction(null)
    if (!res.ok) {
      setFeedback({ tone: 'error', text: res.error })
      return
    }
    setNewWorkspaceName('')
    setWorkspaces((prev) => [...prev, res.data.workspace])
    setSelectedWorkspaceId(res.data.workspace.id)
    setFeedback({ tone: 'ok', text: `Created workspace "${res.data.workspace.name}".` })
  }

  const handleVerify = async () => {
    if (!formCredential.trim()) {
      setFeedback({ tone: 'error', text: 'Enter a read-only credential before verifying.' })
      return
    }
    setBusyAction('verify')
    setFeedback(null)
    const res = await verifyProviderCredential(formProvider, formCredential.trim())
    setBusyAction(null)
    if (!res.ok) {
      setFeedback({ tone: 'error', text: res.error })
      return
    }
    setFeedback({
      tone: 'ok',
      text: `Verified ${selectedSpec.label} credential (${res.data.keyFingerprint}).${res.data.note ? ` ${res.data.note}` : ''}`,
    })
  }

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedWorkspaceId) {
      setFeedback({ tone: 'error', text: 'Select or create a workspace first.' })
      return
    }
    if (!formLabel.trim() || !formCredential.trim()) {
      setFeedback({ tone: 'error', text: 'Provide both a display label and a credential.' })
      return
    }
    setBusyAction('connect')
    setFeedback(null)
    const res = await createWorkspaceConnection(selectedWorkspaceId, {
      provider: formProvider,
      displayLabel: formLabel.trim(),
      credential: formCredential.trim(),
    })
    setBusyAction(null)
    if (!res.ok) {
      setFeedback({ tone: 'error', text: res.error })
      return
    }
    // Clear raw credential input immediately after successful save
    setFormCredential('')
    setFormLabel('')
    setConnections((prev) => [res.data.connection, ...prev])
    setFeedback({
      tone: 'ok',
      text: `Connected "${res.data.connection.displayLabel}" (${res.data.connection.keyFingerprint}). Encrypted at rest.`,
    })
  }

  const handleSync = async (connId: string) => {
    if (!selectedWorkspaceId) return
    setBusyAction(`sync:${connId}`)
    setFeedback(null)
    const res = await triggerWorkspaceConnectionSync(selectedWorkspaceId, connId)
    setBusyAction(null)
    if (!res.ok) {
      setFeedback({ tone: 'error', text: res.error })
      return
    }
    await loadConnections(selectedWorkspaceId)
    const run = res.data.syncRun
    setFeedback({
      tone: run?.status === 'failed' ? 'error' : 'ok',
      text: run
        ? `Sync finished (${run.status}): ${run.recordsFetched} fetched, ${run.recordsUpserted} stored.`
        : 'Sync completed.',
    })
  }

  const handleDisconnect = async (connId: string, label: string) => {
    if (!selectedWorkspaceId) return
    setBusyAction(`del:${connId}`)
    setFeedback(null)
    const res = await disconnectWorkspaceConnection(selectedWorkspaceId, connId)
    setBusyAction(null)
    if (!res.ok) {
      setFeedback({ tone: 'error', text: res.error })
      return
    }
    await loadConnections(selectedWorkspaceId)
    setFeedback({
      tone: 'ok',
      text: `Disconnected "${label}" and deleted its encrypted credential.`,
    })
  }

  const handleToggleRuns = async (connId: string) => {
    if (expandedRunsConnId === connId) {
      setExpandedRunsConnId(null)
      return
    }
    setExpandedRunsConnId(connId)
    if (!selectedWorkspaceId) return
    const res = await fetchConnectionSyncRuns(selectedWorkspaceId, connId)
    if (res.ok) {
      setSyncRunsByConn((prev) => ({ ...prev, [connId]: res.data.syncRuns }))
    }
  }

  return (
    <div className="space-y-6">
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[#b7f357]">
            Hybrid Usage Intelligence
          </p>
          <h1 className="font-display mt-1 text-2xl font-bold tracking-tight text-[#f3f5f8] text-balance sm:text-3xl">
            Provider Connections
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-6 text-[#9ca3af]">
            Connect official read-only usage and billing APIs alongside manual workloads and AI
            intake. Actual provider-reported dollars are stored separately from calculated estimates.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('Account & Security')}
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-white/[0.12] bg-[#171b24] px-4 py-2 text-xs font-medium text-[#f3f5f8] transition-colors hover:border-[#b7f357]/40 hover:text-[#b7f357] whitespace-nowrap shrink-0"
        >
          <Lock size={14} aria-hidden="true" />
          <span>{authUser ? `Signed in (${authUser.email ?? 'member'})` : 'Account & Sign in'}</span>
        </button>
      </section>

      {feedback && (
        <div
          role={feedback.tone === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs leading-5 ${
            feedback.tone === 'error'
              ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
              : 'border-[#b7f357]/30 bg-[#b7f357]/10 text-[#d9f99d]'
          }`}
        >
          {feedback.tone === 'error' ? (
            <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Honest authentication & encryption readiness gate */}
      {!authUser ? (
        <section className="rounded-xl border border-white/[0.08] bg-[#12151c] p-5 sm:p-6">
          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
            <div className="space-y-1.5">
              <h2 className="font-display text-base font-semibold text-[#f3f5f8]">
                Sign in to save encrypted provider connections
              </h2>
              <p className="max-w-2xl text-xs leading-5 text-[#9ca3af]">
                Credentials are encrypted server-side with AES-256-GCM envelope encryption and
                scoped strictly to authenticated workspace members. Manual modeling and AI intake
                remain fully usable without signing in.
              </p>
              {readiness && (
                <p className="pt-1 font-mono text-[11px] text-[#6b7280]">
                  Server status: database {readiness.databaseConfigured ? 'configured' : 'local-only'} ·
                  auth {readiness.authConfigured ? 'configured' : 'not configured'} ·
                  encryption {readiness.encryptionConfigured ? 'configured' : 'not configured'}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onNavigate('Account & Security')}
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#b7f357] px-4 py-2 text-xs font-semibold text-[#0b0e11] transition-colors hover:bg-[#c6f874] whitespace-nowrap shrink-0"
            >
              <ShieldCheck size={15} aria-hidden="true" />
              <span>Open Account &amp; Security</span>
            </button>
          </div>
        </section>
      ) : (
        <div className="grid gap-6 xl:grid-cols-12">
          {/* Workspace & Connect Form */}
          <section className="space-y-5 rounded-xl border border-white/[0.08] bg-[#12151c] p-5 xl:col-span-5 sm:p-6">
            <div>
              <h2 className="font-display text-base font-semibold text-[#f3f5f8]">
                Workspace &amp; New Connection
              </h2>
              <p className="mt-0.5 text-xs text-[#9ca3af]">
                Verify a read-only credential before encrypting it into the server vault.
              </p>
            </div>

            {workspaces.length === 0 ? (
              <form onSubmit={handleCreateWorkspace} className="space-y-3">
                <label htmlFor="ws-create-name" className="block text-xs font-medium text-[#d1d5db]">
                  Create your first workspace
                </label>
                <div className="flex gap-2">
                  <input
                    id="ws-create-name"
                    type="text"
                    value={newWorkspaceName}
                    onChange={(e) => setNewWorkspaceName(e.target.value)}
                    placeholder="e.g. Acme Engineering"
                    className="h-10 min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#0b0d12] px-3 text-sm text-[#f3f5f8] outline-none placeholder:text-[#6b7280] focus-visible:border-[#b7f357]"
                  />
                  <button
                    type="submit"
                    disabled={busyAction === 'create_ws'}
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#b7f357] px-3.5 text-xs font-semibold text-[#0b0e11] whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <Plus size={14} aria-hidden="true" />
                    <span>Create</span>
                  </button>
                </div>
              </form>
            ) : (
              <div>
                <label htmlFor="ws-select" className="block text-xs font-medium text-[#9ca3af]">
                  Active workspace
                </label>
                <select
                  id="ws-select"
                  value={selectedWorkspaceId}
                  onChange={(e) => setSelectedWorkspaceId(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-lg border border-white/[0.1] bg-[#0b0d12] px-3 text-sm text-[#f3f5f8] outline-none focus-visible:border-[#b7f357]"
                >
                  {workspaces.map((ws) => (
                    <option key={ws.id} value={ws.id}>
                      {ws.name} ({ws.role})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <form onSubmit={handleConnect} className="space-y-4 border-t border-white/[0.07] pt-4">
              <div>
                <label htmlFor="conn-provider" className="block text-xs font-medium text-[#d1d5db]">
                  Provider
                </label>
                <select
                  id="conn-provider"
                  value={formProvider}
                  onChange={(e) => setFormProvider(e.target.value as SupportedConnectionProvider)}
                  className="mt-1.5 h-10 w-full rounded-lg border border-white/[0.1] bg-[#0b0d12] px-3 text-sm text-[#f3f5f8] outline-none focus-visible:border-[#b7f357]"
                >
                  {PROVIDER_CAPABILITY_MATRIX.map((entry) => (
                    <option key={entry.provider} value={entry.provider}>
                      {entry.label}
                    </option>
                  ))}
                </select>
                <p className="mt-1.5 text-[11px] leading-4 text-[#6b7280]">
                  {selectedSpec.requiredPermissions}
                </p>
              </div>

              <div>
                <label htmlFor="conn-label" className="block text-xs font-medium text-[#d1d5db]">
                  Display label
                </label>
                <input
                  id="conn-label"
                  type="text"
                  value={formLabel}
                  onChange={(e) => setFormLabel(e.target.value)}
                  placeholder={`e.g. ${selectedSpec.label} Production`}
                  className="mt-1.5 h-10 w-full rounded-lg border border-white/[0.1] bg-[#0b0d12] px-3 text-sm text-[#f3f5f8] outline-none placeholder:text-[#6b7280] focus-visible:border-[#b7f357]"
                />
              </div>

              <div>
                <label htmlFor="conn-secret" className="block text-xs font-medium text-[#d1d5db]">
                  {selectedSpec.credentialLabel}
                </label>
                <input
                  id="conn-secret"
                  type="password"
                  autoComplete="off"
                  value={formCredential}
                  onChange={(e) => setFormCredential(e.target.value)}
                  placeholder="Paste read-only key or service account JSON"
                  className="mt-1.5 h-10 w-full rounded-lg border border-white/[0.1] bg-[#0b0d12] px-3 font-mono text-xs text-[#f3f5f8] outline-none placeholder:text-[#6b7280] focus-visible:border-[#b7f357]"
                />
                <p className="mt-1 text-[11px] text-[#6b7280]">
                  Never stored in browser storage, URLs, logs, or public reports.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleVerify}
                  disabled={busyAction !== null}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#171b24] px-3.5 py-2 text-xs font-medium text-[#e5e7eb] transition-colors hover:border-white/[0.22] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <KeyRound size={14} aria-hidden="true" />
                  <span>{busyAction === 'verify' ? 'Verifying...' : 'Verify key'}</span>
                </button>
                <button
                  type="submit"
                  disabled={busyAction !== null || !selectedWorkspaceId}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-[#b7f357] px-4 py-2 text-xs font-semibold text-[#0b0e11] transition-colors hover:bg-[#c6f874] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <ShieldCheck size={14} aria-hidden="true" />
                  <span>{busyAction === 'connect' ? 'Saving...' : 'Verify & connect'}</span>
                </button>
              </div>
            </form>
          </section>

          {/* Saved Connections List */}
          <section className="rounded-xl border border-white/[0.08] bg-[#12151c] p-5 xl:col-span-7 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-[#f3f5f8]">
                  Connected Accounts
                </h2>
                <p className="mt-0.5 text-xs text-[#9ca3af]">
                  Only masked fingerprints and sync metadata are returned to the browser.
                </p>
              </div>
              <span className="font-mono text-xs text-[#6b7280] tabular-nums">
                {connections.length} total
              </span>
            </div>

            {connections.length === 0 ? (
              <div className="mt-6 rounded-lg border border-dashed border-white/[0.1] px-5 py-10 text-center">
                <p className="text-sm font-medium text-[#d1d5db]">No connected provider accounts yet</p>
                <p className="mt-1 text-xs text-[#6b7280]">
                  Add an OpenAI Admin key, Anthropic Admin key, Mistral Enterprise key, or DeepSeek
                  balance key to start syncing real usage data.
                </p>
              </div>
            ) : (
              <div className="mt-4 divide-y divide-white/[0.07]">
                {connections.map((conn) => {
                  const runs = syncRunsByConn[conn.id] ?? []
                  return (
                    <div key={conn.id} className="py-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-[#f3f5f8]">{conn.displayLabel}</span>
                            <span className={`text-xs font-medium ${statusTextTone(conn.status)}`}>
                              {statusLabel(conn.status)}
                            </span>
                          </div>
                          <p className="mt-1 font-mono text-[11px] text-[#6b7280]">
                            {conn.provider} · {conn.keyFingerprint}
                            {conn.lastSyncedAt
                              ? ` · synced ${new Date(conn.lastSyncedAt).toLocaleString()}`
                              : ' · never synced'}
                          </p>
                          {conn.lastErrorCode && (
                            <p className="mt-1 text-[11px] text-rose-300">
                              Last error: {conn.lastErrorCode}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleSync(conn.id)}
                            disabled={busyAction !== null || conn.status === 'disconnected'}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#171b24] px-3 py-1.5 text-xs font-medium text-[#e5e7eb] hover:border-[#b7f357]/40 hover:text-[#b7f357] disabled:opacity-40 whitespace-nowrap shrink-0"
                          >
                            <RefreshCw
                              size={13}
                              className={busyAction === `sync:${conn.id}` ? 'animate-spin' : ''}
                              aria-hidden="true"
                            />
                            <span>Sync</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleRuns(conn.id)}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#171b24] px-3 py-1.5 text-xs font-medium text-[#d1d5db] hover:text-white whitespace-nowrap shrink-0"
                          >
                            <History size={13} aria-hidden="true" />
                            <span>Runs</span>
                          </button>
                          {conn.status !== 'disconnected' && (
                            <button
                              type="button"
                              onClick={() => handleDisconnect(conn.id, conn.displayLabel)}
                              disabled={busyAction !== null}
                              aria-label={`Disconnect ${conn.displayLabel}`}
                              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-rose-500/20 bg-rose-500/[0.08] px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/15 disabled:opacity-40 whitespace-nowrap shrink-0"
                            >
                              <Trash2 size={13} aria-hidden="true" />
                              <span>Disconnect</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {expandedRunsConnId === conn.id && (
                        <div className="mt-3 rounded-lg border border-white/[0.07] bg-[#0b0d12] p-3">
                          {runs.length === 0 ? (
                            <p className="text-xs text-[#6b7280]">No sync runs recorded yet.</p>
                          ) : (
                            <ul className="space-y-1.5 font-mono text-[11px] text-[#9ca3af] tabular-nums">
                              {runs.map((run) => (
                                <li key={run.id} className="flex flex-wrap items-center justify-between gap-2">
                                  <span>
                                    {run.stream} · {run.status} · {run.recordsFetched} fetched /{' '}
                                    {run.recordsUpserted} saved
                                  </span>
                                  <span className="text-[#6b7280]">
                                    {new Date(run.createdAt).toLocaleString()}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Official Provider Capability Matrix — ALWAYS visible and honest */}
      <section className="rounded-xl border border-white/[0.08] bg-[#12151c] p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-[#f3f5f8]">
              Verified Official Provider Capabilities
            </h2>
            <p className="mt-0.5 text-xs text-[#9ca3af]">
              No undocumented endpoints, scraped billing dashboards, or fabricated cost figures.
            </p>
          </div>
          <span className="text-[11px] text-[#6b7280]">
            Together AI: manual / AI intake only (no usage API verified)
          </span>
        </div>

        {/* Mobile stacked cards (zero horizontal clipping on 390px viewports) */}
        <div className="mt-4 divide-y divide-white/[0.07] md:hidden">
          {PROVIDER_CAPABILITY_MATRIX.map((spec) => (
            <div key={spec.provider} className="space-y-2 py-4 text-xs">
              <div className="flex items-start justify-between gap-3">
                <span className="font-medium text-[#f3f5f8]">{spec.label}</span>
                <span className="font-medium whitespace-nowrap">
                  {spec.actualCostAvailable === 'yes' ? (
                    <span className="text-[#b7f357]">Actual USD</span>
                  ) : spec.actualCostAvailable === 'via_gcp_bigquery' ? (
                    <span className="text-[#d1d5db]">BigQuery</span>
                  ) : spec.actualCostAvailable === 'enterprise_monthly_only' ? (
                    <span className="text-amber-300">Monthly</span>
                  ) : (
                    <span className="text-[#6b7280]">No cost API</span>
                  )}
                </span>
              </div>
              <p className="text-[#9ca3af] leading-5">{spec.requiredPermissions}</p>
              <p className="text-[11px] text-[#6b7280] leading-4">{spec.restrictions[0]}</p>
              <div className="flex items-center justify-between pt-1">
                <span className="text-[11px] text-[#d1d5db]">
                  Usage:{' '}
                  {spec.capabilities.usageApi
                    ? 'Supported'
                    : spec.capabilities.balanceOnly
                      ? 'Balance only'
                      : 'Via BigQuery'}
                </span>
                <a
                  href={spec.revocationUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-[#8b7cf6] hover:underline"
                >
                  <span>Key settings</span>
                  <ExternalLink size={11} aria-hidden="true" />
                </a>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop & tablet table */}
        <div className="mt-5 hidden overflow-x-auto md:block">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-white/[0.08] text-[11px] font-medium uppercase tracking-wider text-[#6b7280]">
                <th scope="col" className="pb-3 pr-4">Provider</th>
                <th scope="col" className="pb-3 pr-4">Usage API</th>
                <th scope="col" className="pb-3 pr-4">Actual Cost</th>
                <th scope="col" className="pb-3 pr-4">Required Key Scope</th>
                <th scope="col" className="pb-3">Known Limits</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {PROVIDER_CAPABILITY_MATRIX.map((spec) => (
                <tr key={spec.provider} className="align-top">
                  <td className="py-4 pr-4">
                    <div className="font-medium text-[#f3f5f8]">{spec.label}</div>
                    <a
                      href={spec.revocationUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-flex items-center gap-1 text-[11px] text-[#8b7cf6] hover:underline"
                    >
                      <span>Key settings</span>
                      <ExternalLink size={11} aria-hidden="true" />
                    </a>
                  </td>
                  <td className="py-4 pr-4 text-[#d1d5db]">
                    {spec.capabilities.usageApi
                      ? 'Supported'
                      : spec.capabilities.balanceOnly
                        ? 'Balance only'
                        : 'Via BigQuery'}
                  </td>
                  <td className="py-4 pr-4 font-medium">
                    {spec.actualCostAvailable === 'yes' ? (
                      <span className="text-[#b7f357]">Yes (USD)</span>
                    ) : spec.actualCostAvailable === 'via_gcp_bigquery' ? (
                      <span className="text-[#d1d5db]">Via GCP BigQuery</span>
                    ) : spec.actualCostAvailable === 'enterprise_monthly_only' ? (
                      <span className="text-amber-300">Enterprise monthly</span>
                    ) : (
                      <span className="text-[#6b7280]">Unavailable</span>
                    )}
                  </td>
                  <td className="py-4 pr-4 text-[#9ca3af] max-w-[260px]">
                    {spec.requiredPermissions}
                  </td>
                  <td className="py-4 text-[#9ca3af] max-w-[260px]">
                    {spec.restrictions[0]}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
