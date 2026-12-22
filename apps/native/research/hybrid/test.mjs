import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { host, grant, reads, catalog, quote, watch, validate } from './host.mjs'
import { compile, inventory } from './plan.mjs'
import { mixed } from './session.mjs'
import review from './evidence/one.json' with { type: 'json' }
import reverse from './evidence/reverse.json' with { type: 'json' }
import missing from './evidence/missing.json' with { type: 'json' }

import { inventory as composeInventory, planProposal } from '../../semantic/composer.mjs'
import { reviewLayout } from '../../semantic/layout-tree.mjs'
import { slot } from '../../semantic/views.mjs'
delete process.env.MAGPIE_API_KEY
async function until(predicate) {
  for (let i = 0; i < 300; i++) {
    if (predicate()) return
    await delay(10)
  }
  throw Error('Preview did not converge')
}
const options = { speed: '加急', insured: false }
const narrow = (ids = reads) => ({
  role: 'workspace',
  surface: true,
  nsh: true,
  resourceIds: ['resource:' + catalog, ...ids.map(id => 'form:' + id)],
  actionIds: ids.map(id => 'typert:' + id),
})
const discover = async peer => (await peer.request({ op: 'discover' })).data.entries

await host(async ({ ctx }) => {
  const { plan, schema } = await validate(ctx, review)
  const planner = ctx.semantic.connect(
    { role: 'workspace', studio: true, planner: true, actionIds: ['task-layout.save'] },
    () => {},
  )
  try {
    const inv = await composeInventory(planner, ctx.semantic.designReads)
    const list = await discover(planner)
    assert.ok(!list.some(e => e.id === 'typert:' + quote))
    const source = list.find(e => e.id === 'resource:' + catalog)
    assert.ok(source)
    assert.equal((await planner.request({ op: 'observe', ref: source.ref })).ok, false)
    const code = id => [...inv.views].find(([, v]) => v.entry.id === id)[0]
    const from = code('resource:' + catalog),
      to = code('form:' + quote)
    const alias = (view, key) => [...inv.aliases].find(([, v]) => v.view === view && v.key === key)[0]
    const raw = {
      title: '运费',
      mode: 'create',
      views: [
        { view: from, position: 'N1' },
        { view: to, position: 'N2' },
      ],
      links: [{ from: 'N1', to: 'N2', input: 'record', output: 'record', required: true }],
      conversions: plan.terms.map(({ key, factor }) => ({
        from: 'N1',
        to: 'N2',
        operand: alias(from, key),
        factor,
        target: alias(to, 'weight'),
        trigger: 'follow',
      })),
    }
    const { layout } = planProposal(raw, inv)
    assert.deepEqual(layout.parts[1].binding, plan.layout.parts[2].binding)
    assert.match(
      reviewLayout(layout, p => p.id, slot),
      /net \+ wrap × 0.001/,
    )
    assert.doesNotMatch(JSON.stringify(inv.catalog), /山岚|2\.75|12900|"ref"/)
    raw.conversions[0].operand = alias(to, 'weight')
    assert.throws(() => planProposal(raw, inv))
    console.log('OK planner metadata only, aliases, conversion approval and no subscription')
  } finally {
    planner.close()
  }
  const alternate = await validate(ctx, reverse)
  assert.deepEqual(alternate.plan.terms.slice().reverse(), plan.terms)
  await assert.rejects(validate(ctx, missing), /Unresolved proposal/)
  const shipping = ctx.get('shipping'),
    roster = ctx.get('parcels')
  const original = shipping.quote
  const calls = []
  let hold
  shipping.quote = async function (...args) {
    calls.push(args)
    if (hold) {
      const wait = hold
      hold = undefined
      wait.started.resolve()
      await wait.finish.promise
    }
    return original.apply(this, args)
  }
  function defer() {
    hold = { started: Promise.withResolvers(), finish: Promise.withResolvers() }
    return hold
  }
  assert.equal(roster.listeners, 0)
  assert.equal(calls.length, 0)
  assert.deepEqual(reverse.plan.terms.slice().reverse(), plan.terms)
  assert.match(missing.answer.ask, /包装/)
  assert.doesNotMatch(JSON.stringify(review.choices), /山岚|远山|2\.75|12900|dsh-example|"ref"/)
  const auditor = ctx.semantic.connect(grant, () => {})
  const inv = await inventory(auditor)
  const wrong = { ...review.answer, terms: [['O6', 1]] }
  assert.equal(compile(wrong, inv).terms[0].key, 'stock')
  await assert.rejects(validate(ctx, { ...review, answer: wrong }), /Changed/)
  for (const patch of [
    { right: 'V1' },
    { bottom: 'V4' },
    { terms: [['O1', 1]] },
    { terms: [['O4', 42]] },
    {
      terms: [
        ['O4', 1],
        ['O4', 1],
      ],
    },
    { manual: ['I2'] },
    { script: 'x' },
  ])
    assert.throws(() => compile({ ...review.answer, ...patch }, inv))
  auditor.close()
  for (const role of [
    { role: 'workspace', preview: true, studio: true },
    narrow([catalog, quote]),
    narrow([watch, quote]),
    { ...narrow(), resourceIds: reads.map(k => 'form:' + k) },
  ]) {
    const p = ctx.semantic.connect(role, () => {})
    assert.equal(
      (await discover(p)).some(e => e.id === 'resource:' + catalog),
      false,
    )
    p.close()
  }
  console.log(
    'OK no eager reads, real stream requires list + watch + collection access, signed-off plan and negative controls',
  )
  function open(role) {
    let client, state
    const peer = ctx.semantic.connect(role, f => client.event(f))
    client = mixed(
      plan,
      schema,
      (op, args) => peer.request({ op, ...args }),
      next => {
        state = next
      },
    )
    const pick = id => assert.ok(state.select(state.rows.find(r => r.id === id)))
    return {
      peer,
      client,
      pick,
      get state() {
        return state
      },
      stop() {
        client.stop()
        peer.close()
      },
    }
  }
  const a = open(grant),
    b = open(narrow())
  try {
    await Promise.all([a.client.start(), b.client.start()])
    await until(
      () =>
        a.state?.rows.length === 3 &&
        b.state?.fields.length === 2 &&
        b.state.rows.length === 3 &&
        a.state.detail?.spec,
    )
    assert.equal(roster.listeners, 2)
    assert.equal(calls.length, 0)
    assert.throws(() => a.client.run(options))
    a.pick('A')
    assert.equal(a.state.weight, 3)
    assert.equal(a.state.record.name, a.state.rows[0].name)
    assert.equal(b.state.record, undefined)
    assert.equal(calls.length, 0)
    assert.throws(() => a.client.run({ ...options, weight: 1 }))
    await a.client.run(options)
    assert.equal(a.state.result.total, 20)
    assert.deepEqual(calls[0], [3, '加急', false])
    b.pick('B')
    await b.client.run({ speed: '标准', insured: true })
    assert.equal(b.state.result.total, 19)
    assert.equal(a.state.result.total, 20)
    console.log(
      'OK one feed per client, independent selections, derived 3 kg and 4 kg, no manual weight override',
    )
    const wrongWeight = a.state.record.stock
    const estimate = await shipping.quote(wrongWeight, '加急', false)
    assert.equal(estimate.total, 35)
    assert.notEqual(estimate.total, a.state.result.total)
    console.log(
      'Counterexample: stock 8 passes numeric validation and incorrectly quotes 35 instead of 20',
    )
    const slow = defer()
    a.pick('B')
    await slow.started.promise
    assert.equal(a.state.result, undefined)
    a.pick('A')
    await until(() => a.state.result?.total === 20)
    slow.finish.resolve()
    await delay(20)
    assert.equal(a.state.result.total, 20)
    const prior = calls.length
    roster.revise('B', 4.5)
    await until(() => b.state.result?.total === 22)
    assert.equal(calls.length, prior + 1)
    assert.equal(a.state.result.total, 20)
    const old = defer()
    const pending = a.client.run(options)
    await old.started.promise
    a.client.clear()
    await a.client.run({ speed: '标准', insured: false })
    old.finish.resolve()
    await pending
    assert.equal(a.state.result.total, 14)
    console.log('OK out-of-order selections and changed options, unrelated rows do not requote')
    const first = defer()
    const firstTurn = a.client.run(options)
    await first.started.promise
    a.pick('B')
    roster.revise('A', 3.75)
    await until(() => a.state.rows[0].revision === 2)
    a.pick('A')
    await until(() => a.state.result?.total === 23)
    first.finish.resolve()
    await firstTurn
    assert.equal(a.state.result.total, 23)
    a.pick('C')
    await until(() => a.state.result?.total === 14)
    assert.equal(a.state.weight, 1)
    const oldRow = a.state.rows[2],
      oldPick = a.state.select
    roster.revise('C')
    await until(() => !a.state.record)
    assert.equal(oldPick(oldRow), false)
    assert.equal(a.state.result, undefined)
    assert.equal(a.state.following, false)
    console.log('OK A → B → A, revised mass, zero packaging and deletion')
    const blocked = defer()
    const pendingB = b.client.run(options)
    await blocked.started.promise
    b.peer.setGrant(narrow([catalog, watch]))
    await until(() => !b.state.canRun)
    blocked.finish.resolve()
    await pendingB
    assert.equal(b.state.result, undefined)
    assert.equal(b.state.record.id, 'B')
    b.peer.setGrant(narrow())
    await until(() => b.state.canRun)
    assert.equal(b.state.following, false)
    a.pick('A')
    await a.client.run(options)
    const set = async (name, on) =>
      assert.equal((await ctx.pluginManager.setBundleEnabled(name, on)).application, 'applied')
    await set('dsh-example-shipping', false)
    await until(() => !a.state.canRun)
    assert.equal(a.state.record.id, 'A')
    assert.equal(a.state.result, undefined)
    await set('dsh-example-shipping', true)
    await until(() => a.state.canRun)
    assert.equal(a.state.following, false)
    await set('dsh-example-parcels', false)
    await until(() => !a.state.record && !a.state.rows.length)
    await set('dsh-example-parcels', true)
    await until(() => a.state.rows.length === 3)
    assert.equal(a.state.record, undefined)
    console.log('OK in-flight revocation, provider withdrawal, remount requires fresh choice')
  } finally {
    a.stop()
    b.stop()
  }
  await until(() => ctx.get('parcels').listeners === 0)
})
