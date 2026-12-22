// Trusted local example. Load projects before opening it to see live data.
import { randomUUID } from 'node:crypto'
import { openSemantic } from '../semantic-client.mjs'

export async function createLinkedLayout(client) {
  const entries = (await client.request('discover')).data.entries
  const ref = (id) =>
    entries.find((e) => e.id === id && e.subject === 'application' && e.version === 1)?.ref
  const observe = await client.request('observe', { ref: ref('task-layout.list') })
  if (!observe.ok) throw Error('Layouts unavailable')
  await client.request('unobserve', { subscription: observe.data.subscription })
  let { revision, layouts } = observe.data.value
  if (layouts.some((l) => l.title === '跨层项目工作台')) throw Error('Example already exists')
  const save = async (input) => {
    const response = await client.request('invoke', {
      ref: ref('task-layout.save'),
      input: { revision, ...input },
    })
    if (!response.ok) throw Error(response.error)
    revision = response.data.revision
    return response.data.id
  }
  const view = (name) => ({ id: 'task-view.' + name, version: 1 })
  const leaf = (name, port) => ({ node: view(name).id + '@1', port })
  const board = await save({
    title: '任务选择器',
    parts: [view('kanban')],
    inputs: { project: leaf('kanban', 'context') },
    outputs: { selection: leaf('kanban', 'task') },
  })
  const instance = randomUUID()
  const root = await save({
    title: '跨层项目工作台',
    parts: [view('navigator'), { layout: board, instance }, view('detail'), view('statistics')],
    links: [
      { from: leaf('navigator', 'context'), to: { node: instance, port: 'project' }, required: true },
      { from: { node: instance, port: 'selection' }, to: leaf('detail', 'task'), required: true },
      { from: leaf('navigator', 'context'), to: leaf('statistics', 'context') },
    ],
  })
  return { root, board, revision }
}

if (import.meta.main) {
  const port = Number(process.env.NATIVE_PORT ?? 5180)
  const client = await openSemantic({ port, role: 'workspace' })
  try {
    const { root } = await createLinkedLayout(client)
    console.log('http://localhost:' + port + '/semantic/studio/#' + root)
  } finally {
    client.close()
  }
}
