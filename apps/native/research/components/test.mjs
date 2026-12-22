import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { host } from './host.mjs'
import { preview } from './preview.mjs'
import { reviewLayout } from '../../semantic/layout-tree.mjs'
import { planProposal } from '../../semantic/composer.mjs'
import { expandViews, viewEntries, slot } from '../../semantic/views.mjs'
import project from './project.json' with { type: 'json' }
import required from './required.json' with { type: 'json' }
import delivery from './delivery.json' with { type: 'json' }
import split from './split.json' with { type: 'json' }
import rejected from './rejected.json' with { type: 'json' }
import noDescription from './without-description.json' with { type: 'json' }
import described from './with-description.json' with { type: 'json' }
import followUp from './follow-up.json' with { type: 'json' }
import finalRun from './after-guidance.json' with { type: 'json' }
import choices from './choices.json' with { type: 'json' }

function structure(layout) {
  const position = id => layout.parts.findIndex(p => slot(p) === id)
  return {
    parts: layout.parts.map(({ id, version, area }) => [id, version, area]),
    links: layout.links.map(({ from, to, required }) => [
      position(from.node),
      from.port,
      position(to.node),
      to.port,
      !!required,
    ]),
  }
}
async function until(check) {
  for (let n = 0; n < 120; n++) {
    if (check()) return
    await delay(10)
  }
  assert.fail('Timed out waiting for preview')
}
await host(async ({ ctx, connect, projects, views }) => {
  const plugin = await import('../../examples/meter.mjs')
  let meter = await ctx.plugin(plugin)
  const open = () => connect({ studio: true, preview: true }, frame => active?.event(frame))
  let active,
    panels = []
  const client = open()
  const entries = (await client.request({ op: 'discover' })).data.entries
  assert.ok(!entries.some(e => e.kind === 'command' || e.id === 'task-layout.list'))
  const catalog = new Map()
  for (const entry of viewEntries(entries.filter(e => e.subject === 'application'))) {
    const { contract } = (await client.request({ op: 'describe', ref: entry.ref })).data
    for (const view of expandViews(entry, contract, entry.title))
      catalog.set('V' + (catalog.size + 1), view)
  }
  const plan = tool => planProposal(tool, { views: catalog, layouts: new Map(), revision: 0 }).layout
  for (const sample of [project, required, delivery, split])
    assert.deepEqual(structure(plan(sample.tool)), structure(sample.layout))
  assert.throws(() => plan(rejected))
  assert.deepEqual(structure(plan({ ...rejected, expose: [] })), structure(required.layout))
  for (const row of noDescription) {
    const [{ view: v1, ...a }, { view: v2, ...b }] = row.choices
    assert.notEqual(v1, v2)
    assert.deepEqual(a, b)
  }
  assert.equal(described.filter(row => row.match).length, 2)
  assert.equal(noDescription.filter(row => row.match).length, 2)
  assert.equal(choices.filter(row => row.describe && row.match).length, 4)
  assert.equal(choices.filter(row => !row.describe && row.reply === 'ask').length, 4)
  for (const row of [...followUp, ...finalRun]) {
    const views = new Map(catalog)
    views.delete('V6')
    for (const choice of row.choices) {
      const meter = choice.description.includes('比例')
      views.set(choice.view, {
        entry: { id: 'task-view.choice-' + (meter ? 0 : 1), version: 1 },
        spec: {
          accept: choice.accept,
          requires: choice.requires,
          renderer: meter ? 'statistics.v1' : 'kanban.v1',
        },
      })
    }
    const replay = raw =>
      planProposal(JSON.parse(raw), { views, layouts: new Map(), revision: 0 }).layout
    const layout = replay(row.attempts.at(-1))
    assert.equal(layout.parts[1].id, 'task-view.choice-' + row.wanted)
    assert.equal(layout.links[0].from.node, slot(layout.parts[0]))
    assert.equal(layout.links[0].to.node, slot(layout.parts[1]))
    for (const attempt of row.attempts.slice(0, -1))
      assert.throws(() => replay(attempt), followUp.includes(row) ? /duplicate-input/ : /invalid-link/)
  }
  console.log('OK isolated choice and recorded tool attempts, including two duplicate input rejections')
  const wrong = structuredClone(split.tool)
  wrong.links[1].from = 'N1'
  const crossed = plan(wrong)
  const describe = layout =>
    reviewLayout(layout, p => [...catalog.values()].find(v => v.entry.id === p.id).entry.title, slot)
  assert.match(describe(split.layout), /左侧项目选择 → 状态看板/)
  assert.match(describe(split.layout), /右侧项目选择 → 项目交付仪表/)
  assert.match(describe(crossed), /左侧项目选择 → 项目交付仪表/)
  assert.match(describe(required.layout), /项目，必需/)
  assert.doesNotMatch(describe(split.layout), /[0-9a-f]{8}-/)
  const invalid = structuredClone(delivery.tool)
  invalid.links[0].output = 'task'
  assert.throws(() => plan(invalid))
  console.log(
    'OK four model plans match real declarations. Invalid public name and wrong port rejected.',
  )
  const find = (renderer, n = 0) => panels.filter(p => p.renderer === renderer + '.v1')[n]
  const choose = (title, i = 0) =>
    assert.equal(
      find('navigator', i)
        .projects.find(p => p.title === title)
        .select(),
      true,
    )
  const status = () => [
    find('kanban').rows.length,
    find('statistics').done,
    find('statistics').rows.length,
  ]
  async function start(layout) {
    active?.stop()
    panels = []
    active = preview(
      layout,
      (op, args) => client.request({ op, ...args }),
      next => {
        panels = next
      },
    )
    await active.start()
    await until(() => find('navigator')?.projects?.length === 3 && panels.every(p => p.renderer))
  }
  await start(project.layout)
  await until(() => find('kanban').rows.length === 6)
  assert.deepEqual(status(), [6, 3, 6])
  choose('移动工作台')
  assert.deepEqual(status(), [3, 2, 3])
  choose('插件中心')
  assert.deepEqual(status(), [2, 1, 2])
  choose('开发者指南')
  assert.deepEqual(status(), [1, 0, 1])
  await start(required.layout)
  assert.ok(find('kanban').blocked && find('statistics').blocked)
  choose('移动工作台')
  assert.deepEqual(status(), [3, 2, 3])
  console.log('OK optional starts at 3/6, required waits. Project results 2/3, 1/2, 0/1.')
  await start(delivery.layout)
  choose('移动工作台')
  const r = find('kanban').rows[0]
  assert.ok(r.select())
  assert.equal(find('detail').detail, r.title)
  choose('插件中心')
  assert.equal(find('detail').detail, undefined)
  assert.equal(r.select(), false)
  assert.deepEqual(status(), [2, 1, 2])
  await meter.dispose()
  await until(() => !find('statistics'))
  assert.equal(find('kanban').rows.length, 2)
  meter = await ctx.plugin(plugin)
  await until(() => find('statistics')?.rows.length === 2)
  assert.deepEqual(status(), [2, 1, 2])
  console.log(
    'OK selected task cleared, withdrawn meter did not reset the board, restored meter followed the same project.',
  )
  await start(split.layout)
  choose('移动工作台', 0)
  choose('插件中心', 1)
  assert.deepEqual(status(), [3, 1, 2])
  choose('开发者指南', 0)
  assert.deepEqual(status(), [1, 1, 2])
  choose('移动工作台', 1)
  assert.deepEqual(status(), [1, 2, 3])
  await start(crossed)
  choose('移动工作台', 0)
  choose('插件中心', 1)
  assert.deepEqual(status(), [3, 2, 3])
  console.log('OK independent selectors. Counterexample: valid same-type edge gives 2/3 instead of 1/2.')
  await start(delivery.layout)
  choose('移动工作台')
  const old = find('navigator').projects[0]
  await projects.dispose()
  await until(() => find('navigator')?.lost)
  assert.ok(find('kanban').blocked && find('statistics').blocked)
  await ctx.plugin(await import('../../examples/projects.mjs'))
  await until(() => find('navigator')?.projects.length === 3)
  assert.ok(find('kanban').blocked && find('statistics').blocked)
  assert.ok(!old.select())
  choose('插件中心')
  assert.deepEqual(status(), [2, 1, 2])
  await views.get('navigator')('unload')
  await until(() => !find('navigator'))
  assert.ok(find('kanban').blocked && find('statistics').blocked)
  await views.get('navigator')('load')
  await until(() => find('navigator')?.projects?.length === 3)
  assert.ok(find('navigator').lost)
  assert.ok(find('kanban').blocked && find('statistics').blocked)
  assert.deepEqual(status(), [0, 0, 0])
  choose('开发者指南')
  assert.deepEqual(status(), [1, 0, 1])
  console.log('OK after project source or navigator replacement, dependents wait for reselection.')
  assert.equal(ctx.semanticCompositions.list('task-layout').revision, 0)
  active.stop()
  client.close()
  console.log('OK read-only projection, no persisted layout.')
})
