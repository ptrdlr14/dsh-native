import { strict as assert } from 'node:assert'
import vectors from './semantic/protocol-v1.json' with { type: 'json' }
import { negotiateSemantic } from '@deepseek-ai/dsh-semantic-actions/runtime'
import { createServer } from 'node:http'
import { WebSocket as Socket } from 'ws'
import { once } from 'node:events'
import { mkdtempSync, rmSync, existsSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate as tick } from 'node:timers/promises'
import { Context } from '@deepseek-ai/cordis'
import { SessionId } from '@deepseek-ai/dsh-session'
import { createNative } from './main.mjs'
import { semanticTransport } from './semantic/transport.mjs'
import { connectSemantic, openSemantic } from './semantic-client.mjs'

assert.deepEqual(
  { type: 'ready', role: 'desktop', ...negotiateSemantic(vectors.hello, false) },
  vectors.ready,
)
for (const invalid of vectors.invalid) assert.equal(negotiateSemantic(invalid, false), undefined)
const home = (process.env.DSH_NATIVE_HOME = mkdtempSync(join(tmpdir(), 'dsh-semantic-')))
const server = createServer()
const sockets = []
const marker = 'private-' + crypto.randomUUID()
const timeout = setTimeout(() => {
  console.error('semantic test timed out')
  process.exit(1)
}, 20000)
const agentOptions = { provider: 'test', model: 'offline' }
const create = (id) => app.ctx.agents.create({ sessionId: SessionId(id), agentOptions })
const events = []
const watchEvents = []
const wait = async (test) => {
  for (let i = 0; i < 100; i++) {
    if (test()) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  assert.fail('No matching semantic change')
}
const command = 'dsh.command.progress',
  tasks = 'dsh.session.tasks'
const list = async (client) => (await client.request('discover')).data.entries
const find = async (client, id, subject) =>
  (await list(client)).find((e) => e.id === id && (!subject || subject === e.subject))
const invoke = (client, entry, input = {}) => client.request('invoke', { ref: entry.ref, input })
let app
try {
  app = await createNative()
  const c = app.ctx
  assert.equal(c.semantic.observers.size, 1)
  const [shellObserver] = c.semantic.observers
  const transport = await c.plugin(semanticTransport(server, { directory: home }))
  server.listen(0, 'localhost')
  await once(server, 'listening')
  const port = server.address().port
  const key = join(home, 'semantic-' + port + '-operator')
  assert.equal(statSync(key).mode & 0o777, 0o600)
  const connect = async (role, onEvent) => {
    const socket = await openSemantic({ port, role, directory: home, onEvent })
    sockets.push(socket)
    return socket
  }
  await assert.rejects(connectSemantic({ port, token: 'invalid' }))
  const browser = (origin) => new Socket('ws://localhost:' + port + '/semantic/v1/progress', { origin })
  await assert.rejects(once(browser('https://example.org'), 'open'))
  const web = browser('http://localhost:' + port)
  await once(web, 'open')
  web.send(JSON.stringify({ op: 'hello' }))
  assert.equal(JSON.parse((await once(web, 'message'))[0]).role, 'progress')
  const negotiated = await openSemantic({
    port,
    directory: home,
    versions: [2, 1],
    features: ['snapshot.v1', 'unknown.v2'],
  })
  sockets.push(negotiated)
  assert.deepEqual(negotiated.features, ['snapshot.v1'])
  assert.equal(negotiated.limits.observations, 64)
  await assert.rejects(openSemantic({ port, directory: home, versions: [2] }))
  const versions = []
  const observing = await negotiated.watch('catalog', (_, seq) => versions.push(seq))
  assert.deepEqual(observing.value.entries, [])
  const reader = await connect('progress', (e) => events.push(e))
  const operator = await connect('operator', (e) => watchEvents.push(e))
  const watch = await reader.request('observe', { ref: 'catalog' })
  assert.equal(watch.data.value.entries.length, 0)
  const first = await create('alpha')
  const second = await create('beta')
  await wait(() => events.some((e) => e.value?.entries?.length === 4))
  await wait(() => versions.length > 0)
  assert.equal(versions[0], 1)
  assert.equal((await observing.close()).ok, true)
  const redacted = await list(reader)
  assert.equal(redacted.length, 4)
  assert.ok(redacted.every((e) => e.kind === 'resource'))
  const detail = await list(operator)
  assert.equal(detail.length, 6)
  const a = detail.find((e) => e.id === tasks)
  const b = detail.find((e) => e.id === tasks && e.subject !== a.subject)
  const summary = redacted.find((e) => e.id === tasks)
  assert.notEqual(a.subject, summary.subject)
  assert.equal((await reader.request('describe', { ref: a.ref })).error, 'unavailable')
  assert.equal((await reader.request('discover', { role: 'operator' })).error, 'invalid')
  const description = (await reader.request('describe', { ref: summary.ref })).data
  assert.deepEqual(description.contract.implements, ['progress'])
  assert.ok(!JSON.stringify(description).includes('content'))
  const sub = await reader.request('observe', { ref: summary.ref })
  const details = await operator.request('observe', { ref: a.ref })
  assert.equal(sub.data.value.state, 'empty')
  const record = (agent, status, content = marker) =>
    agent.session.append('todo/write', { todos: [{ content, status }] })
  record(first.agent, 'completed')
  await wait(() => events.some((e) => e.subscription === sub.data.subscription && e.seq === 1))
  await wait(() => watchEvents.some((e) => e.subscription === details.data.subscription && e.seq === 1))
  assert.ok(!JSON.stringify(events).includes(marker))
  assert.ok(JSON.stringify(watchEvents).includes(marker))
  assert.equal(events.find((e) => e.subscription === sub.data.subscription).value.completed, 1)
  assert.equal((await operator.request('observe', { ref: b.ref })).data.value.total, 0)
  const old = await find(operator, command, a.subject)
  assert.equal((await invoke(reader, old)).error, 'unavailable')
  web.send(JSON.stringify({ requestId: 1, op: 'invoke', ref: old.ref, input: {} }))
  assert.equal(JSON.parse((await once(web, 'message'))[0]).error, 'unavailable')
  web.close()
  assert.equal((await invoke(operator, old, { line: '/other' })).error, 'invalid')
  const run = await invoke(operator, old)
  assert.ok(run.ok)
  assert.equal(run.data.text, '已完成 1 / 1')
  assert.deepEqual(
    first.agent.session
      .snapshotEvents()
      .filter((e) => e.data?.commandId === run.data.commandId)
      .map((e) => e.type),
    ['command/run', 'command/done'],
  )
  assert.ok(!second.agent.session.snapshotEvents().some((e) => e.type === 'command/run'))
  console.log('OK WebSocket auth, per-peer projection, two real sessions, DSH command/run + done')
  const overlay = await first.agent.ctx.plugin({
    name: 'test-override',
    inject: ['commands', 'semantic'],
    apply(ctx) {
      const definition = {
        name: 'progress',
        description: '查看本轮任务进度',
        handler: () => ({ kind: 'success', text: 'local' }),
      }
      ctx.commands.register(definition)
      ctx.semantic.define({
        id: command,
        version: 1,
        relation: 'supports',
        title: definition.description,
        command: definition,
        contract: { execute: { implements: ['command'], name: '/progress' } },
      })
    },
  })
  const shadow = await find(operator, command, a.subject)
  assert.ok(shadow && old.ref !== shadow.ref)
  assert.equal((await invoke(operator, old)).error, 'unavailable')
  assert.equal((await invoke(operator, shadow)).data.text, 'local')
  assert.equal(
    (await invoke(operator, await find(operator, command, b.subject))).data.text,
    '已完成 0 / 0',
  )
  await overlay.dispose()
  const restored = await find(operator, command, a.subject)
  assert.ok(restored.ref !== old.ref && restored.ref !== shadow.ref)
  assert.equal((await invoke(operator, shadow)).error, 'unavailable')
  assert.equal((await invoke(operator, old)).error, 'unavailable')
  assert.equal((await invoke(operator, restored)).data.text, '已完成 1 / 1')
  const hidden = await first.agent.ctx.plugin({
    name: 'test-hidden',
    inject: ['commands'],
    apply(ctx) {
      ctx.commands.register({
        name: 'progress',
        description: '查看本轮任务进度',
        handler: () => assert.fail('not published'),
      })
    },
  })
  assert.ok(!(await find(operator, command, a.subject)))
  assert.equal((await invoke(operator, restored)).error, 'unavailable')
  await hidden.dispose()
  const plugin = await c.plugin({
    name: 'meter',
    inject: ['semantic'],
    apply(ctx) {
      ctx.semantic.define({
        id: 'demo.meter',
        title: '计数',
        version: 1,
        relation: 'contains',
        contract: { summary: { implements: ['progress'] } },
        summary: () => ({ total: 1, completed: 0 }),
      })
    },
  })
  await wait(() => events.some((e) => e.value?.entries?.some((i) => i.id === 'demo.meter')))
  const meter = await find(reader, 'demo.meter', summary.subject)
  const temp = await reader.request('observe', { ref: meter.ref })
  await plugin.dispose()
  await wait(() => events.some((e) => e.type === 'end' && e.subscription === temp.data.subscription))
  assert.ok(!(await find(reader, 'demo.meter')))
  console.log('OK scoped replacement, handler identity, fallback, dynamic plugin and withdrawal')
  const updates = []
  const scoped = c.semantic.connect({ role: 'operator', sessions: ['alpha'] }, (e) => updates.push(e))
  const one = await scoped.request({ op: 'discover' })
  assert.equal(one.data.entries.length, 3)
  const granted = one.data.entries.find((e) => e.id === tasks)
  const allowed = one.data.entries.find((e) => e.id === command)
  await scoped.request({ op: 'observe', ref: granted.ref })
  scoped.setGrant({ role: 'progress', sessions: ['alpha'] })
  await tick()
  assert.ok(updates.some((e) => e.type === 'end'))
  assert.equal(
    (await scoped.request({ op: 'invoke', ref: allowed.ref, input: {} })).error,
    'unavailable',
  )
  scoped.setGrant({ role: 'progress', sessions: [] })
  assert.equal((await scoped.request({ op: 'discover' })).data.entries.length, 0)
  scoped.close()
  const extension = await c.plugin({
    name: 'explicit-local-offers',
    inject: ['semantic', 'tools', 'agents', 'commands'],
    apply(ctx) {
      ctx.semantic.service({
        id: 'demo.info',
        version: 1,
        title: 'Agent',
        relation: 'provides',
        service: 'agents',
        fields: { status: 'string' },
        select: (agents, agent) => ({ status: agents.get(agent.id).status }),
      })
      ctx.semantic.define({
        id: 'demo.todo',
        version: 1,
        title: 'Update',
        relation: 'supports',
        tool: ctx.tools.get('todo_write', first.agent),
      })
      const echo = {
        name: 'echo',
        description: 'Echo',
        handler: ({ rawInput }) => ({ kind: 'success', text: rawInput.trimStart() }),
      }
      ctx.commands.register(echo)
      ctx.semantic.define({
        id: 'demo.echo',
        version: 1,
        title: 'Echo',
        relation: 'supports',
        command: echo,
        acceptsText: true,
      })
    },
  })
  const pub = { role: 'operator', sessions: ['beta'], tools: ['demo.todo'], commands: ['demo.echo'] }
  const local = c.semantic.connect(pub, () => {})
  const offers = async () => (await local.request({ op: 'discover' })).data.entries
  const get = async (id) => (await offers()).find((entry) => entry.id === id).ref
  const info = await get('demo.info')
  assert.deepEqual((await local.request({ op: 'observe', ref: info })).data.value, {
    status: second.agent.status,
  })
  const ref = await get('demo.todo')
  const input = { todos: [{ content: 'sample', status: 'pending' }] }
  const change = () => local.request({ op: 'invoke', ref, input })
  assert.equal(await find(operator, 'demo.todo'), undefined)
  assert.equal((await local.request({ op: 'describe', ref })).data.contract.name, 'todo_write')
  assert.equal((await offers()).filter((e) => e.id === 'demo.todo').length, 1)
  const unblock = c.tools.guard(() => 'unavailable')
  assert.equal((await change()).error, 'tool-refused')
  await unblock()
  assert.equal((await change()).ok, true)
  assert.equal(
    c.sessionProjections.getProjections(second.agent.session, ['todos']).values.todos[0].content,
    'sample',
  )
  const echo = await get('demo.echo')
  assert.equal(
    (await local.request({ op: 'invoke', ref: echo, input: { text: 'sample' } })).data.text,
    'sample',
  )
  assert.equal(
    (await local.request({ op: 'invoke', ref: echo, input: { text: 'a\nb' } })).error,
    'invalid',
  )
  local.setGrant({ ...pub, tools: [] })
  assert.equal((await change()).error, 'unavailable')
  await extension.dispose()
  assert.equal((await local.request({ op: 'describe', ref: info })).error, 'unavailable')
  local.close()
  console.log(
    'OK explicit service, command arguments, agent-scoped tool dispatch, guards and withdrawal',
  )
  const reconnect = await connect('progress')
  assert.equal((await reconnect.request('observe', { ref: summary.ref })).error, 'unavailable')
  assert.equal(
    (await reconnect.request('observe', { ref: (await find(reconnect, tasks)).ref })).data.value
      .completed,
    1,
  )
  await reader.request('unobserve', { subscription: sub.data.subscription })
  record(first.agent, 'pending')
  await list(reader)
  assert.equal(events.filter((e) => e.subscription === sub.data.subscription).length, 1)
  await first.dispose()
  await wait(() =>
    watchEvents.some((e) => e.subscription === details.data.subscription && e.type === 'end'),
  )
  assert.equal((await operator.request('observe', { ref: a.ref })).error, 'unavailable')
  assert.equal((await list(reader)).length, 2)
  assert.ok(!JSON.stringify(events).includes(marker))
  for (const plugin of c.registry.values())
    for (const f of plugin.fibers) assert.ok(f.ctx[Context.root] === c)
  await transport.dispose()
  await Promise.all(sockets.map((s) => s.closed))
  assert.ok(!existsSync(key))
  await tick()
  assert.deepEqual([...c.semantic.observers], [shellObserver])
  await app.unmountUI()
  assert.equal(c.semantic.observers.size, 0)
  console.log('OK grant narrowing, revocation, reconnect, release, single root, transport cleanup')
} finally {
  for (const s of sockets) s.close()
  server.close()
  try {
    await app?.stop()
  } finally {
    clearTimeout(timeout)
    rmSync(home, { recursive: true, force: true })
  }
}
