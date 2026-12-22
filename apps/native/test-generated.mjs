import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { createNative } from './main.mjs'
import { buildShipping } from './examples/shipping/build.mjs'
import { createStudio } from './semantic/studio-model.mjs'

const name = 'dsh-example-shipping',
  method = name + '#shipping/quote',
  llm = '@deepseek-ai/dsh-llm#llm/listConfigurableProviders'
const home = mkdtempSync(join(tmpdir(), 'native-auto-'))
const options = { name: 'ordinary', home, semanticReads: [method, llm], manage: true }
const profiles = [
  { role: 'workspace', studio: true, relations: true },
  {
    role: 'workspace',
    nsh: true,
    surface: true,
    resourceIds: ['form:' + method],
    actionIds: ['typert:' + method],
  },
]
const wait = async fn => {
  for (let i = 0; i < 150; i++) {
    if (await fn()) return
    await delay(20)
  }
  assert.fail('Discovery did not settle')
}
let app, studio
const peers = []
try {
  await assert.rejects(
    createNative({ home, name: 'bad-selector', semanticReads: ['shipping/*'] }),
    /Expected exact/,
  )
  const file = buildShipping(home)
  const source = readFileSync(new URL('./examples/shipping/src/index.ts', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /semantic|nativeKits|form\.v1|instrument\.v1|publishSemantic/i)
  app = await createNative(options)
  const { ctx } = app
  const connect = (grant, notify = () => {}) => {
    const peer = ctx.semantic.connect(grant, notify)
    peers.push(peer)
    return peer
  }
  const list = async c => (await c.request({ op: 'discover' })).data.entries
  const lookup = async (c, id) => (await list(c)).find(e => e.id === id)
  const entry = async (c, id) => {
    const e = await lookup(c, id)
    return e && (await c.request({ op: 'describe', ref: e.ref })).data
  }
  const form = 'form:' + method,
    action = 'typert:' + method
  const install = await ctx.pluginManager.installBundle(file, {
    expected: { name, version: '1.0.0' },
    saveExact: true,
  })
  assert.equal(install.application, 'applied', JSON.stringify(install.error))
  await wait(() => ctx.typert.local.get('shipping/quote'))
  const service = ctx.get('shipping')
  assert.ok(service)
  let calls = 0
  const quote = service.quote
  service.quote = function (...args) {
    calls++
    return quote.apply(this, args)
  }
  const editor = connect(profiles[0]),
    native = connect(profiles[1])
  const input = { weight: 3, speed: '加急', insured: false }
  const description = await entry(editor, form)
  assert.equal(description.contract.origin, 'generated')
  assert.equal(description.title, '运费试算')
  assert.deepEqual(
    description.contract.view.controls.map(f => f.type),
    ['number', 'string', 'boolean'],
  )
  assert.deepEqual(description.contract.view.controls[1].choices, ['标准', '加急'])
  assert.equal(description.contract.view.output.properties.total.description, '运费合计（元）')
  assert.ok(await lookup(native, form))
  assert.equal(await lookup(native, 'form:' + llm), undefined)
  for (const peer of [editor, native]) {
    assert.equal(
      (await list(peer)).some(e => e.id.includes('diagnostics')),
      false,
    )
    assert.equal(
      (await list(peer)).some(e => e.id.includes('discoverModels')),
      false,
    )
  }
  for (const flags of [
    {},
    { reader: true },
    { preview: true },
    { studio: true, actionIds: [] },
    { taskOnly: true },
    { surface: true, nsh: true, actionIds: [], resourceIds: [] },
    { sessions: [] },
  ]) {
    const other = connect({ role: 'workspace', ...flags })
    assert.equal(await lookup(other, form), undefined)
    assert.equal(await lookup(other, action), undefined)
    assert.equal(
      (await other.request({ op: 'invoke', ref: description.contract.target, input })).ok,
      false,
    )
  }
  const run = (peer, ref, args) => peer.request({ op: 'invoke', ref, input: args })
  const old = description.contract.target
  assert.equal((await run(native, old, input)).ok, false)
  for (const invalid of [
    { ...input, insured: 0 },
    { ...input, weight: '3' },
    { ...input, speed: 'fast' },
    { ...input, extra: 'x' },
  ]) {
    assert.equal((await run(editor, old, invalid)).error, 'invalid')
  }
  assert.equal(calls, 0)
  const response = await run(editor, old, input)
  assert.equal(response.data.total, 20)
  assert.equal(response.data.charges.at(-1).amount, 0)
  assert.equal(calls, 1)
  const read = (await entry(native, form)).contract.target
  assert.equal((await run(native, read, { ...input, insured: true })).data.total, 22)
  native.setGrant({ ...profiles[1], actionIds: [] })
  assert.equal((await run(native, read, input)).ok, false)
  native.setGrant(profiles[1])
  assert.notEqual((await entry(native, form)).contract.target, read)
  const providers = await entry(editor, 'form:' + llm)
  const actual = await run(editor, providers.contract.target, {})
  assert.equal(actual.data.length, ctx.llm.listConfigurableProviders().length)
  console.log(
    'OK ordinary generated reads, no eager execution, strict inputs, two clients, narrowed grants and',
    actual.data.length,
    'providers',
  )
  let state
  const web = connect(profiles[0], frame => studio.event(frame))
  studio = createStudio(
    null,
    (op, params) => web.request({ op, ...params }),
    next => {
      state = next
    },
  )
  await studio.start()
  const visible = () => state.views.get(form + '@1')
  await wait(() => visible()?.spec && state.layouts)
  const first = visible()
  const part = { id: form, version: 1 }
  await studio.commit('save', {
    revision: 0,
    title: '并列试算',
    parts: [part, { ...part, instance: crypto.randomUUID() }],
  })
  assert.equal((await studio.perform(first, input)).total, 20)
  const entered = Promise.withResolvers(),
    resume = Promise.withResolvers()
  service.quote = async function (...args) {
    entered.resolve()
    await resume.promise
    return quote.apply(this, args)
  }
  const pending = run(editor, old, input)
  await Promise.race([
    entered.promise,
    delay(2500, null, { ref: false }).then(() => {
      throw Error('No invocation')
    }),
  ])
  const down = await ctx.pluginManager.setBundleEnabled(name, false)
  resume.resolve()
  assert.equal(down.application, 'applied')
  assert.equal((await pending).ok, false)
  await wait(() => !visible())
  assert.equal((await run(editor, old, input)).ok, false)
  await assert.rejects(studio.perform(first, input), /retired/)
  assert.equal((await ctx.pluginManager.setBundleEnabled(name, true)).application, 'applied')
  await wait(() => visible()?.spec)
  assert.notEqual(visible().contract.target, first.contract.target)
  assert.equal((await studio.perform(visible(), input)).total, 20)
  assert.equal(state.layouts.layouts[0].parts.length, 2)
  studio.stop()
  for (const p of peers.splice(0)) p.close()
  await app.stop()
  app = await createNative({ home, name: options.name })
  assert.ok(app.ctx.get('shipping'))
  assert.ok(app.ctx.typert.local.get('shipping/quote'))
  const noGrant = app.ctx.semantic.connect(profiles[0], () => {})
  assert.equal(await lookup(noGrant, form), undefined)
  assert.equal(await lookup(noGrant, action), undefined)
  noGrant.close()
  await app.stop()
  console.log('OK installed service and manifest still active without any client grant')
  app = await createNative({ ...options, manage: false })
  const restored = app.ctx.semantic.connect(profiles[0], () => {})
  peers.push(restored)
  assert.ok(await lookup(restored, form))
  const layouts = await lookup(restored, 'task-layout.list')
  const snapshot = await restored.request({ op: 'observe', ref: layouts.ref })
  assert.equal(snapshot.data.value.layouts[0].parts.length, 2)
  assert.ok(!JSON.stringify(snapshot).includes(old))
  console.log('OK in-flight withdrawal, remount, stale handles, two saved placements and cold restore')
} finally {
  studio?.stop()
  for (const p of peers) p.close()
  await app?.stop()
  rmSync(home, { recursive: true, force: true })
}
