import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate as tick } from 'node:timers/promises'
import { createNative } from './main.mjs'
import { installTaskViews } from './semantic/task-views.mjs'
import { createStudio, part, key } from './semantic/studio-model.mjs'
import { createBoard } from './semantic/board.mjs'
import { resolveLinks, suggest } from './semantic/selection.mjs'
import * as projects from './examples/projects.mjs'
import * as checks from './examples/checks.mjs'

const home = (process.env.DSH_NATIVE_HOME = mkdtempSync(join(tmpdir(), 'dsh-selection-')))
let app, peer, studio, state
async function wait(pred) {
  for (let i = 0; i < 250; i++) {
    if (pred()) return
    await tick()
  }
  assert.fail('selection did not settle')
}
try {
  app = await createNative()
  const ctx = app.ctx
  const controls = await installTaskViews(ctx)
  await ctx.plugin(checks)
  peer = ctx.semantic.connect({ role: 'workspace', studio: true }, (frame) => studio.event(frame))
  studio = createStudio(
    createBoard,
    (op, args) => peer.request({ op, ...args }),
    (value) => (state = value),
  )
  await studio.start()
  await wait(
    () =>
      state.views.size === 5 &&
      [...state.views.values()].every((v) => v.spec) &&
      state.sources[0]?.state === 'ready',
  )
  const parts = suggest([...state.views.values()].reverse())
  const nav = 'task-view.navigator@1',
    stats = 'task-view.statistics@1',
    board = 'task-view.kanban@1',
    detail = 'task-view.detail@1',
    calendar = 'task-view.calendar@1'
  const node = (id) => parts.find((p) => key(p) === id)
  const save = (data, revision = 0) => studio.commit('save', { title: 'Linked', parts: data, revision })
  const saved = await save(parts)
  await wait(() => state.layouts.revision === 1)
  assert.deepEqual(state.layouts.layouts[0].parts, parts)
  const memory = () => new Map(parts.map((p) => [key(p), {}]))
  const a = memory(),
    b = memory()
  function render(m, items = parts, sources = state.sources) {
    return resolveLinks(items, state.views, sources, m)
  }
  assert.equal(render(a).get(board).matched[0].rows.length, 3)
  const fiber = await ctx.plugin(projects)
  const provider = () => state.sources.find((s) => s.entry.id === 'tracking.board')
  await wait(() => provider()?.state === 'ready')
  const [mobile, center] = provider().contexts
  for (const [m, c] of [
    [a, mobile],
    [b, center],
  ]) {
    render(m).get(nav).pick(provider(), c.id)
    const source = render(m).get(board).matched[0]
    render(m).get(board).pick(source, source.rows[0])
  }
  let result = render(a)
  assert.equal(result.get(stats).matched[0].rows.length, 3)
  assert.equal(render(b).get(stats).matched[0].rows.length, 2)
  assert.equal(result.get(detail).task.row, result.get(calendar).task.row)
  assert.notEqual(result.get(detail).task.row, render(b).get(detail).task.row)
  const original = result.get(detail).task.row
  const target = original.moves[0]
  await studio.move(provider(), original, target)
  await wait(() => render(a).get(detail).task?.row.status === target)
  assert.equal(render(a).get(calendar).task.row.id, original.id)
  const detached = parts.map((p) => (key(p) === stats ? part(p) : p))
  assert.equal(render(a, detached).get(stats).matched.length, 2)
  assert.equal(render(a, detached).get(board).matched[0].rows.length, 3)
  const stale = structuredClone(parts)
  stale.find((p) => key(p) === board).follow.context = { id: 'absent', version: 1 }
  await assert.rejects(save(stale, 1), /link/)
  const cycle = structuredClone(parts)
  cycle.find((p) => key(p) === nav).follow = { task: part(node(board)) }
  await assert.rejects(save(cycle, 1), /cycle/)
  assert.equal(state.layouts.revision, 1)
  const file = readFileSync(join(ctx.profileContext.dir, 'native-task-layouts.json'), 'utf8')
  for (const val of [provider().entry.ref, mobile.id, original.title, original.id])
    assert.ok(!file.includes(val))
  console.log(
    'OK typed sibling links, reverse order, independent instances, revision refresh, detach and cycle rejection',
  )
  await controls.get('kanban')('unload')
  await wait(() => !state.views.has(board))
  a.delete(board)
  result = render(a)
  assert.equal(result.get(detail).task, undefined)
  assert.equal(result.get(calendar).matched.length, 1)
  assert.equal(result.get(calendar).task, undefined)
  assert.equal(result.get(stats).matched[0].rows.length, 3)
  await controls.get('kanban')('load')
  await wait(() => state.views.get(board)?.spec)
  a.set(board, {})
  assert.equal(render(a).get(detail).task, undefined)
  const selected = render(a).get(board).matched[0]
  render(a).get(board).pick(selected, selected.rows[0])
  render(a).get(nav).pick(provider(), center.id)
  assert.equal(render(a).get(detail).task, undefined)
  await fiber.dispose()
  await wait(() => !provider())
  assert.equal(render(a).get(board).blocked, true)
  await ctx.plugin(projects)
  await wait(() => provider()?.state === 'ready')
  assert.equal(render(a).get(nav).lost, true)
  render(a).get(nav).pick(provider(), mobile.id)
  assert.equal(render(a).get(board).matched[0].rows.length, 3)
  const anonymous = {
    entry: { ref: 'test', subject: 'session', implements: ['tasks.v1'] },
    state: 'ready',
    rows: [{ title: 'Same', status: 'pending' }],
  }
  const session = memory()
  const read = () => render(session, parts, [anonymous])
  read().get(board).pick(anonymous, anonymous.rows[0])
  assert.equal(read().get(detail).task.row, anonymous.rows[0])
  anonymous.rows = [{ ...anonymous.rows[0] }]
  assert.equal(read().get(detail).task, undefined)
  await studio.commit('remove', { id: saved.id, revision: 1 })
  assert.ok(
    (await peer.request({ op: 'inspect' })).data.entries
      .filter((e) => e.implements.includes('tasks.v1'))
      .every((e) => e.subscriptions === 1),
  )
  console.log(
    'OK withdrawal, rebind, context changes, anonymous row replacement and shared subscriptions',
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
