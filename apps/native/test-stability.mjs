import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createNative } from './main.mjs'
import { publishSemantic } from '@deepseek-ai/dsh-semantic-actions/runtime'
import { compileFlow, propagate } from '@deepseek-ai/dsh-semantic-actions/views'

const home = mkdtempSync(join(tmpdir(), 'native-stability-'))
let app
let seed = 0x1d5f003
const random = (n) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return Math.floor((seed / 4294967296) * n)
}
const assertOK = async (client, op, params = {}) => {
  const response = await client.request({ op, ...params })
  assert.ok(response.ok, response.error)
  return response.data
}
try {
  app = await createNative({ home, name: 'stress' })
  const ctx = app.ctx
  const initial = ctx.semantic.observers.size
  let checks = 0,
    reads = 0,
    value = 0
  const model = []
  const peers = [0, 1].map((index) => {
    const frames = []
    const client = ctx.semantic.connect({ role: 'workspace' }, (frame) => frames.push(frame))
    return { index, client, frames, current: new Map(), retired: new Set() }
  })
  const refresh = () => {
    for (const p of peers)
      p.client.setGrant({
        role: 'workspace',
        extensions: model.filter((m) => m.grants.has(p.index)).map((m) => m.definition),
      })
  }
  const offer = (id, index) => {
    const current = { id, index, grants: new Set([0, 1]), visible: true }
    const definition = {
      id,
      version: 1,
      protocol: 1,
      title: 'sample',
      contract: { implements: ['sample.v1'] },
      visible() {
        checks++
        return current.visible
      },
      read() {
        reads++
        return { index, value }
      },
    }
    current.definition = definition
    return current
  }
  const mount = async (row) => {
    const fiber = ctx.plugin({
      name: 'stable-' + row.index,
      inject: ['semanticActions'],
      apply(c) {
        row.update = publishSemantic(c, row.definition)
      },
    })
    await fiber
    row.fiber = fiber
    model.push(row)
  }
  const liveList = async (p) =>
    (await assertOK(p.client, 'discover')).entries.filter((e) => e.id.startsWith('plugin.'))
  const verify = async (p) => {
    const expected = new Map(
      model.filter((m) => m.visible && m.grants.has(p.index)).map((m) => [m.id, m]),
    )
    const entries = await liveList(p)
    assert.equal(entries.length, expected.size)
    for (const [id, record] of p.current) {
      if (record.owner === expected.get(id)) continue
      p.retired.add(record.ref)
      assert.equal((await p.client.request({ op: 'describe', ref: record.ref })).error, 'unavailable')
      p.current.delete(id)
    }
    for (const entry of entries) {
      assert.ok(!p.retired.has(entry.ref))
      const owner = expected.get(entry.id)
      assert.ok(owner)
      if (p.current.has(entry.id)) {
        assert.equal(p.current.get(entry.id).ref, entry.ref)
      } else {
        const cursor = await assertOK(p.client, 'observe', { ref: entry.ref })
        assert.deepEqual(cursor.value, { index: owner.index, value })
        await assertOK(p.client, 'unobserve', { subscription: cursor.subscription })
        p.current.set(entry.id, { owner, ref: entry.ref })
      }
    }
  }
  const steps = 600
  const start = performance.now()
  for (let step = 0; step < steps; step++) {
    const row = model[random(model.length)]
    const action = random(6)
    if (!row || (action === 0 && model.length < 14)) {
      await mount(offer('plugin.slot.' + random(6), step))
    } else if (action === 1) {
      model.splice(model.indexOf(row), 1)
      await row.fiber.dispose()
    } else if (action === 2) {
      row.visible = !row.visible
      row.update()
    } else if (action === 3) {
      const i = random(2)
      if (row.grants.has(i)) row.grants.delete(i)
      else row.grants.add(i)
    } else if (action === 4) {
      value++
      row.update()
    } else {
      const other = peers[1]
      for (const { ref } of peers[0].current.values())
        assert.equal((await other.client.request({ op: 'describe', ref })).error, 'unavailable')
    }
    refresh()
    for (const p of peers) await verify(p)
  }
  for (const row of model.splice(0)) await row.fiber.dispose()
  for (const p of peers) await verify(p)
  const elapsed = Math.round(performance.now() - start)
  const width = 256
  const bundle = ctx.plugin({
    name: 'large',
    inject: ['semanticActions'],
    apply(c) {
      for (let i = 0; i < width; i++) {
        const item = offer('plugin.measure.' + i, i)
        item.update = publishSemantic(c, item.definition)
        model.push(item)
      }
    },
  })
  await bundle
  refresh()
  const p = peers[0]
  const ref = (await liveList(p))[0].ref
  const watchers = []
  for (let i = 0; i < 64; i++) watchers.push(await assertOK(p.client, 'observe', { ref }))
  assert.equal((await p.client.request({ op: 'observe', ref })).error, 'limit')
  checks = 0
  reads = 0
  value++
  model[0].update()
  await liveList(p)
  await liveList(peers[1])
  assert.equal(reads, 1)
  assert.ok(checks <= width * 9 + 64)
  const validations = checks
  assert.equal(p.frames.filter((frame) => frame.type === 'update').length, 64)
  for (const w of watchers) await assertOK(p.client, 'unobserve', { subscription: w.subscription })
  reads = 0
  model[0].update()
  await liveList(p)
  assert.equal(reads, 0)
  await bundle.dispose()
  for (const { client } of peers) client.close()
  assert.equal(ctx.semantic.observers.size, initial)
  console.log(
    JSON.stringify({
      steps,
      elapsedMs: elapsed,
      width,
      validations,
      cursors: 64,
      readsPerUpdate: 1,
      readsAfterRelease: reads,
    }),
  )

  // Independent arithmetic oracle for random acyclic fan-out and reversed declarations.
  const number = { type: 'integer', required: true }
  const spec = {
    order: 0,
    renderer: 'increment',
    derived: true,
    requires: [],
    inputs: { x: number },
    outputs: { y: number },
  }
  for (let i = 0; i < 1000; i++) {
    const count = 2 + random(11),
      depths = [1],
      links = []
    const parts = Array.from({ length: count }, (_, j) => ({
      id: 'node',
      version: 1,
      instance: String(j),
    }))
    for (let j = 1; j < count; j++) {
      const prev = random(j)
      depths.push(depths[prev] + 1)
      links.push({ from: { node: String(prev), port: 'y' }, to: { node: String(j), port: 'x' } })
    }
    const target = random(count)
    const root = {
      id: 'root',
      parts,
      links,
      inputs: { start: { node: '0', port: 'x' } },
      outputs: { result: { node: String(target), port: 'y' } },
    }
    for (const order of [parts, parts.slice().reverse()]) {
      const graph = compileFlow([{ ...root, parts: order }], 'root', () => spec)
      let calls = 0
      const run = propagate(
        graph,
        (_, args) => {
          calls++
          return { y: args.x + 1 }
        },
        { start: 0 },
      )
      assert.equal(run.outputs.result, depths[target])
      assert.equal(calls, depths[target])
    }
  }
  console.log(
    'OK 1,000 deterministic graphs, 2,000 evaluations, exact upstream demand and independent oracle',
  )
} finally {
  await app?.stop()
  rmSync(home, { recursive: true, force: true })
}
