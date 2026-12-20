import { createClient, type Session, type SupabaseClient, type User } from '@supabase/supabase-js'
import type {
  BalanceSnapshot,
  ProviderCapabilitySpec,
  ProviderConnectionSummary,
  ProviderCostBucket,
  ProviderUsageBucket,
  SupportedConnectionProvider,
  SyncRunRecord,
} from '../types/usageIntelligence'

export interface WorkspaceSummary {
  id: string
  name: string
  role: 'owner' | 'admin' | 'member' | 'viewer'
  createdAt: string
  updatedAt: string
}

export interface ServerReadinessSnapshot {
  ok: boolean
  storageMode: string
  databaseConfigured: boolean
  databaseReachable: boolean
  authConfigured: boolean
  encryptionConfigured: boolean
  aiConfigured: boolean
  schedulerConfigured: boolean
}

export interface ApiErrorResult {
  ok: false
  code?: string
  error: string
  status: number
}

const supabaseUrl =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_URL
    ? String(import.meta.env.VITE_SUPABASE_URL).trim()
    : ''
const supabaseAnonKey =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_ANON_KEY
    ? String(import.meta.env.VITE_SUPABASE_ANON_KEY).trim()
    : ''

export function isBrowserAuthConfigured(): boolean {
  return Boolean(supabaseUrl && supabaseAnonKey)
}

let browserClient: SupabaseClient | null = null
let inMemorySession: Session | null = null
const authListeners = new Set<(user: User | null) => void>()

function getBrowserSupabaseClient(): SupabaseClient | null {
  if (!isBrowserAuthConfigured()) return null
  if (!browserClient) {
    browserClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        // Keep session strictly in memory — avoid storing bearer JWTs in localStorage
        persistSession: false,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    })
  }
  return browserClient
}

function notifyAuthListeners() {
  const user = inMemorySession?.user ?? null
  for (const listener of authListeners) {
    listener(user)
  }
}

export function subscribeAuthState(listener: (user: User | null) => void): () => void {
  authListeners.add(listener)
  listener(inMemorySession?.user ?? null)
  return () => {
    authListeners.delete(listener)
  }
}

export function getCurrentAuthUser(): User | null {
  return inMemorySession?.user ?? null
}

export function getCurrentAccessToken(): string | null {
  return inMemorySession?.access_token ?? null
}

export async function signInWithEmailPassword(
  email: string,
  password: string,
): Promise<{ ok: true; user: User } | { ok: false; error: string }> {
  const client = getBrowserSupabaseClient()
  if (!client) {
    return {
      ok: false,
      error:
        'Browser sign-in is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
    }
  }
  const { data, error } = await client.auth.signInWithPassword({ email, password })
  if (error || !data.session || !data.user) {
    return { ok: false, error: error?.message ?? 'Sign-in failed.' }
  }
  inMemorySession = data.session
  notifyAuthListeners()
  return { ok: true, user: data.user }
}

export async function signUpWithEmailPassword(
  email: string,
  password: string,
): Promise<{ ok: true; needsConfirmation: boolean; user: User | null } | { ok: false; error: string }> {
  const client = getBrowserSupabaseClient()
  if (!client) {
    return {
      ok: false,
      error:
        'Browser sign-up is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
    }
  }
  const { data, error } = await client.auth.signUp({ email, password })
  if (error) {
    return { ok: false, error: error.message }
  }
  if (data.session) {
    inMemorySession = data.session
    notifyAuthListeners()
    return { ok: true, needsConfirmation: false, user: data.user }
  }
  return { ok: true, needsConfirmation: true, user: data.user }
}

export async function signOutAuth(): Promise<void> {
  const client = getBrowserSupabaseClient()
  inMemorySession = null
  notifyAuthListeners()
  if (client) {
    try {
      await client.auth.signOut()
    } catch {
      // Session already cleared in memory
    }
  }
}

async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
  requireToken = true,
): Promise<{ ok: true; data: T } | ApiErrorResult> {
  const headers = new Headers(init.headers)
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  if (requireToken) {
    const token = getCurrentAccessToken()
    if (!token) {
      return {
        ok: false,
        status: 401,
        code: 'UNAUTHORIZED',
        error: 'Sign in on the Account & Security page to access workspace connections.',
      }
    }
    headers.set('Authorization', `Bearer ${token}`)
  }

  try {
    const res = await fetch(path, { ...init, headers })
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        code: typeof json.code === 'string' ? json.code : undefined,
        error:
          typeof json.error === 'string'
            ? json.error
            : `Request failed with status ${res.status}.`,
      }
    }
    return { ok: true, data: json as T }
  } catch {
    return {
      ok: false,
      status: 0,
      code: 'NETWORK_ERROR',
      error: 'Unable to reach TokenTrim API right now.',
    }
  }
}

export async function fetchServerReadiness(): Promise<ServerReadinessSnapshot | null> {
  const res = await apiRequest<ServerReadinessSnapshot>('/api/ready', {}, false)
  return res.ok ? res.data : null
}

export async function fetchProviderCapabilities(): Promise<ProviderCapabilitySpec[] | null> {
  const res = await apiRequest<{ ok: true; providers: ProviderCapabilitySpec[] }>(
    '/api/providers/capabilities',
    {},
    false,
  )
  return res.ok ? res.data.providers : null
}

export async function fetchWorkspaces() {
  return apiRequest<{ ok: true; workspaces: WorkspaceSummary[] }>('/api/workspaces')
}

export async function createWorkspace(name: string) {
  return apiRequest<{ ok: true; workspace: WorkspaceSummary }>('/api/workspaces', {
    method: 'POST',
    body: JSON.stringify({ name }),
  })
}

export async function verifyProviderCredential(
  provider: SupportedConnectionProvider,
  credential: string,
) {
  return apiRequest<{
    ok: true
    provider: SupportedConnectionProvider
    keyFingerprint: string
    externalAccountRef: string | null
    note: string | null
  }>('/api/connections/verify', {
    method: 'POST',
    body: JSON.stringify({ provider, credential }),
  })
}

export async function fetchWorkspaceConnections(workspaceId: string) {
  return apiRequest<{ ok: true; connections: ProviderConnectionSummary[] }>(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/connections`,
  )
}

export async function createWorkspaceConnection(
  workspaceId: string,
  input: { provider: SupportedConnectionProvider; displayLabel: string; credential: string },
) {
  return apiRequest<{ ok: true; connection: ProviderConnectionSummary; note: string | null }>(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/connections`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  )
}

export async function disconnectWorkspaceConnection(workspaceId: string, connectionId: string) {
  return apiRequest<{ ok: true; disconnected: boolean }>(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/connections/${encodeURIComponent(connectionId)}`,
    { method: 'DELETE' },
  )
}

export async function triggerWorkspaceConnectionSync(workspaceId: string, connectionId: string) {
  return apiRequest<{ ok: boolean; syncRun: SyncRunRecord | null }>(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/connections/${encodeURIComponent(connectionId)}/sync`,
    { method: 'POST' },
  )
}

export async function fetchConnectionSyncRuns(workspaceId: string, connectionId: string) {
  return apiRequest<{ ok: true; syncRuns: SyncRunRecord[] }>(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/connections/${encodeURIComponent(connectionId)}/sync-runs`,
  )
}

export async function fetchWorkspaceUsageSummary(workspaceId: string) {
  return apiRequest<{
    ok: true
    usageBuckets: ProviderUsageBucket[]
    costBuckets: ProviderCostBucket[]
    balanceSnapshots: BalanceSnapshot[]
  }>(`/api/workspaces/${encodeURIComponent(workspaceId)}/usage/summary`)
}
