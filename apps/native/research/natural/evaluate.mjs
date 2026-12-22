import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { scenarios } from './cases.mjs'
import { score } from './score.mjs'
import { experiment } from './host.mjs'
import { compile, simulate } from './rules.mjs'

export function summarize(rows) {
  const decisions = rows.flatMap(r => r.outcomes)
  const counts = Object.fromEntries(
    ['correct', 'unsafe', 'wrong', 'missed', 'unavailable'].map(s => [
      s,
      decisions.filter(v => v.status === s).length,
    ]),
  )
  const valid = rows.filter(row => !row.error)
  return {
    cases: rows.length,
    received: valid.length,
    complete: valid.filter(r => r.matched).length,
    retries: rows.filter(r => r.extraRequest).length,
    decisions: decisions.length,
    counts,
    byTarget: Object.fromEntries(
      [...new Set(decisions.map(v => v.key))].map(key => {
        const items = decisions.filter(v => v.key === key)
        return [key, items.map(o => o.status)]
      }),
    ),
  }
}
const files = process.argv.slice(2)
if (!files.length) throw Error('Expected JSONL proposals')
const records = files.flatMap(file =>
  readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map(line => JSON.parse(line)),
)
const report = await experiment(async ({ contract, quote }) => {
  const tasks = new Map(scenarios(contract).map(v => [v.name, v.task]))
  const seen = new Set()
  const rows = records.map(r => {
    const k = r.name + '/' + r.seed
    assert.ok(!seen.has(k))
    seen.add(k)
    return score(r, tasks.get(r.name))
  })
  const baseline = rows.filter(r => !r.name.startsWith('clarified-'))
  const clarified = rows.filter(r => r.name.startsWith('clarified-'))
  let samples = 0
  for (const row of rows) {
    const task = tasks.get(row.name)
    if (row.error) continue
    if (row.plan.ask.length) {
      assert.throws(() => compile(task, row), /Unresolved/)
      continue
    }
    if (!row.matched) continue
    // Simulated review against the test oracle. The oracle never supplies an executable mapping.
    const evalRule = compile(task, row)
    if (row.name === 'arm') {
      assert.deepEqual(evalRule({ actual: -22, target: 40, opening: 0 }), { gap: 0, dial: -22 })
      assert.deepEqual(evalRule({ actual: 13, target: -1, opening: 70 }).dial, 13)
      assert.ok(Math.abs(evalRule({ actual: 13, target: -1, opening: 70 }).gap - 0.7) < 1e-12)
      row.replay = { device: 'simulator', actualDegrees: -22, opening: 0 }
      continue
    }
    const expectedWeight = { kg: 3, grams: 3, sum: 3, brief: 3, instruction: 3 }[
      row.name.replace(/^clarified-/, '')
    ]
    assert.ok(expectedWeight)
    const rule = row.outcomes.find(v => v.key === 'weight').expected
    const data = rule.box ? { net: 2.75, box: 250 } : { parcel: rule.parcel === 1 ? 3 : 3000, net: 2.75 }
    const examples = []
    for (const weight of [3, 4])
      for (const speed of ['标准', '加急'])
        for (const insured of [false, true]) {
          const values = { ...data, cost: 1299, quantity: 8, revision: 1, freight: 50, wait: 40 }
          if (rule.box) values.net = weight - 0.25
          else values.parcel = weight / rule.parcel
          const draft = await simulate(task, row, values, { speed, insured }, quote)
          const native = await quote({ weight, speed, insured })
          assert.deepEqual(draft, { weight, feeFen: native.total * 100, days: native.days })
          examples.push({ speed, insured, ...draft })
          samples++
        }
    row.replay = { data, examples }
  }
  return { baseline: summarize(baseline), clarified: summarize(clarified), samples, rows }
})
console.log(JSON.stringify(report, null, 2))
