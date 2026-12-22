import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { Context } from '@deepseek-ai/cordis'
import { createNative } from './main.mjs'
import { semanticTransport } from './semantic/transport.mjs'
import { findActions, invokeAction, openSemantic } from './semantic-client.mjs'
import { possibleLinks } from './semantic/actions.mjs'

const home = (process.env.DSH_NATIVE_HOME = mkdtempSync(join(tmpdir(), 'native-actions-')))
const server = createServer()
let app, admin, guest, other, limited
try {
  app = await createNative()
  const ctx = app.ctx
  const rows = [...ctx.loader.entries()].map((row) => row.options.name)
  for (const service of ['typert', 'typert-gateway', 'remote-access', 'semantic-actions'])
    assert.ok(rows.includes('cordis:' + service))
  assert.equal(ctx.typert.local.list().length, 3)
  const consumer = readFileSync(new URL('./semantic/actions.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(
    consumer,
    /agentPresets|agentPreset\b|listConfigurableProviders|文字编辑|阅读助手|@deepseek/,
  )
  await ctx.plugin(
    semanticTransport(server, {
      directory: home,
      loadPresets: () => import('./examples/presets.mjs'),
      loadLabels: () => import('./examples/preset-labels.mjs'),
    }),
  )
  server.listen(0, 'localhost')
  await once(server, 'listening')
  const port = server.address().port
  const frames = []
  admin = await openSemantic({
    port,
    directory: home,
    role: 'workspace',
    onEvent: (e) => frames.push(e),
  })
  guest = await openSemantic({ port, directory: home, role: 'operator' })
  other = await openSemantic({ port, directory: home, role: 'workspace' })
  const actions = async (peer) =>
    (await peer.request('discover')).data.entries.filter((e) =>
      e.implements.includes('typert-action.v1'),
    )
  const manage = async (operation, name) =>
    assert.equal(
      (await admin.request('example', { name, operation })).data?.loaded,
      operation === 'load',
    )
  const invoke = (ref, input = {}) => admin.request('invoke', { ref, input })
  const describe = async (entry) => (await admin.request('describe', { ref: entry.ref })).data
  await assert.rejects(invokeAction(admin, 'agent-preset.list.v1', {}), /unavailable/)
  const watch = await admin.request('observe', { ref: 'catalog' })
  assert.equal((await actions(admin)).length, 1)
  await manage('load', 'presets')
  assert.equal(ctx.typert.local.list().length, 8)
  const visible = await actions(admin)
  assert.equal(visible.length, 3)
  const [providers, listing, read] = await Promise.all(visible.map(describe))
  assert.deepEqual(
    visible.map((x) => x.title),
    ['llm/listConfigurableProviders', 'Agent 预设列表', 'Agent 预设文档'],
  )
  assert.equal((await actions(guest)).length, 0)
  for (const mode of [
    { taskOnly: true },
    { studio: true },
    { preview: true },
    { actionIds: [] },
    { sessions: [] },
  ]) {
    limited = ctx.semantic.connect({ role: 'workspace', ...mode }, () => {})
    assert.ok(
      !(await limited.request({ op: 'discover' })).data.entries.some((e) =>
        e.implements.includes('typert-action.v1'),
      ),
    )
    limited.close()
  }
  assert.equal(
    (await other.request('invoke', { ref: read.ref, input: { agentPreset: 'reader' } })).error,
    'unavailable',
  )
  assert.equal((await invoke(read.ref, {})).error, 'invalid')
  assert.equal((await invoke(read.ref, { agentPreset: 'reader', extra: true })).error, 'invalid')
  assert.equal((await invoke(read.ref, { agentPreset: 12 })).error, 'invalid')
  assert.ok((await invoke(providers.ref)).ok)
  assert.equal(providers.contract.origin, 'generated')
  assert.equal(providers.contract.hints, undefined)
  assert.equal(read.contract.origin, 'authored')
  assert.ok(visible[2].implements.includes('agent-preset.read.v1'))
  assert.ok(visible[1].implements.includes('agent-preset.list.v1'))
  const { TYPERT_REMOTE } = await import(
    '../../packages/preset/agent-preset-registry/lib/typert.remote-client.js'
  )
  const authored = ctx.typert.local.get('agentPresets/read').semantic
  assert.deepEqual(TYPERT_REMOTE.methods['agentPresets/read'].semantic, authored)
  assert.deepEqual(read.contract.hints.selection, authored.selection)
  assert.equal(read.contract.hints.fields.agentPreset, '预设 ID')
  assert.deepEqual(
    read.contract.input,
    ctx.typert.local.get('agentPresets/read').input({ strict: true }).jsonSchema,
  )
  const choices = possibleLinks([listing, read], read)
  assert.ok(
    choices.some((c) => c.collection === 'presets' && c.value === 'id' && c.input === 'agentPreset'),
  )
  assert.ok(!choices.some((c) => c.value === 'isDefault'))
  assert.equal((await findActions(guest)).length, 0)
  await assert.rejects(invokeAction(admin, 'typert-action.v1', {}), /ambiguous-trait/)
  const result = await invokeAction(admin, 'agent-preset.list.v1', {})
  const picked = result.data.presets[0]
  const detail = await invokeAction(admin, 'agent-preset.read.v1', { agentPreset: picked.id })
  assert.equal(detail.data.name, picked.name)
  console.log(
    'OK Profile loads the services, 8 descriptors → 3 allowed operations, strict Gateway inputs, independent client mapping',
  )
  await manage('load', 'labels')
  const enhanced = await actions(admin)
  const annotated = await describe(enhanced[2])
  assert.equal(annotated.title, '读取预设详情')
  assert.equal(annotated.contract.origin, 'overlay')
  assert.deepEqual(annotated.contract.traits, read.contract.traits)
  assert.equal(annotated.contract.hints.fields.agentPreset, '预设标识')
  assert.equal(annotated.contract.hints.fields.description, '说明')
  assert.deepEqual(annotated.contract.hints.selection, read.contract.hints.selection)
  assert.deepEqual(annotated.contract.input, read.contract.input)
  assert.equal(enhanced[0].ref, providers.ref)
  assert.equal((await invoke(read.ref, { agentPreset: picked.id })).error, 'unavailable')
  assert.deepEqual(
    (await invokeAction(admin, 'agent-preset.read.v1', { agentPreset: picked.id })).data,
    detail.data,
  )
  await manage('unload', 'labels')
  const restored = (await actions(admin))[2]
  assert.equal(restored.title, read.title)
  assert.deepEqual((await describe(restored)).contract, read.contract)
  assert.notEqual(restored.ref, read.ref)
  assert.notEqual(restored.ref, annotated.ref)
  assert.equal((await invoke(annotated.ref, { agentPreset: picked.id })).error, 'unavailable')
  await manage('unload', 'presets')
  assert.equal((await actions(admin)).length, 1)
  assert.equal((await invoke(restored.ref, { agentPreset: picked.id })).error, 'unavailable')
  await manage('load', 'labels')
  assert.equal((await actions(admin)).length, 1)
  await manage('load', 'presets')
  const fresh = (await actions(admin))[2]
  assert.equal(fresh.title, '读取预设详情')
  assert.notEqual(fresh.ref, annotated.ref)
  assert.equal((await invoke(fresh.ref, { agentPreset: picked.id })).data.agentPreset, picked.id)
  for (
    let n = 0;
    n < 100 && !frames.some((f) => f.value?.entries?.some((e) => e.ref === fresh.ref));
    n++
  )
    await delay(5)
  assert.ok(
    frames.some(
      (f) =>
        f.subscription === watch.data.subscription && f.value?.entries?.some((e) => e.ref === fresh.ref),
    ),
  )
  for (const runtime of ctx.registry.values())
    for (const fiber of runtime.fibers) assert.equal(fiber.ctx[Context.root], ctx)
  console.log(
    'OK metadata changes and fallback, withdrawal, late registration, retired refs, catalog stream and one root',
  )
} finally {
  admin?.close()
  guest?.close()
  other?.close()
  limited?.close()
  await Promise.all([admin?.closed, guest?.closed, other?.closed])
  server.close()
  try {
    await app?.stop()
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}
