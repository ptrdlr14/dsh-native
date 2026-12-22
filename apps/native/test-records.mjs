import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { z } from 'zod'
import { createNative } from './main.mjs'
import { semanticTransport } from './semantic/transport.mjs'
import { openSemantic } from './semantic-client.mjs'
import { defineCollection } from './semantic/records.mjs'

const home = (process.env.DSH_NATIVE_HOME = mkdtempSync(join(tmpdir(), 'dsh-records-')))
const server = createServer()
const clients = []
const timeout = setTimeout(() => {
  console.error('records timeout')
  process.exit(1)
}, 15000)
let app
try {
  const html = () => readFileSync(new URL('./semantic/workspace.html', import.meta.url), 'utf8')
  const original = html()
  assert.doesNotMatch(original, /tracking\.|项目管理|里程碑|负责人|移动工作台|project-store/)
  app = await createNative()
  const c = app.ctx
  const transport = await c.plugin(
    semanticTransport(server, { directory: home, loadExample: () => import('./examples/projects.mjs') }),
  )
  server.listen(0, 'localhost')
  await once(server, 'listening')
  const port = server.address().port
  const open = async (role, frames = []) => {
    const client = await openSemantic({ port, directory: home, role, onEvent: (f) => frames.push(f) })
    clients.push(client)
    return client
  }
  const events = [],
    limited = []
  const admin = await open('workspace', events)
  const editor = await open('workspace')
  const reader = await open('progress', limited)
  const op = await open('operator')
  const request = async (client, method, payload = {}) => {
    const result = await client.request(method, payload)
    assert.ok(result.ok, method + ' ' + result.error)
    return result.data
  }
  const list = async (client) => (await request(client, 'discover')).entries
  const item = async (client, id) => (await list(client)).find((e) => e.id === id)
  const snapshot = async (client, id) => {
    const entry = await item(client, id)
    const sub = await request(client, 'observe', { ref: entry.ref })
    await request(client, 'unobserve', { subscription: sub.subscription })
    return sub.value
  }
  const mutation = async (client, id, input) =>
    client.request('invoke', { ref: (await item(client, id)).ref, input })
  const manage = (operation) => request(admin, 'example', { operation })
  const baseline = await request(admin, 'observe', { ref: 'catalog' })
  await request(reader, 'observe', { ref: 'catalog' })
  assert.ok(!baseline.value.entries.some((e) => e.id.startsWith('tracking.')))
  assert.equal((await manage('status')).loaded, false)
  assert.equal((await op.request('example', { operation: 'load' })).ok, false)
  assert.equal((await admin.request('example', { operation: 'load', url: 'untrusted' })).ok, false)
  assert.deepEqual(await Promise.all([manage('load'), manage('load')]), [
    { loaded: true },
    { loaded: true },
  ])
  const catalog = await list(admin)
  const additions = catalog.filter((e) => e.id.startsWith('tracking.'))
  assert.equal(additions.length, 14)
  assert.equal(additions.filter((e) => e.implements.includes('tasks.v1')).length, 1)
  assert.equal((await list(reader)).length, 0)
  assert.equal((await list(op)).length, 0)
  assert.deepEqual(limited, [])
  assert.ok(
    events.some(
      (e) =>
        e.subscription === baseline.subscription &&
        e.value.entries.some((t) => t.id === 'tracking.tasks'),
    ),
  )
  const resource = additions.find((e) => e.id === 'tracking.tasks')
  const describe = await request(admin, 'describe', { ref: resource.ref })
  assert.equal(
    describe.contract.records.fields.find((f) => f.key === 'member').target.id,
    'tracking.members',
  )
  const editId = describe.contract.records.actions.update.id
  const form = (await request(admin, 'describe', { ref: (await item(admin, editId)).ref })).contract
  assert.deepEqual(form.input.properties.values.properties.status.enum, [
    'pending',
    'active',
    'completed',
  ])
  assert.ok(!('project' in form.input.properties.values.properties))
  const projects = await request(admin, 'observe', { ref: (await item(admin, 'tracking.projects')).ref })
  const create = async (name, values) => {
    const id = 'tracking.' + name
    const row = await mutation(editor, id + '.create', { values })
    assert.ok(row.ok, row.error)
    return (await snapshot(editor, id)).find((r) => r.id === row.data.id)
  }
  const member = await create('members', { title: 'Member', team: 'UI' })
  const project = await create('projects', { title: 'New', lead: member.id, area: 'client' })
  const milestone = await create('milestones', { title: 'M', project: project.id })
  const values = {
    title: '<img src=x>',
    milestone: milestone.id,
    member: member.id,
    status: 'active',
    priority: 'high',
  }
  const task = await create('tasks', values)
  assert.equal(task.project, project.id)
  const verify = async (input) => (await mutation(editor, editId, input)).error
  const target = { id: task.id, revision: task.revision }
  assert.equal(await verify({ ...target, values: { ...values, project: project.id } }), 'invalid')
  assert.equal(await verify({ ...target, values: { ...values, status: 'typo' } }), 'invalid')
  assert.equal(await verify({ ...target, values: { ...values, member: milestone.id } }), 'reference')
  assert.equal(await verify({ ...target, values: { ...values, title: '   ' } }), 'invalid')
  const update = { ...target, values: { ...values, status: 'completed' } }
  const winner = await Promise.all([mutation(admin, editId, update), mutation(editor, editId, update)])
  assert.equal(winner.filter((r) => r.ok).length, 1)
  assert.equal(winner.filter((r) => r.error === 'conflict').length, 1)
  const latest = await snapshot(admin, 'tracking.projects')
  assert.equal(latest.find((p) => p.id === project.id).progress, 100)
  assert.ok(
    events.some(
      (e) =>
        e.subscription === projects.subscription &&
        e.value.some((p) => p.id === project.id && p.progress === 100),
    ),
  )
  assert.equal(
    (await snapshot(admin, 'tracking.milestones')).find((m) => m.id === milestone.id).progress,
    100,
  )
  const stale = (await item(editor, editId)).ref
  assert.equal((await admin.request('invoke', { ref: stale, input: update })).error, 'unavailable')
  const layout = { title: 'demo', parts: [{ id: resource.id, version: resource.version }], revision: 0 }
  assert.ok((await mutation(admin, 'composition.save', layout)).ok)
  console.log(
    'OK no client domain ids, 4 collections, 8 actions, linked create/update, revision races, role isolation',
  )
  for (let n = 0; n < 2; n++) {
    await manage('unload')
    assert.equal((await list(admin)).length, baseline.value.entries.length)
    assert.equal((await admin.request('observe', { ref: resource.ref })).error, 'unavailable')
    assert.ok(events.some((e) => e.type === 'end' && e.subscription === projects.subscription))
    assert.equal((await snapshot(editor, 'composition.list')).layouts[0].parts[0].id, resource.id)
    await manage('load')
    assert.notEqual((await item(admin, resource.id)).ref, resource.ref)
    assert.equal((await editor.request('invoke', { ref: stale, input: update })).error, 'unavailable')
    assert.equal((await snapshot(editor, resource.id)).find((t) => t.id === task.id).status, 'completed')
  }
  await manage('unload')
  // A second contract with unrelated identifiers, numeric and boolean fields.
  const custom = await c.plugin({
    name: 'inventory-test',
    inject: ['semantic'],
    apply(ctx) {
      const rows = []
      defineCollection(
        ctx,
        {
          id: 'fixture.assets',
          version: 1,
          group: 'Assets',
          title: 'Items',
          singular: 'Item',
          primary: 'label',
          fields: [
            { key: 'label', label: 'Label' },
            { key: 'count', label: 'Count' },
            { key: 'enabled', label: 'Enabled' },
          ],
        },
        {
          list: () => rows,
          create: {
            input: z.strictObject({ label: z.string(), count: z.int().min(1), enabled: z.boolean() }),
            run({ values }) {
              const row = { ...values, id: crypto.randomUUID(), revision: 1, private: 'not exported' }
              rows.push(row)
              return { id: row.id }
            },
          },
        },
      )
    },
  })
  assert.ok(
    (
      await mutation(admin, 'fixture.assets.create', {
        values: { label: 'Monitor', count: 2, enabled: false },
      })
    ).ok,
  )
  const [row] = await snapshot(admin, 'fixture.assets')
  assert.equal(row.enabled, false)
  assert.equal(row.count, 2)
  assert.ok(!('private' in row))
  await custom.dispose()
  assert.equal((await list(admin)).length, baseline.value.entries.length)
  assert.equal(html(), original)
  for (const plugin of c.registry.values())
    for (const f of plugin.fibers) assert.ok(f.ctx[Context.root] === c)
  await transport.dispose()
  console.log(
    'OK catalog withdrawal ×2, old bindings retired, persistence, optional resource retained, second schema, single root',
  )
} finally {
  for (const client of clients) client.close()
  server.close()
  try {
    await app?.stop()
  } finally {
    clearTimeout(timeout)
    rmSync(home, { recursive: true, force: true })
  }
}
