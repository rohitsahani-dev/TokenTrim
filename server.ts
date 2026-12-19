import fs from 'node:fs'
import path from 'node:path'
import express from 'express'

// Enable Node 22 native execution (`node server.ts`) to resolve extensionless TypeScript imports inside src/
await import('tsx/esm/api').then(({ register }) => {
  register()
})

const { createApiApp } = await import('./server/app.ts')

function resolveServerPort(): number {
  const defaultPort = Number(process.env.DEFAULT_APP_PORT || 3000)
  const envPort = process.env.PORT ? Number(process.env.PORT) : undefined
  const nginxPort = process.env.NGINX_PORT ? Number(process.env.NGINX_PORT) : undefined

  if (envPort && Number.isFinite(envPort) && envPort > 0 && envPort !== nginxPort) {
    return envPort
  }
  return Number.isFinite(defaultPort) && defaultPort > 0 ? defaultPort : 3000
}

async function startServer() {
  const app = createApiApp()
  const isProduction = process.env.NODE_ENV === 'production'

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite')
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    })
    app.use(vite.middlewares)
  } else {
    const distDir = path.resolve(process.cwd(), 'dist')
    const indexHtmlPath = path.join(distDir, 'index.html')

    app.use(express.static(distDir, { index: false }))
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) {
        next()
        return
      }
      if (!fs.existsSync(indexHtmlPath)) {
        res.status(500).send('Production build not found. Run npm run build first.')
        return
      }
      res.sendFile(indexHtmlPath)
    })
  }

  const port = resolveServerPort()
  app.listen(port, '0.0.0.0', () => {
    console.log(`TokenTrim server listening on http://0.0.0.0:${port}`)
  })
}

await startServer()
