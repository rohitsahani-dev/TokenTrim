import type { RequestHandler } from 'express'
import {
  PUBLIC_REPORT_ID_REGEX,
  projectPublicReportRecord,
  publicReportPayloadSchema,
  type CreatePublicReportSuccess,
  type GetPublicReportSuccess,
  type LeadOrReportApiError,
} from '../src/lib/leadAndReportSchemas.ts'
import { PersistenceError, type PersistenceStore } from './persistence.ts'

export function createPublicReportHandler(store: PersistenceStore): RequestHandler {
  return async (req, res) => {
    const parsed = publicReportPayloadSchema.safeParse(req.body)
    if (!parsed.success) {
      const firstIssue =
        parsed.error.issues[0]?.message ?? 'Invalid public report snapshot payload.'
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
          'Report storage is not configured on the server yet. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.',
      }
      res.status(503).json(errBody)
      return
    }

    try {
      const stored = await store.createPublicReport(parsed.data)
      const projected = projectPublicReportRecord(stored)
      if (!projected) {
        const errBody: LeadOrReportApiError = {
          ok: false,
          code: 'DB_ERROR',
          error: 'Unable to validate stored report response.',
        }
        res.status(503).json(errBody)
        return
      }

      const successBody: CreatePublicReportSuccess = {
        ok: true,
        reportId: projected.reportId,
        sharePath: `/r/${projected.reportId}`,
        storageMode,
        report: projected,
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
            ? 'Report storage is not configured on the server yet.'
            : 'Unable to create shareable report right now. Please try again later.',
      }
      res.status(503).json(errBody)
    }
  }
}

export function getPublicReportHandler(store: PersistenceStore): RequestHandler {
  return async (req, res) => {
    const rawId = typeof req.params.reportId === 'string' ? req.params.reportId.trim() : ''
    if (!PUBLIC_REPORT_ID_REGEX.test(rawId)) {
      const errBody: LeadOrReportApiError = {
        ok: false,
        code: 'INVALID_REPORT_ID',
        error: 'The requested report link is invalid.',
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
          'Report storage is not configured on the server yet. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.',
      }
      res.status(503).json(errBody)
      return
    }

    try {
      const record = await store.getPublicReport(rawId)
      const projected = projectPublicReportRecord(record)
      if (!projected) {
        const errBody: LeadOrReportApiError = {
          ok: false,
          code: 'REPORT_NOT_FOUND',
          error: 'No shared cost report exists for this link.',
        }
        res.status(404).json(errBody)
        return
      }

      res.setHeader('Cache-Control', 'no-store')
      const successBody: GetPublicReportSuccess = {
        ok: true,
        storageMode,
        report: projected,
      }
      res.status(200).json(successBody)
    } catch (error) {
      const code =
        error instanceof PersistenceError ? error.code : 'DB_ERROR'
      const errBody: LeadOrReportApiError = {
        ok: false,
        code,
        error:
          code === 'DB_NOT_CONFIGURED'
            ? 'Report storage is not configured on the server yet.'
            : 'Unable to load this shared report right now.',
      }
      res.status(503).json(errBody)
    }
  }
}
