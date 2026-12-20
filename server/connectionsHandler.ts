import type { SupabaseClient } from '@supabase/supabase-js'
import express, { type Express, type Request } from 'express'
import { z } from 'zod'
import {
  PROVIDER_CAPABILITY_MATRIX,
  type BalanceSnapshot,
  type ProviderConnectionSummary,
  type ProviderCostBucket,
  type ProviderUsageBucket,
  type SupportedConnectionProvider,
  type SyncRunRecord,
} from '../src/types/usageIntelligence.ts'
import {
  createRequireAuthMiddleware,
  createRequireWorkspaceRoleMiddleware,
  type RequestWithAuth,
  type TokenVerifier,
  type WorkspaceRole,
} from './auth.ts'
import type { FetchLike } from './connectors/types.ts'
import { ConnectorError } from './connectors/types.ts'
import {
  decryptSecretEnvelope,
  encryptSecretEnvelope,
  maskKeyFingerprint,
  safeTimingEqual,
  sha256Hex,
  type EnvelopeEncryptedPayload,
  type Keyring,
} from './crypto.ts'
import { createPersistentRateLimiter } from './persistentGuards.ts'
import {
  computeIncrementalSyncWindow,
  getConnectorForProvider,
  runProviderSync,
} from './syncEngine.ts'

const supportedProviderSchema = z.enum([
  'openai',
  'anthropic',
  'google',
  'mistral',
  'deepseek',
])

const createWorkspaceSchema = z.object({
  name: z.string().trim().min(1, 'Workspace name is required.').max(120),
})

const verifyConnectionSchema = z.object({
  provider: supportedProviderSchema,
  credential: z.string().trim().min(8, 'Credential is required.').max(16_384),
})

const createConnectionSchema = z.object({
  provider: supportedProviderSchema,
  displayLabel: z.string().trim().min(1, 'Display label is required.').max(80),
  credential: z.string().trim().min(8, 'Credential is required.').max(16_384),
})

const UUID_REGEX = /^[0-9a-f-]{36}$/i

export interface ConnectionsRoutesOptions {
  supabaseClient: SupabaseClient | null
  tokenVerifier: TokenVerifier | null
  keyring: Keyring | null
  internalSyncSecret?: string | null
  fetchImpl?: FetchLike
}

function getSpec(provider: SupportedConnectionProvider) {
  return PROVIDER_CAPABILITY_MATRIX.find((entry) => entry.provider === provider)!
}

function byteaToBuffer(raw: unknown): Buffer {
  if (Buffer.isBuffer(raw)) return raw
  if (raw instanceof Uint8Array) return Buffer.from(raw)
  if (typeof raw === 'string') {
    if (raw.startsWith('\\x')) {
      return Buffer.from(raw.slice(2), 'hex')
    }
    return Buffer.from(raw, 'base64')
  }
  throw new Error('Unsupported binary column encoding.')
}

function bufferToByteaHex(buf: Buffer): string {
  return `\\x${buf.toString('hex')}`
}

function mapConnectionRow(row: Record<string, unknown>): ProviderConnectionSummary {
  const provider = String(row.provider) as SupportedConnectionProvider
  const spec = getSpec(provider)
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    provider,
    displayLabel: String(row.display_label),
    authType: String(row.auth_type) as ProviderConnectionSummary['authType'],
    keyFingerprint: String(row.key_fingerprint),
    externalAccountRef:
      typeof row.external_account_ref === 'string' ? row.external_account_ref : null,
    capabilities:
      row.capabilities && typeof row.capabilities === 'object'
        ? { ...spec.capabilities, ...(row.capabilities as Record<string, boolean>) }
        : spec.capabilities,
    status: String(row.status) as ProviderConnectionSummary['status'],
    lastVerifiedAt:
      typeof row.last_verified_at === 'string' ? row.last_verified_at : null,
    lastSyncedAt: typeof row.last_synced_at === 'string' ? row.last_synced_at : null,
    lastErrorCode: typeof row.last_error_code === 'string' ? row.last_error_code : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }
}

function mapSyncRunRow(row: Record<string, unknown>): SyncRunRecord {
  return {
    id: String(row.id),
    connectionId: String(row.connection_id),
    workspaceId: String(row.workspace_id),
    runType: String(row.run_type) as SyncRunRecord['runType'],
    stream: String(row.stream) as SyncRunRecord['stream'],
    windowStart: String(row.window_start),
    windowEnd: String(row.window_end),
    status: String(row.status) as SyncRunRecord['status'],
    pageCursor: typeof row.page_cursor === 'string' ? row.page_cursor : null,
    recordsFetched: Number(row.records_fetched ?? 0),
    recordsUpserted: Number(row.records_upserted ?? 0),
    attemptCount: Number(row.attempt_count ?? 0),
    errorCode: typeof row.error_code === 'string' ? row.error_code : null,
    errorSummary: typeof row.error_summary === 'string' ? row.error_summary : null,
    startedAt: typeof row.started_at === 'string' ? row.started_at : null,
    finishedAt: typeof row.finished_at === 'string' ? row.finished_at : null,
    createdAt: String(row.created_at),
  }
}

function mapUsageBucketRow(row: Record<string, unknown>): ProviderUsageBucket {
  return {
    id: String(row.id),
    connectionId: String(row.connection_id),
    provider: String(row.provider) as SupportedConnectionProvider,
    periodStart: String(row.period_start),
    periodEnd: String(row.period_end),
    granularity: String(row.granularity) as ProviderUsageBucket['granularity'],
    rawModelId: typeof row.raw_model_id === 'string' ? row.raw_model_id : null,
    resolvedCatalogId:
      typeof row.resolved_catalog_id === 'string' ? row.resolved_catalog_id : null,
    externalScopeKey: String(row.external_scope_key ?? ''),
    serviceTier: String(row.service_tier ?? ''),
    isBatch: typeof row.is_batch === 'boolean' ? row.is_batch : null,
    requests: row.requests === null || row.requests === undefined ? null : Number(row.requests),
    inputTokens:
      row.input_tokens === null || row.input_tokens === undefined
        ? null
        : Number(row.input_tokens),
    uncachedInputTokens:
      row.uncached_input_tokens === null || row.uncached_input_tokens === undefined
        ? null
        : Number(row.uncached_input_tokens),
    cachedInputTokens:
      row.cached_input_tokens === null || row.cached_input_tokens === undefined
        ? null
        : Number(row.cached_input_tokens),
    cacheWriteTokens:
      row.cache_write_tokens === null || row.cache_write_tokens === undefined
        ? null
        : Number(row.cache_write_tokens),
    outputTokens:
      row.output_tokens === null || row.output_tokens === undefined
        ? null
        : Number(row.output_tokens),
    calculatedEstimatedCostUsd:
      row.calculated_estimated_cost_usd === null ||
      row.calculated_estimated_cost_usd === undefined
        ? null
        : Number(row.calculated_estimated_cost_usd),
    completeness: String(row.completeness) as ProviderUsageBucket['completeness'],
    idempotencyKey: String(row.idempotency_key),
    syncedAt: String(row.synced_at),
  }
}

function mapCostBucketRow(row: Record<string, unknown>): ProviderCostBucket {
  return {
    id: String(row.id),
    connectionId: String(row.connection_id),
    provider: String(row.provider) as SupportedConnectionProvider,
    periodStart: String(row.period_start),
    periodEnd: String(row.period_end),
    lineItem: String(row.line_item ?? ''),
    rawModelId: typeof row.raw_model_id === 'string' ? row.raw_model_id : null,
    externalScopeKey: String(row.external_scope_key ?? ''),
    currency: String(row.currency),
    reportedAmount: Number(row.reported_amount),
    reportedAmountUsd:
      row.reported_amount_usd === null || row.reported_amount_usd === undefined
        ? null
        : Number(row.reported_amount_usd),
    completeness: String(row.completeness) as ProviderCostBucket['completeness'],
    idempotencyKey: String(row.idempotency_key),
    syncedAt: String(row.synced_at),
  }
}

function mapBalanceSnapshotRow(row: Record<string, unknown>): BalanceSnapshot {
  return {
    id: String(row.id),
    connectionId: String(row.connection_id),
    provider: String(row.provider) as SupportedConnectionProvider,
    currency: String(row.currency),
    isAvailable: Boolean(row.is_available),
    totalBalance: Number(row.total_balance),
    grantedBalance:
      row.granted_balance === null || row.granted_balance === undefined
        ? null
        : Number(row.granted_balance),
    toppedUpBalance:
      row.topped_up_balance === null || row.topped_up_balance === undefined
        ? null
        : Number(row.topped_up_balance),
    capturedAt: String(row.captured_at),
  }
}

function connectorFailureStatus(code: ConnectorError['code']): number {
  switch (code) {
    case 'INVALID_CREDENTIAL':
      return 401
    case 'INSUFFICIENT_PERMISSIONS':
      return 403
    case 'UNSUPPORTED_CAPABILITY':
      return 400
    case 'RATE_LIMITED':
      return 429
    case 'TIMEOUT':
      return 504
    default:
      return 502
  }
}

export function registerConnectionRoutes(app: Express, options: ConnectionsRoutesOptions) {
  const { supabaseClient, tokenVerifier, keyring, fetchImpl } = options
  const requireAuth = createRequireAuthMiddleware(tokenVerifier)

  const lookupRole = async (userId: string, workspaceId: string): Promise<WorkspaceRole | null> => {
    if (!supabaseClient) return null
    const { data, error } = await supabaseClient
      .from('workspace_members')
      .select('role')
      .eq('workspace_id', workspaceId)
      .eq('user_id', userId)
      .maybeSingle<{ role: WorkspaceRole }>()
    if (error || !data?.role) return null
    return data.role
  }

  const fromParam = (req: Request): string | null => {
    const raw = req.params.workspaceId
    return typeof raw === 'string' ? raw : null
  }

  const requireViewer = createRequireWorkspaceRoleMiddleware(lookupRole, 'viewer', fromParam)
  const requireMember = createRequireWorkspaceRoleMiddleware(lookupRole, 'member', fromParam)
  const requireAdmin = createRequireWorkspaceRoleMiddleware(lookupRole, 'admin', fromParam)

  const connectionVerifyLimiter = createPersistentRateLimiter({
    client: supabaseClient,
    namespace: 'conn_verify',
    maxRequests: 15,
    windowSeconds: 300,
    errorCode: 'RATE_LIMITED',
  })

  const syncTriggerLimiter = createPersistentRateLimiter({
    client: supabaseClient,
    namespace: 'conn_sync',
    maxRequests: 20,
    windowSeconds: 300,
    errorCode: 'RATE_LIMITED',
  })

  // Public read-only capability matrix (non-secret metadata)
  app.get('/api/providers/capabilities', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=300')
    res.status(200).json({
      ok: true,
      providers: PROVIDER_CAPABILITY_MATRIX,
    })
  })

  // List authenticated user's workspaces
  app.get('/api/workspaces', requireAuth, async (req: RequestWithAuth, res) => {
    if (!supabaseClient || !req.authUser) {
      res.status(503).json({
        ok: false,
        code: 'DB_NOT_CONFIGURED',
        error: 'Database persistence is not configured on this server.',
      })
      return
    }

    const { data: memberships, error: memError } = await supabaseClient
      .from('workspace_members')
      .select('workspace_id, role')
      .eq('user_id', req.authUser.id)

    if (memError) {
      res.status(500).json({ ok: false, code: 'DB_ERROR', error: 'Unable to load workspaces.' })
      return
    }

    const ids = (memberships ?? []).map((m) => String(m.workspace_id))
    if (ids.length === 0) {
      res.status(200).json({ ok: true, workspaces: [] })
      return
    }

    const roleById = new Map<string, string>(
      (memberships ?? []).map((m) => [String(m.workspace_id), String(m.role)]),
    )

    const { data: rows, error: wsError } = await supabaseClient
      .from('workspaces')
      .select('id, name, created_at, updated_at')
      .in('id', ids)
      .order('created_at', { ascending: true })

    if (wsError) {
      res.status(500).json({ ok: false, code: 'DB_ERROR', error: 'Unable to load workspaces.' })
      return
    }

    res.status(200).json({
      ok: true,
      workspaces: (rows ?? []).map((row) => ({
        id: String(row.id),
        name: String(row.name),
        role: roleById.get(String(row.id)) ?? 'viewer',
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
      })),
    })
  })

  // Create workspace and assign creator as owner
  app.post(
    '/api/workspaces',
    express.json({ limit: '4kb' }),
    requireAuth,
    async (req: RequestWithAuth, res) => {
      if (!supabaseClient || !req.authUser) {
        res.status(503).json({
          ok: false,
          code: 'DB_NOT_CONFIGURED',
          error: 'Database persistence is not configured on this server.',
        })
        return
      }

      const parsed = createWorkspaceSchema.safeParse(req.body)
      if (!parsed.success) {
        res.status(400).json({
          ok: false,
          code: 'INVALID_INPUT',
          error: parsed.error.issues[0]?.message ?? 'Invalid workspace name.',
        })
        return
      }

      const { data: ws, error: wsError } = await supabaseClient
        .from('workspaces')
        .insert({ name: parsed.data.name, created_by: req.authUser.id })
        .select('id, name, created_at, updated_at')
        .single()

      if (wsError || !ws) {
        res.status(500).json({
          ok: false,
          code: 'DB_ERROR',
          error: 'Unable to create workspace right now.',
        })
        return
      }

      const { error: memError } = await supabaseClient.from('workspace_members').insert({
        workspace_id: ws.id,
        user_id: req.authUser.id,
        role: 'owner',
      })

      if (memError) {
        res.status(500).json({
          ok: false,
          code: 'DB_ERROR',
          error: 'Workspace created but membership assignment failed.',
        })
        return
      }

      res.status(201).json({
        ok: true,
        workspace: {
          id: String(ws.id),
          name: String(ws.name),
          role: 'owner',
          createdAt: String(ws.created_at),
          updatedAt: String(ws.updated_at),
        },
      })
    },
  )

  // Dry-run credential verification (never persists credentials)
  app.post(
    '/api/connections/verify',
    express.json({ limit: '24kb' }),
    requireAuth,
    connectionVerifyLimiter,
    async (req, res) => {
      const parsed = verifyConnectionSchema.safeParse(req.body)
      if (!parsed.success) {
        res.status(400).json({
          ok: false,
          code: 'INVALID_INPUT',
          error: parsed.error.issues[0]?.message ?? 'Invalid verification request.',
        })
        return
      }

      const connector = getConnectorForProvider(parsed.data.provider, fetchImpl)
      try {
        const result = await connector.verify(parsed.data.credential)
        res.status(200).json({
          ok: true,
          provider: parsed.data.provider,
          capabilities: result.capabilities,
          externalAccountRef: result.externalAccountRef,
          keyFingerprint: maskKeyFingerprint(parsed.data.credential),
          note: result.note ?? null,
        })
      } catch (err) {
        if (err instanceof ConnectorError) {
          res.status(connectorFailureStatus(err.code)).json({
            ok: false,
            code: err.code,
            error: err.message,
          })
          return
        }
        res.status(502).json({
          ok: false,
          code: 'PROVIDER_ERROR',
          error: 'Unable to verify provider credentials right now.',
        })
      }
    },
  )

  // List safe connection metadata for a workspace (ZERO secrets returned)
  app.get(
    '/api/workspaces/:workspaceId/connections',
    requireAuth,
    requireViewer,
    async (req, res) => {
      if (!supabaseClient) {
        res.status(503).json({ ok: false, code: 'DB_NOT_CONFIGURED', error: 'Database unavailable.' })
        return
      }

      const { data, error } = await supabaseClient
        .from('provider_connections')
        .select(
          'id, workspace_id, provider, display_label, auth_type, key_fingerprint, external_account_ref, capabilities, status, last_verified_at, last_synced_at, last_error_code, created_at, updated_at',
        )
        .eq('workspace_id', req.params.workspaceId)
        .order('created_at', { ascending: false })

      if (error) {
        res.status(500).json({ ok: false, code: 'DB_ERROR', error: 'Unable to load connections.' })
        return
      }

      res.status(200).json({
        ok: true,
        connections: (data ?? []).map((row) => mapConnectionRow(row as Record<string, unknown>)),
      })
    },
  )

  // Connect a provider account (verifies first + envelope-encrypts credential at rest)
  app.post(
    '/api/workspaces/:workspaceId/connections',
    express.json({ limit: '24kb' }),
    requireAuth,
    requireAdmin,
    connectionVerifyLimiter,
    async (req: RequestWithAuth, res) => {
      if (!supabaseClient || !req.authUser) {
        res.status(503).json({ ok: false, code: 'DB_NOT_CONFIGURED', error: 'Database unavailable.' })
        return
      }
      if (!keyring) {
        res.status(503).json({
          ok: false,
          code: 'ENCRYPTION_NOT_CONFIGURED',
          error:
            'Credential storage is disabled because TOKENTRIM_ENCRYPTION_KEY is not configured on this server.',
        })
        return
      }

      const parsed = createConnectionSchema.safeParse(req.body)
      if (!parsed.success) {
        res.status(400).json({
          ok: false,
          code: 'INVALID_INPUT',
          error: parsed.error.issues[0]?.message ?? 'Invalid connection payload.',
        })
        return
      }

      const spec = getSpec(parsed.data.provider)
      const connector = getConnectorForProvider(parsed.data.provider, fetchImpl)
      let verified: Awaited<ReturnType<typeof connector.verify>>

      try {
        verified = await connector.verify(parsed.data.credential)
      } catch (err) {
        if (err instanceof ConnectorError) {
          res.status(connectorFailureStatus(err.code)).json({
            ok: false,
            code: err.code,
            error: err.message,
          })
          return
        }
        res.status(502).json({
          ok: false,
          code: 'PROVIDER_ERROR',
          error: 'Credential verification failed.',
        })
        return
      }

      const nowIso = new Date().toISOString()
      const fingerprint = maskKeyFingerprint(parsed.data.credential)
      const envelope = encryptSecretEnvelope(parsed.data.credential, keyring)

      const { data: connRow, error: connErr } = await supabaseClient
        .from('provider_connections')
        .insert({
          workspace_id: req.params.workspaceId,
          provider: parsed.data.provider,
          display_label: parsed.data.displayLabel,
          auth_type: spec.authType,
          key_fingerprint: fingerprint,
          external_account_ref: verified.externalAccountRef,
          capabilities: verified.capabilities,
          status: 'active',
          last_verified_at: nowIso,
          created_by: req.authUser.id,
        })
        .select(
          'id, workspace_id, provider, display_label, auth_type, key_fingerprint, external_account_ref, capabilities, status, last_verified_at, last_synced_at, last_error_code, created_at, updated_at',
        )
        .single()

      if (connErr || !connRow) {
        res.status(500).json({ ok: false, code: 'DB_ERROR', error: 'Unable to save connection.' })
        return
      }

      const { error: secretErr } = await supabaseClient
        .from('provider_connection_secrets')
        .insert({
          connection_id: connRow.id,
          ciphertext: bufferToByteaHex(envelope.ciphertext),
          iv: bufferToByteaHex(envelope.iv),
          auth_tag: bufferToByteaHex(envelope.authTag),
          wrapped_dek: bufferToByteaHex(envelope.wrappedDek),
          dek_iv: bufferToByteaHex(envelope.dekIv),
          dek_auth_tag: bufferToByteaHex(envelope.dekAuthTag),
          kms_key_version: envelope.kmsKeyVersion,
        })

      if (secretErr) {
        // Roll back metadata row if encrypted secret write fails
        await supabaseClient.from('provider_connections').delete().eq('id', connRow.id)
        res.status(500).json({
          ok: false,
          code: 'DB_ERROR',
          error: 'Unable to store encrypted credential securely.',
        })
        return
      }

      res.status(201).json({
        ok: true,
        connection: mapConnectionRow(connRow as Record<string, unknown>),
        note: verified.note ?? null,
      })
    },
  )

  // Disconnect & delete encrypted secret
  app.delete(
    '/api/workspaces/:workspaceId/connections/:connectionId',
    requireAuth,
    requireAdmin,
    async (req, res) => {
      if (!supabaseClient) {
        res.status(503).json({ ok: false, code: 'DB_NOT_CONFIGURED', error: 'Database unavailable.' })
        return
      }
      const { workspaceId, connectionId } = req.params
      if (!UUID_REGEX.test(String(connectionId))) {
        res.status(400).json({ ok: false, code: 'INVALID_CONNECTION_ID', error: 'Invalid connection ID.' })
        return
      }

      const { data: existing } = await supabaseClient
        .from('provider_connections')
        .select('id')
        .eq('id', connectionId)
        .eq('workspace_id', workspaceId)
        .maybeSingle()

      if (!existing) {
        res.status(404).json({ ok: false, code: 'NOT_FOUND', error: 'Connection not found.' })
        return
      }

      await supabaseClient
        .from('provider_connection_secrets')
        .delete()
        .eq('connection_id', connectionId)

      await supabaseClient
        .from('provider_connections')
        .update({ status: 'disconnected', updated_at: new Date().toISOString() })
        .eq('id', connectionId)
        .eq('workspace_id', workspaceId)

      res.status(200).json({ ok: true, disconnected: true })
    },
  )

  async function executeConnectionSync(workspaceId: string, connectionId: string) {
    if (!supabaseClient || !keyring) {
      return { status: 503, body: { ok: false, code: 'ENCRYPTION_NOT_CONFIGURED', error: 'Sync unavailable.' } }
    }

    const { data: connRow } = await supabaseClient
      .from('provider_connections')
      .select('id, workspace_id, provider, status, last_synced_at')
      .eq('id', connectionId)
      .eq('workspace_id', workspaceId)
      .maybeSingle()

    if (!connRow) {
      return { status: 404, body: { ok: false, code: 'NOT_FOUND', error: 'Connection not found.' } }
    }
    if (connRow.status === 'disconnected' || connRow.status === 'revoked') {
      return {
        status: 409,
        body: { ok: false, code: 'CONNECTION_DISCONNECTED', error: 'Reconnect this provider before syncing.' },
      }
    }

    const { data: secretRow } = await supabaseClient
      .from('provider_connection_secrets')
      .select('ciphertext, iv, auth_tag, wrapped_dek, dek_iv, dek_auth_tag, kms_key_version')
      .eq('connection_id', connectionId)
      .maybeSingle()

    if (!secretRow) {
      return {
        status: 409,
        body: { ok: false, code: 'SECRET_MISSING', error: 'Stored credential is unavailable. Reconnect this account.' },
      }
    }

    const provider = String(connRow.provider) as SupportedConnectionProvider
    const windowInfo = computeIncrementalSyncWindow(
      typeof connRow.last_synced_at === 'string' ? connRow.last_synced_at : null,
    )
    const primaryStream: SyncRunRecord['stream'] = provider === 'deepseek' ? 'balance' : 'usage'

    const { data: runRow, error: runInsertErr } = await supabaseClient
      .from('provider_sync_runs')
      .insert({
        connection_id: connectionId,
        workspace_id: workspaceId,
        run_type: windowInfo.runType,
        stream: primaryStream,
        window_start: windowInfo.periodStart,
        window_end: windowInfo.periodEnd,
        status: 'running',
        attempt_count: 1,
        started_at: new Date().toISOString(),
      })
      .select('*')
      .single()

    if (runInsertErr) {
      if (runInsertErr.code === '23505') {
        return {
          status: 409,
          body: { ok: false, code: 'SYNC_ALREADY_RUNNING', error: 'A sync is already running for this connection.' },
        }
      }
      return { status: 500, body: { ok: false, code: 'DB_ERROR', error: 'Unable to start sync job.' } }
    }

    const envelope: EnvelopeEncryptedPayload = {
      ciphertext: byteaToBuffer(secretRow.ciphertext),
      iv: byteaToBuffer(secretRow.iv),
      authTag: byteaToBuffer(secretRow.auth_tag),
      wrappedDek: byteaToBuffer(secretRow.wrapped_dek),
      dekIv: byteaToBuffer(secretRow.dek_iv),
      dekAuthTag: byteaToBuffer(secretRow.dek_auth_tag),
      kmsKeyVersion: String(secretRow.kms_key_version),
    }

    let credential = ''
    try {
      credential = decryptSecretEnvelope(envelope, keyring)
    } catch {
      await supabaseClient
        .from('provider_sync_runs')
        .update({
          status: 'failed',
          error_code: 'DECRYPTION_FAILED',
          error_summary: 'Unable to decrypt stored credential with current keyring.',
          finished_at: new Date().toISOString(),
        })
        .eq('id', runRow.id)
      return {
        status: 500,
        body: { ok: false, code: 'DECRYPTION_FAILED', error: 'Unable to decrypt stored credential.' },
      }
    }

    const connector = getConnectorForProvider(provider, fetchImpl)
    const outcome = await runProviderSync({
      connector,
      credential,
      connectionId,
      periodStart: windowInfo.periodStart,
      periodEnd: windowInfo.periodEnd,
    })

    const syncedAt = new Date().toISOString()
    let upserted = 0

    if (outcome.usageBuckets.length > 0) {
      const usageRows = outcome.usageBuckets.map((b) => ({
        workspace_id: workspaceId,
        connection_id: connectionId,
        sync_run_id: runRow.id,
        provider: b.provider,
        period_start: b.periodStart,
        period_end: b.periodEnd,
        granularity: b.granularity,
        raw_model_id: b.rawModelId,
        resolved_catalog_id: b.resolvedCatalogId,
        external_scope_key: b.externalScopeKey,
        service_tier: b.serviceTier,
        is_batch: b.isBatch,
        requests: b.requests,
        input_tokens: b.inputTokens,
        uncached_input_tokens: b.uncachedInputTokens,
        cached_input_tokens: b.cachedInputTokens,
        cache_write_tokens: b.cacheWriteTokens,
        output_tokens: b.outputTokens,
        calculated_estimated_cost_usd: b.calculatedEstimatedCostUsd,
        completeness: b.completeness,
        idempotency_key: sha256Hex(b.idempotencyKey),
        synced_at: syncedAt,
      }))
      const { error: uErr } = await supabaseClient
        .from('provider_usage_buckets')
        .upsert(usageRows, { onConflict: 'connection_id,idempotency_key' })
      if (!uErr) upserted += usageRows.length
    }

    if (outcome.costBuckets.length > 0) {
      const costRows = outcome.costBuckets.map((b) => ({
        workspace_id: workspaceId,
        connection_id: connectionId,
        sync_run_id: runRow.id,
        provider: b.provider,
        period_start: b.periodStart,
        period_end: b.periodEnd,
        line_item: b.lineItem,
        raw_model_id: b.rawModelId,
        external_scope_key: b.externalScopeKey,
        currency: b.currency,
        reported_amount: b.reportedAmount,
        reported_amount_usd: b.reportedAmountUsd,
        completeness: b.completeness,
        idempotency_key: sha256Hex(b.idempotencyKey),
        synced_at: syncedAt,
      }))
      const { error: cErr } = await supabaseClient
        .from('provider_cost_buckets')
        .upsert(costRows, { onConflict: 'connection_id,idempotency_key' })
      if (!cErr) upserted += costRows.length
    }

    if (outcome.balanceSnapshot) {
      const { error: bErr } = await supabaseClient
        .from('provider_balance_snapshots')
        .insert({
          workspace_id: workspaceId,
          connection_id: connectionId,
          provider: outcome.balanceSnapshot.provider,
          currency: outcome.balanceSnapshot.currency,
          is_available: outcome.balanceSnapshot.isAvailable,
          total_balance: outcome.balanceSnapshot.totalBalance,
          granted_balance: outcome.balanceSnapshot.grantedBalance,
          topped_up_balance: outcome.balanceSnapshot.toppedUpBalance,
          captured_at: outcome.balanceSnapshot.capturedAt,
        })
      if (!bErr) upserted += 1
    }

    const { data: updatedRun } = await supabaseClient
      .from('provider_sync_runs')
      .update({
        status: outcome.status,
        records_fetched: outcome.recordsFetched,
        records_upserted: upserted,
        page_cursor: outcome.nextCursor,
        error_code: outcome.errorCode,
        error_summary: outcome.errorSummary,
        finished_at: syncedAt,
      })
      .eq('id', runRow.id)
      .select('*')
      .single()

    const nextConnectionStatus = outcome.disableConnectionAsAuthError
      ? 'auth_error'
      : outcome.errorCode === 'RATE_LIMITED'
        ? 'rate_limited'
        : 'active'

    await supabaseClient
      .from('provider_connections')
      .update({
        status: nextConnectionStatus,
        last_synced_at: outcome.status === 'failed' ? connRow.last_synced_at : syncedAt,
        last_error_code: outcome.errorCode,
        updated_at: syncedAt,
      })
      .eq('id', connectionId)
      .eq('workspace_id', workspaceId)

    return {
      status: outcome.status === 'failed' ? 502 : 200,
      body: {
        ok: outcome.status !== 'failed',
        syncRun: updatedRun ? mapSyncRunRow(updatedRun as Record<string, unknown>) : null,
      },
    }
  }

  // Trigger manual sync
  app.post(
    '/api/workspaces/:workspaceId/connections/:connectionId/sync',
    requireAuth,
    requireMember,
    syncTriggerLimiter,
    async (req, res) => {
      const { workspaceId, connectionId } = req.params
      if (!UUID_REGEX.test(String(connectionId))) {
        res.status(400).json({ ok: false, code: 'INVALID_CONNECTION_ID', error: 'Invalid connection ID.' })
        return
      }
      const result = await executeConnectionSync(String(workspaceId), String(connectionId))
      res.status(result.status).json(result.body)
    },
  )

  // List sync run history
  app.get(
    '/api/workspaces/:workspaceId/connections/:connectionId/sync-runs',
    requireAuth,
    requireViewer,
    async (req, res) => {
      if (!supabaseClient) {
        res.status(503).json({ ok: false, code: 'DB_NOT_CONFIGURED', error: 'Database unavailable.' })
        return
      }
      const { workspaceId, connectionId } = req.params
      const { data, error } = await supabaseClient
        .from('provider_sync_runs')
        .select('*')
        .eq('workspace_id', workspaceId)
        .eq('connection_id', connectionId)
        .order('created_at', { ascending: false })
        .limit(25)

      if (error) {
        res.status(500).json({ ok: false, code: 'DB_ERROR', error: 'Unable to load sync history.' })
        return
      }

      res.status(200).json({
        ok: true,
        syncRuns: (data ?? []).map((row) => mapSyncRunRow(row as Record<string, unknown>)),
      })
    },
  )

  // Read normalized usage/cost/balance snapshots for workspace reconciliation
  app.get(
    '/api/workspaces/:workspaceId/usage/summary',
    requireAuth,
    requireViewer,
    async (req, res) => {
      if (!supabaseClient) {
        res.status(503).json({ ok: false, code: 'DB_NOT_CONFIGURED', error: 'Database unavailable.' })
        return
      }
      const { workspaceId } = req.params
      const [usageRes, costRes, balanceRes] = await Promise.all([
        supabaseClient
          .from('provider_usage_buckets')
          .select('*')
          .eq('workspace_id', workspaceId)
          .order('period_start', { ascending: false })
          .limit(500),
        supabaseClient
          .from('provider_cost_buckets')
          .select('*')
          .eq('workspace_id', workspaceId)
          .order('period_start', { ascending: false })
          .limit(500),
        supabaseClient
          .from('provider_balance_snapshots')
          .select('*')
          .eq('workspace_id', workspaceId)
          .order('captured_at', { ascending: false })
          .limit(20),
      ])

      if (usageRes.error || costRes.error || balanceRes.error) {
        res.status(500).json({ ok: false, code: 'DB_ERROR', error: 'Unable to load synced usage.' })
        return
      }

      res.status(200).json({
        ok: true,
        usageBuckets: (usageRes.data ?? []).map((r) => mapUsageBucketRow(r as Record<string, unknown>)),
        costBuckets: (costRes.data ?? []).map((r) => mapCostBucketRow(r as Record<string, unknown>)),
        balanceSnapshots: (balanceRes.data ?? []).map((r) =>
          mapBalanceSnapshotRow(r as Record<string, unknown>),
        ),
      })
    },
  )

  // Internal scheduled sync tick (Cloud Scheduler / cron — protected by timing-safe secret)
  app.post('/api/internal/sync-tick', async (req, res) => {
    const expectedSecret = options.internalSyncSecret?.trim()
    if (!expectedSecret) {
      res.status(503).json({
        ok: false,
        code: 'SCHEDULER_NOT_CONFIGURED',
        error: 'INTERNAL_SYNC_SECRET is not configured.',
      })
      return
    }
    const authHeader = req.get('authorization') ?? ''
    const match = authHeader.match(/^Bearer\s+(.+)$/i)
    const supplied = match?.[1]?.trim() ?? ''
    if (!supplied || !safeTimingEqual(supplied, expectedSecret)) {
      res.status(401).json({ ok: false, code: 'UNAUTHORIZED', error: 'Invalid scheduler token.' })
      return
    }
    if (!supabaseClient || !keyring) {
      res.status(503).json({ ok: false, code: 'NOT_READY', error: 'Database or encryption keyring unavailable.' })
      return
    }

    const { data: activeConns, error } = await supabaseClient
      .from('provider_connections')
      .select('id, workspace_id')
      .eq('status', 'active')
      .order('last_synced_at', { ascending: true, nullsFirst: true })
      .limit(10)

    if (error) {
      res.status(500).json({ ok: false, code: 'DB_ERROR', error: 'Unable to query active connections.' })
      return
    }

    let triggered = 0
    for (const conn of activeConns ?? []) {
      await executeConnectionSync(String(conn.workspace_id), String(conn.id))
      triggered += 1
    }

    res.status(200).json({ ok: true, triggered })
  })
}
