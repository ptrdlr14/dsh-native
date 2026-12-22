import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { approved } from './approval.mjs'
import { compilePlan } from './rules.mjs'
import { tmpdir } from 'node:os'
import { createNative } from '../../main.mjs'
import { anonymize } from './cases.mjs'
import { planId, readAction, hash } from '../../semantic/read-plan.mjs'
import sample from './evidence/read-plan.json' with { type: 'json' }
import { buildExample } from '../../examples/shipping/build.mjs'

const samples = [
  ['merchandise', 'inspectItem'],
  ['wrapping', 'materials'],
  ['shipping', 'quote'],
  ['deliveryPreview', 'preview'],
].map(([service, method]) => {
  const name = 'dsh-example-' + service.toLowerCase()
  const dir = service === 'shipping' ? '../../examples/shipping' : 'bundles/' + service
  return { name, dir: join(import.meta.dirname, dir), id: name + '#' + service + '/' + method }
})
export const methods = samples.map(s => s.id)

export const studioGrant = { studio: true, relations: true }
export function nativeGrant(ids = methods) {
  return {
    role: 'workspace',
    nsh: true,
    surface: true,
    resourceIds: ids.map(id => 'form:' + id),
    actionIds: ids.map(readAction),
  }
}

const fieldKey = (method, side, name) => method + '.' + side + '.' + name
function describeFields(contract, side) {
  const fields = {}
  for (const [key, schema] of Object.entries(contract[side].properties)) {
    if (schema.type !== 'number') continue
    if (!schema.description?.trim()) throw Error('Missing field description')
    fields[fieldKey(contract.method, side, key)] = schema.description
  }
  return fields
}

// Never copy a peer ref or sample value into a proposal.
export async function inventory(peer) {
  const list = await peer.request({ op: 'discover' })
  if (!list.ok) throw Error('Discovery failed')
  const groups = [],
    bindings = [],
    schemas = []
  for (const id of methods) {
    const entry = list.data.entries.find(e => e.id === 'typert:' + id)
    if (!entry) throw Error('Required read unavailable: ' + id)
    const reply = await peer.request({ op: 'describe', ref: entry.ref })
    const contract = reply.data?.contract
    if (!reply.ok || contract?.origin !== 'generated' || contract.method !== id)
      throw Error('Read retired')
    const { method, description, input, output } = contract
    schemas.push({ method, description, input, output })
    bindings.push({ method, ref: entry.ref, input, output })
    groups.push({
      title: description,
      inputs: describeFields(contract, 'input'),
      outputs: describeFields(contract, 'output'),
    })
  }
  const fingerprint = createHash('sha256').update(JSON.stringify(schemas)).digest('hex')
  const task = {
    goal: '为本次寄送的一件商品和全部包装试算运费，并生成本次配送预览。商品编号、配送方式和保价由用户提供。',
    groups,
  }
  return { task, bindings, fingerprint }
}

const choices = z.strictObject({
  sku: z.enum(['A', 'B']),
  speed: z.enum(['标准', '加急']),
  insured: z.boolean(),
})

// The host fixes the eligible reads and the final preview. The graph chooses their data dependencies.
export async function execute(
  peer,
  record,
  confirmation,
  selection,
  signal = AbortSignal.timeout(15000),
) {
  record = structuredClone(record)
  approved(record, confirmation)
  const { sku, speed, insured } = choices.parse(selection)
  const controls = [{ sku }, { sku }, { speed, insured }, {}]
  const { task, fingerprint, bindings } = await inventory(peer)
  if (
    record.kind !== 'installed' ||
    fingerprint !== record.fingerprint ||
    !isDeepStrictEqual(task, record.task)
  )
    throw Error('Installed descriptions changed; review again')
  const { evaluate, orderFor } = compilePlan(task, record)
  const target = bindings.length - 1
  const order = orderFor(target)
  if (order.length !== methods.length) throw Error('Incomplete delivery dependencies')
  const guard = { refs: order.map(i => bindings[i].ref), signal }
  const values = {},
    steps = []
  for (const i of order) {
    signal.throwIfAborted()
    const { method, ref, input, output } = bindings[i]
    const filled = evaluate(values)
    const args = { ...controls[i] }
    for (const [key, schema] of Object.entries(input.properties)) {
      if (schema.type !== 'number') continue
      const value = filled[fieldKey(method, 'input', key)]
      if (!Number.isFinite(value)) throw Error('Missing upstream value')
      args[key] = value
    }
    const reply = await peer.request({ op: 'invoke', ref, input: args }, guard)
    signal.throwIfAborted()
    if (!reply.ok) throw Error('Read unavailable or retired: ' + method)
    steps.push({ method, input: args })
    if (i === target) return { steps, summary: reply.data.summary, orders: 0, modelCalls: 0 }
    for (const [key, schema] of Object.entries(output.properties)) {
      if (schema.type === 'number') values[fieldKey(method, 'output', key)] = reply.data[key]
    }
  }
  throw Error('Missing preview')
}

export const reviewedPlan = {
  plan: sample,
  confirmation: '1e935eef27131f71b8fdd350dfaee46af9201a28c0a0445ac6e02005af10036a',
}
export const linkedId = planId(sample)

// Legacy trials covered only numeric links. Keep their original public controls and result choices.
export function openReview(value, confirmation) {
  if (value.format === 'read-plan.v1') return { plan: value, confirmation }
  approved(value, confirmation)
  if (value.kind !== 'installed' || value.fingerprint !== sample.fingerprint)
    throw Error('Wrong proposal kind')
  compilePlan(value.task, value)
  const { mapping } = anonymize(value.task, value.seed)
  const links = value.plan.links.map(link => ({
    to: mapping[link.to],
    terms: link.terms.map(term => ({ from: mapping[term.from], factor: term.factor })),
  }))
  const plan = { ...sample, links }
  return { plan, confirmation: hash(plan) }
}
export async function installed(run, review, options = {}) {
  const home = options.home ?? mkdtempSync(join(tmpdir(), 'native-links-'))
  let app
  const peers = []
  try {
    app = await createNative({
      home,
      name: 'linked',
      persist: options.persist,
      designReads: options.design ? methods : [],
      chatReads: review ? [planId(review.plan)] : [],
      designReads: options.design ? methods : [],
      readPlans: review ? [review] : [],
      manage: true,
      semanticReads: methods,
    })
    const { ctx } = app
    for (const { name, dir, id } of samples) {
      if (options.home && ctx.typert.local.get(id.split('#')[1])) continue
      const file = buildExample(home, dir)
      const result = await ctx.pluginManager.installBundle(file, {
        expected: { name, version: '1.0.0' },
        saveExact: true,
      })
      if (result.application !== 'applied') throw Error('Sample installation failed: ' + name)
    }
    const connect = grant => {
      const peer = ctx.semantic.connect({ role: 'workspace', ...grant }, () => {})
      peers.push(peer)
      return peer
    }
    if (review) {
      const audit = connect(studioGrant)
      try {
        const list = await audit.request({ op: 'discover' })
        if (!list.ok || !list.data.entries.some(e => e.id === 'form:' + planId(review.plan)))
          throw Error('Reviewed plan unavailable for the installed methods')
      } finally {
        audit.close()
      }
    }
    return await run({ ctx, connect, home, app })
  } finally {
    for (const peer of peers) peer.close()
    await app?.stop()
    if (options.home === undefined) rmSync(home, { recursive: true, force: true })
  }
}
