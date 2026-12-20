import fs from 'node:fs'
import path from 'node:path'
import express, { type Request } from 'express'

// Enable Node 22 native execution (`node server.ts`) to resolve extensionless TypeScript imports inside src/
await import('tsx/esm/api').then(({ register }) => {
  register()
})

const { createApiApp } = await import('./server/app.ts')
const {
  buildPublicReportSocialMeta,
  extractPublicReportIdFromPath,
  injectReportSocialMetaIntoHtml,
} = await import('./server/reportMetaHtml.ts')
type PersistenceStore = import('./server/persistence.ts').PersistenceStore

function resolveServerPort(): number {
  const defaultPort = Number(process.env.DEFAULT_APP_PORT || 3000)
  const envPort = process.env.PORT ? Number(process.env.PORT) : undefined
  const nginxPort = process.env.NGINX_PORT ? Number(process.env.NGINX_PORT) : undefined

  if (envPort && Number.isFinite(envPort) && envPort > 0 && envPort !== nginxPort) {
    return envPort
  }
  return Number.isFinite(defaultPort) && defaultPort > 0 ? defaultPort : 3000
}

function buildSafeShareUrl(req: Request, reportId: string): string | null {
  const host = req.get('x-forwarded-host') ?? req.get('host')
  if (!host || /[\s"'<>]/.test(host)) return null
  const protoHeader = req.get('x-forwarded-proto')
  const protocol = protoHeader === 'https' || req.protocol === 'https' ? 'https' : 'http'
  return `${protocol}://${host}/r/${reportId}`
}

async function renderPublicReportMetaHtml(
  templateHtml: string,
  req: Request,
  store: PersistenceStore,
): Promise<string | null> {
  const reportId = extractPublicReportIdFromPath(req.path)
  if (!reportId) return null

  let report = null
  try {
    report = await store.getPublicReport(reportId)
  } catch {
    report = null
  }

  const shareUrl = buildSafeShareUrl(req, reportId)
  const meta = buildPublicReportSocialMeta(report, shareUrl)
  return injectReportSocialMetaIntoHtml(templateHtml, meta)
}

async function startServer() {
  const app = createApiApp()
  const store = app.locals.persistenceStore as PersistenceStore
  const isProduction = process.env.NODE_ENV === 'production'

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite')
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    })

    app.get(/^\/r\/[A-Za-z0-9_-]+\/?$/, async (req, res, next) => {
      try {
        const rawHtml = fs.readFileSync(
          path.resolve(process.cwd(), 'index.html'),
          'utf-8',
        )
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml)
        const withMeta = await renderPublicReportMetaHtml(transformed, req, store)
        res.status(200).set({ 'Content-Type': 'text/html' }).send(withMeta ?? transformed)
      } catch (err) {
        next(err)
      }
    })

    app.use(vite.middlewares)
  } else {
    const distDir = path.resolve(process.cwd(), 'dist')
    const indexHtmlPath = path.join(distDir, 'index.html')

    app.use(express.static(distDir, { index: false }))
    app.use(async (req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) {
        next()
        return
      }
      if (!fs.existsSync(indexHtmlPath)) {
        res.status(500).send('Production build not found. Run npm run build first.')
        return
      }

      const rawHtml = fs.readFileSync(indexHtmlPath, 'utf-8')
      const withMeta = await renderPublicReportMetaHtml(rawHtml, req, store)
      if (withMeta) {
        res.status(200).set({ 'Content-Type': 'text/html' }).send(withMeta)
        return
      }

      res.sendFile(indexHtmlPath)
    })
  }

  const port = resolveServerPort()
  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`TokenTrim server listening on http://0.0.0.0:${port}`)
  })

  let shuttingDown = false
  const handleShutdown = (signal: string) => {
    if (shuttingDown) return
    shuttingDown = true
    console.log(`TokenTrim received ${signal}; closing server gracefully...`)
    const forceTimer = setTimeout(() => {
      console.error('Forced shutdown after drain timeout.')
      process.exit(1)
    }, 10_000)
    forceTimer.unref()
    server.close(() => {
      clearTimeout(forceTimer)
      process.exit(0)
    })
  }

  process.once('SIGTERM', () => handleShutdown('SIGTERM'))
  process.once('SIGINT', () => handleShutdown('SIGINT'))
}

await startServer()
