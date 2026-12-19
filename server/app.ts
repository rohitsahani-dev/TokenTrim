import express, { type ErrorRequestHandler, type Express } from 'express'
import type { WorkloadIntakeApiError } from '../src/lib/workloadIntake.ts'
import {
  createIpRateLimiter,
  type IpRateLimiterOptions,
} from './abuseProtection.ts'
import {
  createWorkloadExtractHandler,
  type WorkloadExtractHandlerOptions,
} from './workloadExtractHandler.ts'

export interface CreateApiAppOptions extends WorkloadExtractHandlerOptions {
  rateLimiter?: IpRateLimiterOptions
}

export function createApiApp(options: CreateApiAppOptions = {}): Express {
  const app = express()
  app.set('trust proxy', 1)
  app.disable('x-powered-by')

  app.use('/api', express.json({ limit: '32kb' }))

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
  app.use('/api', jsonErrorHandler)

  const extractRateLimiter = createIpRateLimiter(options.rateLimiter)

  app.post(
    '/api/workloads/extract',
    extractRateLimiter,
    createWorkloadExtractHandler(options),
  )

  app.use('/api', (_req, res) => {
    res.status(404).json({
      ok: false,
      error: 'API route not found.',
    })
  })

  return app
}
