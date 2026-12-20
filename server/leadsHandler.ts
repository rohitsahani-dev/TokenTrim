import type { RequestHandler } from 'express'
import {
  leadSubmissionSchema,
  type LeadOrReportApiError,
  type LeadSubmissionSuccess,
} from '../src/lib/leadAndReportSchemas.ts'
import { PersistenceError, type PersistenceStore } from './persistence.ts'

export function createLeadsHandler(store: PersistenceStore): RequestHandler {
  return async (req, res) => {
    const parsed = leadSubmissionSchema.safeParse(req.body)
    if (!parsed.success) {
      const firstIssue =
        parsed.error.issues[0]?.message ?? 'Please check the lead form fields and try again.'
      const errBody: LeadOrReportApiError = {
        ok: false,
        code: 'INVALID_INPUT',
        error: firstIssue,
      }
      res.status(400).json(errBody)
      return
    }

    const storageMode = store.getStorageMode()
    if (storageMode === 'unconfigured_production') {
      const errBody: LeadOrReportApiError = {
        ok: false,
        code: 'DB_NOT_CONFIGURED',
        error:
          'Lead storage is not configured on the server yet. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.',
      }
      res.status(503).json(errBody)
      return
    }

    try {
      const result = await store.saveLead(parsed.data)
      if (result.status === 'duplicate') {
        const dupBody: LeadOrReportApiError = {
          ok: false,
          code: 'DUPLICATE_LEAD',
          error:
            'A follow-up request for this email address has already been recorded.',
        }
        res.status(409).json(dupBody)
        return
      }

      const successBody: LeadSubmissionSuccess = {
        ok: true,
        id: result.id,
        createdAt: result.createdAt,
        storageMode,
        emailNotificationSent: false,
      }
      res.status(201).json(successBody)
    } catch (error) {
      const code =
        error instanceof PersistenceError ? error.code : 'DB_ERROR'
      const errBody: LeadOrReportApiError = {
        ok: false,
        code,
        error:
          code === 'DB_NOT_CONFIGURED'
            ? 'Lead storage is not configured on the server yet.'
            : 'Unable to record your request right now. Please try again later.',
      }
      res.status(503).json(errBody)
    }
  }
}
