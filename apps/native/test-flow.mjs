import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { resolveTree } from './semantic/flow.mjs'
import { createNative } from './main.mjs'
import { installTaskViews } from './semantic/task-views.mjs'
import { semanticTransport } from './semantic/transport.mjs'
import { openSemantic } from './semantic-client.mjs'
import { createLinkedLayout } from './examples/linked-layout.mjs'

// A non-task client can evaluate custom typed ports without a task feed or DOM.
{
  const root = randomUUID()
  const node = randomUUID()
  const context = { dimension: 'workspace', source: { id: 'workspace', version: 1 }, id: 'docs' }
  const total = { type: 'bytes.v1', representation: 'integer', required: true }
  const source = { type: 'resource', source: 'files' }
  const files = { id: 'sizes', version: 1, instance: node, context }
  const spec = {
    renderer: 'size.v1',
    requires: [],
    derived: true,
    inputs: { file: source },
    outputs: { total },
  }
  const views = new Map([['sizes@1', { spec }]])
  const tree = {
    id: root,
    parts: [files],
    inputs: { selection: { node, port: 'file' } },
    outputs: { result: { node, port: 'total' } },
  }
  let calls = 0
  let allowed = true
  const adapter = {
    context: binding => allowed && binding.id === 'docs',
    evaluate({ inputs, demanded }) {
      assert.equal(inputs.file.id, 'guide')
      assert.ok(demanded.has('total'))
      calls++
      return { total: 0, private: 'omitted' }
    },
  }
  const render = (domain, exported = ['result']) =>
    resolveTree(tree, [], views, new Map(), [], new Map(), {
      adapters: new Map([['size.v1', adapter]]),
      strict: true,
      binding: () => 'binding',
      panel: () => ({}),
      exported: new Set(exported),
      inputs: { selection: { id: 'guide', version: 1, source: domain } },
    })
  assert.deepEqual(render('files').outputs, { result: 0 })
  assert.deepEqual(render('files', []).outputs, {})
  assert.deepEqual([...render('unrelated').blocked.values()], ['invalid-input'])
  allowed = false
  assert.deepEqual([...render('files').blocked.values()], ['context'])
  assert.equal(calls, 1)
  console.log(
    'OK independent typed file selection, custom evaluator, demand withdrawal and scope revocation',
  )
}

const home = mkdtempSync(join(tmpdir(), 'native-flow-'))
const config = { home, name: 'isolated' }
let app
const server = createServer()
const peers = []
try {
  app = await createNative(config)
  const views = await installTaskViews(app.ctx)
  await app.ctx.plugin(semanticTransport(server, { directory: home }))
  server.listen(0, 'localhost')
  await once(server, 'listening')
  const peer = async role => {
    const c = await openSemantic({ role, port: server.address().port, directory: home })
    peers.push(c)
    return c
  }
  const admin = await peer('workspace')
  const desktop = await peer('desktop')
  const { root, board, revision } = await createLinkedLayout(admin)
  const entries = async c => (await c.request('discover')).data.entries
  const catalog = await entries(desktop)
  for (const name of [
    'composer.decide',
    'plugins.refresh',
    'task-layout.save',
    'settings.provider',
    'settings.select',
    'conversation.focus',
  ]) {
    assert.ok(!catalog.some(entry => entry.id === name))
  }
  assert.equal((await desktop.request('example', { name: 'projects', operation: 'load' })).ok, false)
  const plan = () =>
    desktop.request('invoke', {
      ref: catalog.find(e => e.id === 'task-layout.plan').ref,
      input: { id: root, revision },
    })
  const order = (await plan()).data.order
  assert.equal(order.length, 4)
  assert.deepEqual(
    order.map(n => n.renderer),
    ['navigator.v1', 'kanban.v1', 'statistics.v1', 'detail.v1'],
  )
  assert.equal(order[3].inputs[0].from, order[1].id)
  assert.deepEqual(order[0].demanded, ['context'])
  assert.equal(order[0].active, true)
  assert.deepEqual(order[0].requires, ['tasks.v1', 'task-context.v1'])
  assert.deepEqual(order[3].required, ['task'])
  const store = app.ctx.semanticCompositions
  const baseline = store.list('task-layout').layouts
  const child = baseline.find(l => l.owner === root)
  assert.notEqual(child.id, board)
  const parent = baseline.find(l => l.id === root)
  const save = async input =>
    admin.request('invoke', {
      ref: (await entries(admin)).find(e => e.id === 'task-layout.save').ref,
      input: { revision, ...input },
    })
  assert.equal(
    (
      await save({
        id: child.id,
        title: child.title,
        parts: child.parts,
        inputs: child.inputs,
        outputs: {},
      })
    ).error,
    'link',
  )
  assert.equal((await save({ ...parent, links: [...parent.links, parent.links[0]] })).error, 'link')
  assert.equal(
    (await save({ ...parent, links: [{ from: parent.links[0].from, to: parent.links[1].to }] })).error,
    'link',
  )
  assert.equal(store.list('task-layout').revision, revision)
  await views.get('kanban')('unload')
  assert.equal((await plan()).data.order[1].renderer, undefined)
  await views.get('kanban')('load')
  assert.equal((await plan()).data.order[1].renderer, 'kanban.v1')
  for (const client of peers) client.close()
  await app.stop()
  app = await createNative(config)
  assert.deepEqual(app.ctx.semanticCompositions.list('task-layout').layouts, baseline)
  console.log(
    'OK saved cross-level ports and demand, typed refusal, withdrawal, desktop grant, cold restore',
  )
} finally {
  for (const client of peers) client.close()
  server.close()
  await app?.stop()
  rmSync(home, { recursive: true, force: true })
}
