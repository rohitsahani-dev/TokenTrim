import crypto from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import {
  projectPublicReportRecord,
  type LeadSubmissionInput,
  type PublicReportPayload,
  type PublicReportRecord,
  type StorageMode,
} from '../src/lib/leadAndReportSchemas.ts'

export class PersistenceError extends Error {
  readonly code: 'DB_NOT_CONFIGURED' | 'DB_ERROR'

  constructor(code: 'DB_NOT_CONFIGURED' | 'DB_ERROR', message: string) {
    super(message)
    this.name = 'PersistenceError'
    this.code = code
  }
}

export type SaveLeadResult =
  | { status: 'created'; id: string; createdAt: string }
  | { status: 'duplicate' }

export interface PersistenceStore {
  getStorageMode(): StorageMode
  saveLead(input: LeadSubmissionInput): Promise<SaveLeadResult>
  createPublicReport(payload: PublicReportPayload): Promise<PublicReportRecord>
  getPublicReport(reportId: string): Promise<PublicReportRecord | null>
}

export function generatePublicReportId(): string {
  // 128 bits of CSPRNG entropy -> 22 URL-safe base64url characters (non-guessable)
  return crypto.randomBytes(16).toString('base64url')
}

export function createInMemoryDevPersistenceStore(): PersistenceStore {
  const leadsByEmail = new Map<
    string,
    { id: string; createdAt: string; input: LeadSubmissionInput }
  >()
  const reportsById = new Map<string, PublicReportRecord>()

  return {
    getStorageMode: () => 'memory_dev_only',

    async saveLead(input) {
      const normalizedEmail = input.email.trim().toLowerCase()
      if (leadsByEmail.has(normalizedEmail)) {
        return { status: 'duplicate' }
      }
      const id = crypto.randomUUID()
      const createdAt = new Date().toISOString()
      leadsByEmail.set(normalizedEmail, { id, createdAt, input })
      return { status: 'created', id, createdAt }
    },

    async createPublicReport(payload) {
      const reportId = generatePublicReportId()
      const createdAt = new Date().toISOString()
      const projected = projectPublicReportRecord({
        ...payload,
        reportId,
        createdAt,
      })
      if (!projected) {
        throw new PersistenceError('DB_ERROR', 'Unable to validate report snapshot.')
      }
      reportsById.set(reportId, projected)
      return projected
    },

    async getPublicReport(reportId) {
      const existing = reportsById.get(reportId)
      if (!existing) return null
      return projectPublicReportRecord(existing)
    },
  }
}

export function createUnconfiguredProductionPersistenceStore(): PersistenceStore {
  const fail = (): never => {
    throw new PersistenceError(
      'DB_NOT_CONFIGURED',
      'Database persistence is not configured on this server. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.',
    )
  }

  return {
    getStorageMode: () => 'unconfigured_production',
    async saveLead() {
      return fail()
    },
    async createPublicReport() {
      return fail()
    },
    async getPublicReport() {
      return fail()
    },
  }
}

interface SupabaseLeadRow {
  id: string
  created_at: string
}

interface SupabasePublicReportRow {
  id: string
  payload: unknown
  created_at: string
}

export function createSupabasePersistenceStore(
  supabaseUrl: string,
  serviceRoleKey: string,
  clientOverride?: SupabaseClient,
): PersistenceStore {
  const client =
    clientOverride ??
    createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    })

  return {
    getStorageMode: () => 'supabase',

    async saveLead(input) {
      const { data, error } = await client
        .from('leads')
        .insert({
          email: input.email,
          company: input.company,
          role: input.role,
          monthly_spend_band: input.monthlySpendBand,
          report_id: input.reportId,
        })
        .select('id, created_at')
        .single<SupabaseLeadRow>()

      if (error) {
        // PostgreSQL unique_violation on leads_email_unique_idx
        if (error.code === '23505') {
          return { status: 'duplicate' }
        }
        throw new PersistenceError(
          'DB_ERROR',
          'Unable to save request to the database right now.',
        )
      }

      if (!data?.id) {
        throw new PersistenceError(
          'DB_ERROR',
          'Database did not confirm the saved lead record.',
        )
      }

      return {
        status: 'created',
        id: data.id,
        createdAt: data.created_at ?? new Date().toISOString(),
      }
    },

    async createPublicReport(payload) {
      const reportId = generatePublicReportId()
      const createdAt = new Date().toISOString()
      const sanitized = projectPublicReportRecord({
        ...payload,
        reportId,
        createdAt,
      })
      if (!sanitized) {
        throw new PersistenceError('DB_ERROR', 'Invalid public report snapshot.')
      }

      // Store sanitized payload without duplicating private lead info
      const { reportId: _id, createdAt: _ts, ...storablePayload } = sanitized

      const { data, error } = await client
        .from('public_reports')
        .insert({
          id: reportId,
          payload: storablePayload,
        })
        .select('id, payload, created_at')
        .single<SupabasePublicReportRow>()

      if (error || !data) {
        throw new PersistenceError(
          'DB_ERROR',
          'Unable to store shareable report in the database right now.',
        )
      }

      const projected = projectPublicReportRecord({
        ...(data.payload && typeof data.payload === 'object' ? data.payload : storablePayload),
        reportId: data.id,
        createdAt: data.created_at ?? createdAt,
      })

      if (!projected) {
        throw new PersistenceError('DB_ERROR', 'Stored report failed validation.')
      }

      return projected
    },

    async getPublicReport(reportId) {
      const { data, error } = await client
        .from('public_reports')
        .select('id, payload, created_at')
        .eq('id', reportId)
        .maybeSingle<SupabasePublicReportRow>()

      if (error) {
        throw new PersistenceError(
          'DB_ERROR',
          'Unable to load shareable report from the database right now.',
        )
      }

      if (!data) {
        return null
      }

      const payloadObj =
        data.payload && typeof data.payload === 'object'
          ? (data.payload as Record<string, unknown>)
          : {}

      return projectPublicReportRecord({
        ...payloadObj,
        reportId: data.id,
        createdAt: data.created_at,
      })
    },
  }
}

export function createDefaultPersistenceStore(
  env: NodeJS.ProcessEnv = process.env,
): PersistenceStore {
  const supabaseUrl = env.SUPABASE_URL?.trim()
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim()

  if (supabaseUrl && serviceRoleKey) {
    return createSupabasePersistenceStore(supabaseUrl, serviceRoleKey)
  }

  if (env.NODE_ENV === 'production') {
    return createUnconfiguredProductionPersistenceStore()
  }

  return createInMemoryDevPersistenceStore()
}
