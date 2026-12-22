import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { WebSocket } from 'ws'
import { createNative } from './main.mjs'
import { openSemantic } from './semantic-client.mjs'
import { pairing } from './semantic/pairing.mjs'
import { semanticTransport } from './semantic/transport.mjs'
import * as projects from './examples/projects.mjs'

const run = promisify(execFile)
const home = mkdtempSync(join(tmpdir(), 'reader-test-'))
const auth = pairing()
const server = createServer((req, res) => {
  auth.prepare(req, res)
  res.end()
})
const clients = []
let app
try {
  app = await createNative({ home })
  const fiber = await app.ctx.plugin(projects)
  await app.ctx.plugin(semanticTransport(server, { directory: home, pairing: auth }))
  server.listen(0, 'localhost')
  await once(server, 'listening')
  const port = server.address().port
  const origin = 'http://localhost:' + port
  const response = await fetch(origin)
  const cookie = response.headers.get('set-cookie').split(';')[0]
  const connect = async (path) => {
    const ws = new WebSocket('ws://localhost:' + port + '/semantic/v1/' + path, {
      origin,
      headers: { Cookie: cookie },
    })
    clients.push(ws)
    await once(ws, 'open')
    ws.send(JSON.stringify({ op: 'hello', versions: [1], features: ['snapshot.v1'] }))
    return ws
  }
  const next = async (ws) =>
    JSON.parse((await once(ws, 'message', { signal: AbortSignal.timeout(5000) }))[0])
  const admin = await openSemantic({ role: 'workspace', port, directory: home })
  clients.push(admin)
  const mobile = await connect('reader')
  const pair = await next(mobile)
  const ready = next(mobile)
  assert.ok((await admin.request('pair', { code: pair.code })).ok)
  assert.equal((await ready).role, 'reader')
  const broader = await connect('workspace')
  assert.equal((await next(broader)).type, 'pair')
  broader.close()
  let requestId = 0
  const call = (op, fields = {}) => {
    mobile.send(JSON.stringify({ op, requestId: ++requestId, ...fields }))
    return next(mobile)
  }
  const entries = (await call('discover')).data.entries
  assert.equal(entries.length, 1)
  assert.equal(entries[0].kind, 'resource')
  const ref = entries[0].ref
  assert.equal((await call('inspect')).ok, false)
  assert.equal((await call('invoke', { ref, input: {} })).ok, false)
  const baseline = (await call('observe', { ref })).data
  assert.equal(baseline.value.items.length, 6)
  const cwd = fileURLToPath(new URL('./tui/', import.meta.url))
  const { stdout } = await run('cargo', ['run', '--locked', '--quiet', '--', '--check'], {
    cwd,
    env: { ...process.env, CORDIS_CREDENTIAL_DIR: home, NATIVE_PORT: String(port) },
    timeout: 120000,
  })
  assert.deepEqual(JSON.parse(stdout), { sources: 1, rows: 6, seq: 0 })
  const ended = next(mobile)
  await fiber.dispose()
  assert.equal((await ended).type, 'end')
  assert.equal((await call('observe', { ref })).error, 'unavailable')
  console.log(
    'OK paired mobile and Rust, matching snapshots, separate workspace approval, no writes and withdrawal',
  )
} finally {
  for (const client of clients) client.close()
  server.close()
  await app?.stop()
  rmSync(home, { recursive: true, force: true })
}
