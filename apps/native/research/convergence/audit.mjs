import assert from 'node:assert/strict'
import { setImmediate as turn } from 'node:timers/promises'
import { writeFileSync } from 'node:fs'
import {
  compileFlow,
  propagate,
  acceptsValue,
  demandFor,
  expandViews,
  key,
} from '@deepseek-ai/dsh-semantic-actions/views'
import { studioLayout } from '@deepseek-ai/dsh-semantic-compositions/layout'
import { validatePlan, prepareRead, hash, planId, fingerprint } from '../../semantic/read-plan.mjs'
import {
  installed,
  inventory,
  methods,
  reviewedPlan,
  studioGrant,
  linkedId,
} from '../natural/installed.mjs'
import { mixed } from '../hybrid/session.mjs'
import { host, validate, grant } from '../hybrid/host.mjs'
import review from '../hybrid/evidence/one.json' with { type: 'json' }
import { projectSample } from './projection.mjs'

delete process.env.MAGPIE_API_KEY
const report = {}
const leaf = id => ({ id, version: 1 })
const wire = (a, b) => ({
  from: { node: a + '@1', port: 'data' },
  to: { node: b + '@1', port: 'data' },
  required: true,
})
const compile = (parts, links, spec) =>
  compileFlow([{ id: 'root', parts: parts.map(leaf), links }], 'root', v => spec(v.id))
const record = { type: 'record', source: 'catalog' }
const observed = []
for (const order of [
  ['mutate', 'observe'],
  ['observe', 'mutate'],
]) {
  const flow = compile(
    ['list', 'mutate', 'observe'],
    order.map(id => wire('list', id)),
    id => (id === 'list' ? { outputs: { data: record } } : { inputs: { data: record } }),
  )
  const row = { quantity: 1 }
  let seen,
    error = false
  try {
    propagate(
      flow,
      (node, input) => {
        if (node.view.id === 'list') return { data: row }
        if (node.view.id === 'mutate') input.data.quantity++
        else seen = input.data.quantity
        return {}
      },
      {},
      { strict: true },
    )
  } catch {
    error = true
  }
  observed.push({ order, seen, error })
}
const independent = compile(['bad', 'sibling'], [], () => ({}))
let threw = false,
  sibling = false
try {
  propagate(independent, n => {
    if (n.view.id === 'bad') throw Error('fixture')
    sibling = true
    return {}
  })
} catch {
  threw = true
}
const missing = compile(
  ['missing', 'expensive', 'consumer'],
  [
    wire('missing', 'consumer'),
    { ...wire('expensive', 'consumer'), to: { node: 'consumer@1', port: 'second' } },
  ],
  id =>
    id === 'missing'
      ? undefined
      : id === 'expensive'
        ? { derived: true, outputs: { data: { type: 'number' } } }
        : { inputs: { data: { type: 'number' }, second: { type: 'number' } } },
)
const ran = []
const waiting = propagate(missing, node => {
  ran.push(node.view.id)
  return { data: 1 }
})
report.pure = {
  mutableFanout: observed,
  threw,
  sibling,
  acceptsEmptyRecord: acceptsValue(record, {}, { strict: true }),
  missingSibling: {
    demand: [...demandFor(missing).keys()],
    ran,
    blocked: [...waiting.blocked.values()],
  },
}
const plan = reviewedPlan.plan
const reordered = { title: plan.title, ...plan }
report.identity = { sameSerializationAfterKeyReorder: planId(plan) === planId(reordered) }
await installed(async ({ ctx, connect }) => {
  // Use the same Native root for both cleanup schedules. The barrier separates issue from completion.
  const schedules = {}
  for (const mode of ['separate', 'grouped']) {
    const events = []
    const gate = Promise.withResolvers()
    const a = () => {
      events.push('A')
    }
    const b = async () => {
      events.push('B-start')
      await gate.promise
      events.push('B-end')
    }
    const child = await ctx.plugin(c => {
      if (mode === 'grouped') {
        c.effect(function* () {
          yield a
          yield b
        })
      } else {
        c.effect(() => a)
        c.effect(() => b)
      }
    })
    const draining = child.dispose()
    await turn()
    gate.resolve()
    await draining
    await child.dispose()
    schedules[mode] = events
  }
  report.cordis = schedules
  const peer = connect(studioGrant)
  const inv = await inventory(peer)
  const offers = inv.bindings.map(({ method, input, output }, i) => ({
    id: method,
    description: inv.task.groups[i].title,
    input,
    output,
  }))
  const refs = inv.bindings.map(b => b.ref)
  const compiled = validatePlan(plan, offers)
  const entries = async () => (await peer.request({ op: 'discover' })).data.entries
  const linked = (await entries()).find(e => e.id === 'read:' + linkedId)
  const invoke = async (ref, input) => {
    const reply = await peer.request({ op: 'invoke', ref, input })
    assert.ok(reply.ok, reply.error)
    return reply.data
  }
  const samples = []
  for (const sku of ['A', 'B'])
    for (const speed of ['标准', '加急'])
      for (const insured of [false, true]) {
        const input = { sku, speed, insured }
        const expected = await invoke(linked.ref, input)
        const trace = []
        const actual = await compiled.run(
          input,
          refs,
          async (req, guard) => {
            const r = await peer.request(req, guard)
            assert.ok(r.ok)
            trace[refs.indexOf(req.ref)] = { args: req.input, output: r.data }
            return r
          },
          AbortSignal.timeout(5000),
        )
        assert.deepEqual(actual, expected)
        samples.push({ record: { sku }, controls: { speed, insured }, expected, trace })
      }
  report.projection = projectSample(plan, offers)(samples)
  report.projection.liveCases = samples.length
  const exactPlan = structuredClone(plan)
  exactPlan.links[0].terms.reverse()
  report.identity.reorderedOperandsAccepted = !!validatePlan(exactPlan, offers)
  const attempt = variant => {
    try {
      validatePlan(variant, offers)
      return true
    } catch {
      return false
    }
  }
  const repeated = { ...plan, methods: [...methods, methods[0]] }
  const duplicateResult = {
    ...plan,
    results: [...plan.results, { from: methods[0] + '.output.weight', label: '净重' }],
  }
  const different = structuredClone(offers)
  different[1].input.properties.sku.description += '。'
  let acceptsDifferent = true
  try {
    validatePlan({ ...plan, fingerprint: fingerprint(different) }, different)
  } catch {
    acceptsDifferent = false
  }
  try {
    prepareRead({ plan: repeated, confirmation: hash(repeated) }, methods)
    report.identity.repeatedMethod = true
  } catch {
    report.identity.repeatedMethod = false
  }
  report.identity.sameNamedResults = attempt(duplicateResult)
  report.identity.sharedControlAfterPunctuationChange = acceptsDifferent

  // Deliberately vary only the sample data, preserving all method references and schemas.
  const product = ctx.get('merchandise'),
    pack = ctx.get('wrapping')
  const readProduct = product.inspectItem,
    readPack = pack.materials
  let pair, afterRead
  product.inspectItem = function (...args) {
    const weight = pair.net
    afterRead?.()
    return { ...readProduct.apply(this, args), weight }
  }
  pack.materials = function (...args) {
    return { ...readPack.apply(this, args), weight: pair.wrap }
  }
  const selection = { sku: 'A', speed: '加急', insured: false }
  const old = { net: 2.75, wrap: 250 },
    next = { net: 3.5, wrap: 500 }
  try {
    pair = old
    const before = await invoke(linked.ref, selection)
    pair = next
    const after = await invoke(linked.ref, selection)
    pair = old
    afterRead = () => {
      pair = next
    }
    const during = await invoke(linked.ref, selection)
    afterRead = undefined
    let generation = 1
    // Re-run through the compiler with a shared business revision.
    pair = old
    afterRead = () => {
      pair = next
      generation++
    }
    const guarded = await compiled
      .run(
        selection,
        refs,
        (req, guard) => peer.request(req, guard),
        AbortSignal.timeout(5000),
        () => generation,
      )
      .then(
        () => true,
        error => {
          assert.match(error.message, /revision changed/)
          return false
        },
      )
    afterRead = undefined
    report.consistency = {
      guardedRejected: !guarded,
      before,
      during,
      after,
      sameBinding: (await entries()).find(e => e.id === linked.id)?.ref === linked.ref,
    }
    pair = { net: 0.466, wrap: 2534 }
    const quoted = await invoke(linked.ref, selection)
    const exact = await invoke(refs[2], {
      weight: (466 + 2534) / 1000,
      speed: selection.speed,
      insured: false,
    })
    const boundary = []
    for (const grams of [1, 1000, 1001, 2999, 3000, 3001, 100000]) {
      const result = await invoke(refs[2], { weight: grams / 1000, speed: '加急', insured: false })
      assert.equal(result.total, 14 + 3 * Math.floor((grams - 1) / 1000))
      boundary.push([grams, result.total])
    }
    for (const weight of [0, -1, 0.0005, 3.0001, 100.001])
      assert.equal(
        (
          await peer.request({
            op: 'invoke',
            ref: refs[2],
            input: { weight, speed: '标准', insured: false },
          })
        ).ok,
        false,
      )
    report.rounding = { ...pair, quoted, integerGrams: { weight: 3, totalYuan: exact.total }, boundary }
  } finally {
    product.inspectItem = readProduct
    pack.materials = readPack
  }

  const abort = new AbortController(),
    entered = Promise.withResolvers(),
    release = Promise.withResolvers()
  let settled = false,
    calls = 0
  const pending = compiled
    .run(
      selection,
      refs,
      async () => {
        calls++
        entered.resolve()
        await release.promise
        return { ok: true, data: samples[0].trace[0].output }
      },
      abort.signal,
    )
    .then(
      () => 'returned',
      err => err.name,
    )
    .finally(() => {
      settled = true
    })
  await entered.promise
  abort.abort()
  await turn()
  const settledAtNextTurn = settled
  release.resolve()
  report.cancellation = { settledAtNextTurn, outcome: await pending, calls }
}, reviewedPlan)

await host(async ({ ctx, restart }) => {
  const peer = ctx.semantic.connect(grant, () => {})
  try {
    const { plan, schema } = await validate(ctx, review)
    const entries = (await peer.request({ op: 'discover' })).data.entries
    const viewMap = new Map()
    for (const item of entries.filter(e => [plan.source, plan.target].includes(e.id))) {
      const { contract } = (await peer.request({ op: 'describe', ref: item.ref })).data
      for (const c of expandViews(item, contract)) viewMap.set(key(c.entry), c.spec)
    }
    const graph = () => compileFlow([plan.layout], plan.layout.id, v => viewMap.get(key(v)))
    const bare = compileFlow(
      [{ ...plan.layout, parts: plan.layout.parts.map(({ binding, ...p }) => p) }],
      plan.layout.id,
      v => viewMap.get(key(v)),
    )
    const { id, title, parts, links } = plan.layout
    const save = entries.find(e => e.id === 'task-layout.save')
    const response = await peer.request({
      op: 'invoke',
      ref: save.ref,
      input: { title, parts, links, revision: 0 },
    })
    assert.ok(response.ok, response.error)
    report.hybrid = {
      layoutAccepted: studioLayout.safeParse(plan.layout).success,
      envelopeAccepted: studioLayout.safeParse({ ...plan.layout, terms: plan.terms }).success,
      missingPortConflicts: bare.conflicts.size,
      adaptedConflicts: graph().conflicts.size,
      save: response.ok ? 'ok' : response.error,
      revision: ctx.semanticCompositions.list('task-layout').revision,
      regeneratedId: id !== review.plan.layout.id,
    }

    // Count issued work independently of the latest visible value. Hold all completions
    // until every local selection has been made, then release them together.
    let session,
      state,
      issued = 0,
      inFlight = 0,
      high = 0,
      done = 0
    const hold = Promise.withResolvers()
    const shared = ctx.semantic.connect(grant, frame => session.event(frame))
    const request = async (op, args) => {
      if (op !== 'invoke') return shared.request({ op, ...args })
      issued++
      high = Math.max(high, ++inFlight)
      try {
        const reply = await shared.request({ op, ...args })
        await hold.promise
        return reply
      } finally {
        inFlight--
        done++
      }
    }
    session = mixed(plan, schema, request, next => {
      state = next
    })
    try {
      await session.start()
      const until = async f => {
        const end = Date.now() + 5000
        while (!f()) {
          if (Date.now() > end) throw Error('Unsettled fixture')
          await turn()
        }
      }
      await until(() => state?.rows.length === 3 && state.fields.length === 2 && state.detail?.spec)
      const choose = index => assert.ok(state.select(state.rows[index]))
      choose(0)
      const first = session.run({ speed: '加急', insured: false })
      for (let i = 1; i <= 16; i++) choose(i % 2)
      const cleared = state.result === undefined
      hold.resolve()
      await first
      await until(() => inFlight === 0 && state.status === 'ready')
      report.burst = { selections: 17, issued, high, done, cleared, final: state.result.total }
    } finally {
      hold.resolve()
      session.stop()
      shared.close()
    }

    // The current storage protocol deliberately accepts unresolved providers.
    const toggle = on => ctx.pluginManager.setBundleEnabled('dsh-example-shipping', on)
    assert.equal((await toggle(false)).application, 'applied')
    const current = async id =>
      (await peer.request({ op: 'discover' })).data.entries.find(e => e.id === id)
    const saveOffline = async parts =>
      peer.request({
        op: 'invoke',
        ref: (await current('task-layout.save')).ref,
        input: { title, parts, links, revision: 1 },
      })
    const missing = parts.map(({ binding, ...p }) => p)
    assert.equal((await saveOffline(missing)).ok, false)
    const stale = await peer.request({
      op: 'invoke',
      ref: (await current('task-layout.save')).ref,
      input: {
        id: response.data.id,
        title,
        parts: missing,
        links: links.slice(0, 1),
        revision: 1,
      },
    })
    assert.equal(stale.ok, false)
    assert.equal(ctx.semanticCompositions.list('task-layout').revision, 1)
    const incomplete = structuredClone(parts)
    incomplete[2].binding.manual = []
    assert.equal((await saveOffline(incomplete)).ok, false)
    const later = await peer.request({
      op: 'invoke',
      ref: (await current('task-layout.save')).ref,
      input: {
        title,
        parts,
        links,
        revision: ctx.semanticCompositions.list('task-layout').revision,
      },
    })
    assert.equal((await toggle(true)).application, 'applied')
    const pending = { stored: later.ok }
    if (later.ok) {
      const state = ctx.semanticCompositions.list('task-layout')
      const stored = state.layouts.find(x => x.id === later.data.id)
      const actualViews = new Map()
      for (const name of [plan.source, plan.target]) {
        const item = await current(name)
        const { contract } = (await peer.request({ op: 'describe', ref: item.ref })).data
        for (const c of expandViews(item, contract)) actualViews.set(key(c.entry), c.spec)
      }
      const flow = compileFlow(state.layouts, stored.id, v => actualViews.get(key(v)))
      pending.restoredConflicts = flow.conflicts.size
      pending.hasConversion = !!stored.parts.find(p => p.binding?.terms.length)
    }
    report.hybrid.whenTargetWasMissing = pending
    assert.deepEqual(pending, { stored: true, restoredConflicts: 0, hasConversion: true })
    const copy = await peer.request({
      op: 'invoke',
      ref: (await current('task-layout.save')).ref,
      input: {
        title: 'Copies',
        parts: [0, 1].map(() => ({ layout: response.data.id, instance: crypto.randomUUID() })),
        revision: 2,
      },
    })
    assert.ok(copy.ok, copy.error)
    peer.close()
    {
      const fresh = await restart()
      const state = fresh.semanticCompositions.list('task-layout')
      const parent = state.layouts.find(l => l.id === copy.data.id)
      const children = parent.parts.map(p => state.layouts.find(l => l.id === p.layout))
      assert.notEqual(children[0].id, children[1].id)
      for (const child of children) assert.deepEqual(child.parts[2].binding, parts[2].binding)
      assert.equal(state.revision, 3)
      report.hybrid.coldCopies = children.length
    }
  } finally {
    peer.close()
  }
})
assert.deepEqual(report.pure.missingSibling.ran, [])
assert.equal(report.pure.acceptsEmptyRecord, false)
assert.ok(report.pure.sibling && !report.pure.threw)
assert.deepEqual(
  report.pure.mutableFanout.map(x => x.seen),
  [1, 1],
)
assert.equal(report.rounding.quoted.weight, 3)
assert.match(report.rounding.quoted.summary, /2000/)
assert.equal(report.consistency.guardedRejected, true)
assert.equal(report.cancellation.settledAtNextTurn, true)
assert.ok(report.burst.high <= 2 && report.burst.issued <= 3 && report.burst.final === 20)
assert.equal(report.projection.checkedInputs, 1536)
const encoded = JSON.stringify(report, null, 2) + '\n'
if (process.argv[2]) writeFileSync(process.argv[2], encoded, { flag: 'wx', mode: 0o600 })
console.log(encoded)
