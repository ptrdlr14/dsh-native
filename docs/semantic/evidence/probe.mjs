// Run with node --import tsx/esm docs/semantic/evidence/probe.mjs in the local Fork.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate as tick } from 'node:timers/promises'
import { z } from 'zod'
import { Context } from '@deepseek-ai/cordis'
import { createNative } from '../../../apps/native/main.mjs'
import { installTaskViews } from '../../../apps/native/semantic/task-views.mjs'
import { resolveLinks } from '../../../apps/native/semantic/selection.mjs'

const home = (process.env.DSH_NATIVE_HOME = mkdtempSync(join(tmpdir(), 'dsh-audit-')))
const report = {}
let app
try {
  app = await createNative()
  const ctx = app.ctx
  const root = () =>
    Array.from(ctx.registry.values()).every((plugin) =>
      Array.from(plugin.fibers).every((fiber) => fiber.ctx[Context.root] === ctx),
    )
  const frames = []
  const peer = ctx.semantic.connect({ role: 'workspace' }, (frame) => frames.push(frame))
  const send = (op, args = {}) => peer.request({ op, ...args })
  const list = async () => (await send('discover')).data.entries
  const lookup = async (id) => (await list()).find((e) => e.id === id)
  const count = async () => (await list()).filter((e) => e.implements.includes('task-view.v1')).length
  const initial = await count()
  const controls = await installTaskViews(ctx)
  report.boot = { beforeWebInstall: initial, afterWebInstall: await count(), oneRoot: root() }
  let reads = 0
  const resource = {
    id: 'audit.value',
    version: 1,
    global: true,
    workspace: true,
    title: 'Fixture',
    relation: 'provides',
    contract: { read: { implements: ['audit.v1'] } },
    read: () => {
      reads++
      return { n: 1 }
    },
  }
  const mount = async (definition) =>
    ctx.plugin({
      name: 'audit-fixture',
      inject: ['semantic'],
      apply(c) {
        c.semantic.define(definition)
      },
    })
  let provider = await mount(resource)
  await tick()
  const ref = (await lookup(resource.id)).ref
  const stream = await send('observe', { ref })
  assert.equal(stream.data.seq, 0)
  await provider.dispose()
  provider = await mount(resource)
  await tick()
  const rebound = (await lookup(resource.id)).ref
  report.rebind = {
    changed: ref !== rebound,
    old: (await send('describe', { ref })).error,
    ended: frames.some((f) => f.type === 'end' && f.subscription === stream.data.subscription),
  }
  assert.deepEqual(report.rebind, { changed: true, old: 'unavailable', ended: true })
  report.reads = []
  for (const n of [1, 8, 32, 64]) {
    const local = ctx.semantic.connect({ role: 'workspace' }, () => {})
    await tick()
    const entry = (await local.request({ op: 'discover' })).data.entries.find(
      (e) => e.id === resource.id,
    )
    reads = 0
    for (let i = 0; i < n; i++) assert.ok((await local.request({ op: 'observe', ref: entry.ref })).ok)
    const opening = reads
    reads = 0
    await local.request({ op: 'discover' })
    const discovery = reads
    reads = 0
    ctx.semantic.invalidate()
    await tick()
    report.reads.push({ subscriptions: n, opening, discovery, unchangedInvalidation: reads })
    if (n === 64)
      report.nextSubscription = (await local.request({ op: 'observe', ref: entry.ref })).error
    local.close()
  }
  await provider.dispose()
  // In-memory stand-in for an async provider. No I/O or real business operation.
  report.cancellation = []
  for (const cooperates of [false, true]) {
    const gate = Promise.withResolvers(),
      started = Promise.withResolvers()
    let aborted = false,
      commits = 0
    const definition = {
      id: 'audit.wait',
      version: 1,
      workspace: true,
      global: true,
      title: 'Wait',
      relation: 'supports',
      action: {
        input: z.strictObject({}),
        effect: 'fixture',
        async run(_, input, signal) {
          started.resolve()
          await gate.promise
          aborted = signal.aborted
          if (cooperates) signal.throwIfAborted()
          commits++
          return {}
        },
      },
    }
    const owner = await mount(definition)
    const binding = await lookup(definition.id)
    const pending = send('invoke', { ref: binding.ref, input: {} })
    await started.promise
    peer.setGrant({ role: 'workspace', actionIds: [] })
    gate.resolve()
    const result = await pending
    report.cancellation.push({ cooperates, aborted, commits, reply: result.error })
    assert.equal(result.error, 'retired')
    assert.equal(commits, cooperates ? 0 : 1)
    await owner.dispose()
    peer.setGrant({ role: 'workspace' })
  }
  const command = await lookup('task-layout.save')
  const save = (parts) =>
    send('invoke', { ref: command.ref, input: { revision: 0, title: 'Test', parts } })
  const refOf = (id) => ({ id: 'task-view.' + id, version: 1 })
  const mismatch = [refOf('statistics'), { ...refOf('detail'), follow: { task: refOf('statistics') } }]
  const saved = await save(mismatch)
  const views = new Map()
  const memory = new Map()
  for (const p of mismatch) {
    const entry = await lookup(p.id)
    const spec = (await send('describe', { ref: entry.ref })).data.contract.view
    const k = p.id + '@1'
    views.set(k, { entry, spec })
    memory.set(k, {})
  }
  const linked = resolveLinks(mismatch, views, [], memory).get('task-view.detail@1')
  report.link = { save: saved.ok, clientLinked: linked.linked }
  const ready = (await list()).map((e) => e.id).sort()
  const schedules = []
  for (const order of [
    ['calendar', 'kanban'],
    ['kanban', 'calendar'],
  ]) {
    for (const id of order) await controls.get(id)('unload')
    for (const id of order) await controls.get(id)('load')
    const entries = await list()
    schedules.push({
      order,
      equalSet: JSON.stringify(entries.map((e) => e.id).sort()) === JSON.stringify(ready),
      presentationOrder: entries.filter((e) => e.implements.includes('task-view.v1')).map((e) => e.id),
    })
  }
  report.schedules = schedules
  assert.ok(schedules.every((s) => s.equalSet))
  assert.ok(root())
  peer.close()
  console.log(JSON.stringify(report, null, 2))
} finally {
  try {
    await app?.stop()
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}
