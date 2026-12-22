import { parseArgs } from 'node:util'
import { readFileSync, writeFileSync } from 'node:fs'
import { randomInt } from 'node:crypto'
import { approved, confirmed, digest, text } from './approval.mjs'
import { z } from 'zod'
import { experiment } from './host.mjs'
import { model, parse } from './planner.mjs'
import { scenarios, anonymize } from './cases.mjs'
import { check, pair } from './review.mjs'
import { compile, simulate } from './rules.mjs'
import { installed, inventory, studioGrant, execute } from './installed.mjs'

const { values: opts, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string' },
    box: { type: 'string' },
    catalog: { type: 'string' },
    installed: { type: 'boolean' },
    replay: { type: 'string' },
    confirm: { type: 'string' },
    value: { type: 'string' },
    packaging: { type: 'string' },
    help: { type: 'boolean' },
    show: { type: 'string' },
    resolve: { type: 'string' },
    answer: { type: 'string', multiple: true },
  },
})
const field = z.union([
  text,
  z.strictObject({ type: z.literal('number'), semantic: text }).transform(f => f.semantic),
])
const fields = z.record(
  z
    .string()
    .regex(/^[a-z][a-zA-Z0-9_]{0,47}$/)
    .refine(v => v !== 'constructor' && v !== 'prototype'),
  field,
)
const catalog = z.strictObject({
  goal: text,
  groups: z
    .array(z.strictObject({ title: text, inputs: fields.optional(), outputs: fields.optional() }))
    .min(2)
    .max(8),
})
function validateTask(input) {
  const task = catalog.parse(input)
  const names = task.groups.flatMap(g => [
    ...Object.keys(g.inputs ?? {}),
    ...Object.keys(g.outputs ?? {}),
  ])
  if (
    !task.groups.some(g => Object.keys(g.inputs ?? {}).length) ||
    !task.groups.some(g => Object.keys(g.outputs ?? {}).length)
  )
    throw Error('Missing inputs or outputs')
  if (names.length > 30 || names.length !== new Set(names).size)
    throw Error('Use up to 30 unique local field identifiers')
  return task
}
function trial(contract, description, box) {
  const { task } = scenarios(contract).find(c => c.name === 'clarified-brief')
  const outputs = task.groups[0].outputs
  outputs.parcel = text.parse(description)
  if (box !== undefined) outputs.box = text.parse(box)
  return validateTask(task)
}
function show(record) {
  const { mapping } = anonymize(record.task, record.seed)
  const describe = id => {
    const group = record.payload.groups.find(g => [...g.inputs, ...g.outputs].some(f => f.id === id))
    return group.title + ' / ' + mapping[id]
  }
  const proposal = record.plan.links.map((link, i) => {
    const item = pair(record.payload, link, 'R' + (i + 1))
    const formula =
      link.terms.map(t => describe(t.from) + (t.factor === 1 ? '' : ' × ' + t.factor)).join(' + ') +
      ' → ' +
      describe(link.to)
    return { ...item, formula, review: record.checks.find(row => row.id === item.id) }
  })
  const questions = record.plan.ask.map(q => ({
    target: record.payload.groups.flatMap(g => g.inputs).find(v => v.id === q.to).semantic,
    question: q.question,
  }))
  return { goal: record.task.goal, proposal, questions, answers: record.answers, digest: digest(record) }
}
function resolveReview() {
  const record = JSON.parse(readFileSync(opts.resolve, 'utf8'))
  confirmed(record, opts.confirm)
  if (!opts.out || record.answers) throw Error('Choose an unresolved proposal and a new output file')
  const unanswered = new Set(record.checks.filter(r => r.pass === false).map(r => r.id))
  const answers = {}
  for (const item of opts.answer ?? []) {
    const cut = item.indexOf('=')
    const key = item.slice(0, cut)
    if (cut <= 0 || !unanswered.delete(key)) throw Error('Unexpected or repeated review identifier')
    answers[key] = text.parse(item.slice(cut + 1))
  }
  if (unanswered.size || !Object.keys(answers).length)
    throw Error('Give a specific explanation for every flagged formula')
  record.answers = answers
  compile(record.kind === 'installed' ? record.task : validateTask(record.task), record)
  writeFileSync(opts.out, JSON.stringify(record, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
  console.log(JSON.stringify(show(record), null, 2))
}
async function suggest({ ctx, contract, connect }) {
  const live = opts.installed ? await inventory(connect(studioGrant)) : undefined
  const task = live
    ? live.task
    : opts.catalog
      ? validateTask(JSON.parse(readFileSync(opts.catalog, 'utf8')))
      : trial(contract, positionals[0], opts.box)
  const seed = randomInt(1, 2147483647)
  const { payload, mapping } = anonymize(task, seed)
  const keys = Object.keys(mapping)
  const ask = await model(ctx)
  const answer = await ask(payload)
  const plan = parse(
    answer,
    keys.filter(k => k.startsWith('I')),
    keys.filter(k => k.startsWith('O')),
  )
  const items = plan.links.map((link, i) => pair(payload, link, 'R' + (i + 1)))
  let checks = [],
    failedReview = false
  if (items.length) {
    try {
      checks = await check(ctx, items, { interactive: true })
    } catch {
      failedReview = true
      checks = items.map(({ id }) => ({ id, pass: false, question: '复核未完成，请重试。' }))
    }
  }
  const record = {
    task,
    seed,
    payload,
    plan,
    checks,
    failedReview,
    kind: live ? 'installed' : opts.catalog ? 'catalog' : 'shipping',
    fingerprint: live?.fingerprint,
  }
  const complete = plan.ask.length === 0 && checks.every(row => row.pass)
  if (complete) compile(task, record)
  if (opts.out)
    writeFileSync(opts.out, JSON.stringify(record, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
  console.log(
    JSON.stringify(
      {
        ...show(record),
        status: complete
          ? '请逐项核对'
          : plan.ask.length || failedReview
            ? '存在缺口，请补充说明后重试'
            : '需人工核实，请勿直接执行',
      },
      null,
      2,
    ),
  )
}
function numeric(value) {
  if (!value?.trim() || !Number.isFinite(Number(value)) || Number(value) < 0)
    throw Error('Expected a nonnegative sample number')
  return Number(value)
}
async function replay() {
  const record = JSON.parse(readFileSync(opts.replay, 'utf8'))
  const { task, plan } = record
  approved(record, opts.confirm)
  if (record.kind === 'installed') {
    const selection = JSON.parse(opts.value)
    await installed(async ({ connect }) => {
      const result = await execute(connect(studioGrant), record, opts.confirm, selection)
      console.log(JSON.stringify(result))
    })
    return
  }
  if (record.kind === 'shipping') {
    await experiment(async ({ contract, quote }) => {
      const data = task.groups[0].outputs
      const current = trial(contract, data.parcel, data.box)
      const values = { parcel: numeric(opts.value) }
      if (data.box !== undefined) values.box = numeric(opts.packaging)
      const draft = await simulate(current, record, values, { speed: '加急', insured: false }, quote)
      console.log(JSON.stringify({ draft, orders: 0, modelCalls: 0 }))
    })
  } else {
    const data = z.record(z.string(), z.number()).parse(JSON.parse(opts.value))
    const declared = new Set(task.groups.flatMap(g => Object.keys(g.outputs ?? {})))
    if (Object.keys(data).some(k => !declared.has(k))) throw Error('Unknown output')
    const result = compile(validateTask(task), record)(data)
    if (Object.keys(result).length !== plan.links.length) throw Error('Missing sample data')
    console.log(JSON.stringify({ result, modelCalls: 0 }))
  }
}
if (
  opts.help ||
  (!opts.installed &&
    !opts.catalog &&
    !opts.replay &&
    !opts.resolve &&
    !opts.show &&
    !positionals.length)
) {
  console.log(
    'pnpm semantic:match "字段的完整业务说明" [--box "包装说明"] [--out NEW.json]\n  --installed --out NEW.json\n  --catalog FILE.json --out NEW.json\n  --show NEW.json\n  --resolve NEW.json --confirm DIGEST --answer R1=说明 --out NEXT.json\n  --replay NEW.json --confirm DIGEST --value NUMBER [--packaging NUMBER]\n  --replay INSTALLED.json --confirm DIGEST --value \'{"sku":"A","speed":"加急","insured":false}\'',
  )
} else {
  if (!opts.replay && (opts.value !== undefined || opts.packaging !== undefined))
    throw Error('Values are for offline replay only')
  try {
    if ([opts.show, opts.resolve, opts.catalog, opts.replay, opts.installed].filter(Boolean).length > 1)
      throw Error('Select one mode')
    if (opts.show)
      console.log(JSON.stringify(show(JSON.parse(readFileSync(opts.show, 'utf8'))), null, 2))
    else if (opts.resolve) resolveReview()
    else if (opts.replay) await replay()
    else if (opts.installed) await installed(suggest)
    else await experiment(suggest, !opts.catalog)
  } catch (error) {
    console.error(
      '试验已停止，未写入任何业务数据。',
      error.name === 'ZodError' || error.name === 'SyntaxError'
        ? '输入或模型输出格式无效。'
        : error.message,
    )
    process.exitCode = 1
  }
}
