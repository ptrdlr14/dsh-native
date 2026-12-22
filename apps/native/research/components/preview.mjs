import { createStudio } from '../../semantic/studio-model.mjs'
import { createBoard } from '../../semantic/board.mjs'
import { key, slot } from '../../semantic/views.mjs'
import { resolveTree } from '../../semantic/flow.mjs'

// Flat task views in the study. The real Studio evaluator owns every edge and selection.
export function preview(layout, request, changed) {
  let state,
    stopped = false
  const memory = new Map()
  const studio = createStudio(createBoard, request, next => {
    state = next
    studio.track(layout.parts)
    draw()
  })
  function draw() {
    if (!state || stopped) return
    const ready = state.sources.filter(s => s.state === 'ready')
    const binding = p => state.views.get(key(p))?.entry.ref
    resolveTree(layout, [], state.views, memory, ready, state.feeds, {
      binding,
      panel: () => ({ remove() {} }),
    })
    const panels = layout.parts.map(part => {
      const entry = state.views.get(key(part))
      const instance = memory.get(slot(part))
      const view = instance.connection
      const rows = view.matched.flatMap(source => source.rows.map(row => ({ row, source })))
      const projects = view.matched.flatMap(source =>
        source.contexts.map(c => ({
          title: c.title,
          active: view.context?.ref === source.entry.ref && view.context.binding.id === c.id,
          select: () => choose(source, c.id),
        })),
      )
      function choose(source, value) {
        if (
          stopped ||
          !entry ||
          binding(part) !== entry.entry.ref ||
          memory.get(slot(part))?.connection !== view ||
          !view.pick
        )
          return false
        view.pick(source, value)
        draw()
        return true
      }
      return {
        id: slot(part),
        area: part.area,
        title: entry?.entry.title,
        renderer: entry?.spec?.renderer,
        blocked: !!view.blocked,
        lost: !!view.lost,
        projects,
        clear: () => choose(),
        rows: rows.map(({ source, row }) => ({
          title: row.title,
          status: row.status,
          active: view.task?.row === row,
          select: () => choose(source, row),
        })),
        detail: view.task?.row.title,
        done: rows.filter(r => r.row.status === 'completed').length,
      }
    })
    changed(panels)
  }
  studio.track([])
  return {
    start: studio.start,
    event: studio.event,
    stop() {
      stopped = true
      studio.stop()
      memory.clear()
    },
  }
}
