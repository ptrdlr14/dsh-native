import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate as tick } from 'node:timers/promises'
import { createNative } from './main.mjs'
import { installTaskViews } from './semantic/task-views.mjs'
import { createStudio, part } from './semantic/studio-model.mjs'
import { createBoard } from './semantic/board.mjs'
import { resolveTree } from './semantic/flow.mjs'
import { contexts, scopeSources } from './semantic/layout-tree.mjs'
import { layoutError } from '@deepseek-ai/dsh-semantic-compositions/layout'
import * as projects from './examples/projects.mjs'
import * as checks from './examples/checks.mjs'

const home = (process.env.DSH_NATIVE_HOME = mkdtempSync(join(tmpdir(), 'dsh-nested-')))
let app, peer, studio, state
async function wait(predicate) {
  for (let i = 0; i < 200; i++) {
    if (predicate()) return
    await tick()
  }
  assert.fail('nested example did not settle')
}
async function boot() {
  app = await createNative()
  const ctx = app.ctx
  await installTaskViews(ctx)
  await ctx.plugin(checks)
  peer = ctx.semantic.connect({ role: 'workspace', studio: true }, frame => studio.event(frame))
  studio = createStudio(
    createBoard,
    (op, parameters) => peer.request({ op, ...parameters }),
    s => (state = s),
  )
  await studio.start()
  await wait(() => state.layouts && state.views.size === 5 && state.sources[0]?.state === 'ready')
}
async function stop() {
  studio?.stop()
  peer?.close()
  await app?.stop()
  app = undefined
}
const instance = (layout, context) => ({
  layout,
  instance: randomUUID(),
  ...(context ? { context } : {}),
})
const save = (title, parts, id) =>
  studio.commit('save', { title, parts, id, revision: state.layouts.revision })
const project = () => state.sources.find(s => s.entry.id === 'tracking.board')
try {
  await boot()
  let fiber = await app.ctx.plugin(projects)
  await wait(() => project()?.state === 'ready')
  const opts = contexts(state.sources)
  const mobile = opts.find(o => o.title === '移动工作台').binding
  const center = opts.find(o => o.title === '插件中心').binding
  const calendar = part(state.views.get('task-view.calendar@1').entry)
  const stats = part(state.views.get('task-view.statistics@1').entry)
  const board = part(state.views.get('task-view.kanban@1').entry)
  const twice = [mobile, center].map(context => ({ ...board, instance: randomUUID(), context }))
  studio.track(twice)
  await wait(() => state.sources.length === 1 && project()?.state === 'ready')
  const memory = new Map()
  const render = parts =>
    resolveTree({ id: 'double', parts }, [], state.views, memory, state.sources, state.feeds, {
      binding: p => JSON.stringify(p.context),
      panel: () => ({ remove() {} }),
    })
  assert.equal(render(twice).blocked.size, 0)
  const cards = twice.map(p => memory.get(p.instance))
  assert.deepEqual(
    cards.map(c => c.connection.matched[0].rows.length),
    [3, 2],
  )
  for (const card of cards) {
    const source = card.connection.matched[0]
    card.connection.pick(source, source.rows[0])
  }
  assert.equal(render(twice.slice().reverse()).blocked.size, 0)
  assert.notEqual(cards[0].connection.task.row.id, cards[1].connection.task.row.id)
  studio.track([])
  await wait(() => !state.sources.length)
  assert.equal(render(twice).blocked.size, 2)
  assert.equal(cards[0].picked, undefined)
  studio.track([board])
  await wait(() => state.sources.length === 2 && state.sources.every(s => s.state === 'ready'))
  assert.equal(render(twice).blocked.size, 0)
  assert.equal(cards[0].connection.task, undefined)
  console.log('OK duplicate views, independent context and selection, demand 2 → 1 → 0 → 2')
  const overview = await save('项目概览', [stats, calendar])
  const pair = [instance(overview.id, mobile), instance(overview.id, center)]
  const parent = await save('双项目工作台', pair)
  const org = await save('研发工作台', [instance(parent.id), stats])
  await wait(() => state.layouts.revision === 3)
  const active = () => state.layouts.layouts.find(l => l.id === parent.id)
  const copies = () => active().parts.map(p => state.layouts.layouts.find(l => l.id === p.layout))
  const independent = () => {
    assert.deepEqual(
      active().parts.map(({ layout, ...p }) => p),
      pair.map(({ layout, ...p }) => p),
    )
    assert.equal(new Set(active().parts.map(p => p.layout)).size, 2)
    assert.ok(copies().every(c => c.owner === parent.id))
  }
  independent()
  const left = scopeSources(state.sources, mobile),
    right = scopeSources(state.sources, center)
  assert.equal(left[0].rows.length, 3)
  assert.equal(right[0].rows.length, 2)
  assert.deepEqual(scopeSources(left, center), [])
  assert.deepEqual(scopeSources(left, undefined), left)
  assert.deepEqual(
    scopeSources(state.sources, { ...mobile, source: { ...mobile.source, version: 2 } }),
    [],
  )
  assert.deepEqual(scopeSources(state.sources, { ...mobile, id: 'missing' }), [])
  const copy = { ...project(), contexts: project().contexts.map(c => ({ ...c, title: '同名' })) }
  assert.deepEqual(scopeSources([copy], center)[0].rows, right[0].rows)
  const action = project().action
  const row = left[0].rows.find(r => r.status === 'in_progress')
  await studio.move(project(), row, 'completed')
  await wait(() => project().rows.find(r => r.id === row.id)?.status === 'completed')
  assert.equal(scopeSources(state.sources, center, right), right)
  assert.notEqual(scopeSources(state.sources, mobile, left), left)
  await assert.rejects(studio.move(project(), row, 'completed'), /retired/)
  const meta = (await peer.request({ op: 'inspect' })).data
  assert.equal(meta.entries.find(e => e.id === mobile.source.id).subscriptions, 1)
  await save('更新概览', [calendar, stats, board], overview.id)
  independent()
  assert.ok(copies().every(c => c.parts.length === 2))
  const [firstCopy, secondCopy] = copies()
  await save('移动专属', [board], firstCopy.id)
  assert.deepEqual(copies()[0].parts, [board])
  assert.deepEqual(copies()[1], secondCopy)
  await save('双项目工作台', [active().parts[1]], parent.id)
  assert.equal(active().parts[0].instance, pair[1].instance)
  await save('双项目工作台', [pair[0], active().parts[0]], parent.id)
  assert.deepEqual(
    copies().map(l => l.parts.length),
    [3, 2],
  )
  console.log(
    'OK stable context IDs, independent copies, inherited narrowing, isolated updates, one subscription',
  )
  const before = state.layouts.revision
  await assert.rejects(save('自引用', [instance(overview.id)], overview.id), /cycle/)
  await assert.rejects(save('间接循环', [instance(parent.id)], copies()[0].id), /cycle/)
  await assert.rejects(save('重复实例', [pair[0], pair[0]]), /invalid/)
  await assert.rejects(save('错误绑定', [{ ...pair[0], ref: action }]), /invalid/)
  await assert.rejects(save('悬空引用', [instance(randomUUID())]), /missing/)
  await assert.rejects(studio.commit('remove', { id: copies()[0].id, revision: before }), /in-use/)
  await assert.rejects(
    save(
      '超出预算',
      Array.from({ length: 12 }, () => instance(org.id)),
    ),
    /expansion/,
  )
  assert.equal(state.layouts.revision, before)
  const chain = [{ id: randomUUID(), parts: [calendar] }]
  for (let i = 1; i <= 6; i++) chain.push({ id: randomUUID(), parts: [instance(chain.at(-1).id)] })
  assert.equal(layoutError(chain.slice(0, 6)), undefined)
  assert.equal(layoutError(chain), 'depth')
  const file = readFileSync(join(app.ctx.profileContext.dir, 'native-task-layouts.json'), 'utf8')
  for (const secret of [row.title, action, project().entry.ref, '移动工作台', '插件中心'])
    assert.ok(!file.includes(secret))
  await fiber.dispose()
  await wait(() => !project())
  assert.deepEqual(scopeSources(state.sources, mobile), [])
  assert.equal(state.sources[0].rows.length, 3)
  independent()
  fiber = await app.ctx.plugin(projects)
  await wait(() => project()?.state === 'ready')
  assert.notEqual(project().action, action)
  assert.deepEqual(
    scopeSources(state.sources, mobile)[0].rows.map(r => r.id),
    left[0].rows.map(r => r.id),
  )
  assert.equal((await peer.request({ op: 'describe', ref: action })).error, 'unavailable')
  await stop()
  await boot()
  independent()
  assert.deepEqual(
    copies().map(l => l.parts.length),
    [3, 2],
  )
  assert.deepEqual(scopeSources(state.sources, center), [])
  await app.ctx.plugin(projects)
  await wait(() => project()?.state === 'ready')
  assert.deepEqual(scopeSources(state.sources, center)[0].rows, right[0].rows)
  assert.equal(state.layouts.layouts.find(l => l.id === overview.id).parts.length, 3)
  console.log(
    'OK cycles, limits, invalid references, delete protection, withdrawal, restart and rebinding',
  )
} finally {
  try {
    await stop()
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}
