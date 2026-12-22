import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate as tick } from 'node:timers/promises'
import { Context } from '@deepseek-ai/cordis'
import { createNative } from './main.mjs'
import { installTaskViews, taskView } from './semantic/task-views.mjs'
import { createStudio, eligible, part } from './semantic/studio-model.mjs'
import { createBoard } from './semantic/board.mjs'
import * as projects from './examples/projects.mjs'
import * as checks from './examples/checks.mjs'

const home = (process.env.DSH_NATIVE_HOME = mkdtempSync(join(tmpdir(), 'dsh-studio-')))
let app, studio, peer, state
const grant = { role: 'workspace', studio: true }
const calendar = 'task-view.calendar@1'
const view = () => state.views.get(calendar)
const project = () => state.sources.find((s) => s.entry.id === 'tracking.board')
const wait = async (pred) => {
  for (let i = 0; i < 200; i++) {
    if (pred()) return
    await tick()
  }
  assert.fail('studio did not converge')
}
async function start() {
  app = await createNative()
  const ctx = app.ctx
  const controls = await installTaskViews(ctx)
  peer = ctx.semantic.connect(grant, (frame) => studio.event(frame))
  studio = createStudio(
    createBoard,
    (op, data) => peer.request({ op, ...data }),
    (value) => (state = value),
  )
  await studio.start()
  await wait(
    () => state.layouts && state.views.size === 5 && [...state.views.values()].every((v) => v.spec),
  )
  return controls
}
const inspect = async () => (await peer.request({ op: 'inspect' })).data
try {
  const controls = await start()
  const ctx = app.ctx
  const fixed = await ctx.plugin(checks)
  await wait(() => state.sources[0]?.state === 'ready')
  assert.equal(eligible(state.sources, view().spec).length, 0)
  const provider = await ctx.plugin(projects)
  await wait(() => project()?.state === 'ready')
  const matched = eligible(state.sources, view().spec)
  assert.deepEqual(matched, [project()])
  assert.equal(matched[0].rows.filter((r) => r.due).length, 5)
  for (const v of state.views.values())
    if (v !== view())
      assert.equal(eligible(state.sources, v.spec).length, v.spec.publish === 'context' ? 1 : 2)
  const meta = await inspect()
  assert.equal(meta.role, 'studio')
  assert.equal(meta.entries.length, 12)
  assert.equal(
    new Set(meta.entries.filter((e) => e.relation === 'presents').map((e) => e.fiber)).size,
    5,
  )
  assert.ok(
    !meta.entries.some((e) => /^(settings|conversation|composition)\.|^tracking\.tasks/.test(e.id)),
  )
  assert.equal(meta.entries.filter((e) => e.implements.includes('tasks.v1')).length, 2)
  assert.ok(
    meta.entries.filter((e) => e.implements.includes('tasks.v1')).every((e) => e.subscriptions === 1),
  )
  const board = ctx.semantic.connect({ role: 'workspace', taskOnly: true }, () => {})
  const plain = (await board.request({ op: 'discover' })).data.entries
  assert.equal(plain.length, 4)
  board.close()
  const first = project().rows.find((r) => r.due)
  const status = first.moves[0]
  await studio.move(project(), first, status)
  await wait(() => project().rows.find((r) => r.id === first.id).status === status)
  assert.equal(project().rows.find((r) => r.id === first.id).due, first.due)
  const snapshot = {
    revision: 0,
    title: '交付进度',
    parts: [part(view().entry), part(state.views.get('task-view.statistics@1').entry)],
  }
  const saved = await studio.commit('save', snapshot)
  await wait(() => state.layouts.revision === 1)
  await assert.rejects(studio.commit('save', snapshot), /conflict/)
  await assert.rejects(
    studio.commit('save', { ...snapshot, revision: 1, parts: [view().entry] }),
    /invalid/,
  )
  const old = view().entry.ref
  const original = project()
  const stat = state.views.get('task-view.statistics@1')
  await controls.get('calendar')('unload')
  await wait(() => !view())
  assert.equal((await peer.request({ op: 'describe', ref: old })).error, 'unavailable')
  assert.equal(project(), original)
  assert.equal(state.views.get('task-view.statistics@1'), stat)
  assert.deepEqual(state.layouts.layouts[0].parts, snapshot.parts)
  await controls.get('calendar')('load')
  await wait(() => view()?.spec)
  assert.notEqual(view().entry.ref, old)
  assert.equal((await peer.request({ op: 'describe', ref: old })).error, 'unavailable')
  console.log(
    'OK independent view fibers, date matching, shared subscriptions, retained dates, recovery and retired refs',
  )
  const extra = await ctx.plugin(taskView('another', 'Another calendar', 'calendar.v1', ['task-due.v1']))
  await wait(() => state.views.get('task-view.another@1')?.spec)
  assert.deepEqual(eligible(state.sources, state.views.get('task-view.another@1').spec), [original])
  await extra.dispose()
  await wait(() => state.views.size === 5)
  const removing = studio.commit('remove', { revision: 1, id: saved.id })
  peer.setGrant({ ...grant, actionIds: [] })
  await assert.rejects(removing, /retired/)
  assert.equal(ctx.semanticCompositions.list('task-layout').revision, 1)
  await wait(() => project()?.state === 'ready' && !project().action)
  assert.ok(project().rows.every((r) => !r.moves.length))
  await assert.rejects(studio.commit('remove', { revision: 1, id: saved.id }), /unavailable/)
  await provider.dispose()
  await wait(() => state.sources.length === 1)
  assert.equal(eligible(state.sources, view().spec).length, 0)
  assert.equal(state.sources[0].rows.length, 3)
  await fixed.dispose()
  await wait(() => state.sources.length === 0)
  const persisted = readFileSync(join(ctx.profileContext.dir, 'native-task-layouts.json'), 'utf8')
  assert.ok(!persisted.includes(old) && !persisted.includes(first.title))
  studio.stop()
  assert.ok((await inspect()).entries.every((e) => e.subscriptions === 0))
  peer.close()
  await app.stop()
  app = undefined
  await start()
  assert.equal(state.layouts.layouts[0].id, saved.id)
  assert.deepEqual(state.layouts.layouts[0].parts, snapshot.parts)
  assert.equal(state.sources.length, 0)
  await app.ctx.plugin(projects)
  await wait(() => project()?.state === 'ready')
  const restored = project().rows.find((r) => r.id === first.id)
  assert.equal(restored.due, first.due)
  assert.equal(restored.status, status)
  await studio.commit('remove', { id: saved.id, revision: 1 })
  await wait(() => !state.layouts.layouts.length)
  for (const plugin of app.ctx.registry.values())
    for (const f of plugin.fibers) assert.equal(f.ctx[Context.root], app.ctx)
  console.log(
    'OK fourth contribution, action revocation, independent removal, restart, versioned layout and single root',
  )
} finally {
  studio?.stop()
  peer?.close()
  try {
    await app?.stop()
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}
