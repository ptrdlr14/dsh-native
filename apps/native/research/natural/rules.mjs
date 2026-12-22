import { isDeepStrictEqual } from 'node:util'
import { numericFlow } from '../../semantic/numeric.mjs'
import { anonymize } from './cases.mjs'
import { validate } from './planner.mjs'

// Only primitive numeric links, decimal scaling and addition. No model text is executable.
export function compile(task, record) {
  return compilePlan(task, record).evaluate
}

export function compilePlan(task, record) {
  const { mapping, payload } = anonymize(task, record.seed)
  if (!isDeepStrictEqual(record.payload, payload)) throw Error('Descriptions changed; review again')
  const ids = Object.keys(mapping)
  const { links, ask } = validate(
    record.plan,
    ids.filter(id => id.startsWith('I')),
    ids.filter(id => id.startsWith('O')),
  )
  if (ask.length) throw Error('Unresolved inputs')
  return numericFlow(task.groups, mapping, links)
}

// Keep the rate request separate from the pure graph. A replay never writes an order.
export async function simulate(task, record, product, options, quote) {
  const evaluate = compile(task, record)
  const { weight } = evaluate(product)
  if (!Number.isFinite(weight) || weight <= 0 || weight > 100) throw Error('Unsupported weight')
  const result = await quote({ weight, ...options })
  const { fee, arrival } = evaluate({ ...product, total: result.total, days: result.days })
  if (!Number.isSafeInteger(fee) || fee < 0 || !Number.isSafeInteger(arrival) || arrival < 1)
    throw Error('Invalid draft')
  return { weight, feeFen: fee, days: arrival }
}
