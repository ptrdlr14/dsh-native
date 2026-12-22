import { strict as assert } from 'node:assert'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate as tick } from 'node:timers/promises'
import { WebSocket } from 'ws'
import { Context } from '@deepseek-ai/cordis'
import { SessionId } from '@deepseek-ai/dsh-session'
import { createNative } from './main.mjs'
import { semanticTransport } from './semantic/transport.mjs'
import { pairing } from './semantic/pairing.mjs'
import { createBoard } from './semantic/board.mjs'
import { defineTaskList } from './semantic/task-list.mjs'
import { installTaskViews } from './semantic/task-views.mjs'
import { openSemantic } from './semantic-client.mjs'

const home = (process.env.DSH_NATIVE_HOME = mkdtempSync(join(tmpdir(), 'dsh-board-')))
const server = createServer()
const timeout = setTimeout(() => {
  console.error('board test timeout')
  process.exit(1)
}, 20000)
const sockets = []
let app, board
try {
  const assets = () =>
    ['html', 'mjs'].map((ext) =>
      readFileSync(new URL('./semantic/board.' + ext, import.meta.url), 'utf8'),
    )
  const before = assets()
  for (const code of before)
    assert.doesNotMatch(
      code,
      /tracking\.|dsh\.session|release\.checks|发布自查|项目任务|本轮任务|project-store|import .*@deepseek/,
    )
  app = await createNative()
  const c = app.ctx
  const host = await c.plugin(
    semanticTransport(server, {
      directory: home,
      views: await installTaskViews(c),
      pairing: pairing(),
      loadExample: () => import('./examples/projects.mjs'),
      loadChecks: () => import('./examples/checks.mjs'),
    }),
  )
  server.listen(0, 'localhost')
  await once(server, 'listening')
  const port = server.address().port
  async function open(role) {
    const socket = await openSemantic({ port, role, directory: home })
    sockets.push(socket)
    return socket
  }
  const admin = await open('workspace'),
    reader = await open('progress'),
    operator = await open('operator')
  const browser = {
    origin: 'http://localhost:' + port,
    headers: { Cookie: 'dsh-semantic-' + port + '=' + crypto.randomUUID() },
  }
  const socket = new WebSocket('ws://localhost:' + port + '/semantic/v1/board', browser)
  sockets.push(socket)
  await once(socket, 'open')
  socket.send('{"op":"hello"}')
  const { code } = JSON.parse((await once(socket, 'message'))[0])
  assert.ok(code)
  const ready = once(socket, 'message')
  assert.ok((await admin.request('pair', { code })).ok)
  assert.equal(JSON.parse((await ready)[0]).role, 'board')
  // Same paired browser, distinct server-side disclosure on the two connections.
  const studio = new WebSocket('ws://localhost:' + port + '/semantic/v1/studio', browser)
  sockets.push(studio)
  await once(studio, 'open')
  studio.send('{"op":"hello"}')
  assert.equal(JSON.parse((await once(studio, 'message'))[0]).role, 'studio')
  studio.send('{"op":"discover","requestId":1}')
  const entries = JSON.parse((await once(studio, 'message'))[0]).data.entries
  assert.equal(entries.length, 8)
  assert.equal(entries.filter((e) => e.implements.includes('task-view.v1')).length, 5)
  assert.equal(entries.filter((e) => e.id.startsWith('task-layout.')).length, 3)
  studio.send('{"op":"example","requestId":2,"name":"calendar","operation":"unload"}')
  assert.equal(JSON.parse((await once(studio, 'message'))[0]).ok, false)
  studio.close()
  const preview = new WebSocket('ws://localhost:' + port + '/semantic/v1/preview', browser)
  sockets.push(preview)
  await once(preview, 'open')
  preview.send('{"op":"hello"}')
  assert.equal(JSON.parse((await once(preview, 'message'))[0]).role, 'preview')
  preview.send('{"op":"discover","requestId":1}')
  const previewEntries = JSON.parse((await once(preview, 'message'))[0]).data.entries
  assert.equal(previewEntries.length, 5)
  assert.ok(previewEntries.every((e) => e.kind === 'resource' && e.implements.includes('task-view.v1')))
  preview.close()
  const calls = new Map()
  let id = 0,
    view
  function request(op, params = {}) {
    const requestId = ++id
    return new Promise((resolve) => {
      calls.set(requestId, resolve)
      socket.send(JSON.stringify({ requestId, op, ...params }))
    })
  }
  socket.on('message', (data) => {
    const frame = JSON.parse(data.toString())
    if (frame.type !== 'result') return board.event(frame)
    calls.get(frame.requestId)(frame)
    calls.delete(frame.requestId)
  })
  board = createBoard(request, (snapshot) => (view = snapshot))
  const source = (key) => view.sources.find((s) => s.entry.id === key)
  const wait = async (pred) => {
    for (let i = 0; i < 150; i++) {
      if (pred()) return
      await new Promise((r) => setTimeout(r, 10))
    }
    assert.fail('expected observation did not arrive')
  }
  const manage = async (name, operation) => {
    const result = await admin.request('example', { name, operation })
    assert.equal(result.data?.loaded, operation === 'load')
  }
  const catalog = async (client) => (await client.request('discover')).data.entries
  const data = async (name) => {
    const record = (await catalog(admin)).find((e) => e.id === name)
    const { data } = await admin.request('observe', { ref: record.ref })
    await admin.request('unobserve', { subscription: data.subscription })
    return data.value
  }
  await board.start()
  assert.deepEqual(view.sources, [])
  assert.equal((await request('example', { name: 'projects', operation: 'load' })).ok, false)
  assert.equal((await admin.request('example', { name: 'unknown', operation: 'load' })).ok, false)
  const test = await c.agents.create({
    sessionId: SessionId('fixture'),
    agentOptions: { provider: 'offline', model: 'test' },
  })
  const duplicate = '验证动态装卸'
  const write = (rows) => test.agent.session.append('todo/write', { todos: rows })
  write([{ content: duplicate, status: 'in_progress' }])
  await wait(() => view.sources[0]?.rows.length === 1)
  const session = view.sources[0]
  assert.equal(session.action, undefined)
  await assert.rejects(board.move(session, session.rows[0], 'completed'), /retired/)
  await manage('projects', 'load')
  await manage('checks', 'load')
  await wait(() => view.sources.length === 3 && view.sources.every((s) => s.state === 'ready'))
  assert.deepEqual(
    (await request('discover')).data.entries.map((e) => e.id).sort(),
    [
      'dsh.session.tasks',
      'tracking.board',
      'tracking.board.move',
      'release.checks',
      'release.checks.move',
    ].sort(),
  )
  assert.ok(!(await catalog(reader)).some((e) => e.implements.includes('tasks.v1')))
  assert.equal((await catalog(operator)).filter((e) => e.implements.includes('tasks.v1')).length, 1)
  const checks = source('release.checks'),
    project = source('tracking.board')
  const named = (s) => s.rows.find((t) => t.title === duplicate)
  assert.deepEqual(
    [session, project, checks].map((s) => named(s).status),
    ['in_progress', 'completed', 'pending'],
  )
  const original = named(checks)
  await assert.rejects(board.move(checks, original, 'in_progress'), /unsupported/)
  const forged = await request('invoke', {
    ref: checks.action,
    input: { id: original.id, status: 'in_progress', revision: original.revision },
  })
  assert.equal(forged.error, 'unsupported')
  await board.move(checks, original, 'completed')
  await wait(() => named(checks)?.status === 'completed')
  assert.equal(named(project).revision, 1)
  assert.equal(named(session).status, 'in_progress')
  const stale = await request('invoke', {
    ref: checks.action,
    input: { id: original.id, status: 'pending', revision: original.revision },
  })
  assert.equal(stale.error, 'conflict')
  await assert.rejects(board.move(checks, original, 'completed'), /retired/)
  const record = named(project)
  await board.move(project, record, 'in_progress')
  await wait(() => named(project)?.status === 'in_progress')
  assert.equal((await data('tracking.tasks')).find((t) => t.id === record.id).status, 'active')
  assert.equal((await data('tracking.projects')).find((p) => p.title === '插件中心').progress, 0)
  const tasks = (await catalog(admin)).find((e) => e.id === 'tracking.tasks.update')
  const current = (await data('tracking.tasks')).find((t) => t.id === record.id)
  const { title, milestone, member, priority } = current
  const result = await admin.request('invoke', {
    ref: tasks.ref,
    input: {
      id: record.id,
      revision: current.revision,
      values: { title, milestone, member, priority, status: 'completed' },
    },
  })
  assert.ok(result.ok)
  await wait(() => named(project)?.status === 'completed')
  assert.equal((await data('tracking.projects')).find((p) => p.title === '插件中心').progress, 50)
  write([{ content: 'only new row', status: 'pending' }])
  await wait(() => session.rows[0]?.title === 'only new row')
  assert.equal(session.rows.length, 1)
  console.log(
    'OK paired task-only channel, three independent sources, same title, writes in both directions, read-only and two-state rules',
  )
  // A fourth provider intentionally collides with the checklist row key.
  let failing = false
  const other = await c.plugin({
    name: 'board-other',
    inject: ['semantic'],
    apply(ctx) {
      defineTaskList(ctx, {
        id: 'outside.example',
        title: 'External',
        read: () => {
          if (failing) throw Error('Temporary projection failure')
          return [{ id: original.id, title: duplicate, status: 'pending', revision: 1, moves: [] }]
        },
      })
    },
  })
  await wait(() => source('outside.example')?.state === 'ready')
  const oldSource = source('outside.example').entry.ref
  failing = true
  c.semantic.invalidate()
  await wait(() => source('outside.example')?.state === 'unavailable')
  assert.equal(source('outside.example').rows.length, 0)
  failing = false
  c.semantic.invalidate()
  await wait(() => source('outside.example')?.state === 'ready')
  assert.notEqual(source('outside.example').entry.ref, oldSource)
  assert.equal((await request('observe', { ref: oldSource })).error, 'unavailable')
  assert.equal(source('tracking.board'), project)
  console.log('OK real board resubscribes after a transient read failure and rejects the retired reference')
  assert.equal(named(source('outside.example')).status, 'pending')
  assert.equal(named(checks).status, 'completed')
  const grant = { role: 'workspace', taskOnly: true }
  const restricted = c.semantic.connect({ ...grant, actionIds: [] }, () => {})
  const selectAllowed = async () =>
    (await restricted.request({ op: 'discover' })).data.entries.filter((e) => e.kind === 'command')
  assert.equal((await selectAllowed()).length, 0)
  restricted.setGrant({ ...grant, actionIds: ['release.checks.move'] })
  const [allowed] = await selectAllowed()
  assert.equal(allowed.id, 'release.checks.move')
  restricted.setGrant({ ...grant, actionIds: [] })
  const denied = await restricted.request({
    op: 'invoke',
    ref: allowed.ref,
    input: { id: original.id, revision: named(checks).revision, status: 'pending' },
  })
  assert.equal(denied.error, 'unavailable')
  restricted.close()
  const binding = project.action
  const cmd = {
    ref: binding,
    input: { id: record.id, revision: named(project).revision, status: 'pending' },
  }
  const blocked = await operator.request('invoke', cmd)
  assert.equal(blocked.error, 'unavailable')
  await manage('projects', 'unload')
  await wait(() => !source('tracking.board'))
  assert.equal((await request('invoke', cmd)).error, 'unavailable')
  assert.equal(source('release.checks'), checks)
  assert.equal(named(checks).status, 'completed')
  await manage('projects', 'load')
  await wait(() => source('tracking.board')?.state === 'ready')
  assert.notEqual(source('tracking.board').action, binding)
  assert.equal((await request('invoke', cmd)).error, 'unavailable')
  await manage('checks', 'unload')
  await wait(() => !source('release.checks'))
  await manage('checks', 'load')
  await wait(() => source('release.checks')?.state === 'ready')
  assert.equal(named(source('release.checks')).status, 'completed')
  await other.dispose()
  await test.dispose()
  await wait(() => view.sources.length === 2)
  assert.ok(view.sources.every((s) => s.entry.subject === 'application'))
  board.stop()
  await tick()
  const meta = (await request('inspect')).data
  assert.equal(meta.role, 'board')
  assert.ok(meta.entries.every((e) => e.subscriptions === 0))
  assert.deepEqual(before, assets())
  for (const plugin of c.registry.values())
    for (const f of plugin.fibers) assert.ok(f.ctx[Context.root] === c)
  await host.dispose()
  console.log(
    'OK colliding IDs, provider withdrawal, stale references, restoration, disposal and one Cordis root',
  )
} finally {
  for (const client of sockets) client.close()
  server.close()
  try {
    await app?.stop()
  } finally {
    clearTimeout(timeout)
    rmSync(home, { recursive: true, force: true })
  }
}
