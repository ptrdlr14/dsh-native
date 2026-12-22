import { contexts, contextKey } from './layout-tree.mjs'
import { createBoard } from '../board/board.mjs'
import { suggest } from './selection.mjs'
import { choicesFor, resolveTree } from './flow.mjs'
import * as navigatorView from './navigator.mjs'
import * as detail from './detail.mjs'
import { createStudio, key, part } from './studio-model.mjs'
import { el, button, sourceName, labels } from './elements.mjs'
import { accepts as canFollow, slot, compileFlow, recordSignature } from './views.mjs'
import * as livePanels from './live-panels.mjs'
import * as calendar from './calendar.mjs'
import * as kanban from './kanban.mjs'
import * as instruments from './instruments.mjs'
import { loadRenderers, present } from './presentation.mjs'
import * as statistics from './statistics.mjs'

const renderers = new Map([
  ['instrument.v1', instruments],
  ['snapshot.v1', instruments],
  ['form.v1', livePanels],
  ['collection.v1', livePanels],
  ['record.v1', livePanels],
  ['navigator.v1', navigatorView],
  ['detail.v1', detail],
  ['statistics.v1', statistics],
  ['calendar.v1', calendar],
  ['kanban.v1', kanban],
])
const $ = id => document.getElementById(id)
const preview = location.hash === '#preview' && parent !== window
let proposal,
  previewDefinitions = []
if (preview) {
  document.body.classList.add('preview')
  window.addEventListener('message', event => {
    if (
      event.source !== parent ||
      event.origin !== location.origin ||
      event.data?.type !== 'layout-preview'
    )
      return
    const { layout, definitions = [] } = event.data
    try {
      compileFlow([...definitions, layout], layout.id, () => undefined)
    } catch {
      parent.postMessage('preview-wait', location.origin)
      return
    }
    previewDefinitions = definitions
    proposal = layout
    if (snapshot) draw()
  })
  parent.postMessage('preview-ready', location.origin)
}
const ws = new WebSocket(preview ? '/semantic/v1/preview' : '/semantic/v1/studio')
if (!preview)
  void loadRenderers(() => {
    if (snapshot) draw()
  })
const pending = new Map(),
  memory = new Map()
let serial = 0,
  snapshot,
  filter = '',
  timer,
  draft,
  selected = preview ? '' : location.hash.slice(1)
function request(op, params) {
  return new Promise((resolve, reject) => {
    if (ws.readyState !== WebSocket.OPEN) throw Error('closed')
    const requestId = ++serial
    pending.set(requestId, { resolve, reject })
    ws.send(JSON.stringify({ op, requestId, ...params }))
  })
}
const studio = createStudio(createBoard, request, next => {
  snapshot = next
  draw()
})
// Defer task subscriptions until the selected layout actually needs them.
studio.track([])
const messages = {
  conflict: '内容已更新，请取消后重新打开',
  'not-owner': '控制权属于另一连接，请从发起窗口操作',
  cycle: '组合或联动关系存在循环引用',
  area: '左侧、中间和右侧每个区域最多放一个视图',
  link: '联动类型不匹配或来源已移除，请检查跟随设置',
  'in-use': '其他组合正在引用此定义，请先移除引用',
  depth: '组合最多嵌套六层',
  expansion: '展开后超过 96 项，请减少引用',
  missing: '引用的组合已不存在',
  unavailable: '此能力已撤回',
  retired: '任务已变化，请重新选择',
  limit: '已达到组合数量上限',
  unsupported: '来源不允许这项操作',
}
function tell(msg) {
  $('notice').textContent = msg
  $('notice').hidden = false
  clearTimeout(timer)
  timer = setTimeout(() => ($('notice').hidden = true), 3000)
}
// Explicit handoff to one newly opened workspace. Never send task text via
// the address bar, and never submit a prompt here.
function openDraft(source, row) {
  const target = window.open('/semantic/workspace/#task-draft', '_blank')
  if (!target) return tell('请允许打开工作区窗口')
  const fields = {
    来源: sourceName(source),
    项目: row.context,
    任务: row.title,
    状态: labels[row.status],
    截止日期: row.due,
  }
  function receive(event) {
    if (event.origin !== location.origin || event.source !== target || event.data !== 'draft-ready')
      return
    if (target.location.pathname === '/semantic/workspace/' && target.location.hash === '#task-draft') {
      const scope =
        source.entry.subject === 'application' && row.contextId
          ? { source: part(source.entry), id: row.contextId }
          : undefined
      target.postMessage({ taskDraft: JSON.stringify(fields, null, 2), scope }, location.origin)
    }
    clearTimeout(timer)
    window.removeEventListener('message', receive)
  }
  window.addEventListener('message', receive)
  const timer = setTimeout(() => window.removeEventListener('message', receive), 120000)
}
async function move(source, row, status) {
  try {
    await studio.move(source, row, status)
    tell('任务状态已更新')
  } catch (e) {
    tell(messages[e.message] ?? '更新未确认，请核对任务状态')
  }
}
const templates = () => {
  const groups = new Map((snapshot.templates ?? []).map(t => [t.id, t]))
  for (const { entry, spec } of choices()) {
    if (!spec?.entry?.key) continue
    const id = 'suggested.' + spec.entry.key
    if (!groups.has(id)) groups.set(id, { id, title: spec.entry.title, parts: [], suggested: true })
    groups.get(id).parts.push(part(entry))
  }
  return groups
}
const current = () =>
  templates().get(selected) ?? snapshot.layouts?.layouts.find(l => !l.owner && l.id === selected)
const choices = () =>
  [...snapshot.views.values()].sort(
    (a, b) =>
      (a.spec?.order ?? Infinity) - (b.spec?.order ?? Infinity) || a.entry.id.localeCompare(b.entry.id),
  )
const parts = () =>
  preview
    ? (proposal?.parts ?? [])
    : (current()?.parts ??
      suggest(
        choices().filter(
          item =>
            !item.automatic || !choices().some(v => v.spec?.instrument?.read?.id === item.entry.id),
        ),
      ))
function select(id) {
  if (selected === id) return
  selected = id
  history.replaceState(null, '', location.pathname + (id ? '#' + id : ''))
  for (const instance of memory.values()) instance.panel.remove()
  memory.clear()
}
function draw() {
  const { sources, layouts } = snapshot
  if (layouts && selected && !selected.startsWith('suggested.') && !current()) select('')
  const list = $('layout')
  list.replaceChildren(new Option('全部可用视图', ''))
  for (const t of templates().values()) list.add(new Option(t.title + ' · 推荐', t.id))
  if (selected.startsWith('suggested.') && !current()) list.add(new Option('等待展示方案恢复', selected))
  for (const l of layouts?.layouts ?? []) if (!l.owner) list.add(new Option(l.title, l.id))
  list.value = selected
  $('edit').disabled = $('create').disabled = !layouts || !!(selected && !current())
  const displayed = selected && !current() ? [] : parts()
  studio.track(displayed, preview ? previewDefinitions : undefined)
  const nav = $('sources'),
    grid = $('grid')
  const usesTasks = items =>
    items.some(p =>
      p.layout
        ? usesTasks(definition(p.layout)?.parts ?? [])
        : snapshot.views.get(key(p))?.spec?.requires.includes('tasks.v1'),
    )
  const hasTasks = usesTasks(displayed)
  nav.hidden = !hasTasks
  if (!hasTasks || !sources.some(s => s.entry.ref === filter)) filter = ''
  const active = sources.filter(s => !filter || s.entry.ref === filter)
  const ready = active.filter(s => s.state === 'ready')
  function chip(ref, label) {
    const b = button(label, () => {
      filter = ref
      draw()
    })
    b.setAttribute('aria-pressed', String(filter === ref))
    nav.append(b)
  }
  nav.replaceChildren()
  chip('', '全部任务来源')
  for (const s of sources)
    chip(
      s.entry.ref,
      sourceName(s) +
        ' · ' +
        (s.state === 'ready' ? s.rows.length : s.state === 'loading' ? '…' : '暂不可用'),
    )
  nav.append(
    el(
      'small',
      '',
      '可用范围 · ' +
        ready.length +
        ' 个来源 · ' +
        ready.reduce((n, s) => n + s.rows.length, 0) +
        ' 项任务',
    ),
  )
  if (selected && !current()) {
    grid.replaceChildren(el('p', 'empty', '等待组合定义…'))
    memory.clear()
  } else {
    const root = preview ? proposal : current()
    resolveTree(
      { ...root, id: root?.id ?? 'current', parts: displayed },
      preview ? previewDefinitions : (layouts?.layouts ?? []),
      snapshot.views,
      memory,
      ready,
      snapshot.feeds,
      {
        binding,
        adapters: renderers,
        diagnostics: preview
          ? undefined
          : items => {
              const labels = {
                'missing-trait': '缺少数据能力',
                'unsupported-renderer': '客户端缺少展示器',
                context: '上下文不可用',
                required: '等待必需输入',
                incompatible: '端口不兼容',
                'invalid-input': '输入值不合法',
                'invalid-output': '输出值不合法',
                unavailable: '视图不可用',
              }
              const issues = items.filter(item => item.status !== 'ready')
              $('diagnostics').hidden = !issues.length
              $('issues').replaceChildren(
                ...issues.map(item =>
                  el(
                    'p',
                    '',
                    JSON.parse(item.node).join(' / ') +
                      ' · ' +
                      (labels[item.status] ?? item.status) +
                      (item.missing.length ? ' · ' + item.missing.join('、') : '') +
                      (item.upstream.length
                        ? ' · 上游 ' + item.upstream.map(id => JSON.parse(id).join(' / ')).join('、')
                        : ''),
                  ),
                ),
              )
            },
        panel: p => el('section', p.layout ? 'group' : 'panel'),
      },
    )
    reconcile(grid, memory, displayed, ready)
  }
  if (preview && proposal) {
    const ok =
      [proposal, ...previewDefinitions].every(l =>
        l.parts.every(p =>
          p.layout ? !!definition(p.layout) : renderers.has(snapshot.views.get(key(p))?.spec?.renderer),
        ),
      ) &&
      !sources.some(s => s.state === 'loading') &&
      [...snapshot.feeds.values()].every(f => f.status === 'ready')
    parent.postMessage(ok ? 'preview-rendered' : 'preview-wait', location.origin)
  }
  if ($('editor').open && !$('io').contains(document.activeElement)) editParts()
}
const definition = id =>
  (preview ? previewDefinitions : snapshot.layouts?.layouts)?.find(l => l.id === id)
const suffix = p => (p.instance ? ' · ' + p.instance.slice(0, 8) : '')
const binding = p =>
  JSON.stringify([p.layout ?? snapshot.views.get(key(p))?.entry.ref, contextKey(p.context)])

// Every occurrence owns a child map. A parent reorder keeps its descendants.
// Changes to the referenced definition do not reset unchanged child instances.
function reconcile(grid, memory, ordered, ready, path = [selected]) {
  const { views } = snapshot
  grid.classList.toggle(
    'zoned',
    ordered.some(p => p.area && p.area !== 'auto'),
  )
  grid.querySelector(':scope > .empty')?.remove()
  for (const [index, p] of ordered.entries()) {
    const k = slot(p),
      view = !p.layout && views.get(key(p))
    const instance = memory.get(k)
    const panel = instance.panel
    panel.dataset.part = k
    panel.dataset.area = p.area ?? 'auto'
    if (grid.children[index] !== panel) grid.insertBefore(panel, grid.children[index] ?? null)
    if (p.layout) {
      const def = definition(p.layout)
      const scoped = instance.projection
      if (!instance.head) {
        instance.head = el('div', 'row group-head')
        instance.body = el('div', 'group-body')
        panel.append(instance.head, instance.body)
      }
      const title = p.context
        ? (scoped[0]?.contexts[0]?.title ?? '上下文暂不可用')
        : (def?.title ?? '组合不可用')
      const count = scoped.reduce((n, s) => n + s.rows.length, 0)
      const caption = p.context && def ? def.title + ' · ' + count + ' 项任务' : '继承上层范围'
      if (instance.title !== title || instance.caption !== caption) {
        instance.title = title
        instance.caption = caption
        const label = el('div', 'group-title')
        label.append(el('h2', '', title), el('small', '', caption))
        instance.head.replaceChildren(label)
        if (def && !preview)
          instance.head.append(
            button('编辑副本', () => edit(false, definition(p.layout)), '编辑副本 · ' + title),
          )
      }
      if (!def || (p.context && !scoped.length)) {
        instance.children.clear()
        instance.body.replaceChildren(
          el('p', 'empty', !def ? '等待组合恢复' : '当前筛选或授权没有匹配的上下文，已保留绑定'),
        )
      } else reconcile(instance.body, instance.children, def.parts, scoped, [...path, k])
      continue
    }
    const links = instance.connection
    if (view?.automatic && !links.blocked) {
      const live = studio.bindings(view)
      present(panel, view, live, [...path, k], preview, draw, async (action, input) => {
        try {
          await studio.submit(view, live, action, input)
          tell('已执行')
        } catch (error) {
          tell(messages[error.message] ?? '提交未确认，请先核对最新状态')
        }
      })
      continue
    }
    if (view?.spec?.instrument && !links.blocked && view.spec.renderer === 'instrument.v1') {
      const binding = studio.bindings(view)
      panel.dataset.renderer = view.spec.renderer
      if (present(panel, view, binding, [...path, k], preview, draw)) continue
      instruments.render(panel, view, binding, preview, async input => {
        try {
          await studio.control(view, binding, input)
        } catch (e) {
          tell(messages[e.message] ?? '操作未确认，请核对最新状态')
        }
      })
      continue
    }
    const standalone = view?.spec?.source || view?.spec?.renderer === 'form.v1'
    const total = standalone ? 0 : ready.length
    const matched = standalone ? [] : (links?.matched ?? [])
    const inputs = [
      ...matched.map(s => s.rows),
      ...(links?.outputs ? [links.inputs, links.outputs] : []),
      p.binding && JSON.stringify([p.binding, links?.inputs?.record]),
      links?.task?.row,
      links?.record,
      links?.feed?.status,
      links?.feed?.value,
      standalone ? view : undefined,
      links?.context,
      links?.blocked,
      links?.lost,
      links?.linked,
    ]
    if (
      view?.spec &&
      instance.total === total &&
      instance.inputs?.length === inputs.length &&
      inputs.every((rows, i) => rows === instance.inputs[i])
    )
      continue
    instance.inputs = inputs
    instance.total = view?.spec ? total : undefined
    const head = el('div', 'row')
    panel.replaceChildren(head)
    const unavailableTitle =
      { resource: '实时列表', record: '记录详情', form: '服务操作' }[p.id.split(':')[0]] ?? p.id
    head.append(el('h2', '', view?.entry.title ?? unavailableTitle))
    if (!view?.spec) {
      panel.append(
        el(
          'p',
          'empty',
          !view
            ? '视图暂不可用，已保留位置 · v' + p.version
            : view.failed
              ? '无法读取展示契约'
              : '正在解析视图…',
        ),
      )
      continue
    }
    const { renderer } = view.spec,
      plugin = renderers.get(renderer)
    if (!plugin) {
      panel.append(el('p', 'empty', '此客户端不支持该展示方式'))
      continue
    }
    panel.dataset.renderer = renderer
    if (links.blocked) {
      panel.append(
        el(
          'p',
          'empty',
          links.reason === 'context'
            ? '上下文与当前范围不匹配或不可用'
            : links.reason === 'invalid-input' || links.reason === 'invalid-output'
              ? '组件提供的数据不符合端口类型'
              : links.reason === 'required'
                ? '等待必需的上游输入'
                : links.reason === 'incompatible'
                  ? '输入和输出类型不兼容'
                  : '联动来源暂不可用，请检查选择或视图绑定。',
        ),
      )
      continue
    }
    if (links.custom) {
      const root = el('div', 'live-panel')
      panel.append(root)
      plugin.render({ root, head, view, links, preview, state: instance.local, redraw: draw })
      continue
    }
    if (renderer === 'form.v1' || view.spec.source) {
      const root = el('div', 'live-panel')
      panel.append(root)
      plugin.render({
        root,
        head,
        view,
        links,
        preview,
        retry: () => studio.retry(view.entry.ref),
        choose: row => {
          if (!root.isConnected) return
          links.choose(row)
          draw()
          panel.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true })
        },
        read: edge => studio.related(view, links.record, edge),
        rule: p.binding,
        local: instance.local,
        perform: input => studio.perform(view, input),
      })
      continue
    }
    head.append(el('small', '', matched.length + ' / ' + links.sources.length + ' 个来源适用'))
    if (!matched.length) {
      panel.append(
        el(
          'p',
          'empty',
          !ready.length
            ? '等待可用的任务来源'
            : view.spec.requires.includes('task-context.v1')
              ? '当前来源未提供项目上下文'
              : view.spec.requires.includes('task-due.v1')
                ? '当前来源未提供截止日期'
                : '没有匹配的任务来源',
        ),
      )
      continue
    }
    const content = el('div')
    panel.append(content)
    const redraw = () => {
      if (memory.get(k) === instance) {
        instance.inputs = undefined
        draw()
      }
    }
    try {
      const transition = (source, row, status) => {
        // Resolve the original live source only for a row in this mounted projection.
        const origin = snapshot.sources.find(s => s.entry.ref === source.entry.ref)
        if (!content.isConnected || !matched.includes(source) || !source.rows.includes(row) || !origin)
          return tell(messages.retired)
        return move(origin, row, status)
      }
      const pick = (source, value) => {
        if (!content.isConnected || !links.pick) return
        if (
          source &&
          (!matched.includes(source) ||
            (view.spec.publish === 'task'
              ? !source.rows.includes(value)
              : !source.contexts.some(c => c.id === value)))
        )
          return
        const active = content.contains(document.activeElement)
          ? document.activeElement.dataset.choice
          : undefined
        links.pick(source, value)
        redraw()
        if (active !== undefined)
          panel.querySelector('[data-choice="' + active + '"]')?.focus({ preventScroll: true })
      }
      const ask = (source, row) => {
        if (!preview && content.isConnected && links.task?.row === row && matched.includes(source))
          openDraft(source, row)
      }
      plugin.render({
        root: content,
        sources: matched,
        state: instance.local,
        redraw,
        move: transition,
        links,
        pick,
        ask,
      })
    } catch {
      content.replaceChildren(el('p', 'empty', '此视图暂时无法显示'))
    }
  }
  if (!grid.childElementCount) grid.append(el('p', 'empty', '等待展示插件加载'))
}
function editConnections() {
  const box = $('connections'),
    io = draft.io
  box.replaceChildren()
  const options = side => choicesFor(draft.parts, side, snapshot.views, definition)
  const address = e => JSON.stringify([e.node, e.port])
  const title = (e, side) =>
    options(side).find(o => address(o) === address(e))?.title ?? e.port + '（待恢复）'
  function picker(side, label) {
    const select = el('select')
    select.setAttribute('aria-label', label)
    for (const item of options(side)) select.add(new Option(item.title, address(item)))
    return select
  }
  const ref = select => {
    const [node, port] = JSON.parse(select.value)
    return { node, port }
  }
  for (const side of ['inputs', 'outputs']) {
    const label = side === 'inputs' ? '输入' : '输出'
    for (const [name, port] of Object.entries(io[side])) {
      const row = el('div', 'row')
      row.append(
        el('span', '', label + ' · ' + name + ' ↔ ' + title(port, side)),
        button(
          '移除',
          () => {
            delete io[side][name]
            editConnections()
          },
          '移除' + label + name,
        ),
      )
      box.append(row)
    }
    const row = el('div', 'row'),
      select = picker(side, '公开' + label + '来源'),
      name = el('input')
    name.placeholder = label + '名（英文）'
    name.setAttribute('aria-label', label + '名')
    row.append(
      select,
      name,
      button('公开' + label, () => {
        if (!select.value) return
        const value = name.value.trim() || ref(select).port
        if (!/^[a-z][a-zA-Z0-9_.-]{0,62}$/.test(value) || value in io[side]) {
          $('feedback').textContent = '请使用未占用的英文端口名'
          return
        }
        io[side][value] = ref(select)
        editConnections()
      }),
    )
    box.append(row)
  }
  io.links.forEach((link, i) => {
    const row = el('div', 'row')
    row.append(
      el(
        'span',
        '',
        title(link.from, 'outputs') +
          ' → ' +
          title(link.to, 'inputs') +
          (link.required ? ' · 必需' : ''),
      ),
      button(
        '断开',
        () => {
          io.links.splice(i, 1)
          editConnections()
        },
        '断开联动' + (i + 1),
      ),
    )
    box.append(row)
  })
  const row = el('div', 'row'),
    from = picker('outputs', '上游输出'),
    to = picker('inputs', '下游输入'),
    required = el('input')
  required.type = 'checkbox'
  required.setAttribute('aria-label', '要求输入')
  row.append(
    from,
    el('span', '', '→'),
    to,
    required,
    el('span', '', '必需'),
    button('连接', () => {
      if (!from.value || !to.value) return
      const target = ref(to)
      io.links = io.links.filter(link => address(link.to) !== address(target))
      const item = draft.parts.find(p => slot(p) === target.node)
      if (item?.follow) delete item.follow[target.port]
      io.links.push({ from: ref(from), to: target, ...(required.checked ? { required: true } : {}) })
      editParts()
    }),
  )
  box.append(row)
}

function editRecord(block, p) {
  const target = snapshot.views.get(key(p)).spec
  const numbers = props =>
    Object.entries(props ?? {}).filter(([, f]) => ['integer', 'number'].includes(f.type))
  const sources = draft.parts.filter(
    q => !q.layout && snapshot.views.get(key(q))?.spec?.renderer === 'collection.v1',
  )
  if (!numbers(target.input?.properties).length || !sources.length) return
  function select(title, options, value) {
    const field = el('select')
    field.setAttribute('aria-label', title)
    for (const [id, label] of options) field.add(new Option(label, id))
    if (value !== undefined) field.value = value
    return field
  }
  const previous = draft.io.links.find(l => l.to.node === slot(p) && l.to.port === 'record')
  const source = select(
    '记录来源',
    [
      ['', '选择记录来源'],
      ...sources.map(q => [slot(q), snapshot.views.get(key(q)).entry.title + suffix(q)]),
    ],
    previous?.from.node,
  )
  const body = el('div', 'row')
  function detach() {
    delete p.binding
    draft.io.links = draft.io.links.filter(l => l !== previous)
  }
  function render() {
    body.replaceChildren()
    const view = sources.find(q => slot(q) === source.value)
    if (!view) return
    const spec = snapshot.views.get(key(view)).spec
    const names = props => numbers(props).map(([k, f]) => [k, f.description ?? k])
    const targetField = select('填入参数', names(target.input.properties), p.binding?.field)
    body.append(targetField)
    const terms = [0, 1, 2].map(i => {
      const old = p.binding?.terms[i]
      const key = select('字段 ' + (i + 1), [['', '选择字段'], ...names(spec.rowFields)], old?.key)
      const factor = select(
        '倍率 ' + (i + 1),
        [1, 0.001, 0.01, 0.1, 10, 100, 1000].map(n => [String(n), '× ' + n]),
        old?.factor,
      )
      body.append(key, factor)
      return { key, factor }
    })
    const trigger = select(
      '触发方式',
      [
        ['manual', '手动读取'],
        ['follow', '首次读取后跟随选择'],
      ],
      p.binding?.trigger,
    )
    body.append(
      trigger,
      button('应用换算', () => {
        const field = targetField.value
        const rule = {
          source: view.id,
          field,
          manual: Object.keys(target.input.properties).filter(k => k !== field),
          trigger: trigger.value,
          terms: terms
            .filter(t => t.key.value)
            .map(t => ({ key: t.key.value, factor: Number(t.factor.value) })),
        }
        const signature = recordSignature(spec, target, rule)
        if (!signature) {
          $('feedback').textContent = '请选择不重复的数字字段'
          return
        }
        detach()
        p.binding = { ...rule, signature }
        draft.io.links.push({
          from: { node: slot(view), port: 'record' },
          to: { node: slot(p), port: 'record' },
          required: true,
        })
        $('feedback').textContent = '换算已应用到草稿'
        editParts()
      }),
    )
  }
  source.onchange = render
  block.append(source, body)
  if (p.binding)
    block.append(
      button('移除换算', () => {
        const old = slot(p)
        detach()
        // Explicitly replace the bound form. Older editors cannot accidentally clear it.
        p.instance = crypto.randomUUID()
        for (const endpoint of [
          ...draft.io.links.flatMap(l => [l.from, l.to]),
          ...Object.values(draft.io.inputs),
          ...Object.values(draft.io.outputs),
        ])
          if (endpoint.node === old) endpoint.node = slot(p)
        editParts()
      }),
    )
  render()
}

function editParts() {
  editConnections()
  const box = $('parts'),
    add = $('add')
  box.replaceChildren()
  add.replaceChildren()
  draft.parts.forEach((p, index) => {
    const row = el('div', 'row'),
      label = p.layout
        ? (definition(p.layout)?.title ?? '组合已移除')
        : (snapshot.views.get(key(p))?.entry.title ?? p.id + '（待恢复）')
    row.append(el('span', '', label + suffix(p)))
    for (const [name, delta] of [
      ['上移', -1],
      ['下移', 1],
    ]) {
      const b = button(
        name,
        () => {
          draft.parts.splice(index + delta, 0, ...draft.parts.splice(index, 1))
          editParts()
        },
        name + label,
      )
      b.disabled = index + delta < 0 || index + delta >= draft.parts.length
      row.append(b)
    }
    row.append(
      button(
        '移除',
        () => {
          draft.parts.splice(index, 1)
          for (const other of draft.parts) {
            for (const [type, target] of Object.entries(other.follow ?? {}))
              if (slot(target) === slot(p)) delete other.follow[type]
            if (other.follow && !Object.keys(other.follow).length) delete other.follow
          }
          draft.io.links = draft.io.links.filter(l => l.from.node !== slot(p) && l.to.node !== slot(p))
          for (const side of ['inputs', 'outputs'])
            for (const [name, endpoint] of Object.entries(draft.io[side]))
              if (endpoint.node === slot(p)) delete draft.io[side][name]
          editParts()
        },
        '移除' + label,
      ),
    )
    const block = el('div', 'editor-item')
    block.append(row)
    if (!p.layout && snapshot.views.get(key(p))?.spec.renderer === 'form.v1') editRecord(block, p)
    if (p.layout || snapshot.views.get(key(p))?.spec?.requires.includes('tasks.v1')) {
      const select = el('select')
      select.setAttribute('aria-label', '上下文 ' + (index + 1))
      select.add(new Option('继承上层范围', ''))
      const options = contexts(snapshot.sources)
      for (const option of options)
        select.add(new Option(option.sourceTitle + ' · ' + option.title, contextKey(option.binding)))
      const value = contextKey(p.context)
      if (value && !options.some(o => contextKey(o.binding) === value))
        select.add(new Option('原上下文暂不可用', value))
      select.value = value
      select.onchange = () => {
        if (!select.value) delete p.context
        else {
          const match = options.find(o => contextKey(o.binding) === select.value)
          if (match) p.context = match.binding
        }
      }
      block.append(select)
    }
    if (!p.layout) {
      const area = el('select')
      area.setAttribute('aria-label', label + ' · 桌面位置')
      for (const [k, v] of Object.entries({
        auto: '自动排列',
        left: '左侧',
        center: '中间',
        right: '右侧',
        bottom: '下方',
      }))
        area.add(new Option('位置 · ' + v, k))
      area.value = p.area ?? 'auto'
      area.onchange = () => {
        if (area.value === 'auto') delete p.area
        else p.area = area.value
      }
      block.append(area)
      const accepts = snapshot.views.get(key(p))?.spec?.accept ?? []
      for (const type of ['context', 'task', 'record']) {
        if (!accepts.includes(type) && !p.follow?.[type]) continue
        const input = el('select')
        const labelText = { context: '项目', task: '任务', record: '记录' }[type]
        input.setAttribute('aria-label', label + ' · 跟随' + labelText)
        input.add(new Option(labelText + ' · 不跟随', ''))
        const options = draft.parts.filter(
          other =>
            !other.layout &&
            other !== p &&
            canFollow(snapshot.views.get(key(p))?.spec, snapshot.views.get(key(other))?.spec, type),
        )
        for (const item of options)
          input.add(
            new Option(
              labelText + ' · 跟随' + snapshot.views.get(key(item)).entry.title + suffix(item),
              slot(item),
            ),
          )
        if (p.follow?.[type]) {
          const value = slot(p.follow[type])
          if (!options.some(o => slot(o) === value))
            input.add(new Option(labelText + ' · 原来源暂不可用', value))
          input.value = value
        }
        input.onchange = () => {
          const target = options.find(o => slot(o) === input.value)
          if (target) {
            draft.io.links = draft.io.links.filter(
              link => link.to.node !== slot(p) || link.to.port !== type,
            )
            ;(p.follow ??= {})[type] = {
              ...part(target),
              ...(target.instance && { instance: target.instance }),
            }
            editConnections()
          } else if (!input.value && p.follow) {
            delete p.follow[type]
            if (!Object.keys(p.follow).length) delete p.follow
          }
        }
        block.append(input)
      }
    }
    box.append(block)
  })
  for (const { entry } of choices())
    add.append(
      button('＋ ' + entry.title, () => {
        draft.parts.push({ ...part(entry), instance: crypto.randomUUID() })
        editParts()
      }),
    )
  const nested = $('nested')
  nested.replaceChildren()
  for (const l of snapshot.layouts?.layouts ?? []) {
    if (l.owner || l.id === draft.id) continue
    nested.append(
      button('＋ ' + l.title, () => {
        draft.parts.push({ layout: l.id, instance: crypto.randomUUID() })
        editParts()
      }),
    )
  }
  $('nest-label').hidden = !nested.childElementCount
  $('save').disabled = draft.busy || !draft.parts.length || draft.parts.length > 12
  $('remove').hidden = !draft.id || draft.nested
  $('remove').disabled = draft.busy
}
function edit(clone, old = current()) {
  $('shared').hidden = !old?.owner
  draft = {
    id: clone || old?.suggested ? undefined : old?.id,
    revision: snapshot.layouts.revision,
    parts: structuredClone(old?.parts ?? parts()),
    io: structuredClone({
      inputs: old?.inputs ?? {},
      outputs: old?.outputs ?? {},
      links: old?.links ?? [],
    }),
    nested: !!old && !clone && old.id !== selected,
    busy: false,
  }
  $('name').value = (old?.title ?? '我的工作台') + (clone && old ? ' 副本' : '')
  $('feedback').textContent = ''
  editParts()
  $('editor').showModal()
}
async function commit(remove) {
  const item = draft
  if (item.busy) return
  const title = $('name').value.trim()
  if (!remove && !title) {
    $('feedback').textContent = '请输入组合名称'
    return
  }
  if (remove && !confirm('删除此组合？')) return
  item.busy = true
  editParts()
  try {
    const { id, revision } = item
    const result = await studio.commit(
      remove ? 'remove' : 'save',
      remove
        ? { id, revision }
        : {
            id,
            revision,
            title,
            parts: item.parts,
            ...Object.fromEntries(Object.entries(item.io).filter(([, v]) => Object.keys(v).length)),
          },
    )
    if (item !== draft) return
    if (!item.nested) select(remove ? '' : result.id)
    $('editor').close()
    draw()
    tell(remove ? '组合已删除' : '组合已保存')
  } catch (e) {
    if (item !== draft) return
    $('feedback').textContent = messages[e.message] ?? '保存未确认，请检查连接和最新组合'
    item.busy = false
    editParts()
  }
}
$('layout').onchange = e => {
  select(e.target.value)
  draw()
}
$('edit').onclick = () => edit(false)
$('create').onclick = () => edit(true)
$('save').onclick = () => commit(false)
$('remove').onclick = () => commit(true)
$('cancel').onclick = () => $('editor').close()
$('retry').onclick = () => location.reload()
ws.onopen = () => ws.send(JSON.stringify({ op: 'hello' }))
ws.onmessage = ({ data }) => {
  const frame = JSON.parse(data)
  if (frame.type === 'renderers' && !preview) {
    void loadRenderers(() => {
      if (snapshot) draw()
    }, frame.paths)
    return
  }
  if (frame.type === 'pair') {
    $('hint').textContent = '在本机 Fork 目录批准工作区配对。授权包含会话、任务和配置读写，两分钟有效。'
    $('code').textContent = 'NATIVE_PORT=' + location.port + ' pnpm semantic pair ' + frame.code
  } else if (frame.type === 'ready') {
    $('pair').hidden = true
    $('app').hidden = false
    $('status').textContent = '已连接'
    studio.start().catch(() => ws.close())
  } else if (frame.type === 'result') {
    pending.get(frame.requestId)?.resolve(frame)
    pending.delete(frame.requestId)
  } else {
    try {
      studio.event(frame)
    } catch {
      ws.close()
    }
  }
}
ws.onclose = () => {
  studio.stop()
  for (const p of pending.values()) p.reject(Error('closed'))
  pending.clear()
  $('editor').close()
  memory.clear()
  $('grid').replaceChildren()
  $('sources').replaceChildren()
  $('layout').replaceChildren()
  $('app').hidden = true
  $('status').textContent = '已断开'
  $('pair').hidden = $('retry').hidden = false
  $('hint').textContent = '连接已断开，请重新连接并核对最近的操作。'
  $('code').textContent = ''
}
