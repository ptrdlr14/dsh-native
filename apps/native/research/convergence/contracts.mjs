import assert from 'node:assert/strict'
import {
  createReadQueue,
  decimalSum,
  propagate,
  compileFlow,
  compileNumeric,
  recordSignature,
  projectRecord,
} from '../../semantic/views.mjs'
import { planId, validatePlan, fingerprint } from '../../semantic/read-plan.mjs'

for (const grams of [2999, 3000, 3001]) {
  const value = decimalSum([
    { value: 0.466, factor: 1 },
    { value: grams - 466, factor: 0.001 },
  ])
  assert.equal(value, grams / 1000)
  assert.equal(Math.ceil(value - 1), grams > 3000 ? 3 : 2)
}
for (const [value, factor] of [
  [1, 42],
  [Infinity, 1],
  [NaN, 1],
  [Number.MAX_VALUE, 1000],
])
  assert.throws(() => decimalSum([{ value, factor }]))
const row = { data: { x: 1 } }
const port = { type: 'record', source: 'items' }
const src = { id: 'source', version: 1 }
for (const consumers of [
  ['bad', 'good'],
  ['good', 'bad'],
]) {
  const flow = compileFlow(
    [
      {
        id: 'test',
        parts: [src, ...consumers.map(id => ({ id, version: 1 }))],
        links: consumers.map(node => ({
          from: { node: 'source@1', port: 'row' },
          to: { node: node + '@1', port: 'row' },
        })),
      },
    ],
    'test',
    v =>
      v.id === 'source'
        ? { outputs: { row: port } }
        : { inputs: { row: port }, outputs: { x: { type: 'number' } } },
  )
  const result = propagate(flow, ({ view }, args) => {
    if (view.id === 'source') return { row }
    if (view.id === 'bad') args.row.data.x = 2
    return { x: args.row.data.x }
  })
  assert.equal(result.blocked.get('["bad@1"]'), 'evaluation-failed')
  assert.equal(result.values.get('["good@1"]').x, 1)
}
assert.equal(Object.isFrozen(row.data), false)
const method = {
  id: 'catalog#sample/read',
  description: 'Sample',
  input: {
    type: 'object',
    properties: { sku: { type: 'string' } },
    required: ['sku'],
    additionalProperties: false,
  },
  output: { type: 'object', properties: { mass: { type: 'number' } } },
}
const plan = {
  format: 'read-plan.v2',
  title: 'Compare',
  methods: [method.id, method.id],
  fingerprint: fingerprint([method, method]),
  positions: ['left', 'right'],
  fields: ['left', 'right'].map(k => ({ as: k, label: k, targets: [k + '.input.sku'] })),
  links: [],
  results: ['left', 'right'].map(k => ({ as: k, label: k, from: k + '.output.mass' })),
}
const compiled = validatePlan(plan, [method, method])
assert.equal(planId(plan), planId({ title: plan.title, ...plan }))
const read = async ({ input }) => ({ ok: true, data: { mass: input.sku === 'A' ? 3 : 4 } })
const params = { left: 'A', right: 'B' }
assert.deepEqual(await compiled.run(params, ['x', 'x'], read, new AbortController().signal), {
  left: 3,
  right: 4,
})
await assert.rejects(
  compiled.run(params, ['x', 'x'], read, new AbortController().signal, () => undefined),
  /revision/,
)
assert.throws(() => validatePlan({ ...plan, positions: ['left', 'left'] }, [method, method]))
const rule = {
  source: 'resource:x',
  field: 'weight',
  terms: [{ key: 'net', factor: 1 }],
  manual: [],
  trigger: 'manual',
}
const view = { renderer: 'collection.v1', source: rule.source, rowFields: { net: { type: 'number' } } }
const target = { renderer: 'form.v1', input: { properties: { weight: { type: 'number' } } } }
assert.ok(recordSignature(view, target, rule))
assert.equal(recordSignature(view, target, { ...rule, source: 'other' }), undefined)
assert.equal(recordSignature(view, target, { ...rule, manual: ['weight'] }), undefined)
assert.throws(() => projectRecord(rule, {}))
assert.equal(projectRecord(rule, { net: 0 }), 0)
assert.equal(
  compileNumeric([{ outputs: { x: true } }, { inputs: { y: true } }], { a: 'x', b: 'y' }, [
    { to: 'b', terms: [{ from: 'a', factor: 0.001 }] },
  ]).evaluate({ x: 500 }).y,
  0.5,
)
const queue = createReadQueue(40)
let issued = 0
const held = Promise.withResolvers()
const later = () => {
  issued++
  return held.promise
}
const one = queue.run('A', later)
assert.equal(queue.run('A', later), one)
const two = queue.run('B', later)
const last = queue.run('C', later)
assert.equal(await one, undefined)
assert.equal(await two, undefined)
await assert.rejects(last, /timeout/)
assert.equal(issued, 2)
queue.close()
held.resolve(5)
await assert.rejects(queue.run('D', later), /retired/)
assert.equal(issued, 2)
console.log(
  'OK decimal boundaries, branch isolation, stable v2 keys, repeated method positions, aliases and record source checks',
)
