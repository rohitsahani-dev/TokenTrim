import { useEffect, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { AlertTriangle, CheckCircle2, KeyRound, Lock, LogOut, ShieldCheck } from 'lucide-react'
import {
  fetchServerReadiness,
  isBrowserAuthConfigured,
  signInWithEmailPassword,
  signOutAuth,
  signUpWithEmailPassword,
  subscribeAuthState,
  type ServerReadinessSnapshot,
} from '../../lib/authApi'

function boolText(value: boolean | undefined): string {
  if (value === undefined) return 'Checking...'
  return value ? 'Configured' : 'Not configured'
}

export function AccountSecurityView() {
  const [authUser, setAuthUser] = useState<User | null>(null)
  const [readiness, setReadiness] = useState<ServerReadinessSnapshot | null>(null)
  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  const browserAuthReady = isBrowserAuthConfigured()

  useEffect(() => {
    const unsub = subscribeAuthState(setAuthUser)
    void fetchServerReadiness().then(setReadiness)
    return unsub
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!email.trim() || !password) {
      setFeedback({ tone: 'error', text: 'Enter both email address and password.' })
      return
    }
    setSubmitting(true)
    setFeedback(null)

    if (mode === 'signin') {
      const res = await signInWithEmailPassword(email.trim(), password)
      setSubmitting(false)
      if (!res.ok) {
        setFeedback({ tone: 'error', text: res.error })
        return
      }
      setPassword('')
      setFeedback({ tone: 'ok', text: `Signed in as ${res.user.email ?? 'member'}.` })
      return
    }

    const res = await signUpWithEmailPassword(email.trim(), password)
    setSubmitting(false)
    if (!res.ok) {
      setFeedback({ tone: 'error', text: res.error })
      return
    }
    setPassword('')
    setFeedback({
      tone: 'ok',
      text: res.needsConfirmation
        ? 'Account created. Check your inbox to confirm your email before signing in.'
        : 'Account created and signed in.',
    })
  }

  const handleSignOut = async () => {
    await signOutAuth()
    setFeedback({ tone: 'ok', text: 'Signed out. Session token cleared from memory.' })
  }

  return (
    <div className="space-y-6">
      <section>
        <p className="text-xs font-medium uppercase tracking-wider text-[#8b7cf6]">
          Authentication &amp; Vault Status
        </p>
        <h1 className="font-display mt-1 text-2xl font-bold tracking-tight text-[#f3f5f8] text-balance sm:text-3xl">
          Account &amp; Security
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-6 text-[#9ca3af]">
          Manage your Supabase Auth session for multi-tenant workspaces and encrypted provider
          connections. Local workload modeling and reports work with no account required.
        </p>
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

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Real Supabase Auth Panel */}
        <section className="rounded-xl border border-white/[0.08] bg-[#12151c] p-5 lg:col-span-6 sm:p-6">
          <div className="flex items-center gap-2.5">
            <Lock size={17} className="text-[#b7f357]" aria-hidden="true" />
            <h2 className="font-display text-base font-semibold text-[#f3f5f8]">
              Workspace Session
            </h2>
          </div>

          {!browserAuthReady ? (
            <div className="mt-4 rounded-lg border border-amber-400/20 bg-amber-500/[0.06] p-4 text-xs leading-5 text-amber-200">
              <p className="font-medium">Browser authentication is not configured yet.</p>
              <p className="mt-1.5 text-amber-100/80">
                To enable real workspace sign-in, set{' '}
                <code className="font-mono">VITE_SUPABASE_URL</code> and{' '}
                <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> in the environment and
                apply <code className="font-mono">supabase/migrations/002_hybrid_usage_intelligence.sql</code>.{' '}
                TokenTrim never simulates a fake login.
              </p>
            </div>
          ) : authUser ? (
            <div className="mt-5 space-y-4">
              <div className="rounded-lg border border-white/[0.08] bg-[#0b0d12] p-4">
                <p className="text-xs text-[#6b7280]">Signed in email</p>
                <p className="mt-0.5 text-sm font-medium text-[#f3f5f8]">
                  {authUser.email ?? 'Authenticated user'}
                </p>
                <p className="mt-2 font-mono text-[11px] text-[#6b7280]">
                  Session stored strictly in tab memory (not localStorage).
                </p>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/[0.12] bg-[#171b24] px-4 py-2 text-xs font-medium text-[#f3f5f8] hover:border-rose-400/40 hover:text-rose-200 whitespace-nowrap shrink-0"
              >
                <LogOut size={14} aria-hidden="true" />
                <span>Sign out</span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              <div role="tablist" aria-label="Authentication mode" className="inline-flex gap-1 rounded-lg border border-white/[0.08] bg-[#0b0d12] p-1">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signin'}
                  onClick={() => setMode('signin')}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                    mode === 'signin' ? 'bg-[#171b24] text-[#f3f5f8]' : 'text-[#6b7280]'
                  }`}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signup'}
                  onClick={() => setMode('signup')}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                    mode === 'signup' ? 'bg-[#171b24] text-[#f3f5f8]' : 'text-[#6b7280]'
                  }`}
                >
                  Create account
                </button>
              </div>

              <div>
                <label htmlFor="auth-email" className="block text-xs font-medium text-[#d1d5db]">
                  Work email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-lg border border-white/[0.1] bg-[#0b0d12] px-3 text-sm text-[#f3f5f8] outline-none focus-visible:border-[#b7f357]"
                />
              </div>

              <div>
                <label htmlFor="auth-password" className="block text-xs font-medium text-[#d1d5db]">
                  Password
                </label>
                <input
                  id="auth-password"
                  type="password"
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-lg border border-white/[0.1] bg-[#0b0d12] px-3 text-sm text-[#f3f5f8] outline-none focus-visible:border-[#b7f357]"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#b7f357] px-4 py-2 text-xs font-semibold text-[#0b0e11] hover:bg-[#c6f874] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <KeyRound size={14} aria-hidden="true" />
                <span>{submitting ? 'Please wait...' : mode === 'signin' ? 'Sign in' : 'Create account'}</span>
              </button>
            </form>
          )}
        </section>

        {/* Security & Server Readiness Summary (zero secrets) */}
        <section className="rounded-xl border border-white/[0.08] bg-[#12151c] p-5 lg:col-span-6 sm:p-6">
          <div className="flex items-center gap-2.5">
            <ShieldCheck size={17} className="text-[#8b7cf6]" aria-hidden="true" />
            <h2 className="font-display text-base font-semibold text-[#f3f5f8]">
              Security &amp; Deployment Readiness
            </h2>
          </div>

          <dl className="mt-4 divide-y divide-white/[0.06] text-xs">
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-[#9ca3af]">Persistence mode</dt>
              <dd className="font-mono text-[#f3f5f8]">{readiness?.storageMode ?? 'Checking...'}</dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-[#9ca3af]">Database reachable</dt>
              <dd className={readiness?.databaseReachable ? 'text-[#b7f357]' : 'text-[#9ca3af]'}>
                {readiness === null ? 'Checking...' : readiness.databaseReachable ? 'Yes' : 'No'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-[#9ca3af]">Server auth verification</dt>
              <dd className={readiness?.authConfigured ? 'text-[#b7f357]' : 'text-amber-300'}>
                {boolText(readiness?.authConfigured)}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-[#9ca3af]">AES-256-GCM vault keyring</dt>
              <dd className={readiness?.encryptionConfigured ? 'text-[#b7f357]' : 'text-amber-300'}>
                {boolText(readiness?.encryptionConfigured)}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-[#9ca3af]">Gemini AI intake key</dt>
              <dd className={readiness?.aiConfigured ? 'text-[#b7f357]' : 'text-amber-300'}>
                {boolText(readiness?.aiConfigured)}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-[#9ca3af]">Scheduled sync secret</dt>
              <dd className={readiness?.schedulerConfigured ? 'text-[#b7f357]' : 'text-[#9ca3af]'}>
                {boolText(readiness?.schedulerConfigured)}
              </dd>
            </div>
          </dl>

          <p className="mt-4 text-[11px] leading-5 text-[#6b7280]">
            Public share links (<code className="font-mono">/r/:id</code>) use a strict snapshot
            allowlist and never include credentials, connection metadata, sync logs, or lead email
            addresses.
          </p>
        </section>
      </div>
    </div>
  )
}
