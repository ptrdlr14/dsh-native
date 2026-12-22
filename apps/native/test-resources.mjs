import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { Context } from '@deepseek-ai/cordis'
import { createNative } from './main.mjs'
import { semanticTransport } from './semantic/transport.mjs'
import { openSemantic } from './semantic-client.mjs'

const home = (process.env.DSH_NATIVE_HOME = mkdtempSync(join(tmpdir(), 'dsh-resources-')))
const server = createServer()
const sockets = []
const frames = []
let app, local
const wait = async (predicate) => {
  for (let i = 0; i < 300; i++) {
    if (predicate()) return
    await delay(10)
  }
  assert.fail('resource did not converge')
}
const resource = async (client) =>
  (await client.request('discover')).data.entries.find((e) =>
    e.implements.includes('typert-resource.v1'),
  )
const observe = (client, ref) => client.request('observe', { ref })
const stop = (client, subscription) => client.request('unobserve', { subscription })
try {
  const browser = readFileSync(new URL('./semantic/resources.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(browser, /agentPresets|agent-preset|agentPreset|阅读助手|reviewer|@deepseek/)
  app = await createNative()
  const ctx = app.ctx
  await ctx.plugin(
    semanticTransport(server, {
      directory: home,
      loadPresets: () => import('./examples/presets.mjs'),
      loadReviewer: () => import('./examples/reviewer.mjs'),
      loadLabels: () => import('./examples/preset-labels.mjs'),
    }),
  )
  server.listen(0, 'localhost')
  await once(server, 'listening')
  const open = async (role, onEvent) => {
    const client = await openSemantic({ port: server.address().port, directory: home, role, onEvent })
    sockets.push(client)
    return client
  }
  const admin = await open('workspace', (f) => frames.push(f)),
    other = await open('workspace'),
    limited = await open('operator')
  const manage = async (operation, name) => {
    const result = await admin.request('example', { operation, name })
    assert.equal(result.data?.loaded, operation === 'load')
  }
  assert.equal(await resource(admin), undefined)
  await manage('load', 'presets')
  const entry = await resource(admin)
  const { ref } = entry
  assert.equal(entry.kind, 'resource')
  assert.ok(entry.implements.includes('agent-preset.roster.v1'))
  const spec = (await admin.request('describe', { ref })).data.contract
  assert.equal(spec.resource.key, 'id')
  assert.equal(spec.relations.length, 1)
  const [detail] = spec.relations
  assert.equal(detail.name, 'detail')
  assert.equal((await admin.request('invoke', { ref, input: {} })).error, 'invalid')
  assert.equal((await observe(other, ref)).error, 'unavailable')
  assert.equal(await resource(limited), undefined)
  const live = ctx.get('agentPresets')
  const size = () => live.rosterListeners.size
  const [first, second] = await Promise.all([observe(admin, ref), observe(admin, ref)])
  assert.ok(first.ok && second.ok)
  assert.deepEqual(first.data.value, second.data.value)
  assert.equal(first.data.seq, 0)
  assert.equal(first.data.value.presets.length, 2)
  assert.equal(size(), 1)
  const a = first.data.subscription,
    b = second.data.subscription
  const item = first.data.value[spec.resource.collection][0]
  const related = await admin.request('invoke', {
    ref: detail.ref,
    input: { [detail.input]: item[detail.field] },
  })
  assert.equal(related.data.name, item.name)
  const separate = await resource(other)
  assert.notEqual(separate.ref, ref)
  assert.ok((await observe(other, separate.ref)).ok)
  assert.equal(size(), 2)
  other.close()
  await wait(() => size() === 1)
  await manage('load', 'reviewer')
  await wait(() => frames.filter((f) => f.type === 'update').length === 2)
  for (const id of [a, b]) {
    const event = frames.find((f) => f.subscription === id)
    assert.equal(event.value.presets.length, 3)
    assert.equal(event.seq, 1)
  }
  assert.equal((await resource(admin)).ref, ref)
  const third = await observe(admin, ref)
  assert.equal(third.data.seq, 0)
  assert.equal(third.data.value.presets.length, 3)
  await stop(admin, a)
  assert.equal(size(), 1)
  ctx.semantic.invalidate()
  await manage('unload', 'reviewer')
  await wait(() => frames.filter((f) => f.type === 'update').length === 4)
  const seq = (id) => frames.filter((f) => f.subscription === id).map((f) => f.seq)
  assert.deepEqual(seq(a), [1])
  assert.deepEqual(seq(b), [1, 2])
  assert.deepEqual(seq(third.data.subscription), [1])
  await stop(admin, b)
  await stop(admin, third.data.subscription)
  await wait(() => size() === 0)
  console.log(
    'OK live Gateway stream, relation resolution, independent cursors, baseline sharing, per-peer isolation and release',
  )
  const seen = []
  local = ctx.semantic.connect({ role: 'workspace' }, (frame) => seen.push(frame))
  const find = async () =>
    (await local.request({ op: 'discover' })).data.entries.find((e) =>
      e.implements.includes('typert-resource.v1'),
    )
  const bound = await find()
  const watch = await local.request({ op: 'observe', ref: bound.ref })
  assert.ok(watch.ok)
  local.setGrant({ role: 'progress' })
  await wait(
    () =>
      size() === 0 && seen.some((f) => f.type === 'end' && f.subscription === watch.data.subscription),
  )
  assert.equal(await find(), undefined)
  local.setGrant({ role: 'workspace' })
  assert.notEqual((await find()).ref, bound.ref)
  assert.equal((await local.request({ op: 'observe', ref: bound.ref })).error, 'unavailable')
  const during = (await find()).ref
  const opening = local.request({ op: 'observe', ref: during })
  local.setGrant({ role: 'workspace', actionIds: [] })
  assert.equal((await opening).ok, false)
  await wait(() => size() === 0)
  local.close()
  const subscribed = await observe(admin, ref)
  await manage('load', 'labels')
  await wait(() =>
    frames.some((f) => f.type === 'end' && f.subscription === subscribed.data.subscription),
  )
  assert.equal((await observe(admin, ref)).error, 'unavailable')
  const replacement = await resource(admin)
  assert.notEqual(replacement.ref, ref)
  const latest = await observe(admin, replacement.ref)
  assert.ok(latest.ok)
  await manage('unload', 'presets')
  await wait(
    () =>
      size() === 0 &&
      frames.some((f) => f.type === 'end' && f.subscription === latest.data.subscription),
  )
  assert.equal(await resource(admin), undefined)
  await manage('load', 'presets')
  const restored = await resource(admin)
  assert.notEqual(restored.ref, replacement.ref)
  assert.ok((await observe(admin, restored.ref)).ok)
  assert.equal(
    (await admin.request('invoke', { ref: detail.ref, input: { agentPreset: item.id } })).error,
    'unavailable',
  )
  for (const plugin of ctx.registry.values())
    for (const fiber of plugin.fibers) assert.equal(fiber.ctx[Context.root], ctx)
  console.log(
    'OK revoke while opening, terminal frames, annotation turnover, stale relation, remount and single root',
  )
} finally {
  local?.close()
  for (const client of sockets) client.close()
  await Promise.all(sockets.map(client => client.closed))
  server.close()
  try {
    await app?.stop()
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}
