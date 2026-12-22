// A portable consumer: request(op, params) resolves the semantic result envelope.
// A source is one authorized resource binding, not a display title or row ID.
export const states = ['pending', 'in_progress', 'completed']
const supports = (e, trait) => Array.isArray(e.implements) && e.implements.includes(trait)
export function createBoard(request, changed, onCatalog = () => {}) {
  const sources = new Map(),
    streams = new Map()
  let catalog = [],
    closed = false,
    revision = 0,
    serial = 0
  const sessions = new Map()
  let ordinal = 0
  const live = (source) => !closed && sources.get(source.entry.ref) === source
  const emit = () => {
    if (!closed) changed({ revision, sources: [...sources.values()] })
  }
  async function call(op, params) {
    const reply = await request(op, params)
    if (!reply.ok) throw new Error(reply.error)
    return reply.data
  }
  function release(id) {
    streams.delete(id)
    if (!closed) void request('unobserve', { subscription: id }).catch(() => {})
  }
  function snapshot(source, value) {
    const { titleField } = source.spec
    const items = value?.items
    if (!Array.isArray(items)) throw new Error('invalid-source')
    const ids = new Set()
    const contexts = supports(source.entry, 'task-context.v1') ? value.contexts : []
    if (
      !Array.isArray(contexts) ||
      contexts.some((c) => typeof c?.title !== 'string' || typeof c.id !== 'string' || !c.id)
    )
      throw Error('invalid-context')
    const contextIds = new Set(contexts.map((c) => c.id))
    if (contextIds.size !== contexts.length) throw Error('invalid-context')
    source.contexts = contexts
    // A sibling context can change without invalidating this row's controls.
    // Reuse only stable IDs with identical projections in the same live source.
    const previous = new Map(
      source.rows.filter((row) => row.id && row.contextId).map((row) => [row.id, row]),
    )
    source.rows = items.map((item) => {
      if (!states.includes(item.status) || typeof item[titleField] !== 'string')
        throw new Error('invalid-source')
      if (item.id != null) {
        if (typeof item.id !== 'string' || !item.id || ids.has(item.id))
          throw new Error('invalid-source')
        ids.add(item.id)
      }
      const moves = []
      if (source.action && item.id && Number.isSafeInteger(item.revision) && item.revision >= 0) {
        for (const state of states)
          if (state !== item.status && item.moves?.includes(state)) moves.push(state)
      }
      const row = {
        title: item[titleField],
        context: item.context,
        contextId: contextIds.has(item.contextId) ? item.contextId : undefined,
        due: supports(source.entry, 'task-due.v1') ? item.due : undefined,
        status: item.status,
        id: item.id,
        revision: item.revision,
        moves,
      }
      const old = previous.get(row.id)
      return old && JSON.stringify(old) === JSON.stringify(row) ? old : row
    })
    source.state = 'ready'
    emit()
  }
  function failed(source) {
    if (!live(source)) return
    if (source.stream) release(source.stream)
    source.rows = []
    source.contexts = []
    source.state = 'unavailable'
    emit()
  }
  async function attach(source) {
    const { ref, subject } = source.entry
    try {
      const { contract } = await call('describe', { ref })
      if (!live(source)) return
      if (!supports(contract, 'tasks.v1') || typeof contract.tasks?.titleField !== 'string')
        throw new Error('unsupported')
      source.spec = contract.tasks
      const action = source.spec.move
      if (action) {
        const target = catalog.find(
          (e) =>
            e.subject === subject &&
            e.kind === 'command' &&
            e.id === action.id &&
            e.version === action.version,
        )
        if (target) {
          source.candidate = target.ref
          const details = await call('describe', { ref: target.ref })
          if (!live(source)) return
          if (details.contract.effect === 'task-transition') {
            source.action = target.ref
            source.guarded = details.contract.guarded === true
          }
        }
      }
      const init = await call('observe', { ref })
      if (!live(source)) {
        release(init.subscription)
        return
      }
      source.stream = init.subscription
      streams.set(init.subscription, { seq: init.seq, source })
      snapshot(source, init.value)
    } catch {
      failed(source)
    }
  }
  function update(view) {
    catalog = view.entries
    revision = view.revision
    onCatalog(view)
    const next = new Map(
      catalog.filter((e) => e.kind === 'resource' && supports(e, 'tasks.v1')).map((e) => [e.ref, e]),
    )
    for (const [ref, source] of sources) {
      const missing = source.candidate && !catalog.some((e) => e.ref === source.candidate)
      const offer = source.spec?.move
      const added =
        offer &&
        !source.candidate &&
        catalog.some(
          (e) =>
            e.subject === source.entry.subject &&
            e.kind === 'command' &&
            e.id === offer.id &&
            e.version === offer.version,
        )
      if (!next.has(ref) || missing || added) {
        if (source.stream) release(source.stream)
        sources.delete(ref)
      }
    }
    const currentSubjects = new Set([...next.values()].map((e) => e.subject))
    for (const subject of sessions.keys()) if (!currentSubjects.has(subject)) sessions.delete(subject)
    for (const [ref, entry] of next) {
      if (sources.has(ref)) continue
      if (entry.subject !== 'application' && !sessions.has(entry.subject))
        sessions.set(entry.subject, ++ordinal)
      const source = {
        entry,
        index: ++serial,
        ordinal: sessions.get(entry.subject),
        rows: [],
        state: 'loading',
      }
      sources.set(ref, source)
      void attach(source)
    }
    emit()
  }
  return {
    // A composition host can supply its own shared catalog instead of start().
    acceptCatalog: update,
    async start() {
      const init = await call('observe', { ref: 'catalog' })
      if (closed) {
        void request('unobserve', { subscription: init.subscription }).catch(() => {})
        return
      }
      streams.set(init.subscription, { seq: init.seq })
      update(init.value)
    },
    event(frame) {
      if (closed) return
      const stream = streams.get(frame.subscription)
      if (!stream) return
      if (frame.type === 'end') {
        streams.delete(frame.subscription)
        if (!stream.source) throw new Error('catalog-ended')
        failed(stream.source)
        return
      }
      if (frame.type !== 'update' || frame.seq !== stream.seq + 1) throw new Error('gap')
      stream.seq = frame.seq
      if (!stream.source) {
        update(frame.value)
        return
      }
      try {
        snapshot(stream.source, frame.value)
      } catch {
        failed(stream.source)
      }
    },
    async move(source, row, status) {
      if (!live(source) || !source.action || !source.rows.includes(row)) throw new Error('retired')
      if (!row.moves.includes(status)) throw new Error('unsupported')
      return call('invoke', {
        ref: source.action,
        ...(source.guarded && { attempt: crypto.randomUUID() }),
        input: { id: row.id, revision: row.revision, status },
      })
    },
    stop() {
      if (closed) return
      for (const id of streams.keys()) release(id)
      closed = true
      sources.clear()
    },
  }
}
