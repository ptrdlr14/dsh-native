import { z } from 'zod'
import { expandViews } from '../../semantic/views.mjs'
import { planProposal } from '../../semantic/composer.mjs'
import { hash } from '../../semantic/read-plan.mjs'
import { isDeepStrictEqual } from 'node:util'
import { designFields } from '../../semantic/design-fields.mjs'
export const catalog = 'dsh-example-parcels#parcels/list'
export const watch = 'dsh-example-parcels#parcels/watch'
export const quote = 'dsh-example-shipping#shipping/quote'
export const reads = [catalog, watch, quote]

export async function inventory(peer) {
  const list = await peer.request({ op: 'discover' })
  if (!list.ok) throw Error('Unavailable catalog')
  const views = new Map(),
    { aliases: fields, project } = designFields(),
    contracts = []
  for (const id of ['resource:' + catalog, 'form:' + quote, 'form:' + catalog]) {
    const entry = list.data.entries.find(e => e.id === id && e.subject === 'application')
    if (!entry) throw Error('Read grant missing')
    const reply = await peer.request({ op: 'describe', ref: entry.ref })
    if (!reply.ok) throw Error('Retired provider')
    const contract = reply.data.contract
    contracts.push([
      id,
      contract.resource ?? null,
      contract.view?.input ?? null,
      contract.output ?? contract.view?.output,
    ])
    for (const item of expandViews(entry, contract, entry.title + ' · 记录详情')) {
      views.set('V' + (views.size + 1), { ...item, contract })
    }
  }
  const choices = Array.from(views, ([view, { entry, spec, contract }]) => {
    const role = spec.renderer
    const item = { view, role, title: entry.title }
    if (role === 'collection.v1') item.selectedRow = project(view, spec)
    else if (role === 'form.v1') item.parameters = project(view, spec)
    return item
  })
  return { views, fields, choices, fingerprint: hash(contracts) }
}
export function reverseInventory(inv) {
  const choices = inv.choices
  const size = side => [...inv.fields.values()].filter(f => f.side === side).length
  const inCount = size('input'),
    outCount = size('output')
  const remap = (id, n) => id[0] + String(n + 1 - Number(id.slice(1)))
  const remapField = id => remap(id, id[0] === 'I' ? inCount : outCount)
  inv.views = new Map([...inv.views].map(([id, item]) => [remap(id, choices.length), item]))
  inv.fields = new Map(
    [...inv.fields].map(([id, f]) => [remapField(id), { ...f, view: remap(f.view, choices.length) }]),
  )
  choices.reverse()
  for (const item of choices) {
    item.view = remap(item.view, choices.length)
    const group = item.selectedRow ?? item.parameters ?? []
    for (const field of group.reverse()) field.field = remapField(field.field)
  }
}
export function resolveReview(review, inv) {
  if (!review?.plan || !review.answer || review.answer.ask) throw Error('Unresolved proposal')
  if (!isDeepStrictEqual(inv.choices, review.choices)) reverseInventory(inv)
  if (!isDeepStrictEqual(inv.choices, review.choices)) throw Error('Changed descriptions or projection')
  const expected = compile(review.answer, inv)
  // Layout UUIDs are fresh for every instance. The view identities and every edge must still agree.
  function structure({ layout, ...rest }) {
    return {
      ...rest,
      title: layout.title,
      parts: layout.parts.map(({ id, area, version }) => ({ id, area, version })),
      links: layout.links.map(l => [
        layout.parts.findIndex(p => p.instance === l.from.node),
        l.from.port,
        layout.parts.findIndex(p => p.instance === l.to.node),
        l.to.port,
        l.required,
      ]),
    }
  }
  if (!isDeepStrictEqual(structure(expected), structure(review.plan)))
    throw Error('Changed descriptions or projection')
  return expected
}

const id = z.string().regex(/^V[1-9][0-9]?$/)
const answer = z.strictObject({
  title: z.string().trim().min(1).max(60),
  left: id,
  right: id,
  bottom: id,
  target: z.string(),
  terms: z
    .array(
      z.tuple([z.string(), z.number().refine(f => [0.001, 0.01, 0.1, 1, 10, 100, 1000].includes(f))]),
    )
    .min(1)
    .max(3),
  manual: z.array(z.string()).max(6),
})
export function compile(raw, inv) {
  const a = answer.parse(raw)
  const source = inv.views.get(a.left),
    detail = inv.views.get(a.right),
    form = inv.views.get(a.bottom)
  if (
    source?.spec.renderer !== 'collection.v1' ||
    detail?.spec.renderer !== 'record.v1' ||
    detail.spec.source !== source.entry.id ||
    form?.spec.renderer !== 'form.v1'
  )
    throw Error('Incompatible views')
  const field = (alias, view, numeric = false) => {
    const f = inv.fields.get(alias)
    if (!f || f.view !== view || (numeric && !['number', 'integer'].includes(f.type)))
      throw Error('Invalid field')
    return f.key
  }
  const target = field(a.target, a.bottom, true)
  const terms = a.terms.map(([name, factor]) => ({ key: field(name, a.left, true), factor }))
  if (new Set(terms.map(t => t.key)).size !== terms.length) throw Error('Duplicate operand')
  const manual = a.manual.map(k => field(k, a.bottom))
  const params = new Set(Object.keys(form.spec.input.properties))
  if (![target, ...manual].every(k => params.delete(k)) || params.size) throw Error('Incomplete form')
  const views = new Map(inv.views)
  const spec = {
    mode: 'create',
    title: a.title,
    views: ['left', 'right', 'bottom'].map((area, i) => ({
      area,
      view: a[area],
      position: 'N' + (i + 1),
    })),
    links: ['N2', 'N3'].map(to => ({
      from: 'N1',
      output: 'record',
      to,
      input: 'record',
      required: true,
    })),
  }
  spec.conversions = a.terms.map(([operand, factor]) => ({
    from: 'N1',
    to: 'N3',
    operand,
    factor,
    target: a.target,
    trigger: 'follow',
  }))
  const { layout } = planProposal(spec, { views, aliases: inv.fields, layouts: new Map(), revision: 0 })
  return {
    layout,
    source: source.entry.id,
    target: form.entry.id,
    field: target,
    terms,
    manual,
    fingerprint: inv.fingerprint,
  }
}
