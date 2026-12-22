import { strict as assert } from 'node:assert'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Context } from '@deepseek-ai/cordis'
import { createNative } from './main.mjs'
import { routes } from './profile.mjs'
import { providers } from './semantic/workspace.mjs'
import { setImmediate as tick } from 'node:timers/promises'

import { UiKernel } from './src/plugin.ts'
const home = mkdtempSync(join(tmpdir(), 'native-test-'))
process.env.DSH_NATIVE_HOME = home
const url = (process.env.MAGPIE_TARGET || 'http://127.0.0.1:3425') + '/v1'
const live = process.argv.includes('--live')
if (!live) process.env.MAGPIE_API_KEY = crypto.randomUUID()
function roots(c) {
  assert.ok(c instanceof Context)
  for (const record of c.registry.values())
    for (const fiber of record.fibers) {
      assert.ok(fiber.ctx[Context.root] === c)
      assert.ok(
        c.registry.get(UiKernel) && fiber.ctx.registry.get(UiKernel) === c.registry.get(UiKernel),
      )
    }
  for (const key of ['llm', 'configEditor', 'settings', 'uiKernel', 'agents', 'sessionProjections'])
    assert.ok(c.get(key), key)
}
let app
try {
  app = await createNative()
  const c = app.ctx
  roots(c)
  assert.equal(c.conversation.workspace.hasModel, false)
  assert.equal((await c.conversation.send('test')).reason, 'missing-model')
  const dispatch = async (id, value) =>
    assert.ok(
      (await c.uiKernel.actions.dispatch(id, value === undefined ? 'click' : 'input', value)).accepted,
      id,
    )
  assert.ok(!c.ui.routes.includes('profile'))
  assert.equal(c.uiKernel.getComponent('welcome')?.text, '探索未至之境')
  const component = (id) => c.uiKernel.getComponent(id)
  await dispatch('find-sessions')
  await dispatch('query', 'no-match')
  assert.equal(component('no-sessions')?.text, '没有匹配的会话')
  await dispatch('search-close')
  assert.ok(component('find-sessions'))
  await dispatch('open-right')
  await dispatch('split-pane')
  assert.ok(component('second-tool-pane'))
  await dispatch('maximize-pane')
  assert.equal(component('right-pane')?.style.maximized, true)
  await dispatch('close-split')
  assert.ok(!component('second-tool-pane'))
  await dispatch('open-right')
  await dispatch('composer-add')
  await dispatch('cmd-todo')
  assert.equal(component('preset')?.text, '待办模式')
  await dispatch('preset')
  await dispatch('mode-chat')
  assert.equal(component('preset')?.text, '标准模式')
  await dispatch('chat-model')
  await dispatch('model-setup')
  assert.equal(component('settings-body')?.style.tab, 1)
  await dispatch('settings-tab-2')
  await dispatch('builtin-query', '语义')
  assert.ok(component('builtin-semantic-actions'))
  assert.ok(!component('builtin-llm'))
  await dispatch('settings-tab-3')
  await dispatch('todo-default')
  await dispatch('settings-close')
  assert.equal(component('preset')?.text, '待办模式')
  await dispatch('account-menu')
  await dispatch('open-settings')
  await dispatch('settings-tab-3')
  await dispatch('standard-default')
  await dispatch('settings-tab-0')
  await dispatch('font-up')
  assert.equal(component('font')?.text, '15')
  await dispatch('font-down')
  await dispatch('theme-1')
  assert.equal(component('workspace')?.style.theme, 1)
  await dispatch('theme-0')
  await dispatch('settings-close')
  console.log(
    'Native shell OK: search, tools, split panes, composer, plugin catalog, defaults, type and theme',
  )
  await dispatch('plugins-link')
  assert.ok(c.uiKernel.getComponent('plugin-7'))
  await dispatch('jobs-link')
  assert.ok(c.uiKernel.getComponent('jobs-empty'))
  await dispatch('session-new')
  await dispatch('account-menu')
  await dispatch('open-settings')
  assert.equal(c.ui.active, 'settings')
  assert.equal(c.uiKernel.getComponent('page')?.style.inert, true)
  assert.equal((await c.uiKernel.actions.dispatch('chat-send', 'click', 'blocked')).accepted, false)
  await dispatch('settings-close')
  assert.equal(c.ui.active, 'chat')
  assert.ok(!c.uiKernel.getComponent('settings-window'))
  await dispatch('sb-nav-settings')
  await dispatch('models')
  await dispatch('add-provider')
  await dispatch('provider-provider', 'magpie')
  await dispatch('provider-url', 'https://example.org/v1')
  await dispatch('provider-model', 'selfhost/qwen')
  await dispatch('save-provider')
  assert.deepEqual(routes(c), [])
  await dispatch('provider-url', url)
  await dispatch('save-provider')
  const expected = [{ provider: 'magpie', model: 'selfhost/qwen' }]
  assert.deepEqual(routes(c), expected)
  const ports = c.nativeSurface
  assert.equal(ports.inspect().invocations['settings.provider'], 2)
  assert.equal(ports.inspect().accepted['settings.provider'], 1)
  const access = [...c.semantic.access.values()].find((g) => g.surface)
  const oldSubmit = ports.action('settings.provider')
  const payload = {
    provider: 'retired',
    name: '',
    url,
    model: 'test',
    edit: false,
    revision: ports.models.revision,
  }
  await dispatch('add-provider')
  const oldButton = component('save-provider').events.click
  access.actionIds.delete('settings.provider')
  c.remoteAccess.invalidate()
  await tick()
  assert.equal(component('save-provider').style.disabled, true)
  assert.equal((await oldButton()).accepted, false)
  assert.equal((await oldSubmit(payload)).error, 'unavailable')
  assert.equal(ports.action('settings.provider'), undefined)
  access.actionIds.add('settings.provider')
  c.remoteAccess.invalidate()
  await tick()
  assert.equal((await oldSubmit(payload)).error, 'unavailable')
  const secondSubmit = ports.action('settings.provider')
  const fiber = [...c.registry.values()]
    .flatMap((r) => [...r.fibers])
    .find((f) => f.name === providers.name)
  await fiber.dispose()
  await tick()
  assert.ok(component('models-unavailable'))
  assert.equal(ports.models, undefined)
  assert.ok(!component('save-provider'))
  await c.plugin(providers)
  await tick()
  assert.equal((await secondSubmit(payload)).error, 'unavailable')
  assert.equal(ports.models.entries.length, 1)
  assert.deepEqual(routes(c), expected)
  await dispatch('settings-close')
  console.log(
    'OK model writes require the active Semantic binding, including same-name reload and access changes',
  )
  const secret = process.env.MAGPIE_API_KEY
  if (secret) {
    assert.ok(!readFileSync(c.profileContext.patchPath, 'utf8').includes(secret))
    assert.ok(!JSON.stringify(c.inspector.read()).includes(secret))
  }
  await app.stop()
  app = await createNative()
  roots(app.ctx)
  assert.deepEqual(routes(app.ctx), expected)
  assert.equal(app.ctx.conversation.summary.model, 'selfhost/qwen')
  if (live) {
    const result = await app.ctx.uiKernel.actions.dispatch('chat-send', 'click', '只回复 OK')
    assert.ok(result.accepted)
    assert.equal(app.ctx.nativeSurface.inspect().accepted['conversation.send'], 1)
    assert.equal(app.ctx.conversation.summary.messages, 2)
  }
  console.log(
    'Native profile OK: fork root, settings, endpoint restriction, credential isolation, restart' +
      (live ? ', live pi-ai' : ''),
  )
} finally {
  await app?.stop()
  rmSync(home, { recursive: true, force: true })
}
