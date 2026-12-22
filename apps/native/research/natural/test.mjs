import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { anonymize } from './cases.mjs'
import { compile } from './rules.mjs'
import { parse } from './planner.mjs'

delete process.env.MAGPIE_API_KEY
const dir = import.meta.dirname
const evidence = name => join(dir, 'evidence', name)
const call = (file, ...args) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      ['--expose-internals', '--import', 'tsx/esm', join(dir, file), ...args],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000 },
    ),
  )
const match = (...args) => call('match.mjs', ...args)
const scratch = mkdtempSync(join(tmpdir(), 'semantic-check-'))
try {
  const fake = {
    goal: 'test',
    groups: [
      { title: 'source', outputs: { value: '数量' } },
      { title: 'target', inputs: { amount: '数量' } },
    ],
  }
  const { payload } = anonymize(fake, 5)
  const link = { to: 'I1', terms: [{ from: 'O1', factor: 1 }] }
  const correct = { links: [link], ask: [] }
  const check = p => parse(JSON.stringify(p), ['I1'], ['O1'])
  for (const p of [
    { ...correct, code: 'not allowed' },
    { ...correct, links: [link, link] },
    { links: [], ask: [] },
    { links: [{ ...link, terms: [{ from: 'O2', factor: 1 }] }], ask: [] },
    { links: [{ ...link, terms: [{ from: 'O1', factor: 99 }] }], ask: [] },
    { links: [{ ...link, terms: [...link.terms, ...link.terms] }], ask: [] },
  ])
    assert.throws(() => check(p))
  const proposal = { payload, seed: 5, plan: check(correct) }
  const run = compile(fake, proposal)
  assert.deepEqual(run({ value: 0 }), { amount: 0 })
  assert.deepEqual(run({ value: '0' }), {})
  assert.deepEqual(run({ value: Infinity }), {})
  assert.deepEqual(run({}), {})
  const renamed = structuredClone(fake)
  renamed.groups[0].outputs.value = '金额'
  assert.throws(() => compile(renamed, proposal), /Descriptions changed/)
  const cycle = {
    goal: 'cycle',
    groups: [{ title: 'A', outputs: { value: 'a' }, inputs: { amount: 'b' } }],
  }
  assert.throws(() => compile(cycle, { ...proposal, payload: anonymize(cycle, 5).payload }), /cycle/)
  console.log('OK allowlist, invalid formulas, cycles, zero, stale descriptions and missing values')

  // Simulate a human resolution against the controlled fixture only. No outside operation is available.
  const original = evidence('myquote.json'),
    target = join(scratch, 'clarified.json')
  const digest = match('--show', original).digest
  const replay = (file, key) =>
    match('--replay', file, '--confirm', key, '--value', '2.75', '--packaging', '250')
  assert.throws(() => replay(original, digest))
  assert.throws(() =>
    match('--resolve', original, '--confirm', digest, '--answer', 'R1=wrong', '--out', target),
  )
  const updated = match(
    '--resolve',
    original,
    '--confirm',
    digest,
    '--answer',
    'R3=示例费率合计已含所有费用',
    '--out',
    target,
  )
  assert.notEqual(updated.digest, digest)
  assert.throws(() => replay(target, digest))
  assert.deepEqual(replay(target, updated.digest), {
    draft: { weight: 3, feeFen: 2000, days: 1 },
    orders: 0,
    modelCalls: 0,
  })
  console.log(
    'OK review required, clarification invalidates previous confirmation, offline draft and zero orders',
  )

  const open = evidence('catalog.json')
  const { digest: openDigest } = match('--show', open)
  assert.deepEqual(
    match(
      '--replay',
      open,
      '--confirm',
      openDigest,
      '--value',
      JSON.stringify({ fieldA: 960, fieldB: 2000, fieldC: 65, fieldD: 29 }),
    ),
    { result: { fieldE: 960, fieldF: 0.65 }, modelCalls: 0 },
  )
  console.log('OK unrelated open-ended catalog, actual RPM instead of setpoint, percent to ratio')
  const report = call('evaluate.mjs', evidence('live.jsonl'), evidence('clear.jsonl'))
  assert.equal(report.baseline.cases, 22)
  assert.equal(report.clarified.cases, 12)
  assert.equal(report.samples, 88)
  const reviews = JSON.parse(readFileSync(evidence('review.json'), 'utf8'))
  assert.equal(reviews.filter(r => r.name === 'brief' && !r.review.pass).length, 2)
  assert.equal(
    report.rows.filter(r => r.name === 'brief' && r.outcomes.some(o => o.status === 'unsafe')).length,
    2,
  )
  console.log(
    'OK 34 recorded trials, 88 deterministic comparisons with a fresh ordinary Shipping plugin and no model credentials',
  )
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
