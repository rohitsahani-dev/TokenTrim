import type { RequestHandler } from 'express'

export interface SecurityHeadersOptions {
  allowedOrigins?: string[]
  isProduction?: boolean
}

export function parseAllowedOriginsEnv(raw?: string): string[] {
  if (!raw) return []
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => /^https?:\/\/[A-Za-z0-9.-]+(:\d+)?$/.test(origin))
}

export function createSecurityHeadersMiddleware(
  options: SecurityHeadersOptions = {},
): RequestHandler {
  const allowedOrigins = new Set(options.allowedOrigins ?? [])
  const isProduction = options.isProduction ?? process.env.NODE_ENV === 'production'

  return (req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
    res.setHeader('X-DNS-Prefetch-Control', 'off')
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    )
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups')

    if (isProduction) {
      res.setHeader(
        'Strict-Transport-Security',
        'max-age=31536000; includeSubDomains',
      )
    }

    // Strict origin handling — NEVER reflect arbitrary Origin or use wildcard * on APIs
    const origin = req.get('origin')
    const host = req.get('x-forwarded-host') ?? req.get('host')
    const isSameHostOrigin = (() => {
      if (!origin || !host) return false
      try {
        return new URL(origin).host === host
      } catch {
        return false
      }
    })()

    if (origin && (allowedOrigins.has(origin) || isSameHostOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Vary', 'Origin')
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS')
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Requested-With',
      )
    }

    if (req.method === 'OPTIONS' && req.path.startsWith('/api/')) {
      if (origin && !allowedOrigins.has(origin) && !isSameHostOrigin) {
        res.status(403).json({ ok: false, error: 'Cross-origin request rejected.' })
        return
      }
      res.status(204).end()
      return
    }

    next()
  }
}
