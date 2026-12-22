import { key, viewEntries, expandViews, compatibleContexts } from './views.mjs'
export { key, part } from './views.mjs'
export function eligible(sources, spec) {
  return sources.filter(
    source =>
      source.state === 'ready' && spec.requires.every(trait => source.entry.implements.includes(trait)),
  )
}

// All renderers share one catalog and one subscription per task source.
export function createStudio(createBoard, request, changed) {
  let catalog = [],
    sources = [],
    views = new Map(),
    layouts,
    stream,
    stopped = false
  const feeds = new Map()
  const descriptions = new Map()
  async function describeModules(items) {
    for (const item of items) {
      if (stopped || !catalog.includes(item)) return
      if ((item.kind !== 'command' && !item.implements.includes('workspace.v1')) || !item.id.startsWith('plugin.') || descriptions.has(item.ref))
        continue
      try {
        const { contract } = await call('describe', { ref: item.ref })
        if (stopped || !catalog.includes(item)) return
        descriptions.set(item.ref, contract)
        update()
      } catch {
        /* A missing description leaves the resource read-only. */
      }
    }
  }
  let directory,
    latest,
    taskDemand,
    lastRequest = ''
  function deliverTasks() {
    if (!tasks || !latest || stopped) return
    const entries = latest.entries.filter(
      entry =>
        !entry.implements.includes('tasks.v1') ||
        !taskDemand ||
        taskDemand.some(
          ({ requires, scope }) =>
            requires.every(trait => entry.implements.includes(trait)) &&
            scope.every(
              b =>
                (!b.dimension || b.dimension === 'project') &&
                entry.subject === 'application' &&
                key(entry) === key(b.source),
            ),
        ),
    )
    const signature = JSON.stringify([latest.revision, entries.map(e => e.ref)])
    if (lastRequest === signature) return
    lastRequest = signature
    tasks.acceptCatalog({ revision: latest.revision, entries })
  }
  function bindings(view) {
    const spec = view?.spec?.instrument
    if (view?.automatic) {
      const source = catalog.find(item => item.ref === view.entry.ref)
      const actions = source
        ? catalog.flatMap(action => {
            const contract = descriptions.get(action.ref)
            return action.version === source.version &&
              contract?.target === source.id &&
              contract.basicFields
              ? [{ action, fields: contract.basicFields }]
              : []
          })
        : []
      return { source, feed: source && feeds.get(source.ref), actions }
    }
    if (!spec || view.spec.renderer !== 'instrument.v1') return {}
    const find = (target, kind) => target && catalog.find(e => e.kind === kind && key(e) === key(target))
    const source = find(spec.read, 'resource')
    if (!source || !view.spec.requires.every(t => source.implements.includes(t))) return {}
    const target = spec.kind === 'measurements' ? undefined : find(spec.command, 'command')
    const action = target && descriptions.get(target.ref)?.target === source.id ? target : undefined
    return { source, action, feed: feeds.get(source.ref) }
  }
  const update = () => {
    if (!stopped) changed({ sources, views, layouts, feeds,templates:catalog.flatMap(item=>{
      const spec=descriptions.get(item.ref)?.workspace
      if(!item.implements.includes('workspace.v1')||!Array.isArray(spec?.panels))return []
      return [{id:'suggested.'+item.id,title:item.title,suggested:true,parts:spec.panels.map(({view})=>({id:view,version:1}))}]
    }) })
  }
  function release(feed) {
    feeds.delete(feed.ref)
    if (feed.subscription) void request('unobserve', { subscription: feed.subscription }).catch(() => {})
  }
  async function subscribe(feed) {
    try {
      const init = await call('observe', { ref: feed.ref })
      if (stopped || feeds.get(feed.ref) !== feed) {
        void request('unobserve', { subscription: init.subscription }).catch(() => {})
        return
      }
      Object.assign(feed, {
        value: init.value,
        subscription: init.subscription,
        seq: init.seq,
        status: 'ready',
      })
    } catch {
      if (feeds.get(feed.ref) !== feed) return
      feed.status = 'unavailable'
    }
    update()
  }

  // One stream per visible resource, even across different nested occurrences.
  function track(parts, definitions = layouts?.layouts) {
    if (stopped) return
    const wanted = new Set()
    taskDemand = []
    const visit = (items, parent = []) => {
      for (const p of items) {
        const scope = p.context ? [...parent, p.context] : parent
        if (!compatibleContexts(scope)) continue
        if (p.layout) visit(definitions?.find(l => l.id === p.layout)?.parts ?? [], scope)
        else {
          const view = views.get(key(p))
          const { source } = bindings(view)
          if (!scope.length && source) wanted.add(source.ref)
          if (view?.spec?.source && view.spec.publish === 'record' && !scope.length)
            wanted.add(view.entry.ref)
          if (view?.spec?.requires.includes('tasks.v1'))
            taskDemand.push({ requires: view.spec.requires, scope })
        }
      }
    }
    visit(parts)
    if (tasks) queueMicrotask(deliverTasks)
    for (const feed of feeds.values()) if (!wanted.has(feed.ref)) release(feed)
    for (const ref of wanted)
      if (!feeds.has(ref)) {
        const feed = { ref, status: 'loading', traits: catalog.find(e => e.ref === ref)?.implements }
        feeds.set(ref, feed)
        void subscribe(feed)
      }
  }
  async function call(op, args) {
    const reply = await request(op, args)
    if (!reply.ok) throw Error(reply.error)
    return reply.data
  }
  async function describe(view) {
    const { entry } = view
    try {
      const { contract } = await call('describe', { ref: entry.ref })
      if (stopped || views.get(key(entry)) !== view) return
      const expanded = expandViews(entry, contract, entry.title + ' · 记录详情')
      if (!expanded.length) throw Error('unsupported')
      for (const choice of expanded)
        views.set(key(choice.entry), { ...choice, contract, requested: true, base: entry.ref })
    } catch {
      if (views.get(key(entry)) === view) view.failed = true
    }
    update()
  }
  async function observeLayouts(target) {
    try {
      const result = await call('observe', { ref: target.ref })
      if (stream !== target || stopped) {
        if (!stopped) void request('unobserve', { subscription: result.subscription }).catch(() => {})
        return
      }
      target.subscription = result.subscription
      target.seq = result.seq
      layouts = result.value
    } catch {
      if (stream === target) layouts = undefined
    }
    update()
  }
  function discover(snapshot) {
    latest = snapshot
    const targets = items =>
      items
        .filter(e => e.implements.includes('typert-action.v1') || e.implements.includes('composed-read.v1'))
        .map(e => e.ref)
        .join('/')
    const before = targets(catalog)
    catalog = snapshot.entries.filter(e => e.subject === 'application')
    const targetsChanged = before !== targets(catalog)
    const next = new Map()
    for (const entry of viewEntries(catalog)) {
      const old = views.get(key(entry))
      // A changed action may invalidate relation buttons without replacing the collection.
      // Keep its live rows and selected key while refreshing the authorized relations.
      if (old?.entry.ref === entry.ref && targetsChanged && old.spec && entry.implements.includes('typert-resource.v1')) {
        for (const [k, view] of views) if (view.base === entry.ref) {
          next.set(k, { ...view, contract: { ...view.contract, relations: [] }, requested: k !== key(entry) })
        }
      } else if (
        old?.entry.ref === entry.ref &&
        !(targetsChanged && entry.id.startsWith('form:'))
      ) {
        next.set(key(entry), old)
        for (const [k, v] of views) if (v.base === entry.ref) next.set(k, v)
      } else next.set(key(entry), { entry })
    }
    for (const entry of catalog) {
      if (
        entry.kind !== 'resource' ||
        !entry.id.startsWith('plugin.') ||
        entry.implements.includes('view.v1') || entry.implements.includes('workspace.v1') ||
        next.has(key(entry))
      )
        continue
      next.set(key(entry), {
        entry,
        automatic: true,
        requested: true,
        spec: { renderer: 'snapshot.v1', order: 200, requires: [] },
      })
    }
    for (const feed of feeds.values()) if (!catalog.some(e => e.ref === feed.ref)) release(feed)
    views = next
    for (const ref of descriptions.keys())
      if (!catalog.some(item => item.ref === ref)) descriptions.delete(ref)
    void describeModules(catalog)
    for (const view of views.values())
      if (!view.requested) {
        view.requested = true
        void describe(view)
      }
    const list = catalog.find(e => e.id === 'task-layout.list' && e.version === 1)
    if (list?.ref !== stream?.ref) {
      if (stream?.subscription)
        void request('unobserve', { subscription: stream.subscription }).catch(() => {})
      layouts = undefined
      stream = list && { ref: list.ref }
      if (stream) void observeLayouts(stream)
    }
    update()
    deliverTasks()
  }
  const tasks = createBoard?.(request, state => {
    sources = state.sources
    update()
  })
  return {
    async start() {
      const init = await call('observe', { ref: 'catalog' })
      if (stopped) {
        await request('unobserve', { subscription: init.subscription }).catch(() => {})
        return
      }
      directory = { subscription: init.subscription, seq: init.seq }
      discover(init.value)
    },
    track,
    bindings,
    async submit(view, initial, action, input) {
      const current = bindings(view)
      if (
        stopped ||
        views.get(key(view.entry)) !== view ||
        !initial.source ||
        initial.source.ref !== current.source?.ref ||
        initial.feed !== current.feed ||
        current.feed?.status !== 'ready' ||
        !current.actions.some(item => item.action.ref === action.ref)
      )
        throw Error('retired')
      return call('invoke', { ref: action.ref, input })
    },
    async control(view, initial, input) {
      const current = bindings(view)
      if (
        stopped ||
        views.get(key(view.entry)) !== view ||
        !initial.action ||
        !initial.source ||
        current.action?.ref !== initial.action.ref ||
        current.source?.ref !== initial.source.ref ||
        current.feed !== initial.feed ||
        current.feed?.status !== 'ready'
      )
        throw Error('retired')
      return call('invoke', { ref: initial.action.ref, input })
    },
    retry(ref) {
      const feed = feeds.get(ref)
      if (!feed || feed.status !== 'unavailable' || stopped) return
      release(feed)
      update()
    },
    async perform(view, input) {
      if (stopped || views.get(key(view.entry)) !== view || !view.contract.target) throw Error('retired')
      const result = await call('invoke', { ref: view.contract.target, input })
      if (stopped || views.get(key(view.entry)) !== view) throw Error('retired')
      return result
    },
    async related(view, row, edge) {
      const feed = feeds.get(view.entry.ref)
      const spec = view.contract.resource
      const rows = spec.collection ? feed?.value?.[spec.collection] : feed?.value
      if (
        stopped ||
        views.get(key(view.entry)) !== view ||
        !view.contract.relations.includes(edge) ||
        !rows?.includes(row)
      )
        throw Error('retired')
      const target = await call('describe', { ref: edge.ref })
      if (
        stopped ||
        views.get(key(view.entry)) !== view ||
        feed.status !== 'ready' ||
        feeds.get(feed.ref) !== feed ||
        rows !== (spec.collection ? feed.value?.[spec.collection] : feed.value)
      )
        throw Error('retired')
      const result = await call('invoke', { ref: edge.ref, input: { [edge.input]: row[edge.field] } })
      if (
        stopped ||
        views.get(key(view.entry)) !== view ||
        feeds.get(feed.ref) !== feed ||
        rows !== (spec.collection ? feed.value?.[spec.collection] : feed.value)
      )
        throw Error('retired')
      return { value: result, labels: target.contract.hints?.fields }
    },
    move: tasks?.move,
    event(frame) {
      if (stopped) return
      if (directory && frame.subscription === directory.subscription) {
        if (frame.type === 'end') throw Error('catalog-ended')
        if (frame.type !== 'update' || frame.seq !== directory.seq + 1) throw Error('gap')
        directory.seq = frame.seq
        return discover(frame.value)
      }
      const feed = [...feeds.values()].find(f => f.subscription && f.subscription === frame.subscription)
      if (feed) {
        if (frame.type === 'end') {
          feed.status = 'unavailable'
          feed.value = undefined
          feed.subscription = undefined
        } else {
          if (frame.type !== 'update' || frame.seq !== feed.seq + 1) throw Error('gap')
          feed.seq = frame.seq
          feed.value = frame.value
        }
        return update()
      }
      if (!stream?.subscription || frame.subscription !== stream.subscription) return tasks?.event(frame)
      if (frame.type === 'end') {
        layouts = undefined
        stream = undefined
      } else {
        if (frame.type !== 'update' || frame.seq !== stream.seq + 1) throw Error('gap')
        stream.seq = frame.seq
        layouts = frame.value
      }
      update()
    },
    async commit(mode, input) {
      const action = catalog.find(
        e => e.version === 1 && e.id === 'task-layout.' + mode && e.kind === 'command',
      )
      if (!action || !layouts || stopped) throw Error('unavailable')
      return call('invoke', { ref: action.ref, input })
    },
    stop() {
      stopped = true
      for (const feed of feeds.values()) release(feed)
      if (stream?.subscription)
        void request('unobserve', { subscription: stream.subscription }).catch(() => {})
      if (directory) void request('unobserve', { subscription: directory.subscription }).catch(() => {})
      tasks?.stop()
    },
  }
}
