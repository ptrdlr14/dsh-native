import { Server } from 'node:http'
import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { ViteDevServer } from 'vite'
import { runtime } from '../src/lifecycle.ts'
import type { Context } from '@deepseek-ai/cordis'
import { createTransport, serveSurfaces } from '../src/sinks/tui-bridge.ts'

export async function startHost(
  server: ViteDevServer,
  factory: () => Promise<{
    ctx: Context
    backend: string
    loadChat(): Promise<void>
    unloadChat(): Promise<void>
    stop(): Promise<void>
  }>,
) {
  const http = server.httpServer
  if (!(http instanceof Server)) throw Error('Cordis needs an HTTP server')
  const port = server.config.server.port
  const token = randomUUID()
  const dir = join(homedir(), '.cache', 'cordis-ui-native')
  const file = join(dir, 'session-' + port)
  const app = await factory()
  const transport = await createTransport(app.ctx)
  const close = serveSurfaces(http, transport, token, port)
  http.once('listening', () => {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    rmSync(file, { force: true })
    writeFileSync(file, token, { mode: 0o600, flag: 'wx' })
  })
  console.log('[cordis] runtime ' + runtime + ' / backend ' + app.backend)
  server.middlewares.use('/__cordis/inspect', (req, res) => {
    const { host, origin } = req.headers
    if (
      req.method !== 'GET' ||
      !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '') ||
      !['localhost:' + port, '127.0.0.1:' + port, '[::1]:' + port].includes(host ?? '') ||
      (origin && origin !== 'http://' + host) ||
      req.headers['x-cordis-inspector'] !== 'read' ||
      (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')
    ) {
      res.writeHead(403).end()
      return
    }
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Cross-Origin-Resource-Policy': 'same-origin',
    })
    res.end(JSON.stringify(app.ctx.inspector.read()))
  })
  server.middlewares.use('/__cordis/backend', (_req, res) => res.end(app.backend))
  server.middlewares.use('/__cordis/runtime', (_req, res) => {
    res.end(runtime)
  })
  server.middlewares.use('/__cordis/chat', async (req, res) => {
    if (req.method !== 'POST' || req.headers.origin || req.headers.authorization !== 'Bearer ' + token) {
      res.writeHead(403).end()
      return
    }
    try {
      if (req.url === '/unload') await app.unloadChat()
      else if (req.url === '/load') await app.loadChat()
      else {
        res.writeHead(409).end()
        return
      }
      res.end(JSON.stringify(app.ctx.ui.routes))
    } catch {
      res.writeHead(409).end()
    }
  })
  const shutdown = () => {
    close()
    rmSync(file, { force: true })
    return app.stop()
  }
  const original = server.close.bind(server)
  server.close = async () => {
    await shutdown()
    await original()
  }
}
