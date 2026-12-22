// A resource reader knows only the projected contracts, never a service name.
function node(tag, text = '', cls = '') {
  const el = document.createElement(tag)
  el.className = cls
  el.textContent = text
  return el
}
export function fields(record, labels = {}) {
  const dl = node('dl')
  for (const [key, value] of Object.entries(record)) {
    const display =
      typeof value === 'boolean'
        ? value
          ? '是'
          : '否'
        : typeof value === 'string'
          ? value
          : JSON.stringify(value, null, 2)
    dl.append(
      node('dt', Object.hasOwn(labels, key) ? labels[key] : key),
      node('dd', display, display.includes('\n') ? 'multiline' : ''),
    )
  }
  return dl
}
export function resourceBrowser(request, observe, box) {
  let entries = [],
    current,
    signature
  const title = node('div', '', 'live-title')
  const choice = node('select')
  choice.setAttribute('aria-label', '资源集合')
  title.append(node('h1', '实时资源'), choice)
  const info = node('div', '', 'live-origin'),
    grid = node('div', '', 'live-grid')
  function detach() {
    const old = current
    current = undefined
    old?.release?.()
    grid.replaceChildren()
    info.replaceChildren()
  }
  function close() {
    detach()
    signature = undefined
    entries = []
    choice.replaceChildren()
  }
  function retry(state) {
    if (current !== state) return
    state.release?.()
    const button = node('button', '重新订阅', 'main')
    button.onclick = () => open(state.entry)
    grid.replaceChildren()
    info.replaceChildren(node('span', '资源更新已中断，请重新读取当前快照。'), button)
  }
  function show(state, snapshot) {
    if (current !== state) return
    if (snapshot === undefined) return retry(state)
    const { resource: spec, relations, fields: labels } = state.contract
    const rows = spec.collection ? snapshot[spec.collection] : snapshot
    const row = rows.find((r) => r[spec.key] === state.selected)
    if (!row) state.selected = undefined
    info.replaceChildren(
      node('span', '● 已订阅', 'live-status'),
      node('code', spec.kind),
      node('span', rows.length + ' 条记录 · 已更新 ' + state.changes + ' 次'),
    )
    const list = node('div', '', 'stack box')
    list.append(node('h2', state.entry.title))
    if (!rows.length) list.append(node('p', '当前集合为空'))
    const detail = node('section', '', 'stack box live-detail')
    function select(item) {
      state.selected = item[spec.key]
      for (const button of list.querySelectorAll('button'))
        button.setAttribute('aria-pressed', String(button.dataset.id === state.selected))
      detail.replaceChildren(node('h2', item[spec.label] ?? state.selected), fields(item, labels))
      const result = node('div')
      for (const link of relations) {
        const button = node('button', link.title + ' →', 'main relation')
        button.onclick = async () => {
          const requestId = ++state.requestId
          const active = () => current === state && requestId === state.requestId && button.isConnected
          button.disabled = true
          result.replaceChildren(node('p', '读取中…'))
          try {
            const target = await request('describe', { ref: link.ref })
            if (!active()) return
            const response = await request('invoke', {
              ref: link.ref,
              input: { [link.input]: item[link.field] },
            })
            if (!active()) return
            result.className = 'relation-output'
            result.replaceChildren(
              node('b', link.title),
              fields(response, target.contract.hints?.fields),
            )
          } catch (error) {
            if (active()) result.replaceChildren(node('p', error.message))
          } finally {
            button.disabled = false
          }
        }
        detail.append(button)
      }
      if (!relations.length) detail.append(node('p', '当前没有可用的关联操作'))
      detail.append(result)
    }
    const focused = grid.contains(document.activeElement) ? document.activeElement.dataset.id : undefined
    for (const item of rows) {
      const id = item[spec.key]
      const button = node('button', '', 'live-row')
      button.dataset.id = id
      button.setAttribute('aria-pressed', 'false')
      button.append(node('b', item[spec.label] ?? id), node('small', id))
      button.onclick = () => select(item)
      list.append(button)
    }
    if (row) select(row)
    else
      detail.append(node('h2', '记录详情'), node('p', '选择一条记录查看字段。关联操作仅在点击后执行。'))
    grid.replaceChildren(list, detail)
    if (focused)
      Array.from(list.querySelectorAll('button'))
        .find((b) => b.dataset.id === focused)
        ?.focus({ preventScroll: true })
  }
  async function open(entry) {
    detach()
    if (!entry) {
      info.append(node('p', '暂无可用资源。已授权的集合出现后，会在这里自动显示。'))
      return
    }
    const state = (current = { entry, changes: -1, requestId: 0 })
    info.append(node('span', '正在订阅…'))
    try {
      const { contract } = await request('describe', { ref: entry.ref })
      if (current !== state) return
      state.contract = contract
      const release = await observe(entry.ref, (value) => {
        state.changes++
        show(state, value)
      })
      if (current !== state) release()
      else state.release = release
    } catch {
      retry(state)
    }
  }
  choice.onchange = () => open(entries.find((e) => e.ref === choice.value))
  function sync(catalog) {
    const relevant = catalog.filter(
      (e) =>
        e.subject === 'application' &&
        e.implements.some((t) => t === 'typert-resource.v1' || t === 'typert-action.v1'),
    )
    const next = relevant.map((e) => e.ref).join('/')
    if (signature === next) return
    signature = next
    entries = relevant.filter(
      (e) => e.kind === 'resource' && e.implements.includes('typert-resource.v1'),
    )
    choice.replaceChildren(...entries.map((e) => new Option(e.title, e.ref)))
    choice.hidden = entries.length < 2
    const target = entries.find((e) => e.id === current?.entry.id) ?? entries[0]
    if (target) choice.value = target.ref
    box.replaceChildren(title, info, grid)
    void open(target)
  }
  return { sync, close }
}
