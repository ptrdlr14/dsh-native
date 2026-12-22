// Describe the endpoints the user is about to approve, including repeated placements.
export function reviewLayout(layout, title, slot) {
  const labels = layout.parts.map(title)
  const areas = new Map([
    ['left', '左侧'],
    ['right', '右侧'],
    ['center', '中间'],
    ['bottom', '下方'],
  ])
  const ports = new Map([
    ['context', '项目'],
    ['task', '任务'],
    ['record', '记录'],
  ])
  const names = new Map(
    layout.parts.map((p, i) => {
      const label = labels[i]
      const repeated = labels.indexOf(label) !== labels.lastIndexOf(label)
      const where = areas.get(p.area)
      const prefix = repeated
        ? where && layout.parts.filter(v => v.area === p.area).length === 1
          ? where
          : '第 ' + (i + 1) + ' 项 · '
        : ''
      return [slot(p), prefix + label]
    }),
  )
  const edges = layout.parts.flatMap(p =>
    Object.entries(p.follow ?? {}).map(([port, source]) => ({
      from: { node: slot(source), port },
      to: { node: slot(p), port },
    })),
  )
  edges.push(...(layout.links ?? []))
  return [
    Array.from(names.values()).join(' / '),
    ...layout.parts
      .filter(p => p.binding)
      .map(p => {
        const { field, terms, manual, trigger } = p.binding
        return (
          names.get(slot(p)) +
          ' · ' +
          field +
          ' = ' +
          terms.map(t => t.key + (t.factor === 1 ? '' : ' × ' + t.factor)).join(' + ') +
          (manual.length ? '，手填 ' + manual.join('、') : '') +
          (trigger === 'follow' ? '，首次试算后跟随选择' : '，手动试算')
        )
      }),
    ...edges.map(({ from, to, required }) => {
      const port = name => ports.get(name) ?? name
      const channel = from.port === to.port ? port(from.port) : port(from.port) + ' → ' + port(to.port)
      return (
        (names.get(from.node) ?? '未知位置') +
        ' → ' +
        (names.get(to.node) ?? '未知位置') +
        '（' +
        channel +
        (required ? '，必需' : '') +
        '）'
      )
    }),
  ].join('　·　')
}

export function contextKey(binding) {
  return binding
    ? JSON.stringify([
        binding.dimension ?? 'project',
        binding.source.id,
        binding.source.version,
        binding.id,
      ])
    : ''
}

// A descendant may narrow the inherited set, never widen it. Only expose
// contexts from live, application-level task projections to the editor.
export function contexts(sources) {
  return sources.flatMap(s => {
    const { id, version, subject } = s.entry
    if (s.state !== 'ready' || subject !== 'application') return []
    return (s.contexts ?? []).map(c => ({
      title: c.title,
      sourceTitle: s.entry.title,
      binding: { source: { id, version }, id: c.id },
    }))
  })
}
export function scopeSources(sources, binding, previous = []) {
  if (!binding) return sources
  if (binding.dimension && binding.dimension !== 'project') return []
  const { id, version } = binding.source
  const source = sources.find(
    s =>
      s.entry.subject === 'application' &&
      s.entry.id === id &&
      s.entry.version === version &&
      s.state === 'ready',
  )
  const context = source?.contexts?.find(c => c.id === binding.id)
  if (!context) return []
  const rows = source.rows.filter(row => row.contextId === context.id)
  const old = previous[0]
  if (
    old?.entry === source.entry &&
    old.action === source.action &&
    old.contexts[0].id === context.id &&
    old.contexts[0].title === context.title &&
    old.rows.length === rows.length &&
    rows.every((row, i) => row === old.rows[i])
  )
    return previous
  return [{ ...source, contexts: [context], rows }]
}
