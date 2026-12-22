import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { createNative } from '../../main.mjs'
import { studioGrant } from './installed.mjs'

const initial =
  '请帮我做一个配送联算工具。每次寄一件商品和全部包装。让我依次选商品编号、配送方式、是否保价，只显示包裹总重和配送预览服务的文字结果。'
const update =
  '把重量隐藏，配送方式放在最前，再选商品编号和是否保价，只显示一行配送预览服务的文字结果。仍然按同样的规则试算。'
const list = async peer => (await peer.request({ op: 'discover' })).data.entries
const reads = async peer => (await list(peer)).filter(e => e.implements.includes('composed-read.v1'))
const args = { sku: 'A', speed: '加急', insured: false }
async function invoke(peer, method, sid, input) {
  const entry = (await list(peer)).find(e => e.id === method && e.sessionId === sid)
  if (!entry) return { ok: false, error: 'missing' }
  return peer.request({ op: 'invoke', ref: entry.ref, input })
}
export async function testDesign({ app, ctx, home, connect, methods, nativeGrant, simulated, calls }) {
  const web = ctx.nativeSurface
  const studio = connect(studioGrant)
  const base = nativeGrant(methods)
  const grant = {
    ...base,
    actionIds: [
      ...base.actionIds,
      'conversation.send',
      'conversation.card',
      'conversation.keep',
      'conversation.create',
    ],
  }
  const native = connect(grant)
  const folder = join(ctx.profileContext.dir, 'native-read-plans')
  const service = ctx.get('shipping')
  const original = service.quote
  let quotes = 0
  service.quote = function (...args) {
    quotes++
    return original.apply(this, args)
  }
  assert.equal(ctx.semantic.readPlans.size, 0)
  const propose = async text => {
    assert.ok(!(await web.send(text))?.reason)
    const form = web.workspace.card
    if (!form && !simulated) {
      const [agent] = ctx.agents.list()
      console.log(
        'Sample model decision',
        JSON.stringify(
          Object.values(ctx.actionCards.view(agent.session).proposals).at(-1)?.details,
        )?.slice(0, 520),
        web.view.messages.at(-1)?.content.slice(0, 150),
      )
    }
    assert.ok(form?.review?.length, 'The Agent did not produce a usable proposal')
    assert.match(form.review.join(' '), /0\.001/)
    return form
  }
  const one = await propose(initial)
  assert.deepEqual(
    one.fields.map(f => f.name),
    ['sku', 'speed', 'insured'],
  )
  assert.equal(quotes, 0)
  assert.equal((await reads(studio)).length, 0)
  assert.equal((await reads(native)).length, 0)
  await assert.rejects(one.save())
  assert.equal(existsSync(folder), false)
  const first = await one.run(args)
  assert.equal(first.results.length, 2)
  assert.equal(first.results[1].value, '运费 2000 分，预计 1 天')
  assert.equal(quotes, 1)
  assert.equal((await reads(studio)).length, 0)
  const firstId = await one.save()
  assert.equal(await one.save(), firstId)
  assert.equal((await reads(studio)).length, 1)
  assert.equal((await reads(native)).length, 0)
  const two = await propose(update)
  await assert.rejects(one.run(args))
  assert.deepEqual(
    two.fields.map(f => f.name),
    ['speed', 'sku', 'insured'],
  )
  const second = await two.run({ sku: 'B', speed: '标准', insured: true })
  assert.equal(second.results.length, 1)
  assert.equal(second.results[0].value, '运费 1900 分，预计 3 天')
  const secondId = await two.save()
  assert.notEqual(secondId, firstId)
  const layouts = ctx.semanticCompositions.list('task-layout').layouts
  assert.equal(layouts.length, 2)
  assert.notEqual(layouts[0].title, layouts[1].title)
  assert.equal((await reads(studio)).length, 2)
  assert.equal((await reads(native)).length, 0)
  assert.deepEqual(
    web.view.messages.filter(m => m.card).map(m => m.card),
    [first, second],
  )
  if (simulated) assert.equal(calls(), 2)
  console.log(
    'OK no preloaded plan, preview without calls, trial before pin, independent revisions and snapshots',
  )
  if (!simulated) return
  const sid = (await invoke(native, 'conversation.create', undefined, {})).data.sessionId
  const send = async text =>
    (await invoke(native, 'conversation.send', sid, { content: text })).data?.card
  const preview = await send(initial)
  assert.ok(preview?.review)
  assert.equal(
    (await invoke(native, 'conversation.card', sid, { token: preview.token, input: args })).error,
    'unconfirmed',
  )
  assert.equal(
    (await invoke(native, 'conversation.keep', sid, { token: preview.token })).error,
    'unconfirmed',
  )
  assert.equal((await invoke(native, 'conversation.pin', sid, { token: preview.token })).ok, false)
  const another = connect(grant)
  const run = { token: preview.token, input: args, confirm: true }
  assert.equal((await invoke(another, 'conversation.card', sid, run)).ok, false)
  assert.equal(quotes, 2)
  assert.equal((await invoke(native, 'conversation.card', sid, run)).ok, true)
  const pinned = await invoke(native, 'conversation.keep', sid, { token: preview.token })
  assert.ok(pinned.ok)
  assert.equal((await reads(native)).length, 1)
  assert.equal(ctx.semanticCompositions.list('task-layout').layouts.length, 2)
  const rejected = await propose(initial)
  rejected.dismiss()
  await assert.rejects(rejected.run(args))
  assert.equal(web.workspace.card, undefined)
  await web.send('无效')
  assert.equal(web.workspace.card, undefined)
  assert.equal(quotes, 3)
  const prior = await send(initial)
  native.setGrant({ ...grant, actionIds: grant.actionIds.filter(k => k !== 'typert:' + methods[1]) })
  native.setGrant(grant)
  assert.equal(
    (await invoke(native, 'conversation.card', sid, { ...run, token: prior.token })).ok,
    false,
  )
  assert.equal(quotes, 3)
  console.log(
    'OK no implicit approval, no cross-client invocation, local save only, rejection, bad factor and revoke/regrant',
  )
  const files = readdirSync(folder).filter(name => name.endsWith('.json'))
  assert.equal(files.length, 3)
  for (const file of files)
    assert.doesNotMatch(
      readFileSync(join(folder, file), 'utf8'),
      /2300 分|1900 分|2000 分|"token"|"ref"|"sessionId"/,
    )
  const waiting = await propose(initial)
  const entered = Promise.withResolvers(),
    resume = Promise.withResolvers()
  service.quote = async function (...args) {
    entered.resolve()
    await resume.promise
    return original.apply(this, args)
  }
  const pending = waiting.run(args)
  const refused = assert.rejects(pending)
  const supplier = methods[1].split('#')[0]
  try {
    await Promise.race([
      entered.promise,
      new Promise((_, reject) => setTimeout(() => reject(Error('no read')), 4000).unref()),
    ])
    assert.equal((await ctx.pluginManager.setBundleEnabled(supplier, false)).application, 'applied')
  } finally {
    resume.resolve()
    service.quote = original
  }
  await refused
  assert.equal((await reads(studio)).length, 0)
  assert.equal(web.workspace.card, undefined)
  assert.equal((await ctx.pluginManager.setBundleEnabled(supplier, true)).application, 'applied')
  assert.equal((await reads(studio)).length, 2)
  await assert.rejects(waiting.save())
  assert.deepEqual(web.view.messages.at(-1).card.results, [])
  console.log(
    'OK provider withdrawal during trial, no late result, remount without reactivating stale draft',
  )
  const before = calls()
  studio.close()
  another.close()
  native.close()
  await app.stop()
  const reopened = await createNative({
    name: 'linked',
    home,
    persist: true,
    semanticReads: methods,
    designReads: methods,
  })
  try {
    const restored = reopened.ctx
    const browser = restored.semantic.connect({ role: 'workspace', ...studioGrant }, () => {})
    const desktop = restored.semantic.connect(grant, () => {})
    assert.equal((await reads(browser)).length, 2)
    assert.equal((await reads(desktop)).length, 1)
    assert.deepEqual(restored.semanticCompositions.list('task-layout').layouts, layouts)
    for (const [i, layout] of layouts.entries()) {
      const entry = (await list(browser)).find(e => e.id === layout.parts[0].id)
      const spec = (await browser.request({ op: 'describe', ref: entry.ref })).data.contract
      const checked = await browser.request({ op: 'invoke', ref: spec.target, input: args })
      assert.equal(Object.keys(checked.data).length, 2 - i)
    }
    assert.equal(calls(), before)
    browser.close()
    desktop.close()
  } finally {
    await reopened.stop()
  }
  const restricted = await createNative({
    name: 'linked',
    home,
    persist: true,
    semanticReads: methods,
    designReads: methods.slice(1),
  })
  try {
    assert.equal(restricted.ctx.semantic.readPlans.size, 0)
  } finally {
    await restricted.stop()
  }
  console.log('OK cold restore without inference, reduced design grants withhold saved plans')
}
