import { key, part, eligible } from './studio-model.mjs'
import { accepts, slot } from './views.mjs'
import { scopeSources, contextKey } from './layout-tree.mjs'

// Recommend connections only for an unsaved auto-layout. A saved layout without
// a link is deliberately independent. Never guess between multiple publishers.
export function suggest(choices) {
  return choices.map(({ entry, spec }) => {
    const follow = {}
    for (const type of spec?.accept ?? []) {
      const options = choices.filter((v) => accepts(spec, v.spec, type) && v.entry !== entry)
      if (options.length === 1) follow[type] = part(options[0].entry)
    }
    return { ...part(entry), ...(Object.keys(follow).length ? { follow } : {}) }
  })
}

// One map per rendered occurrence, keyed by the sibling view. The host already
// rejects cycles. Evaluate dependencies before consumers irrespective of order.
export function resolveLinks(parts, views, ready, memory, feeds = new Map(), upstreamInputs) {
  const local = new Map(parts.filter((p) => !p.layout).map((p) => [slot(p), p]))
  const results = new Map()
  function resolve(k) {
    if (results.has(k)) return results.get(k)
    const p = local.get(k),
      view = p && views.get(key(p)),
      state = memory.get(k)
    if (!p || !view?.spec || !state) return
    const spec = view.spec
    const result = { sources: ready, matched: [], linked: !!p.follow?.task }
    results.set(k, result)
    function input(type) {
      if (upstreamInputs) {
        if (!upstreamInputs.has(type)) return
        const value = upstreamInputs.get(type)
        if (type === 'task') result.linked = !!value
        if (!value && type !== 'task') result.blocked = true
        return value
      }
      const ref = p.follow?.[type]
      if (!ref) return
      const producer = views.get(key(ref))
      const upstream = resolve(slot(ref))
      if (!accepts(spec, producer?.spec, type) || !upstream || upstream.blocked) {
        // A missing context must not broaden an existing query. A missing
        // task only removes the highlight and the detail payload.
        if (type === 'context' || type === 'record') result.blocked = true
        else result.linked = false
        return
      }
      return upstream
    }
    if (spec.renderer === 'form.v1') return result
    if (spec.source) {
      const feed = feeds.get(view.entry.ref)
      const resource = view.contract.resource
      const rows = resource.collection ? feed?.value?.[resource.collection] : feed?.value
      result.feed = feed
      result.rows = rows ?? []
      if (spec.publish === 'record') {
        const selected = rows?.find((row) => row[resource.key] === state.picked?.id)
        if (!selected || state.picked?.ref !== view.entry.ref) state.picked = undefined
        else result.record = selected
        result.choose = (row) => {
          if (rows?.includes(row)) state.picked = { id: row[resource.key], ref: view.entry.ref }
        }
      } else {
        const source = input('record')
        result.linked = !!source
        if (source?.record && rows?.includes(source.record)) result.record = source.record
      }
      return result
    }
    const scope = input('context')
    if (scope?.context) {
      result.sources = scopeSources(ready, scope.context.binding, state.scope)
    }
    if (scope?.lost) result.blocked = true
    state.scope = result.sources
    const selected = input('task')?.task
    result.matched = result.blocked ? [] : eligible(result.sources, spec)
    const origin = result.matched.find((s) => s.entry.ref === selected?.source.entry.ref)
    if (selected && origin?.rows.includes(selected.row))
      result.task = { source: origin, row: selected.row }
    const identity = JSON.stringify([
      view.entry.ref,
      p.follow,
      scope?.context?.ref,
      contextKey(scope?.context?.binding),
      result.blocked,
    ])
    if (state.identity !== identity) {
      state.identity = identity
      state.local = {}
      state.picked = undefined
      state.inputs = undefined
    }
    if (spec.publish === 'context' && state.picked) {
      const { ref, binding } = state.picked
      if (result.matched.some((s) => s.entry.ref === ref && s.contexts.some((c) => c.id === binding.id)))
        result.context = state.picked
      else {
        state.picked = undefined
        state.lost = true
      }
    }
    if (spec.publish === 'context') {
      result.lost = state.lost
      result.pick = (s, id) => {
        state.picked = s ? { ref: s.entry.ref, binding: { source: part(s.entry), id } } : undefined
        state.lost = false
      }
    }
    if (spec.publish === 'task') {
      if (state.picked) {
        const source = result.matched.find((s) => s.entry.ref === state.picked.ref)
        const row = source?.rows.find((r) =>
          state.picked.id ? r.id === state.picked.id : r === state.picked.row,
        )
        if (row) result.task = { source, row }
        else state.picked = undefined
      }
      result.pick = (s, row) => {
        state.picked = s ? { ref: s.entry.ref, id: row.id, row: row.id ? undefined : row } : undefined
      }
    }
    return result
  }
  for (const k of local.keys()) resolve(k)
  return results
}
