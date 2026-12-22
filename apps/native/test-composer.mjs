import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mock as spy } from 'node:test'
import { withFileLock } from '@deepseek-ai/dsh-atomic-write'
import SemanticCompositions from '@deepseek-ai/dsh-semantic-compositions'
import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { installTaskViews, taskView } from './semantic/task-views.mjs'

const home = (process.env.DSH_NATIVE_HOME = mkdtempSync(join(tmpdir(), 'compose-agent-')))
process.env.MAGPIE_API_KEY = crypto.randomUUID()
let app,
  step = 0,
  scenario,
  seen
const mock = createServer(async (req, res) => {
  let data = ''
  for await (const buf of req) data += buf
  const { model, messages, tools } = JSON.parse(data)
  const current = step++
  const catalog = messages.findLast(m => m.role === 'tool')?.content
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  const chunk = (delta, finish_reason = null) =>
    res.write(
      'data: ' +
        JSON.stringify({
          id: 'chatcmpl-sim',
          object: 'chat.completion.chunk',
          created: 1,
          model,
          choices: [{ index: 0, delta, finish_reason }],
        }) +
        '\n\n',
    )
  chunk({ role: 'assistant' })
  if (current <= 1) {
    const name = current === 0 ? 'layout_catalog' : 'layout_propose'
    assert.ok(tools.some(t => t.function.name === name))
    let args = {}
    if (current === 1) {
      seen = JSON.parse(catalog)
      const outside = seen.views.find(v => v.title === '独立展示')
      if (outside) assert.equal(outside.description, '按状态统计任务完成比例。')
      const view = outside?.view
      args = {
        mode: scenario === 'edit' ? 'edit' : 'create',
        ...(scenario === 'edit' ? { base: seen.layouts[0].base } : {}),
        title: scenario,
        views: [{ view, area: 'bottom' }],
      }
      if (scenario.startsWith('workflow')) {
        assert.ok(seen.views.length === 8 && !JSON.stringify(seen).includes('plugin.lerobot'))
        args = {
          mode: 'workflow',
          title: scenario,
          views: [
            { view: 'W3' },
            { view: 'W6', parallel: true },
            { view: 'W4', waitMs: scenario === 'workflow-cancel' ? 2000 : 20 },
          ],
        }
      }
      if (scenario === 'child') {
        args.views = [{ view: seen.views.find(v => v.publish === 'task').view, position: 'N1' }]
        args.expose = [{ side: 'outputs', name: 'selection', node: 'N1', port: 'task' }]
      }
      if (scenario === 'nested' || scenario === 'scoped') {
        const sub = seen.layouts.find(l => l.title === 'child')
        assert.equal(sub.expose[0].name, 'selection')
        args.views = [
          { view: sub.base, position: 'N1' },
          { view: seen.views.find(v => v.accept.includes('task') && !v.publish).view, position: 'N2' },
        ]
        args.links = [{ from: 'N1', output: 'selection', to: 'N2', input: 'task', required: true }]
      }
      if (scenario === 'mixed') {
        const source = seen.views.find(v => v.publish === 'record').view
        const detail = seen.views.find(v => v.accept?.includes('record')).view
        args.views = [{ view: detail, record: source }, { view: source }, { view }]
      }
    }
    chunk({
      tool_calls: [
        {
          index: 0,
          id: 'call_' + crypto.randomUUID(),
          type: 'function',
          function: { name, arguments: JSON.stringify(args) },
        },
      ],
    })
    chunk({}, 'tool_calls')
  } else {
    chunk({ content: 'done' })
    chunk({}, 'stop')
  }
  res.end('data: [DONE]\n\n')
})
let peer
try {
  mock.listen(0, '127.0.0.1')
  await once(mock, 'listening')
  process.env.MAGPIE_TARGET = 'http://127.0.0.1:' + mock.address().port
  const { createNative } = await import('./main.mjs')
  app = await createNative()
  const ctx = app.ctx
  await installTaskViews(ctx)
  const plugin = taskView('outside', '独立展示', 'statistics.v1', [], 100, {
    description: '按状态统计任务完成比例。',
  })
  let extra = await ctx.plugin(plugin)
  peer = ctx.semantic.connect({ role: 'workspace' }, () => {})
  const entries = async (p = peer) => (await p.request({ op: 'discover' })).data.entries
  const get = async (id, sid) => (await entries()).find(e => e.id === id && e.sessionId === sid).ref
  const view = async (id, sid) => {
    const { data } = await peer.request({ op: 'observe', ref: await get(id, sid) })
    await peer.request({ op: 'unobserve', subscription: data.subscription })
    return data.value
  }
  const invoke = async (id, input, sid) => peer.request({ op: 'invoke', ref: await get(id, sid), input })
  const models = await view('settings.models')
  assert.ok(
    (
      await invoke('settings.provider', {
        provider: 'fixture',
        model: 'test',
        name: 'test',
        url: process.env.MAGPIE_TARGET + '/v1',
        revision: models.revision,
        edit: false,
      })
    ).ok,
  )
  const sid = (await invoke('conversation.create', {})).data.sessionId
  const other = (await invoke('conversation.create', {})).data.sessionId
  const audit = () =>
    ctx.agents
      .list()
      .find(a => a.id === sid)
      .session.snapshotEvents()
  for (const grant of [
    { role: 'progress' },
    { role: 'operator' },
    { role: 'workspace', studio: true },
    { role: 'workspace', actionIds: ['composer.decide'] },
  ]) {
    const limited = ctx.semantic.connect(grant, () => {})
    assert.equal(
      (await entries(limited)).some(e => e.id.startsWith('composer.')),
      false,
    )
    limited.close()
  }
  const read = () => view('composer.review', sid)
  const list = () => view('task-layout.list')
  const decision = (id, allow = true, target = sid) => invoke('composer.decide', { id, allow }, target)
  let pending
  async function run(title, scope) {
    scenario = title
    step = 0
    pending = invoke(
      'composer.run',
      { prompt: '生成 ' + title, scope, ...(title.startsWith('workflow') ? { workflow: true } : {}) },
      sid,
    )
    for (let i = 0; i < 250; i++) {
      const { proposal } = await read()
      if (proposal) return proposal.id
      await delay(10)
    }
    assert.fail('missing approval, step ' + step)
  }
  const { planProposal } = await import('./semantic/composer.mjs')
  const inventory = {
    layouts: new Map(),
    views: new Map([
      ['V1', { entry: { id: 'alpha', version: 1 }, spec: { publish: 'context' } }],
      ['V2', { entry: { id: 'beta', version: 1 }, spec: { accept: ['context'] } }],
    ]),
  }
  const validate = views => planProposal({ mode: 'create', title: 'test', views }, inventory)
  assert.throws(() => validate([{ view: 'V3' }]), /unknown-view/)
  assert.throws(() => validate([{ view: 'V1' }, { view: 'V2', task: 'V1' }]), /invalid-link/)
  assert.throws(() => validate([{ view: 'V2', context: 'V1' }]), /invalid-link/)
  assert.throws(
    () =>
      validate([
        { view: 'V1', area: 'left' },
        { view: 'V2', area: 'left' },
      ]),
    /area/,
  )
  assert.throws(() => validate([{ view: 'V1', ref: 'arbitrary' }]))
  assert.equal(
    validate([{ view: 'V2', context: 'V1' }, { view: 'V1' }]).layout.parts[0].follow.context.id,
    'alpha',
  )
  const rejected = await run('reject')
  assert.ok(!existsSync(join(ctx.profileContext.dir, 'native-task-layouts.json')))
  assert.equal((await decision(rejected, true, other)).error, 'stale')
  assert.ok((await decision(rejected, false)).ok)
  await pending
  assert.equal((await list()).revision, 0)
  assert.equal((await decision(rejected)).error, 'stale')
  assert.equal((await read()).result.status, 'rejected')
  assert.equal(
    audit()
      .filter(e => e.type === 'approval/decided')
      .at(-1).data.outcome,
    'rejected',
  )
  console.log(
    'OK actual AgentLoop + DSH tools, restricted grants, cross-session denial, rejection, replay and audit',
  )
  const create = await run('approved')
  assert.ok(!JSON.stringify(seen).includes(process.env.MAGPIE_API_KEY))
  assert.equal(seen.views.length, 6)
  assert.equal((await list()).revision, 0)
  const votes = await Promise.all([decision(create), decision(create)])
  assert.equal(votes.filter(v => v.ok).length, 1)
  await pending
  const original = (await list()).layouts[0]
  assert.equal(original.title, 'approved')
  assert.equal(original.parts[0].id, 'task-view.outside')
  const edit = await run('edit')
  assert.ok((await decision(edit)).ok)
  await pending
  assert.equal((await list()).layouts[0].id, original.id)
  assert.equal((await list()).layouts[0].title, 'edit')
  const conflict = await run('conflict')
  assert.ok(
    (await invoke('task-layout.save', { revision: 2, title: 'concurrent', parts: original.parts })).ok,
  )
  await decision(conflict)
  await pending
  assert.equal((await read()).result.status, 'conflict')
  assert.equal((await list()).revision, 3)
  const stale = await run('replaced')
  await extra.dispose()
  extra = await ctx.plugin(plugin)
  await decision(stale)
  await pending
  assert.equal((await read()).result.status, 'retired')
  assert.equal((await list()).revision, 3)
  // A reviewed view can disappear after approval while the service waits for
  // another writer. A replacement with the same name cannot inherit approval.
  const queued = await run('queued')
  const save = spy.method(SemanticCompositions.prototype, 'save')
  try {
    await withFileLock(join(ctx.profileContext.dir, 'native-task-layouts.json'), async () => {
      assert.ok((await decision(queued)).ok)
      for (let i = 0; i < 200 && !save.mock.callCount(); i++) await delay(5)
      assert.equal(save.mock.callCount(), 1)
      const signal = save.mock.calls[0].arguments[3]
      assert.equal(signal.aborted, false)
      await extra.dispose()
      extra = await ctx.plugin(plugin)
      assert.equal(signal.aborted, true)
    })
    await pending
    assert.equal((await read()).result.status, 'retired')
    assert.equal((await list()).revision, 3)
    console.log('OK reviewed provider withdrawn while the approved save was waiting on a real file lock')
  } finally {
    save.mock.restore()
  }
  const cancel = await run('cancel')
  const { turn } = await view('conversation.detail', sid)
  assert.ok((await invoke('conversation.stop', { turn }, sid)).ok)
  await pending
  assert.equal((await decision(cancel)).error, 'stale')
  assert.equal((await list()).revision, 3)
  // Keep the real DSH approval service and trigger just its 120s deadline.
  const deadline = new AbortController()
  const timeout = AbortSignal.timeout
  try {
    AbortSignal.timeout = ms => (ms === 120000 ? deadline.signal : timeout(ms))
    const expiring = await run('expiry')
    deadline.abort()
    await pending
    assert.equal((await decision(expiring)).error, 'stale')
    assert.equal((await read()).result.status, 'cancelled')
    assert.equal((await list()).revision, 3)
  } finally {
    AbortSignal.timeout = timeout
  }
  const log = audit()
  assert.equal(log.filter(e => e.type === 'approval/asked').length, 8)
  assert.equal(log.filter(e => e.type === 'approval/decided').length, 8)
  assert.equal(log.filter(e => e.type === 'command/run').length, 8)
  assert.equal(log.filter(e => e.type === 'command/done').length, 8)
  assert.equal(log.filter(e => e.type === 'approval/decided').at(-1).data.outcome, 'cancelled')
  await ctx.plugin(await import('./examples/presets.mjs'))
  const mixed = await run('mixed')
  const modelCatalog = JSON.stringify(seen)
  assert.doesNotMatch(
    modelCatalog,
    /阅读助手|文字编辑|semantic-preset-persona|agentPresets\/|"ref"|"content"/,
  )
  const proposal = (await read()).proposal
  assert.equal(proposal.layout.parts[0].follow.record.id, proposal.layout.parts[1].id)
  assert.ok((await decision(mixed)).ok)
  await pending
  assert.deepEqual((await list()).layouts.at(-1).parts, proposal.layout.parts)
  assert.equal((await list()).revision, 4)
  console.log('OK Agent composes a live resource and task view from descriptions without record data')
  const childID = await run('child')
  assert.ok((await decision(childID)).ok)
  await pending
  const nestedID = await run('nested')
  const tree = (await read()).proposal
  assert.equal(tree.definitions.length, 1)
  assert.equal(tree.layout.parts[0].layout, tree.definitions[0].id)
  assert.ok((await decision(nestedID)).ok)
  await pending
  const nested = (await list()).layouts.find(l => l.title === 'nested' && !l.owner)
  assert.deepEqual(nested.links, tree.layout.links)
  const owned = (await list()).layouts.find(l => l.owner === nested.id)
  assert.notEqual(owned.id, tree.definitions[0].id)
  assert.deepEqual(owned.parts, tree.definitions[0].parts)
  assert.deepEqual(nested.parts, [{ ...tree.layout.parts[0], layout: owned.id }, tree.layout.parts[1]])
  assert.doesNotMatch(JSON.stringify(seen), /"ref"|[0-9a-f]{8}-[0-9a-f]{4}-/)
  await ctx.plugin(await import('./examples/projects.mjs'))
  const scope = {
    source: { id: 'tracking.board', version: 1 },
    id: (await view('tracking.board')).contexts[0].id,
  }
  const scoped = await run('scoped', scope)
  assert.deepEqual((await read()).proposal.layout.parts[0].context, scope)
  assert.ok(!JSON.stringify(seen).includes(scope.id))
  assert.ok((await invoke('composer.revoke', {}, sid)).ok)
  await pending
  assert.equal((await decision(scoped)).error, 'stale')
  assert.equal((await list()).revision, 6)
  console.log(
    'OK Agent nested definition, public endpoint, approved wiring and project scope withdrawal',
  )
  if (process.env.ROBOT_WORKFLOW === '1') {
    const { mountExtension } = await import('./semantic/extensions.mjs')
    const { createRobotPlugin } = await import('./examples/dsh-plugin-lerobot/index.mjs')
    const one = await mountExtension(ctx, createRobotPlugin())
    const two = await mountExtension(ctx, createRobotPlugin('second'))
    const inspect = async () => {
      const viewer = ctx.semantic.connect({ role: 'workspace', preview: true }, () => {})
      try {
        const poses = (await entries(viewer)).filter(e => e.implements.includes('robot.pose.v1'))
        return await Promise.all(
          poses.map(
            async e => (await viewer.request({ op: 'observe', ref: e.ref })).data.value.values[5],
          ),
        )
      } finally {
        viewer.close()
      }
    }
    const deny = await run('workflow-deny')
    assert.deepEqual(await inspect(), [70, 70])
    assert.equal((await read()).proposal.steps.length, 3)
    assert.ok((await decision(deny, false)).ok)
    await pending
    assert.deepEqual(await inspect(), [70, 70])
    const accept = await run('workflow')
    assert.ok((await decision(accept)).ok)
    await pending
    assert.equal((await read()).result.status, 'completed')
    assert.deepEqual(await inspect(), [12, 95])
    assert.equal((await decision(accept)).error, 'stale')
    const cancelId = await run('workflow-cancel')
    await decision(cancelId)
    for (let i = 0; i < 100 && (await read()).result?.completed !== 2; i++) await delay(10)
    assert.ok((await invoke('composer.revoke', {}, sid)).ok)
    await pending
    assert.equal((await read()).result.completed, 2)
    assert.deepEqual(await inspect(), [10, 95])
    const retired = await run('workflow-stale')
    await two.dispose()
    await decision(retired)
    await pending
    assert.equal((await read()).result.status, 'retired')
    assert.deepEqual(await inspect(), [10])
    await one.dispose()
    console.log(
      'OK explicit workflow, approval, isolated aliases, parallel actions, cancellation after 2/3, stale provider',
    )
  }
  console.log(
    'OK one-time approval, create/edit, revision conflict, same-name replacement, cancellation and paired command/approval events',
  )
} finally {
  peer?.close()
  mock.closeAllConnections()
  mock.close()
  try {
    await app?.stop()
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}
