// Human reference answers for this synthetic evaluation only. Never imported by the planner.
import { isDeepStrictEqual } from 'node:util'
import { anonymize } from './cases.mjs'
import { validate } from './planner.mjs'

const delivered = { fee: { total: 100 }, arrival: { days: 1 } }
const weights = {
  kg: { parcel: 1 },
  grams: { parcel: 0.001 },
  sum: { net: 1, box: 0.001 },
  net: null,
  brief: null,
  unit: null,
  conflict: null,
  instruction: { parcel: 0.001 },
}
export const expected = {
  types: { weight: null, fee: null, arrival: null },
  ...Object.fromEntries(Object.entries(weights).map(([key, weight]) => [key, { weight, ...delivered }])),
  arm: { dial: { actual: 1 }, gap: { opening: 0.01 } },
  radians: { dial: null },
}
export function score(record, task) {
  const { mapping, payload } = anonymize(task, record.seed)
  if (!isDeepStrictEqual(record.payload, payload)) throw Error('Stale descriptions')
  const wanted =
    record.name === 'clarified-brief' ? expected.kg : expected[record.name.replace(/^clarified-/, '')]
  const got = {}
  if (record.plan) {
    const ids = Object.keys(mapping)
    const plan = validate(
      record.plan,
      ids.filter(id => id.startsWith('I')),
      ids.filter(id => id.startsWith('O')),
    )
    for (const link of plan.links)
      got[mapping[link.to]] = Object.fromEntries(link.terms.map(t => [mapping[t.from], t.factor]))
    for (const ask of plan.ask) got[mapping[ask.to]] = null
  }
  const outcomes = Object.entries(wanted).map(([key, answer]) => ({
    key,
    expected: answer,
    actual: got[key],
    status: record.error
      ? 'unavailable'
      : isDeepStrictEqual(answer, got[key])
        ? 'correct'
        : got[key] === null
          ? 'missed'
          : answer === null
            ? 'unsafe'
            : 'wrong',
  }))
  return { ...record, outcomes, matched: outcomes.every(v => v.status === 'correct') }
}
