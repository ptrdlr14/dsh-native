import { z } from 'zod'

// Task identity is local to a resource binding. Read-only rows can omit identity.
export const taskStatus = z.enum(['pending', 'in_progress', 'completed'])
const task = z.strictObject({
  id: z.string().min(1).max(128),
  revision: z.int().nonnegative(),
  title: z.string().min(1),
  status: taskStatus,
  context: z.string().optional(),
  contextId: z.string().min(1).max(128).optional(),
  due: z.iso.date().optional(),
  moves: z.array(taskStatus).max(2),
})
const transition = task.pick({ id: true, revision: true, status: true })
const contextList = z.array(z.strictObject({ id: z.string().min(1).max(128), title: z.string().min(1) }))
const denied = (reason) => ({ accepted: false, reason })

// The producer owns concurrency, persistence and the allowed transitions.
// Resolve the row again before delegating, including when a client ignores moves.
export function defineTaskList(
  ctx,
  { id, version = 1, title, read, move, guarded = false, dated = false, contexts },
) {
  const common = { global: true, workspace: true, version }
  const action = move ? { id: id + '.move', version } : undefined
  function snapshot() {
    const options = contexts ? contextList.parse(contexts()) : undefined
    const ids = new Set(options?.map((c) => c.id))
    if (options && ids.size !== options.length) throw Error('Duplicate task context')
    const keys = new Set()
    const items = read().map((raw) => {
      const row = task.parse(raw)
      if (
        keys.has(row.id) ||
        row.moves.includes(row.status) ||
        new Set(row.moves).size !== row.moves.length
      )
        throw Error('Invalid task identity or transition set')
      keys.add(row.id)
      if (row.contextId !== undefined && !ids.has(row.contextId)) throw Error('Unknown task context')
      if (!dated) delete row.due
      if (!move) row.moves = []
      return row
    })
    return { items, contexts: options }
  }
  if (action)
    ctx.semantic.define({
      ...common,
      ...action,
      title: '更新状态 · ' + title,
      relation: 'transition',
      action: {
        input: transition,
        effect: 'task-transition',
        guarded,
        async run(_, input, signal, _resolve, operation) {
          const current = snapshot().items.find((t) => t.id === input.id)
          if (!current) return denied('missing')
          if (input.revision !== current.revision) return denied('conflict')
          if (!current.moves.includes(input.status)) return denied('unsupported')
          signal.throwIfAborted()
          const outcome = await move(input, signal, operation)
          if (outcome?.accepted !== false) ctx.semantic.invalidate()
          return outcome
        },
      },
    })
  ctx.semantic.define({
    ...common,
    id,
    title,
    relation: 'provides',
    contract: {
      read: {
        implements: [
          'collection',
          'tasks.v1',
          ...(dated ? ['task-due.v1'] : []),
          ...(contexts ? ['task-context.v1'] : []),
        ],
        tasks: { titleField: 'title', move: action },
      },
    },
    read: snapshot,
  })
}
