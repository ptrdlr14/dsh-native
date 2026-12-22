import { readAction } from './read-plan.mjs'
import { randomUUID } from 'node:crypto'
import { mkdirSync, renameSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { WebSocket, WebSocketServer } from 'ws'
import { managementGrant, invokeManagement } from '../kits/projection.mjs'
import { exampleControl } from './example-control.mjs'

import { negotiateSemantic, semanticLimits } from '@deepseek-ai/dsh-semantic-actions/runtime'

const MAX_FRAME = semanticLimits.frame
const MAX_BUFFERED = semanticLimits.backlog
const local = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

// The development channel accepts local clients only. No principal or
// resource list is taken from the wire. Each grant belongs to the host.
export function semanticTransport(
  server,
  {
    directory = join(homedir(), '.cache', 'cordis-ui-native'),
    pairing,
    manage = false,
    loadExample,
    loadChecks,
    loadMeter,
    loadPresets,
    loadReviewer,
    loadLabels,
    views,
  } = {},
) {
  return {
    name: 'semantic-transport',
    inject: ['semantic'],
    apply(ctx) {
      const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME })
      const credentials = new Map()
      const examples = new Map(views)
      if (loadExample) examples.set('projects', exampleControl(ctx, loadExample))
      if (loadPresets) examples.set('presets', exampleControl(ctx, loadPresets))
      if (loadReviewer) examples.set('reviewer', exampleControl(ctx, loadReviewer))
      if (loadLabels) examples.set('labels', exampleControl(ctx, loadLabels))
      if (loadMeter) examples.set('meter', exampleControl(ctx, loadMeter))
      if (loadChecks) examples.set('checks', exampleControl(ctx, loadChecks))
      function provision() {
        const port = server.address().port
        mkdirSync(directory, { recursive: true, mode: 0o700 })
        mkdirSync(join(directory, 'nsh'), { recursive: true, mode: 0o700 })
        for (const role of [
          'progress',
          'operator',
          'workspace',
          'desktop',
          'reader',
          'nsh',
          ...(manage ? ['kits'] : []),
        ]) {
          const path =
            role === 'nsh'
              ? join(directory, 'nsh', String(port))
              : join(directory, 'semantic-' + port + '-' + role)
          const secret = randomUUID()
          const staging = path + '.' + randomUUID()
          writeFileSync(staging, secret, { flag: 'wx', mode: 0o600 })
          renameSync(staging, path)
          credentials.set(secret, { role, path })
        }
      }
      function upgrade(req, socket, head) {
        const surface =
          req.url === '/semantic/v1/reader'
            ? 'reader'
            : req.url === '/semantic/v1/preview'
              ? 'preview'
              : req.url === '/semantic/v1/studio'
                ? 'studio'
                : req.url === '/semantic/v1/board'
                  ? 'board'
                  : undefined
        const interactive = pairing && (req.url === '/semantic/v1/workspace' || surface)
        const browser = interactive || req.url === '/semantic/v1/progress'
        if (!browser && req.url !== '/semantic/v1') return
        const port = server.address()?.port
        const validHost = ['127.0.0.1', '[::1]', 'localhost'].some(
          name => req.headers.host === name + ':' + port,
        )
        const trusted = browser
          ? req.headers.origin === 'http://' + req.headers.host
          : req.headers.origin === undefined
        if (!port || !validHost || !local.has(req.socket.remoteAddress) || !trusted) {
          socket.destroy()
          return
        }
        wss.handleUpgrade(req, socket, head, ws =>
          serve(
            ctx,
            ws,
            browser ? null : credentials,
            pairing,
            interactive ? (pairing.session(req) ?? '') : undefined,
            examples,
            surface,
            ctx.get('nativeKits'),
          ),
        )
      }
      ctx.effect(() => {
        server.on('upgrade', upgrade)
        server.once('listening', provision)
        return () => {
          server.off('upgrade', upgrade)
          server.off('listening', provision)
          for (const client of wss.clients) client.terminate()
          wss.close()
          for (const [token, { path }] of credentials) {
            try {
              if (readFileSync(path, 'utf8') === token) unlinkSync(path)
            } catch (error) {
              if (error.code !== 'ENOENT') throw error
            }
          }
          credentials.clear()
          pairing?.clear()
        }
      })
      if (server.listening) {
        server.off('listening', provision)
        provision()
      }
    },
  }
}

function serve(ctx, ws, credentials, pairing, browserId, examples, surface, kits) {
  let unsubscribe
  let waiting = false,
    localAdmin = false
  let peer,
    last = 0,
    inFlight = 0
  const timer = setTimeout(() => ws.terminate(), 5000)
  // observe() can yield while another request already invalidates the newly created cursor.
  const announced = new Set()
  const early = new Map()
  let buffered = 0,
    observing = 0
  function notify(frame) {
    const id = frame.subscription
    if (!announced.has(id)) {
      if (!observing) return
      buffered += Buffer.byteLength(JSON.stringify(frame))
      if (buffered > MAX_BUFFERED) return ws.terminate()
      if (!early.has(id)) early.set(id, [])
      early.get(id).push(frame)
      return
    }
    if (frame.type === 'end') announced.delete(id)
    send(frame)
  }
  const send = frame => {
    if (ws.readyState !== WebSocket.OPEN) return
    const data = JSON.stringify(frame)
    if (ws.bufferedAmount + Buffer.byteLength(data) > MAX_BUFFERED) {
      ws.terminate()
      return
    }
    ws.send(data)
  }
  ws.once('close', () => {
    clearTimeout(timer)
    unsubscribe?.()
    peer?.close()
  })
  ws.on('error', () => ws.terminate())
  ws.on('message', async (data, binary) => {
    if (waiting) return ws.close(1008)
    if (binary) return ws.close(1003)
    let frame
    try {
      frame = JSON.parse(data.toString())
    } catch {
      return ws.close(1007)
    }
    if (!frame || typeof frame !== 'object' || Array.isArray(frame)) return ws.close(1008)
    try {
      if (!peer) {
        // Same-origin browser clients are confined to aggregate progress, like the local UI.
        const grant = credentials === null ? { role: 'progress' } : credentials.get(frame.token)
        const selected = negotiateSemantic(frame, credentials !== null)
        if (!grant || !selected) return ws.close(1008)
        clearTimeout(timer)
        const ready = role => {
          waiting = false
          if (role === 'kits') {
            if (!credentials || !kits) return ws.close(1008)
            const session = ctx.semantic.connect(managementGrant, notify)
            const adapter = { request: (op, args) => session.request({ op, ...args }) }
            peer = {
              close: session.close,
              request: request =>
                request.op === 'kit'
                  ? invokeManagement(adapter, 'change', request.change)
                  : session.request(request),
            }
            session.signal.addEventListener('abort', () => ws.close(1001), { once: true })
            send({ type: 'ready', ...selected, role })
            return
          }
          peer = ctx.semantic.connect(
            role === 'reader' || surface === 'reader'
              ? { role: 'workspace', taskOnly: true, reader: true, commands: [], actionIds: [] }
              : role === 'nsh'
                ? {
                    role: 'workspace',
                    surface: true,
                    nsh: true,
                    commands: [],
                    resourceIds: [
                      ...[...ctx.semantic.portable].map(id => 'form:' + id),
                      ...[...ctx.semantic.portableCollections].map(id => 'resource:' + id),
                      'conversation.list',
                      'conversation.detail',
                      'conversation.history',
                      'conversation.goal',
                      'conversation.trace',
                      'dsh.session.tasks',
                      'plugins.catalog',
                      'settings.models',
                    ],
                    actionIds: [
                      ...[...ctx.semantic.portable].map(readAction),
                      'conversation.create',
                      'conversation.send',
                      'conversation.card',
                      'conversation.keep',
                      'conversation.stop',
                      'conversation.older',
                      'settings.provider',
                      'settings.select',
                      'plugins.refresh',
                      'goal.create',
                      'goal.pause',
                      'goal.resume',
                      'goal.complete',
                    ],
                  }
                : role === 'desktop'
                  ? {
                      role: 'workspace',
                      desktop: true,
                      commands: [],
                      actionIds: [
                        'conversation.create',
                        'conversation.send',
                        'conversation.stop',
                        'conversation.older',
                        'task-layout.plan',
                      ],
                    }
                  : {
                      role,
                      taskOnly: surface === 'board',
                      studio: surface === 'studio',
                      relations: surface === 'studio',
                      preview: surface === 'preview',
                    },
            notify,
          )
          peer.signal.addEventListener('abort', () => ws.close(1001), { once: true })
          send({ type: 'ready', ...selected, role: surface ?? role })
          if (kits && surface === 'studio')
            unsubscribe = kits.subscribe(paths => send({ type: 'renderers', paths }))
        }
        if (browserId !== undefined) {
          waiting = true
          pairing.wait(
            browserId,
            ws,
            () => ready('workspace'),
            surface === 'reader' ? 'reader' : 'workspace',
          )
        } else {
          localAdmin = !!credentials && grant.role === 'workspace'
          ready(grant.role)
        }
        return
      }
      const { requestId, ...request } = frame
      // Never re-execute a repeated request id on the same connection.
      if (!Number.isSafeInteger(requestId) || requestId <= last) return ws.close(1008)
      last = requestId
      if (inFlight >= semanticLimits.inFlight)
        return send({ type: 'result', requestId, ok: false, error: 'limit' })
      inFlight++
      if (request.op === 'observe') observing++
      try {
        let outcome
        if (request.op === 'pair' && localAdmin) outcome = { ok: !!pairing?.approve(request.code) }
        else if (
          request.op === 'example' &&
          localAdmin &&
          Object.keys(request).every(k => ['op', 'operation', 'name'].includes(k))
        ) {
          const control = examples.get(request.name ?? 'projects')
          outcome = control ? await control(request.operation) : { ok: false, error: 'invalid' }
        } else outcome = await peer.request(request)
        send({ type: 'result', requestId, ...outcome })
        if (outcome.ok && request.op === 'observe') {
          const id = outcome.data.subscription
          announced.add(id)
          const frames = early.get(id) ?? []
          early.delete(id)
          for (const frame of frames) {
            buffered -= Buffer.byteLength(JSON.stringify(frame))
            notify(frame)
          }
        }
        if (outcome.ok && request.op === 'unobserve') announced.delete(request.subscription)
      } finally {
        if (request.op === 'observe' && !--observing) {
          early.clear()
          buffered = 0
        }
        inFlight--
      }
    } catch {
      ws.close(1011)
    }
  })
}
