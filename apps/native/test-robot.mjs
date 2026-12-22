import assert from 'node:assert/strict'
import { publishSemantic } from '@deepseek-ai/dsh-semantic-actions/runtime'
import { viewEntries } from '@deepseek-ai/dsh-semantic-actions/views'
import { setImmediate as tick } from 'node:timers/promises'
import { createStudio } from './semantic/studio-model.mjs'
import { createExtension as readOnly } from './examples/dsh-plugin-lerobot/read-only.mjs'
import { mountExtension } from './semantic/extensions.mjs'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createNative } from './main.mjs'
import { semanticTransport } from './semantic/transport.mjs'
import { connectSemantic, openSemantic } from './semantic-client.mjs'
import { createRobotPlugin, stateId, controlId } from './examples/dsh-plugin-lerobot/index.mjs'

const home = mkdtempSync(join(tmpdir(), 'robot-'))
const server = createServer()
let app
const connections = []
try {
  app = await createNative({ home, name: 'lab' })
  const ctx = app.ctx
  const robot = createRobotPlugin()
  let fiber = await mountExtension(ctx, robot)
  await ctx.plugin(semanticTransport(server, { directory: home }))
  server.listen(0, 'localhost')
  await once(server, 'listening')
  const port = server.address().port
  async function client(role) {
    const c =
      role === 'nsh'
        ? await connectSemantic({
            port,
            token: readFileSync(join(home, 'nsh', String(port)), 'utf8'),
            expectedRole: 'nsh',
          })
        : await openSemantic({ port, role, directory: home })
    connections.push(c)
    return c
  }
  const catalog = async c => (await c.request('discover')).data.entries
  const operator = await client('nsh'),
    monitor = await client('nsh')
  const find = async (c, id) => (await catalog(c)).find(e => e.id === id)?.ref
  const ref = await find(operator, controlId)
  assert.ok(ref)
  for (const role of ['workspace', 'desktop', 'reader', 'progress', 'operator']) {
    const peer = await client(role)
    assert.equal(await find(peer, stateId), undefined)
    assert.equal(
      (await peer.request('invoke', { ref, input: { action: 'preset', name: 'reach', revision: 0 } }))
        .error,
      'unavailable',
    )
  }
  const preview = ctx.semantic.connect({ role: 'workspace', preview: true }, () => {})
  const planner = ctx.semantic.connect(
    { role: 'workspace', studio: true, actionIds: ['task-layout.save'] },
    () => {},
  )
  const editor = ctx.semantic.connect({ role: 'workspace', studio: true }, () => {})
  const projected = async c =>
    (await c.request({ op: 'discover' })).data.entries.filter(e => e.id.startsWith('plugin.lerobot.'))
  assert.equal(viewEntries(await projected(editor)).length, 4)
  assert.ok((await projected(preview)).some(e => e.id === stateId))
  assert.ok(!(await projected(preview)).some(e => e.kind === 'command'))
  assert.ok((await projected(planner)).every(e => e.implements.includes('view.v1')))
  assert.equal((await projected(planner)).length, 4)
  const panels = viewEntries(await projected(editor))
  const publish = (await editor.request({ op: 'discover' })).data.entries.find(
    e => e.id === 'task-layout.save',
  )
  const saved = await editor.request({
    op: 'invoke',
    ref: publish.ref,
    input: {
      revision: 0,
      title: 'Monitor',
      parts: panels.slice(0, 1).map(({ id, version }) => ({ id, version })),
    },
  })
  assert.ok(saved.ok)
  assert.ok(!(await catalog(operator)).some(e => e.id === 'task-layout.list'))
  let unrelatedReads = 0
  const unrelated = {
    id: 'plugin.lab.constant',
    title: 'Constant',
    version: 1,
    protocol: 1,
    visible: () => true,
    contract: { implements: ['fixed.v1'] },
    read() {
      unrelatedReads++
      return 42
    },
  }
  await ctx.plugin({
    name: 'unrelated',
    inject: ['semanticActions'],
    apply(c) {
      publishSemantic(c, unrelated)
    },
  })
  const other = ctx.semantic.connect({ role: 'workspace', extensions: [unrelated] }, () => {})
  connections.push(other, planner, preview, editor)
  const resource = (await other.request({ op: 'discover' })).data.entries.find(
    e => e.id === unrelated.id,
  )
  assert.equal((await other.request({ op: 'observe', ref: resource.ref })).data.value, 42)
  let projection, studio
  const web = ctx.semantic.connect({ role: 'workspace', studio: true }, frame => studio.event(frame))
  studio = createStudio(
    null,
    (op, data) => web.request({ op, ...data }),
    state => {
      projection = state
    },
  )
  connections.push(web)
  await studio.start()
  const slider = () => projection.views.get('plugin.lerobot.joints@1')
  async function ready() {
    for (let i = 0; i < 100; i++) {
      if (slider()?.spec) {
        studio.track([...panels, ...panels])
        if (studio.bindings(slider()).feed?.status === 'ready') return
      }
      await tick()
    }
    assert.fail('No live Web controls')
  }
  await ready()
  const previous = slider(),
    binding = studio.bindings(previous)
  assert.equal(projection.feeds.size, 1)
  assert.equal(previous.spec.instrument.controls.preset, 'preset')
  assert.ok(binding.action)
  const events = []
  const ended = Promise.withResolvers()
  const feed = await monitor.watch(await find(monitor, stateId), v => events.push(v), ended.resolve)
  const start = feed.value
  assert.equal(start.simulation, true)
  assert.equal(start.joints.length, 6)
  const action = (revision, action, props = {}) =>
    operator.request('invoke', { ref, input: { revision, action, ...props } })
  const snapshot = async (c = monitor) => {
    const watch = await c.watch(await find(c, stateId), () => {})
    await watch.close()
    return watch.value
  }
  const wait = async predicate => {
    const now = Date.now()
    while (Date.now() - now < 6000) {
      const v = await snapshot()
      if (predicate(v)) return v
      await new Promise(resolve => setTimeout(resolve, 40))
    }
    throw Error('Simulator did not settle')
  }
  assert.equal((await action(0, 'adjust', { joint: 'gripper', value: 105 })).error, 'invalid')
  assert.equal((await action(0, 'capture', { port: '/dev/example' })).error, 'invalid')
  assert.ok((await action(0, 'capture')).ok)
  assert.equal((await action(0, 'preset', { name: 'lift' })).error, 'conflict')
  assert.ok((await action(1, 'adjust', { joint: 'gripper', value: 0 })).ok)
  assert.equal((await snapshot()).values[5], 0)
  assert.ok((await action(2, 'preset', { name: 'reach' })).ok)
  assert.ok((await action(3, 'capture')).ok)
  assert.ok((await action(4, 'recall', { index: 0 })).ok)
  unrelatedReads = 0
  const beforePlay = await snapshot()
  const started = await action(5, 'play')
  assert.ok(started.ok)
  const stranger = await find(monitor, controlId)
  const seriesUpdates = []
  const history = await monitor.watch(await find(monitor, 'plugin.lerobot.samples'), value =>
    seriesUpdates.push(value),
  )
  assert.equal(
    (await monitor.request('invoke', { ref: stranger, input: { action: 'stop', revision: 6 } })).error,
    'not-owner',
  )
  assert.equal((await action(6, 'capture')).error, 'busy')
  const finished = await wait(v => !v.playing)
  assert.deepEqual(finished.values, finished.frames[1])
  assert.equal(finished.revision, 7)
  assert.equal(finished.operation.id, started.data.operation)
  assert.equal(finished.operation.phase, 'completed')
  assert.equal(finished.operation.step, 28)
  assert.equal(unrelatedReads, 0)
  // The final sample and completion may share one snapshot.
  assert.equal(finished.sequence - beforePlay.sequence, 28)
  assert.ok(seriesUpdates.length > 0 && seriesUpdates.length < 28)
  assert.equal(seriesUpdates.at(-1).sequence, finished.sequence)
  assert.deepEqual(seriesUpdates.at(-1).samples.at(-1).value, finished.values)
  await history.close()
  const samples = events.filter(e => e.operation?.id === started.data.operation)
  assert.ok(samples.every((e, i) => !i || e.sequence >= samples[i - 1].sequence))
  console.log(
    'OK Web 4 views, isolated NSH layout, preview read-only, metadata-only planner, exclusive playback, 28 samples and 0 unrelated reads',
  )
  assert.ok(events.some(e => e.playing && e.values[0] > 0 && e.values[0] < 18))
  assert.ok((await action(7, 'play')).ok)
  assert.ok((await action(8, 'stop')).ok)
  assert.equal((await snapshot()).playing, false)
  assert.ok((await action(9, 'play')).ok)
  operator.close()
  await wait(v => !v.playing && v.revision === 11)
  const old = await find(monitor, controlId)
  const { data: description } = await monitor.request('describe', { ref: old })
  assert.equal(description.contract.effect, 'simulation-only')
  assert.equal(description.contract.input.oneOf.length, 9)
  assert.ok((await monitor.request('invoke', { ref: old, input: { revision: 11, action: 'play' } })).ok)
  await wait(v => v.playing && v.frame === 0)
  await fiber.dispose()
  assert.equal(
    await Promise.race([
      ended.promise,
      new Promise((_, reject) => {
        setTimeout(() => reject(Error('No end')), 2500).unref()
      }),
    ]),
    'retired',
  )
  assert.equal(
    (await monitor.request('invoke', { ref: old, input: { revision: 0, action: 'play' } })).error,
    'unavailable',
  )
  fiber = await mountExtension(ctx, robot)
  assert.notEqual(await find(monitor, controlId), old)
  assert.deepEqual((await snapshot()).frames, finished.frames)
  await ready()
  const input = { action: 'preset', name: 'grip', revision: 0 }
  await assert.rejects(studio.control(previous, binding, input), /retired/)
  await studio.control(slider(), studio.bindings(slider()), input)
  assert.equal((await snapshot()).values[5], 10)
  const leaseOwner = await client('nsh')
  const hold = await find(leaseOwner, controlId)
  assert.ok(
    (await leaseOwner.request('invoke', { ref: hold, input: { revision: 1, action: 'acquire' } })).ok,
  )
  const blocked = await monitor.request('invoke', {
    ref: await find(monitor, controlId),
    input: { revision: 2, action: 'preset', name: 'lift' },
  })
  assert.equal(blocked.error, 'not-owner')
  const second = await mountExtension(ctx, createRobotPlugin('second'))
  const otherControl = await find(monitor, controlId + '.second')
  assert.ok(
    (
      await monitor.request('invoke', {
        ref: otherControl,
        input: { revision: 0, action: 'preset', name: 'lift' },
      })
    ).ok,
  )
  assert.equal((await snapshot()).values[5], 10)
  await second.dispose()
  leaseOwner.close()
  await wait(v => !v.leased && v.revision === 3)
  console.log('OK exclusive control, release on disconnect, two devices, bounded sample delivery')
  const untrusted = createRobotPlugin()
  const shadow = await ctx.plugin(untrusted.plugin)
  assert.equal((await catalog(monitor)).filter(e => e.id === stateId).length, 1)
  await shadow.dispose()
  await fiber.dispose()
  const limited = await mountExtension(ctx, readOnly())
  await ready()
  const workflow = ctx.semantic.connect(
    {
      role: 'workspace',
      surface: true,
      workflow: true,
      resourceIds: [],
      actionIds: [],
      commands: [],
    },
    () => {},
  )
  assert.deepEqual(await projected(workflow), [])
  workflow.close()
  assert.equal(studio.bindings(slider()).action, undefined)
  assert.equal(await find(monitor, controlId), undefined)
  assert.equal((await snapshot()).values[5], 70)
  await assert.rejects(studio.control(slider(), studio.bindings(slider()), input), /retired/)
  await limited.dispose()
  const sample = await import('./examples/setpoint.mjs')
  const thermometer = await mountExtension(ctx, sample.createExtension())
  const raw = () => projection.views.get('plugin.climate.room@1')
  for (let i = 0; i < 100; i++) {
    if (raw()) {
      studio.track([raw().entry])
      if (studio.bindings(raw()).feed?.status === 'ready' && studio.bindings(raw()).actions.length) break
    }
    await tick()
  }
  const basic = raw(),
    form = studio.bindings(basic)
  assert.equal(basic.automatic, true)
  assert.equal(form.actions[0].fields[0].maximum, 35)
  const actionRef = form.actions[0].action
  await assert.rejects(
    studio.submit(basic, form, actionRef, { temperature: 50, revision: 0 }),
    /invalid/,
  )
  await studio.submit(basic, form, actionRef, { temperature: 24, revision: 0 })
  assert.equal(form.feed.value.temperature, 24)
  await thermometer.dispose()
  await tick()
  await assert.rejects(
    studio.submit(basic, form, actionRef, { temperature: 25, revision: 1 }),
    /retired/,
  )
  console.log('OK no workflow escalation in read-only mode, automatic form validation and withdrawal')
  studio.stop()
  console.log(
    'OK one Web feed across copies, old controls refused, replacement works, NSH and Web read-only',
  )
  console.log(
    'OK six joints, SDK round trip, two observers, role isolation, stale writes, smooth replay, stop, disconnect, unload, persisted frames',
  )
} finally {
  for (const c of connections) c.close()
  server.close()
  await app?.stop()
  rmSync(home, { recursive: true, force: true })
}
