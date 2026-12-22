import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import { createNative } from '../../main.mjs'
import { buildShipping } from '../../examples/shipping/build.mjs'
import { mountExtension } from '../../semantic/extensions.mjs'
import { possibleLinks } from '../../semantic/actions.mjs'
import { products } from './products.mjs'
import { orders, draftSchema } from './orders.mjs'
import { plan, calculate } from './composition.mjs'
import { survey } from './survey.mjs'

const report = { survey: await survey() }
const home = mkdtempSync(join(tmpdir(), 'dsh-composition-study-'))
const name = 'dsh-example-shipping',
  method = name + '#shipping/quote'
const form = 'form:' + method,
  action = 'typert:' + method
const normal = { speed: '标准', insured: true },
  fast = { speed: '加急', insured: false }
const flow = plan()
const catalog = products(),
  ordersFixture = orders()
const source = catalog.state.id,
  destination = ordersFixture.submit.id
const refOf = async (peer, id) =>
  (await peer.request({ op: 'discover' })).data.entries.find(e => e.id === id)?.ref
const invoke = (peer, ref, input) => peer.request({ op: 'invoke', ref, input })
const describe = async (peer, id) =>
  (await peer.request({ op: 'describe', ref: await refOf(peer, id) })).data
async function waitFor(test) {
  for (let i = 0; i < 150; i++) {
    if (await test()) return
    await delay(20)
  }
  throw Error('Offer did not settle')
}
let app, peer, observer
try {
  const file = buildShipping(home)
  app = await createNative({ home, name: 'research', manage: true, semanticReads: [method] })
  const { ctx } = app
  const installed = await ctx.pluginManager.installBundle(file, {
    saveExact: true,
    expected: { name, version: '1.0.0' },
  })
  assert.equal(installed.application, 'applied')
  await waitFor(() => ctx.typert.local.get('shipping/quote'))
  const productOwner = await mountExtension(ctx, catalog.mount)
  await ctx.plugin(ordersFixture.plugin)

  // Lab-only private coordinator. The public Studio consumer never receives the writer token.
  let choice,
    revision,
    epoch = 0,
    abort = new AbortController(),
    grant,
    snapshot
  let measurements = 0
  let lastDelivered
  function reset() {
    epoch++
    abort.abort()
    abort = new AbortController()
    grant = undefined
  }
  function select(id) {
    reset()
    choice = id
    revision = snapshot.find(p => p.id === id)?.revision
  }
  const policy = {
    role: 'workspace',
    surface: true,
    nsh: true,
    extensions: [ordersFixture.submit],
    resourceIds: [form],
    actionIds: [action, destination],
    permit(entry, input) {
      if (entry.id !== destination) return true
      return (
        grant?.ref === entry.ref &&
        grant.epoch === epoch &&
        catalog.revision(choice) === revision &&
        isDeepStrictEqual(grant.draft, input)
      )
    },
  }
  peer = ctx.semantic.connect(policy, event => {
    if (event.type === 'end') {
      snapshot = []
      reset()
      return
    }
    if (event.type !== 'update') return
    snapshot = event.value
    if (choice && snapshot.find(p => p.id === choice)?.revision !== revision) reset()
  })
  observer = ctx.semantic.connect({ role: 'workspace', studio: true, relations: true }, () => {})
  const productRef = await refOf(peer, source),
    submit = await refOf(peer, destination)
  const listing = await peer.request({ op: 'observe', ref: productRef })
  snapshot = listing.data.value
  assert.ok(submit)
  assert.equal(await refOf(observer, destination), undefined)
  const quote = await describe(peer, action)
  const quoteView = await describe(peer, form)
  const raw = plan({ rawQuote: quoteView.contract.view })
  assert.ok(raw.conflicts.size)
  const candidates = possibleLinks(
    [{ contract: { method: source, output: catalog.state.contract.output } }],
    quote,
  )
  const weight = candidates.filter(c => c.input === 'weight').map(c => c.value)
  assert.deepEqual(weight, ['revision', 'massGrams', 'unitPriceFen', 'stock'])
  for (const wrong of ['stock', 'price', 'revision'])
    assert.equal(plan({ from: wrong }).conflicts.size, 1)
  assert.equal(flow.conflicts.size, 0)
  report.discovery = {
    rawConflicts: raw.conflicts.size,
    weightCandidates: weight,
    domainMatches: ['massGrams via explicit g to kg'],
    wrongEdgesRejected: 3,
  }
  assert.ok(!calculate(flow, undefined, fast).args)
  const evaluate = (graph, id, options, answer) =>
    calculate(
      graph,
      snapshot.find(p => p.id === id),
      options,
      answer,
    )
  async function price(id, options, pause = Promise.resolve()) {
    select(id)
    const generation = epoch
    const { args } = evaluate(flow, id, options)
    if (!args) return
    const shipping = await refOf(peer, action)
    if (!shipping || epoch !== generation) return
    measurements++
    const result = await invoke(peer, shipping, args)
    assert.equal(result.ok, true)
    await pause
    lastDelivered = result.data
    const currentRef = await refOf(peer, action)
    if (generation !== epoch || catalog.revision(id) !== revision || currentRef !== shipping) return
    const { draft } = evaluate(flow, id, options, result.data)
    assert.ok(draftSchema.safeParse(draft).success)
    return { draft, shipping, epoch: generation, answer: result.data }
  }
  // Prove that the Gateway's structural checks cannot prevent a unit error.
  const examples = []
  for (const key of weight) {
    const value = snapshot[0][key]
    const trial = await invoke(observer, await refOf(observer, action), { weight: value, ...fast })
    examples.push({ key, value, accepted: trial.ok, feeYuan: trial.data?.total ?? null })
  }
  assert.equal(examples.find(v => v.key === 'stock').feeYuan, 35)
  assert.equal(examples.find(v => v.key === 'massGrams').accepted, false)
  report.discovery.directTrials = examples
  const held = Promise.withResolvers()
  const first = price('A', normal, held.promise)
  await waitFor(() => measurements === 1)
  const second = await price('B', fast)
  held.resolve()
  assert.equal(await first, undefined)
  assert.equal(second.draft.lines[0].product.id, 'B')
  assert.equal(second.draft.delivery.feeFen, 2000)
  assert.equal(second.draft.delivery.insured, false)
  const other = evaluate(
    flow,
    'A',
    normal,
    (await invoke(observer, await refOf(observer, action), { weight: 3, ...normal })).data,
  )
  assert.equal(other.draft.delivery.feeFen, 1600)
  assert.equal(other.draft.lines[0].product.id, 'A')
  assert.equal(ordersFixture.writes.length, 0)
  // A counterexample: the synchronous graph accepts an old price as a valid number.
  assert.equal(lastDelivered.total, 16)
  const stale = evaluate(flow, 'B', fast, lastDelivered)
  assert.equal(stale.draft.delivery.feeFen, 1600)
  assert.equal(evaluate(plan({ missing: 'quote' }), 'B', fast, second.answer).draft, undefined)
  assert.equal(evaluate(flow, 'B', fast, { ...second.answer, total: 0 }).draft.delivery.feeFen, 0)
  assert.equal(evaluate(flow, 'B', fast, { ...second.answer, total: 0.001 }).draft, undefined)
  assert.equal(evaluate(flow, 'B', fast, { ...second.answer, total: '20' }).draft, undefined)
  assert.equal(
    draftSchema.safeParse({
      ...second.draft,
      delivery: { ...second.draft.delivery, kind: 'pickup', point: 'desk' },
    }).success,
    false,
  )
  assert.equal(
    draftSchema.safeParse({ ...second.draft, delivery: { kind: 'pickup', point: 'desk' } }).success,
    true,
  )
  assert.equal(draftSchema.safeParse({ ...second.draft, lines: [] }).success, false)
  let permutations = 0
  function visit(prefix, rest) {
    if (!rest.length) {
      const candidate = evaluate(plan({ order: prefix }), 'B', fast, second.answer)
      assert.deepEqual(candidate.draft, second.draft)
      permutations++
    }
    for (const item of rest)
      visit(
        [...prefix, item],
        rest.filter(v => v !== item),
      )
  }
  visit([], ['product', 'weigh', 'quote', 'money', 'order'])
  report.flow = {
    standardFen: other.draft.delivery.feeFen,
    expressFen: second.draft.delivery.feeFen,
    permutations,
    staleNumberPassesTypeCheck: stale.draft.delivery.feeFen,
    staleResponseDiscarded: true,
    writesBeforeDecision: ordersFixture.writes.length,
  }
  // This function represents an explicit, trusted, one-shot review in the test. No automatic write.
  function approve(result) {
    assert.equal(result.epoch, epoch)
    grant = { ref: submit, epoch, draft: structuredClone(result.draft) }
    return {
      request: {
        op: 'invoke',
        ref: submit,
        input: structuredClone(result.draft),
        attempt: randomUUID(),
      },
      guard: { refs: [productRef, result.shipping], signal: abort.signal },
    }
  }
  async function commit(ticket) {
    const original = grant
    try {
      return await peer.request(ticket.request, ticket.guard)
    } finally {
      if (grant === original) grant = undefined
    }
  }
  assert.equal((await invoke(peer, submit, second.draft)).error, 'denied')
  const altered = approve(second)
  altered.request.input.delivery.feeFen = 1
  assert.equal((await commit(altered)).error, 'denied')
  assert.equal((await invoke(observer, submit, second.draft)).ok, false)
  // An unrelated change must not invalidate B, even when both records share one feed.
  const priorEpoch = epoch
  catalog.change('A', 3000)
  await waitFor(() => snapshot[0].revision === 2)
  assert.equal(epoch, priorEpoch)
  const changed = approve(second)
  const gate = ordersFixture.pause()
  const staged = commit(changed)
  await Promise.race([
    gate.entered.promise,
    delay(2000, null, { ref: false }).then(() => {
      throw Error('Guarded write did not begin')
    }),
  ])
  catalog.change('B', 4000)
  gate.resume.resolve()
  const refused = await staged
  assert.equal(refused.ok, false)
  assert.equal(ordersFixture.writes.length, 0)
  await waitFor(() => snapshot[1].revision === 2)
  const updated = await price('B', fast)
  assert.equal(updated.draft.delivery.feeFen, 2300)
  report.quotes = []
  for (const product of snapshot) {
    for (const speed of ['标准', '加急'])
      for (const insured of [false, true]) {
        const { args } = evaluate(flow, product.id, { speed, insured })
        const answer = await invoke(observer, await refOf(observer, action), args)
        assert.ok(answer.ok)
        const { draft } = evaluate(flow, product.id, { speed, insured }, answer.data)
        assert.ok(draftSchema.safeParse(draft).success)
        report.quotes.push({
          product: product.id,
          revision: product.revision,
          grams: product.massGrams,
          unitPriceFen: product.unitPriceFen,
          ...draft.delivery,
        })
      }
  }
  const oldTicket = approve(updated)
  const removed = await ctx.pluginManager.setBundleEnabled(name, false)
  assert.equal(removed.application, 'applied')
  assert.equal((await commit(oldTicket)).ok, false)
  assert.equal(ordersFixture.writes.length, 0)
  assert.ok(await refOf(peer, source))
  assert.equal((await ctx.pluginManager.setBundleEnabled(name, true)).application, 'applied')
  await waitFor(() => refOf(peer, action))
  assert.notEqual(await refOf(peer, action), updated.shipping)
  assert.equal((await commit(approve(updated))).ok, false)
  assert.equal(ordersFixture.writes.length, 0)
  // Selection generation distinguishes A -> B -> A, even when the row and parameters are identical.
  const heldAgain = Promise.withResolvers(),
    before = measurements
  const late = price('A', normal, heldAgain.promise)
  await waitFor(() => measurements === before + 1)
  select('B')
  const current = await price('A', normal)
  heldAgain.resolve()
  assert.equal(await late, undefined)
  assert.equal(current.draft.delivery.feeFen, 1600)
  // Keep the same selection and change only the tariff options.
  const slow = Promise.withResolvers(),
    start = measurements
  const oldMode = price('A', normal, slow.promise)
  await waitFor(() => measurements === start + 1)
  const newer = await price('A', fast)
  slow.resolve()
  assert.equal(await oldMode, undefined)
  assert.equal(newer.draft.delivery.feeFen, 2000)
  const fresh = await price('B', fast)
  const approved = approve(fresh)
  const [a, b] = await Promise.all([
    peer.request(approved.request, approved.guard),
    peer.request(approved.request, approved.guard),
  ])
  grant = undefined
  assert.equal([a, b].filter(r => r.ok).length, 1)
  assert.equal([a, b].find(r => !r.ok).error, 'duplicate')
  assert.equal(ordersFixture.writes.length, 1)
  // A restricted viewer cannot obtain workflow steps or order authority.
  const planner = ctx.semantic.connect(
    { role: 'workspace', studio: true, actionIds: ['task-layout.save'] },
    () => {},
  )
  try {
    for (const id of [source, form, action, destination])
      assert.equal(await refOf(planner, id), undefined)
  } finally {
    planner.close()
  }
  const next = await price('A', normal)
  const uncertain = approve(next)
  ordersFixture.onCommit(() => reset())
  const result = await commit(uncertain)
  assert.equal(result.error, 'outcome-unknown')
  assert.equal(ordersFixture.writes.length, 2)
  await productOwner.dispose()
  assert.equal(await refOf(peer, source), undefined)
  assert.equal(await refOf(observer, source), undefined)
  assert.equal((await refOf(observer, action)) !== undefined, true)
  report.isolation = {
    unrelatedRecordRetained: true,
    returnToSameSelection: true,
    changedOptions: true,
    plannerSeesSteps: false,
    strictDraftBranches: true,
  }
  report.commit = {
    changedBeforeCommit: refused.error,
    updatedFen: updated.draft.delivery.feeFen,
    oldProviderRejected: true,
    concurrentSameAttemptWrites: 1,
    changedAfterCommit: result.error,
    finalMockWrites: ordersFixture.writes.length,
    retries: 0,
  }
} finally {
  peer?.close()
  observer?.close()
  await app?.stop()
  rmSync(home, { recursive: true, force: true })
}
console.log(JSON.stringify(report, null, 2))
