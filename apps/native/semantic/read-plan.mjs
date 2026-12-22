import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { numericFlow } from './numeric.mjs'
import { waitForRead } from './views.mjs'

const name = z.string().min(1).max(220)
const label = z
  .string()
  .min(1)
  .max(60)
  .refine(s => s === s.trim())
const factor = z.number().refine(n => [0.001, 0.01, 0.1, 1, 10, 100, 1000].includes(n))
const v1 = z.strictObject({
  format: z.literal('read-plan.v1'),
  title: label,
  methods: z.array(name).min(1).max(12),
  fingerprint: z.string().regex(/^[0-9a-f]{64}$/),
  fields: z.array(z.strictObject({ label, targets: z.array(name).min(1).max(12) })).max(6),
  links: z
    .array(
      z.strictObject({
        to: name,
        terms: z
          .array(z.strictObject({ from: name, factor }))
          .min(1)
          .max(3),
      }),
    )
    .max(32),
  results: z
    .array(z.strictObject({ label, from: name }))
    .min(1)
    .max(8),
})
const alias = z
  .string()
  .regex(/^[a-zA-Z][a-zA-Z0-9_]{0,47}$/)
  .refine(v => !['constructor', 'prototype'].includes(v))
const v2 = v1
  .extend({
    format: z.literal('read-plan.v2'),
    positions: z.array(alias).min(1).max(12),
    fields: z.array(z.strictObject({ label, as: alias, targets: z.array(name).min(1).max(12) })).max(6),
    results: z
      .array(z.strictObject({ label, as: alias, from: name }))
      .min(1)
      .max(8),
  })
  .refine(
    v => v.methods.length === v.positions.length && new Set(v.positions).size === v.positions.length,
  )
const schema = z.union([v1, v2])
const canonical = value =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map(k => [k, canonical(value[k])]),
        )
      : value
function sameParameter(a, b) {
  const normalize = ({ description, ...rest }) => ({
    ...rest,
    description: description?.trim().replace(/[.。]$/u, ''),
  })
  return isDeepStrictEqual(normalize(a), normalize(b))
}
export const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
export const planId = plan =>
  'semantic#read/r' + hash(plan.format === 'read-plan.v2' ? canonical(plan) : plan)
export const readAction = id =>
  /^semantic#read\/r[0-9a-f]{64}$/.test(id) ? 'read:' + id : 'typert:' + id
export const fingerprint = offers =>
  hash(offers.map(({ id, description, input, output }) => ({ method: id, description, input, output })))
const scalar = ['number', 'integer', 'boolean', 'string']
function check(condition) {
  if (!condition) throw Error('Invalid read composition')
}

function scalarValidator(field) {
  const base = {
    number: z.number(),
    integer: z.int(),
    boolean: z.boolean(),
    string: z.string().max(512),
  }[field.type]
  check(base)
  return base.refine(
    v =>
      (!field.enum || field.enum.includes(v)) &&
      (field.minimum === undefined || v >= field.minimum) &&
      (field.maximum === undefined || v <= field.maximum),
  )
}

// Compile once for an exact set of described methods. The returned function holds no Peer or result.
export function validatePlan(value, offers) {
  const plan = schema.parse(value)
  check(
    plan.fingerprint === fingerprint(offers) &&
      isDeepStrictEqual(
        plan.methods,
        offers.map(o => o.id),
      ),
  )
  return compile(plan, offers)
}
function compile(plan, offers) {
  const addresses = plan.positions ?? plan.methods
  check(new Set(addresses).size === offers.length)
  const slots = new Map(),
    remaining = new Set(),
    names = new Map(),
    mapping = {}
  const groups = offers.map((offer, i) => {
    const group = { inputs: {}, outputs: {} }
    check(
      offer.input.type === 'object' &&
        offer.input.additionalProperties === false &&
        offer.output.type === 'object',
    )
    for (const side of ['input', 'output']) {
      const spec = offer[side]
      for (const [key, field] of Object.entries(spec.properties ?? {})) {
        check(/^[a-zA-Z][a-zA-Z0-9_]*$/.test(key) && !['constructor', 'prototype'].includes(key))
        const path = addresses[i] + '.' + side + '.' + key
        if (side === 'input') {
          check(spec.required?.includes(key) && scalar.includes(field.type))
          remaining.add(path)
        }
        slots.set(path, { i, key, field, side })
        if (!['number', 'integer'].includes(field.type)) continue
        const alias = (side === 'input' ? 'I' : 'O') + String(names.size + 1)
        mapping[alias] = path
        names.set(path, alias)
        group[side + 's'][path] = true
      }
    }
    return group
  })
  const properties = {},
    validators = {},
    params = new Map()
  for (const { targets, label, as } of plan.fields) {
    const first = slots.get(targets[0])
    const publicName = as ?? first?.key
    check(first && !Object.hasOwn(properties, publicName))
    for (const path of targets) {
      check(remaining.delete(path) && sameParameter(first.field, slots.get(path).field))
      params.set(path, publicName)
    }
    properties[publicName] = { ...first.field, description: label, title: label }
    validators[publicName] = scalarValidator(first.field)
  }
  const links = plan.links.map(({ to, terms }) => {
    check(remaining.delete(to) && names.has(to))
    const seen = new Set()
    return {
      to: names.get(to),
      terms: terms.map(({ from, factor }) => {
        check(names.has(from) && slots.get(from).side === 'output' && !seen.has(from))
        seen.add(from)
        return { from: names.get(from), factor }
      }),
    }
  })
  check(!remaining.size)
  const graph = numericFlow(groups, mapping, links)
  const resultProperties = {},
    exports = new Map(),
    demand = new Set()
  for (const { from, label, as } of plan.results) {
    const s = slots.get(from)
    const publicName = as ?? s?.key
    check(s && scalar.includes(s.field.type) && !Object.hasOwn(resultProperties, publicName))
    resultProperties[publicName] = { ...s.field, description: label, title: label }
    exports.set(publicName, from)
    for (const i of graph.orderFor(s.i)) demand.add(i)
  }
  check(demand.size === offers.length)
  const object = properties => ({
    type: 'object',
    additionalProperties: false,
    properties,
    required: Object.keys(properties),
  })
  const parse = z.strictObject(validators)
  return {
    input: object(properties),
    output: object(resultProperties),
    async run(input, refs, request, signal, readRevision) {
      const version = () => readRevision?.([...plan.methods])
      signal.throwIfAborted()
      const start = version()
      if (readRevision && !((typeof start === 'string' && start.length) || Number.isSafeInteger(start)))
        throw Error('Missing read revision')
      const verify = () => {
        if (!Object.is(start, version())) throw Error('Read revision changed')
      }
      const user = parse.parse(input),
        values = {}
      const guard = { refs, signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) }
      for (const i of demand) {
        guard.signal.throwIfAborted()
        const offer = offers[i]
        const filled = graph.evaluate(values)
        const args = {}
        for (const key of Object.keys(offer.input.properties)) {
          const path = addresses[i] + '.input.' + key
          const value = params.has(path) ? user[params.get(path)] : filled[path]
          check(value !== undefined)
          scalarValidator(offer.input.properties[key]).parse(value)
          args[key] = values[path] = value
        }
        verify()
        const reply = await waitForRead(
          request({ op: 'invoke', ref: refs[i], input: args }, guard),
          guard.signal,
        )
        verify()
        guard.signal.throwIfAborted()
        check(reply.ok)
        for (const key of Object.keys(offer.output.properties))
          values[addresses[i] + '.output.' + key] = reply.data[key]
      }
      return Object.fromEntries(
        [...exports].map(([key, path]) => [
          key,
          scalarValidator(resultProperties[key]).parse(values[path]),
        ]),
      )
    },
  }
}

// Only trusted assembly selects a reviewed declaration and a separate allowlist of reads.
export function prepareRead({ plan, confirmation }, allowed) {
  check(confirmation === hash(plan))
  const id = planId(plan)
  plan = schema.parse(plan)
  check(
    (plan.positions || new Set(plan.methods).size === plan.methods.length) &&
      plan.methods.every(method => allowed.includes(method)),
  )
  let compiled
  return {
    id,
    methods: plan.methods,
    bind(available, request, readRevision) {
      const deps = plan.methods.map(method =>
        available.find(o => o.id === method && o.origin === 'generated'),
      )
      if (deps.some(d => !d) || fingerprint(deps) !== plan.fingerprint) return
      if (compiled === false) return
      if (!compiled) {
        try {
          compiled = compile(
            plan,
            deps.map(({ id, input, output }) => ({ id, input, output })),
          )
        } catch {
          compiled = false
          console.warn('Invalid read plan, withholding form', id)
          return
        }
      }
      const current = () => deps.every(d => d.current())
      return {
        id,
        endpoint: id,
        title: plan.title,
        description: plan.title,
        traits: [],
        origin: 'generated',
        input: compiled.input,
        output: compiled.output,
        current,
        async invoke(input, signal) {
          const list = await request({ op: 'discover' })
          check(list.ok && current())
          const refs = deps.map(
            dep =>
              list.data.entries.find(e => e.id === 'typert:' + dep.id && e.subject === 'application')
                ?.ref,
          )
          check(refs.every(Boolean))
          return compiled.run(input, refs, request, signal, readRevision)
        },
      }
    },
  }
}
