import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { mkdtempSync, rmSync, readFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { createNative } from './main.mjs'
import * as presets from './examples/presets.mjs'
import * as projects from './examples/projects.mjs'
import * as reviewer from './examples/reviewer.mjs'
import { createBoard } from './semantic/board.mjs'
import { createStudio, part, key } from './semantic/studio-model.mjs'
import { installTaskViews } from './semantic/task-views.mjs'
import { resolveLinks, suggest } from './semantic/selection.mjs'

const home = (process.env.DSH_NATIVE_HOME = mkdtempSync(join(tmpdir(), 'mixed-layout-')))
let app,
  peer,
  studio,
  state,
  track = [],
  provider
const wait = async (pred) => {
  for (let i = 0; i < 250; i++) {
    if (pred()) return
    await delay(5)
  }
  assert.fail('mixed studio did not converge')
}
const panel = (renderer) => [...state.views.values()].find((v) => v.spec?.renderer === renderer)
const list = () => panel('collection.v1')
const detail = () => panel('record.v1')
const feed = () => state.feeds.get(list()?.entry.ref)
const menu = () => suggest([list(), detail()])
async function connect(factory, grant = { role: 'workspace', studio: true, relations: true }) {
  peer = app.ctx.semantic.connect(grant, (frame) => studio.event(frame))
  studio = createStudio(
    factory,
    (op, args) => peer.request({ op, ...args }),
    (next) => {
      state = next
      studio.track(track)
    },
  )
  studio.track([])
  await studio.start()
  await wait(() => (grant.preview || state.layouts) && list() && detail() && panel('form.v1'))
}
function disconnect() {
  studio?.stop()
  peer?.close()
}
async function stop() {
  disconnect()
  await app?.stop()
}
const open = (parts) => {
  track = parts
  studio.track(track)
}
const save = (title, parts) => studio.commit('save', { title, parts, revision: state.layouts.revision })
const live = () => app.ctx.get('agentPresets').rosterListeners.size
try {
  app = await createNative()
  provider = await app.ctx.plugin(presets)
  await connect(undefined)
  assert.equal(state.views.size, 3)
  assert.equal(live(), 0)
  const only = menu()
  assert.equal(only[1].follow.record.id, only[0].id)
  open(only)
  await wait(() => feed()?.status === 'ready')
  assert.equal(live(), 1)
  assert.equal(state.sources.length, 0)
  const record = feed().value.presets[0]
  const link = detail().contract.relations[0]
  const related = await studio.related(detail(), record, link)
  assert.equal(related.value.name, record.name)
  assert.equal((await studio.perform(panel('form.v1'), {})).presets.length, 2)
  const first = await save('独立资源', only)
  const occurrence = () => ({ layout: first.id, instance: crypto.randomUUID() })
  const nested = [occurrence(), occurrence()]
  await save('重复引用', nested)
  open(nested)
  assert.equal(state.feeds.size, 1)
  assert.equal(live(), 1)
  const a = new Map(only.map((p) => [key(p), {}])),
    b = new Map(only.map((p) => [key(p), {}]))
  const links = (memory) => resolveLinks(only, state.views, [], memory, state.feeds)
  links(a).get(key(only[0])).choose(record)
  assert.equal(links(a).get(key(only[1])).record, record)
  assert.equal(links(b).get(key(only[1])).record, undefined)
  const oldView = detail()
  const extra = await app.ctx.plugin(reviewer)
  await wait(() => feed().value.presets.length === 3)
  await assert.rejects(studio.related(oldView, record, link), /retired/)
  assert.equal(links(a).get(key(only[1])).record.id, record.id)
  const last = feed().value.presets.find((r) => r.id === 'reviewer')
  links(b).get(key(only[0])).choose(last)
  await extra.dispose()
  await wait(() => feed().value.presets.length === 2)
  assert.equal(links(b).get(key(only[1])).record, undefined)
  open([])
  await wait(() => live() === 0)
  disconnect()
  console.log(
    'OK no task adapter, on-demand Gateway feed, independent occurrences, stale rows and relation execution',
  )
  await installTaskViews(app.ctx)
  await app.ctx.plugin(projects)
  await connect(createBoard)
  await wait(() => panel('kanban.v1'))
  const mixed = [...only, part(panel('kanban.v1').entry), part(panel('form.v1').entry)]
  const saved = await save('混合', mixed)
  open(mixed)
  await wait(() => feed()?.status === 'ready' && state.sources[0]?.state === 'ready')
  assert.equal(state.sources[0].rows.length, 6)
  const prior = feed().value
  await studio.move(state.sources[0], state.sources[0].rows[0], state.sources[0].rows[0].moves[0])
  await wait(() => state.sources[0].rows[0].revision === 2)
  assert.equal(feed().value, prior)
  const task = state.sources[0]
  await provider.dispose()
  await wait(() => !list() && state.feeds.size === 0)
  assert.equal(state.sources[0], task)
  assert.deepEqual(state.layouts.layouts.find((l) => l.id === saved.id).parts, mixed)
  provider = await app.ctx.plugin(presets)
  await wait(() => feed()?.status === 'ready')
  assert.notEqual(list().entry.ref, oldView.entry.ref)
  await assert.rejects(studio.related(oldView, record, link), /retired/)
  open(only)
  await wait(() => state.sources.length === 0)
  const entries = (await peer.request({ op: 'inspect' })).data.entries
  assert.ok(entries.filter((e) => e.implements.includes('tasks.v1')).every((e) => e.subscriptions === 0))
  const mismatch = [
    part(panel('statistics.v1').entry),
    { ...part(panel('detail.v1').entry), follow: { task: part(panel('statistics.v1').entry) } },
  ]
  const revision = state.layouts.revision
  await assert.rejects(save('错误联动', mismatch), /link/)
  await assert.rejects(
    save('错误记录', [only[0], { ...only[1], follow: { record: { ...only[0], version: 2 } } }]),
    /link/,
  )
  assert.equal(state.layouts.revision, revision)
  const file = readFileSync(join(app.ctx.profileContext.dir, 'native-task-layouts.json'), 'utf8')
  for (const privateValue of [record.name, oldView.entry.ref, link.ref, 'semantic-preset-persona'])
    assert.ok(!file.includes(privateValue))
  disconnect()
  console.log(
    'OK mixed task operations, subscription release, hot removal, rebind and incompatible links denied',
  )
  track = []
  await connect(undefined, { role: 'workspace', preview: true })
  open(only)
  await wait(() => feed()?.status === 'ready')
  assert.deepEqual(detail().contract.relations, [])
  assert.equal(panel('form.v1').contract.target, undefined)
  const preview = []
  for (const view of [panel('form.v1'), list()]) {
    const { id, version, relation, contract } = (
      await peer.request({ op: 'describe', ref: view.entry.ref })
    ).data
    preview.push({ id, version, relation, contract })
  }
  await assert.rejects(studio.perform(panel('form.v1'), {}), /retired/)
  disconnect()
  track = []
  await connect(undefined, { role: 'workspace', studio: true, actionIds: ['task-layout.save'] })
  assert.equal((await peer.request({ op: 'observe', ref: list().entry.ref })).error, 'unavailable')
  assert.equal(panel('form.v1').contract.target, undefined)
  const original = join(app.ctx.profileContext.dir, 'native-task-layouts.json')
  const before = state.layouts
  await stop()
  // Exchange only the layout document. Each Host owns its own Profile.
  const isolated = join(home, 'exchange')
  const output = join(isolated, 'profiles', 'semantic')
  mkdirSync(output, { recursive: true })
  const document = join(output, 'native-task-layouts.json')
  copyFileSync(original, document)
  const base = new URL('../../packages/interaction/semantic-compositions/', import.meta.url)
  const handoff = execFileSync(
    process.execPath,
    [
      '--import',
      new URL('tests/guard.mjs', base).href,
      fileURLToPath(new URL('examples/round.mjs', base)),
      'edit',
      saved.id,
    ],
    { cwd: isolated, env: { ...process.env, DSH_HOME: isolated }, timeout: 15000 },
  )
  assert.deepEqual(JSON.parse(handoff.toString()).preview, JSON.parse(JSON.stringify(preview)))
  console.log(
    'OK identical redacted form and collection contracts across Native and compiled headless hosts',
  )
  copyFileSync(document, original)
  app = await createNative()
  await installTaskViews(app.ctx)
  await app.ctx.plugin(presets)
  await connect(createBoard)
  assert.deepEqual(state.layouts, {
    revision: before.revision + 1,
    layouts: before.layouts.map((layout) =>
      layout.id === saved.id ? { ...layout, title: 'Edited offline' } : layout,
    ),
  })
  assert.ok(panel('kanban.v1'))
  console.log(
    'OK Native → compiled headless edit without task plugins → Native, preserving IDs and nested links',
  )
  open(mixed)
  await wait(() => feed()?.status === 'ready')
  console.log('OK read-only preview, metadata-only planner, persisted reference recovery')
} finally {
  try {
    await stop()
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}
