// One user-selected value fills one input. No saved values, refs, scripts or automatic invocation.
const scalar = new Set(['string', 'number', 'integer', 'boolean'])
const storageKey = 'semantic.action-links.v1'
function el(tag, content = '', cls = '') {
  const e = document.createElement(tag)
  e.className = cls
  e.textContent = content
  return e
}
function labelled(name, control) {
  const l = el('label', name)
  l.append(control)
  return l
}
function readLinks() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
    return new Map(Array.isArray(saved) ? saved : [])
  } catch {
    return new Map()
  }
}
function same(a, b) {
  return !!a && !!b && ['from', 'collection', 'value', 'input'].every(k => a[k] === b[k])
}
export function scalarControl(input, name) {
  const field = input.properties[name]
  if (!scalar.has(field.type)) return undefined
  const options = field.enum ?? (field.type === 'boolean' ? [true, false] : null)
  const control = el(options ? 'select' : 'input')
  if (options) {
    control.add(new Option('请选择', ''))
    for (const value of options)
      control.add(
        new Option(typeof value === 'boolean' ? (value ? '是' : '否') : String(value), String(value)),
      )
  } else if (field.type !== 'string') {
    control.type = 'number'
    control.step = field.type === 'integer' ? '1' : 'any'
    if (Number.isFinite(field.minimum)) control.min = String(field.minimum)
    if (Number.isFinite(field.maximum)) control.max = String(field.maximum)
  }
  control.name = name
  control.required = input.required?.includes(name) ?? false
  control.placeholder = field.description ?? name
  return control
}
export function readForm(input, fields) {
  const data = Object.create(null)
  for (const [name, c] of fields) {
    if (!c.required && !c.value) continue
    const type = input.properties[name].type
    data[name] = type === 'string' ? c.value : type === 'boolean' ? c.value === 'true' : Number(c.value)
  }
  return data
}
export function possibleLinks(actions, target) {
  const choices = []
  for (const item of actions) {
    if (item === target) continue
    const { method, output } = item.contract
    const collections =
      output.type === 'array' ? [['', output]] : Object.entries(output.properties ?? {})
    for (const [collection, type] of collections) {
      if (type.type !== 'array' || type.items?.type !== 'object') continue
      for (const [value, schema] of Object.entries(type.items.properties ?? {})) {
        if (!scalar.has(schema.type)) continue
        for (const [input, field] of Object.entries(target.contract.input.properties ?? {})) {
          if (field.type !== schema.type) continue
          choices.push({ from: method, collection, value, input })
        }
      }
    }
  }
  return choices
}

// Render scalar fields without treating any value (including configuration
// documents and labels) as markup. Complex values remain available as JSON.
export function renderOutput(container, value, hints) {
  container.replaceChildren()
  const names = hints?.fields ?? {}
  const label = (key, schema) => {
    const title = schema?.properties?.[key]?.description
    return Object.hasOwn(names, key) ? names[key] : title && title.length <= 40 ? title : key
  }
  const scalar = value =>
    typeof value === 'boolean' ? (value ? '是' : '否') : value === null ? '—' : String(value)
  const record = (item, schema) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      container.append(el('p', scalar(item)))
      return
    }
    const fields = el('dl', '', 'result-fields')
    for (const [key, v] of Object.entries(item)) {
      if (v !== null && typeof v === 'object') continue
      fields.append(el('dt', label(key, schema)), el('dd', scalar(v)))
    }
    if (fields.childElementCount) container.append(fields)
  }
  function rows(items, title, schema) {
    container.append(
      el('strong', (title ? label(title, hints?.output) + ' · ' : '') + items.length + ' 项'),
    )
    if (!items.length) container.append(el('small', '列表为空'))
    const initial = items[0]
    const columns =
      initial && typeof initial === 'object' && !Array.isArray(initial) ? Object.keys(initial) : []
    const tabular =
      columns.length > 0 &&
      columns.length <= 5 &&
      items.every(
        item =>
          item &&
          typeof item === 'object' &&
          Object.keys(item).length === columns.length &&
          columns.every(
            key => Object.hasOwn(item, key) && (item[key] === null || typeof item[key] !== 'object'),
          ),
      )
    const table = el('table', '', 'read-table')
    if (tabular) {
      const header = table.createTHead().insertRow()
      for (const key of columns) header.append(el('th', label(key, schema?.items)))
      table.createTBody()
      container.append(table)
    }
    let offset = 0
    const next = el('button', '显示更多')
    next.type = 'button'
    const show = () => {
      next.remove()
      for (const item of items.slice(offset, offset + 10)) {
        if (tabular) {
          const row = table.tBodies[0].insertRow()
          for (const key of columns) row.insertCell().textContent = scalar(item[key])
        } else record(item, schema?.items)
      }
      offset += 10
      if (items.length > offset) container.append(next)
    }
    next.onclick = show
    show()
  }
  if (Array.isArray(value)) rows(value, null, hints?.output)
  else {
    record(value, hints?.output)
    if (value && typeof value === 'object') {
      for (const [key, field] of Object.entries(value)) {
        const schema = hints?.output?.properties?.[key]
        if (Array.isArray(field)) rows(field, key, schema)
        else if (field && typeof field === 'object') {
          container.append(el('strong', label(key, hints?.output)))
          record(field, schema)
        }
      }
    }
  }
  const raw = el('details')
  raw.open = !container.childElementCount
  raw.append(el('summary', '原始结果'), el('pre', JSON.stringify(value, null, 2), 'action-output'))
  container.append(raw)
  container.hidden = false
}

export function actionBrowser(request, box, visible) {
  let refs = '',
    generation = 0,
    entries = [],
    actions = [],
    loading = false
  const links = readLinks()
  function sync(catalog) {
    const next = catalog.filter(
      e => e.subject === 'application' && e.implements.includes('typert-action.v1'),
    )
    const signature = next.map(e => e.ref).join('/')
    if (refs === signature) return
    refs = signature
    entries = next
    const token = ++generation
    const previous = new Map(actions.map(a => [a.ref, a]))
    actions = []
    loading = !!next.length
    if (visible()) show()
    if (!next.length) return
    Promise.all(
      next.map(async entry => {
        if (previous.has(entry.ref)) return previous.get(entry.ref)
        const { contract } = await request('describe', { ref: entry.ref })
        return { ...entry, contract }
      }),
    )
      .then(found => {
        if (generation !== token) return
        actions = found
        loading = false
        if (visible()) show()
      })
      .catch(() => {
        if (generation !== token) return
        loading = false
        if (visible()) show()
      })
  }
  function show() {
    if (!visible()) return
    const title = el('h1', '服务操作')
    const intro = el(
      'p',
      '从当前获准的服务生成表单。读取列表后，可以选择一项填入另一个操作，执行前可检查参数。',
    )
    const grid = el('div', '', 'action-cards')
    box.replaceChildren(title, intro, grid)
    if (!actions.length) {
      grid.append(
        el(
          'p',
          loading
            ? '正在读取契约…'
            : entries.length
              ? '读取契约失败，请重新连接'
              : '暂无已授权的服务操作',
        ),
      )
      return
    }
    const byId = new Map(actions.map(a => [a.contract.method, a]))
    const refresh = []
    for (const a of actions) {
      const { method, input, hints, description, origin, traits = [] } = a.contract
      const card = el('section', '', 'box stack action-card')
      const spec = el('details')
      const docs = el('p', description)
      spec.append(el('summary', '查看接口说明'), el('code', method), docs)
      const originBadges = el('div', '', 'action-origin')
      originBadges.append(
        el(
          'span',
          { authored: '作者声明', overlay: '插件增强', generated: '自动生成' }[origin] ?? '自动生成',
          origin,
        ),
      )
      for (const trait of traits) originBadges.append(el('code', trait))
      card.append(originBadges, el('h2', a.title), spec)
      const form = el('form', '', 'stack')
      const fields = new Map()
      let supported = true
      for (const [name, field] of Object.entries(input.properties)) {
        if (!scalar.has(field.type)) {
          supported = false
          break
        }
        const control = scalarControl(input, name)
        if (a.draft?.has(name)) control.value = a.draft.get(name)
        control.oninput = () => {
          ;(a.draft ??= new Map()).set(name, control.value)
          resetOutput()
        }
        fields.set(name, control)
        form.append(labelled(hints?.fields?.[name] ?? name, control))
      }
      grid.append(card)
      if (!supported) {
        card.append(el('p', '当前客户端不支持此输入类型'))
        continue
      }
      const submit = el('button', '执行', 'main')
      const status = el('small', fields.size ? '请填写参数' : '无需参数')
      const result = el('div', '', 'action-results')
      result.hidden = !Object.hasOwn(a, 'result')
      if (!result.hidden) renderOutput(result, a.result, hints)
      function resetOutput() {
        delete a.result
        result.replaceChildren()
        result.hidden = true
        status.textContent = '参数已修改，请重新执行'
        for (const update of refresh) update()
      }
      form.append(submit)
      card.append(form, status, result)
      const choices = possibleLinks(actions, a)
      const suggestion = hints?.selection
      if (fields.size && (choices.length || links.has(method) || suggestion)) {
        const link = el('div', '', 'stack action-link')
        const select = el('select')
        select.setAttribute('aria-label', '关联输入 · ' + a.title)
        select.add(new Option('手工填写', ''))
        for (const [i, c] of choices.entries()) {
          const prefix = c.collection ? c.collection + '.' : ''
          select.add(
            new Option(byId.get(c.from).title + ' · ' + prefix + c.value + ' → ' + c.input, String(i)),
          )
        }
        const configured = links.has(method) ? links.get(method) : suggestion
        const index = choices.findIndex(c => same(c, configured))
        if (index >= 0) select.value = String(index)
        const info = el('small')
        const values = el('div', '', 'flex')
        link.append(labelled('从列表选择', select), info, values)
        const reset = el('button', '使用推荐关联')
        reset.type = 'button'
        const suggested = choices.findIndex(c => same(c, suggestion))
        if (suggested >= 0) {
          reset.hidden = !links.has(method)
          reset.onclick = () => {
            links.delete(method)
            select.value = String(suggested)
            reset.hidden = true
            resetOutput()
            try {
              localStorage.setItem(storageKey, JSON.stringify([...links]))
            } catch {
              status.textContent = '关联仅本页有效'
            }
          }
          link.append(reset)
        }
        card.insertBefore(link, form)
        function update() {
          values.replaceChildren()
          const selected = choices[select.value]
          const saved = links.has(method) ? links.get(method) : suggestion
          if (!selected) {
            info.textContent = saved ? '原关联暂不可用，已保留配置' : '也可使用其他服务返回的同类型字段'
            return
          }
          const source = byId.get(selected.from)
          const rows = selected.collection ? source.result?.[selected.collection] : source.result
          const label = same(suggestion, selected) ? suggestion.label : null
          if (!Array.isArray(rows)) {
            info.textContent = '请先执行「' + source.title + '」'
            return
          }
          info.textContent = (links.has(method) ? '本机关联' : '推荐关联') + ' · 点击填入，确认后再执行'
          for (const row of rows.slice(0, 100)) {
            if (!row || !Object.hasOwn(row, selected.value)) continue
            const value = row[selected.value]
            if (!['string', 'number', 'boolean'].includes(typeof value)) continue
            const choice = el(
              'button',
              label && Object.hasOwn(row, label) ? String(row[label]) : String(value),
            )
            choice.type = 'button'
            choice.onclick = () => {
              if (a.pending) return
              const control = fields.get(selected.input)
              control.value = String(value)
              a.draft?.delete(selected.input)
              const position = Array.from(values.children).indexOf(choice)
              resetOutput()
              values.children[position]?.setAttribute('aria-pressed', 'true')
              status.textContent = '已填入，请核对后执行'
              control.focus()
            }
            values.append(choice)
          }
        }
        select.onchange = () => {
          links.set(method, choices[select.value] ?? null)
          reset.hidden = false
          resetOutput()
          try {
            localStorage.setItem(storageKey, JSON.stringify([...links]))
          } catch {
            status.textContent = '关联仅本页有效'
          }
          update()
        }
        refresh.push(update)
      }
      form.onsubmit = async e => {
        e.preventDefault()
        if (a.pending) return
        const data = readForm(input, fields)
        submit.disabled = true
        for (const field of fields.values()) field.disabled = true
        a.pending = true
        status.textContent = '正在执行…'
        delete a.result
        result.hidden = true
        result.textContent = ''
        for (const update of refresh) update()
        try {
          const response = await request('invoke', { ref: a.ref, input: data })
          if (!actions.includes(a)) return
          a.result = response
          if (!card.isConnected) {
            if (visible()) show()
            return
          }
          renderOutput(result, response, hints)
          status.textContent = '执行完成'
          for (const update of refresh) update()
        } catch (error) {
          status.textContent = error.message
        } finally {
          a.pending = false
          submit.disabled = false
          for (const field of fields.values()) field.disabled = false
        }
      }
    }
    for (const update of refresh) update()
  }
  return { show, sync }
}
