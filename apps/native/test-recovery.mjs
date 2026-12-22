import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

if (process.argv[2] === 'interrupt') {
  const { createNative } = await import('./main.mjs')
  const app = await createNative({ name: 'test' })
  const ctx = app.ctx
  const session = ctx.semantic.connect({ role: 'workspace' }, () => {})
  const entries = async () => (await session.request({ op: 'discover' })).data.entries
  const ref = async (id) => (await entries()).find((e) => e.id === id).ref
  const settings = await session.request({ op: 'observe', ref: await ref('settings.models') })
  const configured = await session.request({
    op: 'invoke',
    ref: await ref('settings.provider'),
    input: {
      provider: 'local',
      model: 'test',
      name: 'test',
      edit: false,
      revision: settings.data.value.revision,
      url: process.env.MAGPIE_TARGET + '/v1',
    },
  })
  assert.ok(configured.ok)
  const created = await session.request({
    op: 'invoke',
    ref: await ref('conversation.create'),
    input: {},
  })
  assert.ok(created.ok)
  const started = Promise.withResolvers()
  ctx.on('agent/status', ({ status }) => {
    if (status === 'running') started.resolve()
  })
  void session.request({
    op: 'invoke',
    ref: await ref('conversation.send'),
    input: { content: 'interrupted fixture' },
  })
  await started.promise
  await fetch(process.env.MAGPIE_TARGET + '/barrier')
  await ctx.sessionPersistence.flush()
  // Deliberately leave the Profile and Agent leases in place, like an abrupt process exit.
  process.exit(0)
}

const home = mkdtempSync(join(tmpdir(), 'native-recovery-'))
const received = Promise.withResolvers()
let calls = 0
const mock = createServer(async (req, res) => {
  if (req.url === '/barrier') {
    await received.promise
    res.end()
  } else {
    calls++
    req.resume()
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.flushHeaders()
    received.resolve()
  }
})
let app
try {
  mock.listen(0, '127.0.0.1')
  await once(mock, 'listening')
  process.env.MAGPIE_TARGET = 'http://127.0.0.1:' + mock.address().port
  process.env.MAGPIE_API_KEY = randomUUID()
  await promisify(execFile)(
    process.execPath,
    ['--import', 'tsx/esm', fileURLToPath(import.meta.url), 'interrupt'],
    {
      timeout: 20000,
      env: { ...process.env, DSH_NATIVE_HOME: home, DSH_NATIVE_PERSIST: '1' },
    },
  )
  assert.equal(calls, 1)
  const { createNative } = await import('./main.mjs')
  app = await createNative({ home, name: 'test', persist: true })
  const ctx = app.ctx
  const [agent] = ctx.agents.list()
  assert.equal(ctx.agents.list().length, 1)
  assert.equal(ctx.conversation.readThread(agent).turn, null)
  assert.ok(ctx.conversation.readThread(agent).error)
  assert.equal(agent.status, 'idle')
  assert.equal(agent.inbox.nextTurn.length + agent.inbox.nextStep.length, 0)
  assert.equal(statSync(join(ctx.profileContext.dir, 'native-threads.json')).mode & 0o077, 0)
  assert.equal(calls, 1)
  await app.stop()
  app = await createNative({ home, name: 'other', persist: true })
  assert.equal(app.ctx.agents.list().length, 0)
  assert.equal(calls, 1)
  console.log(
    'OK interrupted process, profile and JSONL lease recovery, no replay, sibling profile isolated',
  )
} finally {
  mock.closeAllConnections()
  mock.close()
  await app?.stop()
  rmSync(home, { recursive: true, force: true })
}
