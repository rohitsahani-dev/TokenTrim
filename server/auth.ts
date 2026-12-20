import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Request, RequestHandler } from 'express'

export type WorkspaceRole = 'owner' | 'admin' | 'member' | 'viewer'

const ROLE_RANK: Record<WorkspaceRole, number> = {
  viewer: 1,
  member: 2,
  admin: 3,
  owner: 4,
}

export interface AuthenticatedUser {
  id: string
  email: string | null
  accessToken: string
}

export interface RequestWithAuth extends Request {
  authUser?: AuthenticatedUser
  workspaceRole?: WorkspaceRole
}

export type TokenVerifier = (accessToken: string) => Promise<AuthenticatedUser | null>

export function createSupabaseTokenVerifier(
  supabaseUrl: string,
  anonOrServiceKey: string,
  clientOverride?: SupabaseClient,
): TokenVerifier {
  const client =
    clientOverride ??
    createClient(supabaseUrl, anonOrServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })

  return async (accessToken: string): Promise<AuthenticatedUser | null> => {
    const trimmed = accessToken.trim()
    if (!trimmed) return null
    try {
      const { data, error } = await client.auth.getUser(trimmed)
      if (error || !data?.user?.id) return null
      return {
        id: data.user.id,
        email: data.user.email ?? null,
        accessToken: trimmed,
      }
    } catch {
      return null
    }
  }
}

export function extractBearerToken(req: Request): string | null {
  const header = req.get('authorization')
  if (!header) return null
  const match = header.match(/^Bearer\s+(.+)$/i)
  const token = match?.[1]?.trim()
  return token && token.length > 0 ? token : null
}

/**
 * Real server-side authentication middleware.
 * Never fabricates sessions or falls back to an unauthenticated default user.
 */
export function createRequireAuthMiddleware(verifier: TokenVerifier | null): RequestHandler {
  return async (req: RequestWithAuth, res, next) => {
    if (!verifier) {
      res.status(503).json({
        ok: false,
        code: 'AUTH_NOT_CONFIGURED',
        error:
          'User authentication is not configured on this server. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (plus VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY for browser sign-in).',
      })
      return
    }

    const token = extractBearerToken(req)
    if (!token) {
      res.status(401).json({
        ok: false,
        code: 'UNAUTHORIZED',
        error: 'Authentication required. Sign in to access workspace connections and synced usage.',
      })
      return
    }

    const user = await verifier(token)
    if (!user) {
      res.status(401).json({
        ok: false,
        code: 'UNAUTHORIZED',
        error: 'Invalid or expired session token. Please sign in again.',
      })
      return
    }

    req.authUser = user
    next()
  }
}

export type WorkspaceRoleLookup = (
  userId: string,
  workspaceId: string,
) => Promise<WorkspaceRole | null>

export function hasRequiredRole(
  actualRole: WorkspaceRole | null,
  minimumRole: WorkspaceRole,
): boolean {
  if (!actualRole) return false
  return ROLE_RANK[actualRole] >= ROLE_RANK[minimumRole]
}

export function createRequireWorkspaceRoleMiddleware(
  lookupRole: WorkspaceRoleLookup,
  minimumRole: WorkspaceRole,
  extractWorkspaceId: (req: Request) => string | null,
): RequestHandler {
  return async (req: RequestWithAuth, res, next) => {
    const userId = req.authUser?.id
    if (!userId) {
      res.status(401).json({
        ok: false,
        code: 'UNAUTHORIZED',
        error: 'Authentication required.',
      })
      return
    }

    const workspaceId = extractWorkspaceId(req)
    if (!workspaceId || !/^[0-9a-f-]{36}$/i.test(workspaceId)) {
      res.status(400).json({
        ok: false,
        code: 'INVALID_WORKSPACE_ID',
        error: 'A valid workspaceId UUID is required.',
      })
      return
    }

    const role = await lookupRole(userId, workspaceId)
    if (!hasRequiredRole(role, minimumRole)) {
      res.status(403).json({
        ok: false,
        code: 'FORBIDDEN',
        error: 'You do not have permission to access this workspace resource.',
      })
      return
    }

    req.workspaceRole = role ?? undefined
    next()
  }
}
