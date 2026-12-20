import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import express, { type ErrorRequestHandler, type Express, type RequestHandler } from 'express'
import type { WorkloadIntakeApiError } from '../src/lib/workloadIntake.ts'
import {
  createIpRateLimiter,
  type IpRateLimiterOptions,
} from './abuseProtection.ts'
import {
  createSupabaseTokenVerifier,
  type TokenVerifier,
} from './auth.ts'
import { registerConnectionRoutes } from './connectionsHandler.ts'
import type { FetchLike } from './connectors/types.ts'
import { loadKeyringFromEnv, type Keyring } from './crypto.ts'
import { createLeadsHandler } from './leadsHandler.ts'
import {
  createDefaultPersistenceStore,
  type PersistenceStore,
} from './persistence.ts'
import { createPersistentRateLimiter } from './persistentGuards.ts'
import {
  createPublicReportHandler,
  getPublicReportHandler,
} from './reportsHandler.ts'
import {
  createSecurityHeadersMiddleware,
  parseAllowedOriginsEnv,
} from './securityHeaders.ts'
import {
  createWorkloadExtractHandler,
  type WorkloadExtractHandlerOptions,
} from './workloadExtractHandler.ts'

export interface CreateApiAppOptions extends WorkloadExtractHandlerOptions {
  rateLimiter?: IpRateLimiterOptions
  leadsRateLimiter?: IpRateLimiterOptions
  reportsRateLimiter?: IpRateLimiterOptions
  reportReadRateLimiter?: IpRateLimiterOptions
  persistenceStore?: PersistenceStore
  supabaseClient?: SupabaseClient | null
  tokenVerifier?: TokenVerifier | null
  keyring?: Keyring | null
  internalSyncSecret?: string | null
  allowedOrigins?: string[]
  providerFetchImpl?: FetchLike
}

function createServiceSupabaseClient(env: NodeJS.ProcessEnv = process.env): SupabaseClient | null {
  const url = env.SUPABASE_URL?.trim()
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  if (!url || !key) return null
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

export function createApiApp(options: CreateApiAppOptions = {}): Express {
  const app = express()
  app.set('trust proxy', 1)
  app.disable('x-powered-by')

  const allowedOrigins =
    options.allowedOrigins ?? parseAllowedOriginsEnv(process.env.ALLOWED_ORIGINS)
  app.use(createSecurityHeadersMiddleware({ allowedOrigins }))

  const persistenceStore =
    options.persistenceStore ?? createDefaultPersistenceStore()
  app.locals.persistenceStore = persistenceStore

  const supabaseClient =
    options.supabaseClient !== undefined
      ? options.supabaseClient
      : createServiceSupabaseClient()

  const tokenVerifier =
    options.tokenVerifier !== undefined
      ? options.tokenVerifier
      : supabaseClient
        ? createSupabaseTokenVerifier(
            process.env.SUPABASE_URL!.trim(),
            process.env.SUPABASE_SERVICE_ROLE_KEY!.trim(),
            supabaseClient,
          )
        : null

  let keyring: Keyring | null = null
  if (options.keyring !== undefined) {
    keyring = options.keyring
  } else {
    try {
      keyring = loadKeyringFromEnv()
    } catch {
      keyring = null
    }
  }

  const internalSyncSecret =
    options.internalSyncSecret !== undefined
      ? options.internalSyncSecret
      : process.env.INTERNAL_SYNC_SECRET ?? null

  const jsonErrorHandler: ErrorRequestHandler = (err, _req, res, next) => {
    if (err instanceof SyntaxError && 'body' in err) {
      const payload: WorkloadIntakeApiError = {
        ok: false,
        code: 'INVALID_INPUT',
        error: 'Request body must be valid JSON.',
      }
      res.status(400).json(payload)
      return
    }

    if (
      err &&
      typeof err === 'object' &&
      'type' in err &&
      (err as { type?: unknown }).type === 'entity.too.large'
    ) {
      const payload: WorkloadIntakeApiError = {
        ok: false,
        code: 'INVALID_INPUT',
        error: 'Request payload is too large.',
      }
      res.status(413).json(payload)
      return
    }

    next(err)
  }

  const buildLimiter = (
    namespace: string,
    defaults: { maxRequests: number; windowMs: number; errorCode: string; buildErrorMessage: (s: number) => string },
    overrides?: IpRateLimiterOptions,
  ): RequestHandler => {
    if (supabaseClient && !overrides) {
      return createPersistentRateLimiter({
        client: supabaseClient,
        namespace,
        maxRequests: defaults.maxRequests,
        windowSeconds: Math.max(1, Math.round(defaults.windowMs / 1000)),
        errorCode: defaults.errorCode,
        buildErrorMessage: defaults.buildErrorMessage,
      })
    }
    return createIpRateLimiter({ ...defaults, ...overrides })
  }

  const extractRateLimiter = buildLimiter(
    'extract',
    {
      maxRequests: 15,
      windowMs: 60 * 1000,
      errorCode: 'AI_RATE_LIMITED',
      buildErrorMessage: (retryAfterSeconds) =>
        `Too many AI extraction requests from this IP. Please retry in ${retryAfterSeconds}s or continue with manual workload entry.`,
    },
    options.rateLimiter,
  )

  const leadsRateLimiter = buildLimiter(
    'leads',
    {
      maxRequests: 10,
      windowMs: 15 * 60 * 1000,
      errorCode: 'RATE_LIMITED',
      buildErrorMessage: (retryAfterSeconds) =>
        `Too many requests from this IP. Please retry in ${retryAfterSeconds}s.`,
    },
    options.leadsRateLimiter,
  )

  const reportsCreateRateLimiter = buildLimiter(
    'reports_create',
    {
      maxRequests: 15,
      windowMs: 60 * 1000,
      errorCode: 'RATE_LIMITED',
      buildErrorMessage: (retryAfterSeconds) =>
        `Too many report creation requests from this IP. Please retry in ${retryAfterSeconds}s.`,
    },
    options.reportsRateLimiter,
  )

  const reportsReadRateLimiter = buildLimiter(
    'reports_read',
    {
      maxRequests: 60,
      windowMs: 60 * 1000,
      errorCode: 'RATE_LIMITED',
      buildErrorMessage: (retryAfterSeconds) =>
        `Too many report requests from this IP. Please retry in ${retryAfterSeconds}s.`,
    },
    options.reportReadRateLimiter,
  )

  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.status(200).json({
      ok: true,
      service: 'tokentrim',
      timestamp: new Date().toISOString(),
    })
  })

  app.get('/api/ready', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const storageMode = persistenceStore.getStorageMode()
    const isProduction = process.env.NODE_ENV === 'production'
    let databaseReachable = storageMode === 'memory_dev_only'

    if (supabaseClient) {
      try {
        const { error } = await supabaseClient
          .from('public_reports')
          .select('id', { head: true, count: 'exact' })
          .limit(1)
        databaseReachable = !error
      } catch {
        databaseReachable = false
      }
    }

    const ready = isProduction
      ? storageMode === 'supabase' && databaseReachable
      : storageMode !== 'unconfigured_production'

    res.status(ready ? 200 : 503).json({
      ok: ready,
      storageMode,
      databaseConfigured: storageMode === 'supabase',
      databaseReachable,
      authConfigured: Boolean(tokenVerifier),
      encryptionConfigured: Boolean(keyring),
      aiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      schedulerConfigured: Boolean(internalSyncSecret?.trim()),
    })
  })

  app.get('/api/storage-status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.status(200).json({
      ok: true,
      storageMode: persistenceStore.getStorageMode(),
      authConfigured: Boolean(tokenVerifier),
      encryptionConfigured: Boolean(keyring),
    })
  })

  app.post(
    '/api/workloads/extract',
    express.json({ limit: '32kb' }),
    extractRateLimiter,
    createWorkloadExtractHandler({
      ...options,
      supabaseClient,
    }),
  )

  app.post(
    '/api/leads',
    express.json({ limit: '8kb' }),
    leadsRateLimiter,
    createLeadsHandler(persistenceStore),
  )

  app.post(
    '/api/reports',
    express.json({ limit: '32kb' }),
    reportsCreateRateLimiter,
    createPublicReportHandler(persistenceStore),
  )

  app.get(
    '/api/reports/:reportId',
    reportsReadRateLimiter,
    getPublicReportHandler(persistenceStore),
  )

  registerConnectionRoutes(app, {
    supabaseClient,
    tokenVerifier,
    keyring,
    internalSyncSecret,
    fetchImpl: options.providerFetchImpl,
  })

  app.use('/api', jsonErrorHandler)

  app.use('/api', (_req, res) => {
    res.status(404).json({
      ok: false,
      error: 'API route not found.',
    })
  })

  return app
}
