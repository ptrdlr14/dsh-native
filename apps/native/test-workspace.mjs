import { strict as assert } from 'node:assert'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WebSocket } from 'ws'
import { Context } from '@deepseek-ai/cordis'
import { semanticTransport } from './semantic/transport.mjs'
import { pairing } from './semantic/pairing.mjs'
import { openSemantic } from './semantic-client.mjs'

const home = (process.env.DSH_NATIVE_HOME = mkdtempSync(join(tmpdir(), 'dsh-workspace-')))
const secret = (process.env.MAGPIE_API_KEY = crypto.randomUUID())
const marker = 'private-' + crypto.randomUUID()
let waiting,
  requests = 0
const mock = createServer(async (req, res) => {
  let raw = ''
  for await (const buf of req) raw += buf
  const { messages, model } = JSON.parse(raw)
  requests++
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  const chunk = (delta, finish_reason = null) =>
    res.write(
      'data: ' +
        JSON.stringify({
          id: 'chatcmpl-local',
          object: 'chat.completion.chunk',
          created: 123,
          model,
          choices: [{ index: 0, delta, finish_reason }],
        }) +
        '\n\n',
    )
  chunk({ role: 'assistant' })
  if (messages.some((m) => m.role === 'user' && JSON.stringify(m).includes('HOLD'))) {
    waiting()
    return
  }
  chunk({ content: 'fixture reply' })
  chunk({}, 'stop')
  res.end('data: [DONE]\n\n')
})
const server = createServer()
const connect = async (port, role, onEvent) => openSemantic({ port, role, directory: home, onEvent })
const timeout = setTimeout(() => {
  console.error('test timeout')
  process.exit(1)
}, 30000)
let app
try {
  mock.listen(0, '127.0.0.1')
  await once(mock, 'listening')
  process.env.MAGPIE_TARGET = 'http://127.0.0.1:' + mock.address().port
  const url = process.env.MAGPIE_TARGET + '/v1'
  const { createNative } = await import('./main.mjs')
  app = await createNative({ persist: true })
  const c = app.ctx
  const auth = pairing()
  const transport = await c.plugin(semanticTransport(server, { directory: home, pairing: auth }))
  server.listen(0, 'localhost')
  await once(server, 'listening')
  const port = server.address().port
  const privateEvents = [],
    progressEvents = []
  const client = await connect(port, 'workspace', (m) => privateEvents.push(m))
  const other = await connect(port, 'workspace')
  const watcher = await connect(port, 'progress', (m) => progressEvents.push(m))
  const operator = await connect(port, 'operator')
  const list = async (p) => (await p.request('discover')).data.entries
  const ref = async (p, id, sessionId) =>
    (await list(p)).find((e) => e.id === id && e.sessionId === sessionId).ref
  const view = async (p, id, sid) => {
    const v = await p.request('observe', { ref: await ref(p, id, sid) })
    assert.ok(v.ok, id)
    await p.request('unobserve', { subscription: v.data.subscription })
    return v.data.value
  }
  const call = async (p, id, input = {}, sessionId) =>
    p.request('invoke', { ref: await ref(p, id, sessionId), input })
  const web = new WebSocket('ws://localhost:' + port + '/semantic/v1/workspace', {
    origin: 'http://localhost:' + port,
    headers: { Cookie: 'dsh-semantic-' + port + '=' + crypto.randomUUID() },
  })
  await once(web, 'open')
  web.send('{"op":"hello"}')
  const frame = JSON.parse((await once(web, 'message'))[0])
  assert.equal(frame.type, 'pair')
  assert.ok(!(await operator.request('pair', { code: frame.code })).ok)
  const ready = once(web, 'message')
  assert.ok((await client.request('pair', { code: frame.code })).ok)
  assert.equal(JSON.parse((await ready)[0]).role, 'workspace')
  assert.ok(!(await client.request('pair', { code: frame.code })).ok)
  web.close()
  assert.deepEqual(await list(watcher), [])
  assert.ok(!(await operator.request('inspect')).ok)
  assert.ok(!(await call(client, 'conversation.create')).ok)
  const models = await view(client, 'settings.models')
  assert.deepEqual(
    models.fields.map((f) => f.id),
    ['provider', 'name', 'url', 'model'],
  )
  const add = {
    provider: 'local',
    name: 'local',
    model: 'test',
    url,
    edit: false,
    revision: models.revision,
  }
  assert.equal((await call(client, 'settings.provider', { ...add, apiKey: secret })).error, 'invalid')
  assert.equal(
    (await call(client, 'settings.provider', { ...add, url: 'https://example.org/v1' })).error,
    'gateway',
  )
  assert.ok((await call(client, 'settings.provider', add)).ok)
  assert.equal((await call(other, 'settings.provider', add)).error, 'conflict')
  const applied = await view(client, 'settings.models')
  assert.ok(applied.entries[0].editable)
  assert.ok(
    (
      await call(client, 'settings.provider', {
        ...add,
        model: 'test2',
        edit: true,
        revision: applied.revision,
      })
    ).ok,
  )
  const config = await view(other, 'settings.models')
  assert.ok(!JSON.stringify(config).includes(secret))
  assert.ok(!readFileSync(c.profileContext.patchPath, 'utf8').includes(secret))
  assert.equal(config.selected.model, 'test2')
  console.log('OK local pairing, role separation, redacted schema, create/edit/conflict')
  const create = async () => {
    const r = await call(client, 'conversation.create')
    assert.ok(r.ok)
    return r.data.sessionId
  }
  const a = await create(),
    b = await create()
  assert.notEqual(a, b)
  assert.ok(!c.nativeSession.agent)
  assert.equal((await view(client, 'conversation.list')).length, 2)
  await watcher.request('observe', { ref: 'catalog' })
  const send = await ref(client, 'conversation.send', a)
  assert.equal(
    (await other.request('invoke', { ref: send, input: { content: 'test' } })).error,
    'unavailable',
  )
  assert.equal(
    (await client.request('invoke', { ref: send, input: { content: 'test', sessionId: b } })).error,
    'invalid',
  )
  assert.equal((await call(client, 'conversation.send', { content: ' ' }, a)).error, 'invalid')
  const sub = await client.request('observe', { ref: await ref(client, 'conversation.history', a) })
  const hold = new Promise((r) => (waiting = r))
  const pending = client.request('invoke', { ref: send, input: { content: 'HOLD' } })
  await hold
  const turn = (await view(other, 'conversation.detail', a)).turn
  assert.ok(turn)
  assert.equal((await call(client, 'conversation.send', { content: 'test' }, a)).error, 'busy')
  assert.equal((await call(other, 'conversation.stop', { turn: crypto.randomUUID() }, a)).error, 'stale')
  const ok = await call(other, 'conversation.send', { content: marker }, b)
  assert.ok(ok.ok, ok.error)
  assert.equal((await view(client, 'conversation.history', b)).messages[0].content, marker)
  assert.equal((await view(client, 'conversation.history', a)).messages.length, 0)
  assert.ok((await call(other, 'conversation.stop', { turn }, a)).ok)
  assert.equal((await pending).error, 'cancelled')
  assert.equal((await view(client, 'conversation.detail', a)).turn, null)
  assert.ok(!JSON.stringify(progressEvents).includes(marker))
  assert.ok(!(await list(operator)).some((e) => e.id.startsWith('conversation.')))
  const info = (await client.request('inspect')).data
  assert.ok(!JSON.stringify(info).includes(marker))
  assert.ok(
    info.entries.some(
      (e) =>
        e.id === 'conversation.history' && e.subscriptions === 1 && e.owner === 'semantic-conversations',
    ),
  )
  assert.ok(info.entries.every((e) => !('ref' in e) && !('sessionId' in e)))
  assert.ok(
    privateEvents.some((m) => m.subscription === sub.data.subscription && m.value.pending === 'HOLD'),
  )
  assert.ok((await client.request('unobserve', { subscription: sub.data.subscription })).ok)
  assert.equal(requests, 2)
  for (let i = 1; i <= 10; i++) {
    const delivered = await call(other, 'conversation.send', { content: 'message-' + i }, b)
    assert.ok(delivered.ok)
  }
  const page = await view(other, 'conversation.history', b)
  assert.equal(page.from, 2)
  assert.equal(page.messages.length, 20)
  const earlier = await call(other, 'conversation.older', { before: page.from }, b)
  assert.equal(earlier.data.messages.length, 2)
  assert.equal(earlier.data.messages[0].content, marker)
  const narrowed = c.semantic.connect({ role: 'workspace', sessions: [a] }, () => {})
  const limited = (await narrowed.request({ op: 'discover' })).data.entries
  assert.ok(limited.some((e) => e.id === 'conversation.detail'))
  assert.ok(limited.every((e) => e.subject !== 'application' && e.sessionId !== b))
  assert.ok(!(await narrowed.request({ op: 'inspect' })).ok)
  narrowed.close()
  assert.ok(info.entries.every((e) => Number.isInteger(e.binding)))
  assert.ok(!(await operator.request('invoke', { ref: send, input: { content: 'wrong peer' } })).ok)
  console.log(
    'OK concurrent independent sessions, stale stop, cancellation, history and Inspector isolation',
  )
  // The ordinary MountBatch controls and a separate socket consume the same
  // business bindings. Neither caller can choose the other's focus or refs.
  const surface = c.nativeSurface
  const press = async (id, value) => c.uiKernel.actions.dispatch(id, 'click', value)
  const component = (id) => c.uiKernel.getComponent(id)
  const api = (await list(client)).map((e) => e.id)
  assert.ok(
    !api.some((id) => ['conversation.select', 'conversation.focus', 'conversation.new'].includes(id)),
  )
  assert.equal(surface.models.selected.model, 'test2')
  assert.equal(component('chat-model').text, 'test2')
  assert.equal(surface.workspace.history.length, 2)
  const row = surface.workspace.history.find((t) => t.title === marker.slice(0, 32))
  assert.ok(row)
  assert.ok((await press('thread-' + row.key)).accepted)
  assert.equal(surface.workspace.key, row.key)
  assert.equal(surface.view.messages.length, 20)
  assert.ok((await press('older-messages')).accepted)
  assert.equal(surface.view.messages[0].content, marker)
  assert.ok((await press('chat-send', 'native-to-socket')).accepted)
  assert.equal(
    (await view(other, 'conversation.history', b)).messages.at(-2).content,
    'native-to-socket',
  )
  assert.equal(surface.view.messages.length, 24)
  assert.equal(surface.view.messages[0].content, marker)
  assert.ok((await call(other, 'conversation.send', { content: 'socket-to-native' }, b)).ok)
  assert.equal(component('message-24').text, 'socket-to-native')
  assert.equal(component('message-25').text, 'fixture reply')
  const priorKey = surface.workspace.key
  const oldSend = component('chat-send').events.click
  await app.unloadChat()
  assert.equal((await oldSend('detached')).accepted, false)
  assert.equal(
    (await view(other, 'conversation.history', b)).messages.at(-2).content,
    'socket-to-native',
  )
  await app.loadChat()
  assert.equal(surface.workspace.key, priorKey)
  assert.equal(component('message-25').text, 'fixture reply')
  assert.equal((await oldSend('restored')).accepted, false)
  console.log(
    'OK retiring and remounting the Native page preserves the shared DSH session, never the old handler',
  )
  const access = [...c.semantic.access.values()].find((g) => g.surface)
  const oldButton = component('chat-send').events.click
  const previous = requests
  access.actionIds.delete('conversation.send')
  c.remoteAccess.invalidate()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(component('chat-send').style.disabled, true)
  assert.equal((await oldButton('denied')).accepted, false)
  assert.equal((await press('chat-send', 'denied')).reason, 'disabled')
  assert.equal((await surface.send('denied')).reason, 'unavailable')
  assert.equal(requests, previous)
  access.actionIds.add('conversation.send')
  c.remoteAccess.invalidate()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(component('chat-send').style.disabled, false)
  await press('session-details')
  assert.equal(c.ui.active, 'session')
  assert.ok((await press('goal-create', 'Surface fixture')).accepted)
  assert.ok(component('goal-state').text.includes('进行中'))
  const retiredGoal = component('goal-toggle').events.click
  assert.ok((await press('goal-toggle')).accepted)
  assert.ok(component('goal-state').text.includes('已暂停'))
  assert.equal((await retiredGoal()).accepted, false)
  assert.ok((await press('goal-toggle')).accepted)
  assert.ok((await press('goal-complete')).accepted)
  assert.ok(component('goal-state').text.includes('已完成'))
  assert.equal(c.goals.get(c.nativeSession.agent).phase, 'complete')
  assert.ok(!api.some((id) => id.startsWith('goal.')))
  assert.ok((await press('sb-nav-chat')).accepted)
  assert.ok((await press('session-new')).accepted)
  const blank = surface.workspace.key
  assert.equal(surface.view.messages.length, 0)
  assert.ok((await press('chat-send', 'from-native')).accepted)
  assert.equal(surface.workspace.key, blank)
  const created = (await view(client, 'conversation.list')).find((item) => item.title === 'from-native')
  assert.ok(created)
  const blocked = new Promise((resolve) => {
    waiting = resolve
  })
  const inFlight = press('chat-send', 'HOLD')
  await blocked
  assert.ok(component('chat-stop'))
  assert.ok((await press('chat-stop')).accepted)
  assert.equal((await inFlight).reason, 'cancelled')
  assert.equal((await view(client, 'conversation.detail', created.sessionId)).turn, null)
  assert.ok((await press('session-new')).accepted)
  assert.notEqual(surface.workspace.key, blank)
  const evidence = surface.inspect()
  assert.equal(evidence.invocations['conversation.send'], 3)
  assert.equal(evidence.invocations['conversation.create'], 1)
  assert.equal(evidence.invocations['conversation.stop'], 1)
  assert.equal(evidence.invocations['conversation.older'], 1)
  for (const op of ['create', 'pause', 'resume', 'complete'])
    assert.equal(evidence.invocations['goal.' + op], 1)
  assert.ok(!evidence.reads.includes('conversation.history'))
  assert.ok(!JSON.stringify(evidence).includes(marker))
  assert.ok(!JSON.stringify(evidence).includes(created.sessionId))
  assert.ok(!JSON.stringify(evidence).includes(secret))
  assert.ok(!evidence.actions.includes('composer.decide'))
  console.log(
    'OK shared semantic client: cross-surface history, paging, focus, send, create, stop, independent draft identities',
  )
  const layout = {
    revision: 0,
    title: 'test',
    parts: [
      { id: 'dsh.session.tasks', version: 1 },
      { id: 'dsh.session', version: 1 },
    ],
  }
  const saved = await call(client, 'composition.save', layout)
  assert.ok(saved.ok)
  assert.equal((await call(other, 'composition.save', layout)).error, 'conflict')
  assert.equal(
    (
      await call(other, 'composition.save', {
        ...layout,
        revision: 1,
        parts: [{ id: 'x', version: 1, ref: send }],
      })
    ).error,
    'invalid',
  )
  const clone = await call(other, 'composition.save', { ...layout, revision: 1, title: 'clone' })
  assert.ok(clone.ok)
  assert.ok((await call(client, 'composition.remove', { revision: 2, id: clone.data.id })).ok)
  assert.equal((await view(client, 'composition.list')).layouts.length, 1)
  const file = readFileSync(join(c.profileContext.dir, 'native-compositions.json'), 'utf8')
  for (const sensitive of [a, b, marker, send, secret]) assert.ok(!file.includes(sensitive))
  for (const x of [client, other, operator, watcher]) x.close()
  await transport.dispose()
  const countBefore = requests
  const before = c.conversation.readThread(c.agents.get(b)).count
  await app.stop()
  app = await createNative({ persist: true })
  assert.equal(requests, countBefore)
  assert.equal(app.ctx.conversation.readThread(app.ctx.agents.get(b)).count, before)
  assert.equal(app.ctx.conversation.readThread(app.ctx.agents.get(a)).turn, null)
  assert.ok(app.ctx.conversation.historyPage(app.ctx.agents.get(b), 2).messages[0].content === marker)
  const index = readFileSync(join(app.ctx.profileContext.dir, 'native-threads.json'), 'utf8')
  for (const value of [marker, secret, send]) assert.ok(!index.includes(value))
  console.log('OK cold Agent resume, stable session IDs and no request replay')
  const peer = app.ctx.semantic.connect({ role: 'workspace' }, () => {})
  const entries = (await peer.request({ op: 'discover' })).data.entries
  const restored = await peer.request({
    op: 'observe',
    ref: entries.find((e) => e.id === 'composition.list').ref,
  })
  assert.deepEqual(restored.data.value.layouts[0].parts, layout.parts)
  assert.equal(restored.data.value.revision, 3)
  assert.equal(app.ctx.conversation.summary.model, 'test2')
  for (const r of app.ctx.registry.values())
    for (const fiber of r.fibers) assert.ok(fiber.ctx[Context.root] === app.ctx)
  peer.close()
  console.log('OK versioned composition save/clone/remove, restart and single root')
} finally {
  clearTimeout(timeout)
  server.close()
  mock.closeAllConnections()
  mock.close()
  try {
    await app?.stop()
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}
