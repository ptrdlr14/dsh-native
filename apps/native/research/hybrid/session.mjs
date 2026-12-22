import { createStudio, key } from '../../semantic/studio-model.mjs'
import { slot, createReadQueue } from '../../semantic/views.mjs'
import { resolveTree } from '../../semantic/flow.mjs'
import { numericFlow } from '../../semantic/numeric.mjs'

export function schemaOf(source, form) {
  return JSON.stringify([
    source.contract.resource,
    source.contract.output,
    form.spec.input,
    form.spec.output,
  ])
}

function converter({ field, terms }) {
  const names = Object.fromEntries(terms.map(({ key }, i) => ['O' + i, 'row.' + key]))
  const inputs = terms.map(({ factor }, i) => ({ from: 'O' + i, factor }))
  const target = 'parameter.' + field
  const graph = numericFlow(
    [
      { outputs: Object.fromEntries(Object.values(names).map(k => [k, true])) },
      { inputs: { [target]: true } },
    ],
    { ...names, I: target },
    [{ to: 'I', terms: inputs }],
  )
  return row => {
    const source = Object.fromEntries(terms.map(({ key }) => ['row.' + key, row[key]]))
    return graph.evaluate(source)[target]
  }
}

// One occurrence owns the selection, the user's options and the latest eligible result.
export function mixed(plan, schema, request, changed) {
  const { layout } = plan
  const [list, detail, form] = layout.parts
  const convert = converter(plan)
  const memory = new Map()
  const queue = createReadQueue()
  let state,
    closed = false,
    options,
    identity,
    version = 0,
    projection,
    price = { status: 'idle' }
  const studio = createStudio(undefined, request, next => {
    state = next
    studio.track(layout.parts)
    draw()
  })
  studio.track([])
  const emit = () => {
    if (!closed) changed({ ...projection, ...price, following: !!options })
  }
  function reset() {
    queue.clear()
    version++
    price = { status: 'idle' }
  }
  async function fetchQuote() {
    const current = ++version
    const { weight, target } = projection
    const args = { ...options, [plan.field]: weight }
    price = { status: 'loading' }
    emit()
    try {
      const result = await queue.run(JSON.stringify([identity, args]), () =>
        studio.perform(target, args),
      )
      if (!closed && version === current) price = { status: 'ready', result }
    } catch {
      if (!closed && version === current) price = { status: 'failed' }
    }
    if (!closed && version === current) emit()
  }
  function draw() {
    if (!state || closed) return
    const { feeds } = state
    const views = new Map(state.views)
    const source = views.get(key(list)),
      target = views.get(key(form))
    const compatible = !!(
      source?.spec &&
      target?.spec &&
      target.contract.target &&
      schemaOf(source, target) === schema
    )
    if (!compatible) views.delete(key(form))
    resolveTree(layout, [], views, memory, [], feeds, {
      binding: p => views.get(key(p))?.entry.ref,
      panel: () => ({ remove() {} }),
      strict: true,
    })
    const connection = p => memory.get(slot(p)).connection
    const selection = connection(list),
      details = connection(detail)
    const record = connection(form).inputs?.record
    const valid =
      !!record &&
      record[source.contract.resource.key] === selection.record?.[source.contract.resource.key] &&
      selection.record === details.record &&
      selection.feed?.status === 'ready'
    const weight = valid ? convert(record) : undefined
    const next =
      valid && Number.isFinite(weight)
        ? JSON.stringify([source.entry.ref, target.entry.ref, target.contract.target, record])
        : undefined
    const fields = compatible ? plan.manual.map(k => target.spec.controls.find(f => f.name === k)) : []
    const resource = source?.contract?.resource
    const select = row => {
      if (closed || selection !== connection(list) || !selection.rows?.includes(row)) return false
      selection.choose(row)
      draw()
      return true
    }
    projection = {
      source,
      target: compatible ? target : undefined,
      detail: views.get(key(detail)),
      selection,
      details,
      record: details.record,
      rows: selection.rows ?? [],
      resource,
      weight,
      fields,
      select,
      canRun: !!next,
    }
    if (identity !== next) {
      reset()
      identity = next
      if (!identity) options = undefined
      if (identity && options) {
        void fetchQuote()
        return
      }
    }
    emit()
  }
  return {
    start: studio.start,
    event: studio.event,
    clear() {
      if (closed) return
      options = undefined
      reset()
      emit()
    },
    run(values) {
      if (closed || !identity || !projection.canRun) throw Error('Select a current record first')
      if (
        Object.keys(values).length !== plan.manual.length ||
        !projection.fields.every(
          f =>
            Object.hasOwn(values, f.name) &&
            typeof values[f.name] === f.type &&
            (!f.choices || f.choices.includes(values[f.name])),
        )
      )
        throw Error('Invalid manual inputs')
      options = { ...values }
      return fetchQuote()
    },
    stop() {
      closed = true
      queue.close()
      reset()
      options = undefined
      studio.stop()
      memory.clear()
    },
  }
}
