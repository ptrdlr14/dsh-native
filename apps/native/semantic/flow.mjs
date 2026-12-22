import { key, diagnoseViews, compileFlow, propagate, ports, slot as occurrence } from './views.mjs'
import { scopeSources } from './layout-tree.mjs'
import { resolveLinks } from './selection.mjs'

// Allocate client state before evaluation so that a child can supply a parent
// or another branch even when its DOM panel occurs later in display order.
export function resolveTree(root, definitions, views, memory, ready, feeds, create) {
  const byId = new Map(definitions.map(l => [l.id, l]))
  byId.set(root.id, root)
  const graph = compileFlow([...byId.values()], root.id, ref => views.get(key(ref))?.spec)
  const positions = new Map()
  function prepare(layout, path, memory, sources, inactive) {
    const wanted = new Set()
    for (const p of layout.parts) {
      const slot = occurrence(p)
      wanted.add(slot)
      const ref = create.binding(p)
      let instance = memory.get(slot)
      if (!instance || instance.ref !== ref) {
        // Replacing a selected publisher must not silently broaden its consumers to all projects.
        const lost =
          !p.layout &&
          instance?.projectView === key(p) &&
          !!(instance?.lost || instance?.picked?.binding)
        instance?.panel.remove()
        instance = {
          ref,
          panel: create.panel(p),
          local: {},
          ...(!p.layout && { projectView: key(p), lost }),
        }
        memory.set(slot, instance)
      }
      const next = [...path, slot]
      if (p.layout) {
        const scope = scopeSources(sources, p.context, instance.projection)
        instance.projection = scope
        instance.children ??= new Map()
        prepare(
          byId.get(p.layout),
          next,
          instance.children,
          scope,
          inactive || (!!p.context && !scope.length),
        )
      } else {
        const scoped = scopeSources(sources, p.context, instance.projection)
        instance.projection = scoped
        positions.set(JSON.stringify(next), { part: p, instance, sources: scoped, memory, inactive })
      }
    }
    for (const [id, state] of memory)
      if (!wanted.has(id)) {
        state.panel.remove()
        memory.delete(id)
      }
  }
  prepare(root, [], memory, ready, false)
  const results = new Map()
  const execution = propagate(
    graph,
    (node, inputs) => {
      const id = JSON.stringify(node.path)
      const position = positions.get(id)
      const { part, instance, sources, memory, inactive } = position
      const adapter = create.adapters?.get(node.spec.renderer)
      if (adapter?.evaluate) {
        const outputs = adapter.evaluate({
          inputs,
          contexts: node.contexts,
          state: instance.local,
          demanded: node.demanded,
        })
        results.set(id, { inputs, sources: [], matched: [], custom: true })
        return outputs
      }
      if (inactive) {
        instance.picked = undefined
        instance.local = {}
        return {}
      }
      const upstream = new Map()
      for (const { from, to } of node.inputs) {
        const result = results.get(from.node)
        // Built-in links resolve the already checked value to its local live row for identity checks.
        const value =
          Object.hasOwn(inputs, to.port) && !result?.custom ? result?.[from.port] : inputs[to.port]
        upstream.set(
          to.port,
          result && !result.blocked ? { [to.port]: value, lost: result.lost } : undefined,
        )
      }
      const result = resolveLinks([part], views, sources, memory, feeds, upstream).get(occurrence(part))
      if (!result) return {}
      result.inputs = inputs
      result.consumers = node.consumers.map(edge => edge.from.port)
      results.set(id, result)
      return result.blocked ? {} : result
    },
    create.inputs ?? {},
    {
      validators: create.validators,
      visible: create.visible,
      exported: create.exported,
      strict: create.strict,
      context(binding, view, path) {
        const adapter = create.adapters?.get(views.get(key(view))?.spec?.renderer)
        if (adapter?.evaluate) return adapter.context?.(binding, view, path) === true
        const position = positions.get(JSON.stringify(path))
        return (
          (!binding.dimension || binding.dimension === 'project') &&
          !!views.get(key(view))?.spec?.requires.includes('tasks.v1') &&
          !!position?.sources.length
        )
      },
    },
  )
  for (const [id, position] of positions) {
    const { instance } = position
    instance.connection = (execution.blocked.has(id) ? undefined : results.get(id)) ?? {
      blocked: true,
      reason: execution.blocked.get(id),
      matched: [],
      sources: [],
    }
    if (instance.connection.custom) instance.connection.outputs = execution.values.get(id)
    if (instance.connection.blocked) {
      instance.local.boundReads?.close?.()
      instance.picked = undefined
      instance.local = {}
    }
  }
  if (create.diagnostics)
    create.diagnostics(
      diagnoseViews(
        graph,
        create.adapters,
        new Set([
          ...ready.flatMap(source => source.entry.implements),
          ...[...feeds.values()].flatMap(feed => (feed.status === 'ready' ? (feed.traits ?? []) : [])),
          ...[...views.values()].flatMap(view =>
            feeds.get(view.entry.ref)?.status === 'ready' ? view.entry.implements : [],
          ),
        ]),
        execution.blocked,
      ),
    )
  return execution
}

// Public endpoints of a nested instance are explicit. Never guess a binding
// by matching the titles of two components.
export function choicesFor(parts, side, views, definition) {
  const result = []
  for (const part of parts) {
    const item = part.layout ? definition(part.layout) : views.get(key(part))
    if (!item) continue
    const named = part.layout
      ? Object.keys(item[side] ?? {})
      : item.spec
        ? [...ports(item.spec, side).keys()]
        : []
    for (const port of named) {
      const node = occurrence(part)
      result.push({
        node,
        port,
        title:
          (item.title ?? item.entry.title) +
          (part.instance ? ' · ' + part.instance.slice(0, 8) : '') +
          ' · ' +
          port,
      })
    }
  }
  return result
}
