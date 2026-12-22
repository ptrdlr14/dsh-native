import assert from 'node:assert/strict'
import alternate from './evidence/arrival-plan.json' with { type: 'json' }
import { validatePlan, prepareRead } from '../../semantic/read-plan.mjs'
import { setTimeout as delay } from 'node:timers/promises'
import {
  installed,
  execute,
  methods,
  linkedId,
  reviewedPlan,
  nativeGrant,
  studioGrant,
  inventory,
} from './installed.mjs'
import record from './evidence/installed.json' with { type: 'json' }
import repeated from './evidence/installed-second.json' with { type: 'json' }
import { digest } from './approval.mjs'
import { anonymize } from './cases.mjs'
import { requestForPeer } from '../../semantic/registry.mjs'

delete process.env.MAGPIE_API_KEY
function formulas(item) {
  const { mapping } = anonymize(item.task, item.seed)
  return Object.fromEntries(
    item.plan.links.map(link => [
      mapping[link.to],
      Object.fromEntries(link.terms.map(t => [mapping[t.from], t.factor])),
    ]),
  )
}
assert.notEqual(record.seed, repeated.seed)
assert.deepEqual(record.task, repeated.task)
assert.deepEqual(formulas(record), formulas(repeated))
assert.ok(repeated.checks.every(check => check.pass))
console.log('OK same three formulas after independent field and group permutation')
const confirmation = '9b5d4d5879f3fe8051681f2b4d2d32b0cae770aa2a34a6b6df4e98029234516c'
const all = [...methods, linkedId]
const selection = { sku: 'A', speed: '加急', insured: false }
const discover = async p => (await p.request({ op: 'discover' })).data.entries
async function action(peer) {
  const entry = (await discover(peer)).find(e => e.id === 'read:' + linkedId)
  assert.ok(entry)
  return entry.ref
}
const invoke = (peer, ref, input = selection) => peer.request({ op: 'invoke', ref, input })
assert.equal((await requestForPeer({}, { op: 'discover' })).ok, false)
await installed(async ({ ctx, connect }) => {
  const web = connect(studioGrant),
    native = connect(nativeGrant(all))
  const counts = new Map()
  for (const method of methods) {
    const [service, key] = method.split('#')[1].split('/')
    const receiver = ctx.get(service)
    const fn = receiver[key]
    counts.set(key, 0)
    receiver[key] = function (...args) {
      counts.set(key, counts.get(key) + 1)
      return fn.apply(this, args)
    }
  }
  assert.equal(ctx.get('linkedQuote'), undefined)
  assert.equal(ctx.get('linkedTrial'), undefined)
  assert.equal(ctx.typert.local.get('linkedQuote/calculate'), undefined)
  const webRef = await action(web),
    nativeRef = await action(native)
  assert.notEqual(webRef, nativeRef)
  assert.equal((await invoke(native, webRef)).ok, false)
  const live = await inventory(native)
  assert.deepEqual(live.task, record.task)
  const offers = live.bindings.map(({ method, input, output }, i) => ({
    id: method,
    description: live.task.groups[i].title,
    input,
    output,
  }))
  assert.throws(() => prepareRead(reviewedPlan, methods.slice(1)))
  assert.throws(() => prepareRead({ ...reviewedPlan, confirmation: 'unconfirmed' }, methods))
  for (const change of [
    v => v.fields[0].targets.pop(),
    v => v.links[0].terms.push(v.links[0].terms[0]),
    v => (v.links[0].terms[0].factor = 99),
    v => (v.links[0].terms[0].from = methods[2] + '.output.total'),
    v => (v.links[0].terms[0].from = methods[0] + '.output.missing'),
    v => v.fields[0].targets.push(v.fields[1].targets.pop()),
    v => v.results.pop(),
    v => (v.results[0].from = methods[2] + '.output.charges'),
    v => (v.fingerprint = '0'.repeat(64)),
    v => (v.script = 'unsupported'),
  ]) {
    const bad = structuredClone(reviewedPlan.plan)
    change(bad)
    assert.throws(() => validatePlan(bad, offers))
  }
  console.log(
    'OK no fifth service, exact approval, missing grants, invalid plans, cycle and omitted dependency',
  )
  assert.equal(live.fingerprint, record.fingerprint)
  assert.ok(live.bindings.every(b => !JSON.stringify(record).includes(b.ref)))
  assert.doesNotMatch(
    JSON.stringify(record.payload),
    /dsh-example|privateNote|diagnostics|stock|weight|sku|2\.75/,
  )
  assert.equal(
    (await discover(web)).some(e => /privateNote|diagnostics/.test(e.id)),
    false,
  )
  for (const grant of [{ reader: true }, { preview: true }, {}, nativeGrant([linkedId])]) {
    const peer = connect(grant)
    await assert.rejects(inventory(peer), /unavailable/)
    assert.ok(!(await discover(peer)).some(e => e.id.endsWith(linkedId)))
  }
  const drift = structuredClone(record)
  drift.task.groups[0].outputs[methods[0] + '.output.weight'] = '重量单位改为克'
  await assert.rejects(execute(web, drift, digest(drift), selection), /changed/)
  await assert.rejects(execute(web, record, 'incorrect', selection), /digest/)
  const revised = { ...record, fingerprint: 'changed' }
  await assert.rejects(execute(native, revised, digest(revised), selection), /changed/)
  const skipped = structuredClone(record)
  const { mapping } = anonymize(record.task, record.seed)
  const link = skipped.plan.links.find(l => mapping[l.to] === methods[2] + '.input.weight')
  link.terms = link.terms.filter(t => !mapping[t.from].startsWith(methods[1]))
  await assert.rejects(
    execute(web, skipped, digest(skipped), selection),
    /Incomplete delivery dependencies/,
  )
  assert.equal((await invoke(native, nativeRef, { ...selection, weight: 1 })).ok, false)
  assert.equal((await invoke(web, webRef, { ...selection, insured: 0 })).ok, false)
  assert.ok([...counts.values()].every(n => n === 0))
  console.log(
    'OK discovery without reads, no leaked fields or refs, no cross-peer use, insufficient grants, stale schema and extra parameters refused',
  )

  for (const [peer, ref] of [
    [web, webRef],
    [native, nativeRef],
  ]) {
    for (const sku of ['A', 'B'])
      for (const speed of ['加急', '标准'])
        for (const insured of [false, true]) {
          const expected = (sku === 'A' ? 14 : 17) + (speed === '加急' ? 6 : 0) + (insured ? 2 : 0)
          const reply = await invoke(peer, ref, { sku, speed, insured })
          assert.ok(reply.ok, reply.error)
          assert.deepEqual(reply.data, {
            weight: sku === 'A' ? 3 : 4,
            summary: `运费 ${expected * 100} 分，预计 ${speed === '加急' ? 1 : 3} 天`,
          })
        }
  }
  assert.deepEqual([...counts.values()], [16, 16, 16, 16])
  console.log('OK two peers × two products × two shipping speeds × insurance, one call per step')

  const denied = connect({ ...studioGrant, permit: entry => entry.id !== 'typert:' + methods[2] })
  assert.equal((await invoke(denied, await action(denied))).ok, false)
  assert.equal(counts.get('quote'), 16)
  assert.equal(counts.get('preview'), 16)

  // Revoke a previously completed source while the downstream quote is suspended.
  const service = ctx.get('shipping'),
    original = service.quote
  const entered = Promise.withResolvers(),
    resume = Promise.withResolvers()
  service.quote = async function (...args) {
    entered.resolve()
    await resume.promise
    return original.apply(this, args)
  }
  const inflight = invoke(native, nativeRef)
  try {
    await Promise.race([
      entered.promise,
      delay(3000, null, { ref: false }).then(() => {
        throw Error('No quote')
      }),
    ])
    native.setGrant(nativeGrant(all.filter(id => id !== methods[1])))
    native.setGrant(nativeGrant(all))
  } finally {
    resume.resolve()
    service.quote = original
  }
  assert.equal((await inflight).ok, false)
  assert.equal(counts.get('preview'), 16)
  assert.ok((await invoke(native, await action(native))).ok)
  assert.ok((await invoke(web, webRef)).ok)
  console.log('OK per-input policy and revoke/regrant of upstream while quoting, no stale preview')

  const alt = prepareRead(
    {
      plan: alternate,
      confirmation: '852c194a9d8c433f64471c6142cc30d4f91d1c38ccf39205188e12a34bee3bb2',
    },
    methods,
  )
  const remove = ctx.semantic.addReadPlan(alt)
  const form = (await discover(web)).find(e => e.id === 'form:' + alt.id)
  const { contract } = (await web.request({ op: 'describe', ref: form.ref })).data
  assert.deepEqual(
    contract.view.controls.map(f => f.name),
    ['speed', 'sku', 'insured'],
  )
  assert.deepEqual(Object.keys(contract.view.output.properties), ['summary', 'days'])
  assert.equal(
    (await discover(native)).some(e => e.id.endsWith(alt.id)),
    false,
  )
  assert.deepEqual((await invoke(web, contract.target)).data, {
    summary: '运费 2000 分，预计 1 天',
    days: 1,
  })
  await remove()
  assert.equal((await invoke(web, contract.target)).ok, false)
  assert.equal(
    (await discover(web)).some(e => e.id.endsWith(alt.id)),
    false,
  )
  assert.equal(await action(web), webRef)
  console.log(
    'OK independent alternative prompt, output order, distinct grants and local plan withdrawal',
  )
  const wrap = methods[1].split('#')[0]
  const old = (await inventory(web)).bindings[1].ref
  assert.equal((await ctx.pluginManager.setBundleEnabled(wrap, false)).application, 'applied')
  await assert.rejects(inventory(web), /unavailable/)
  assert.equal((await invoke(web, webRef)).ok, false)
  for (const peer of [web, native]) assert.ok(!(await discover(peer)).some(e => e.id.endsWith(linkedId)))
  assert.equal((await ctx.pluginManager.setBundleEnabled(wrap, true)).application, 'applied')
  assert.notEqual(await action(web), webRef)
  assert.equal((await invoke(web, webRef)).ok, false)
  assert.notEqual((await inventory(web)).bindings[1].ref, old)
  assert.equal((await invoke(web, old, { sku: 'A' })).ok, false)
  assert.ok((await invoke(web, await action(web))).ok)
  console.log('OK disable, unavailable dependency, remount with new bindings and reject old refs')
}, reviewedPlan)
