const $ = (s) => document.querySelector(s)
const names = { web: 'Web 浏览器', tui: 'Rust 终端', macos: 'macOS 原生窗口' }
const statuses = {
  background: '后台',
  waiting: '等待上报',
  behind: '等待绘制',
  settled: '已绘制',
  expired: '上报过期',
  mounted: '已挂载',
  empty: '无内容',
  unmatched: '无匹配插槽',
  'off-page': '页面未选中',
  inactive: '插件未激活',
  unmounted: '未挂载',
  disabled: '当前禁用',
  missing: '缺少绑定',
}
const fields = {
  messages: '消息数',
  pending: '等待回复',
  hasError: '发生错误',
  model: '模型',
  completed: '已完成',
  inProgress: '进行中',
  collapsed: '清单折叠',
  total: '任务总数',
  'notif-toggle': '通知',
  'theme-value': '主题',
  'lang-value': '语言',
  'vol-bar': '音量',
}
const icons = {
  web: '<rect x="2" y="4" width="20" height="16" rx="3"/><path d="M2 9h20M6 6.5h.3M9 6.5h.3"/>',
  tui: '<path d="m4 6 6 6-6 6m8 0h8"/>',
  macos: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8m-4-4v4"/>',
}
const esc = (value) =>
  String(value ?? '—').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const code = (v) => '<code>' + esc(v) + '</code>'
const tag = (v, color = '') => '<span class="tag ' + color + '">' + esc(v) + '</span>'
const panel = (title, extra, inner, css = '') =>
  '<div class="panel ' +
  css +
  '"><div class="head"><h2>' +
  esc(title) +
  '</h2>' +
  extra +
  '</div>' +
  inner +
  '</div>'
const pad = (inner) => '<div class="pad">' + inner + '</div>'
const empty = (text) => '<div class="empty">' + esc(text) + '</div>'
const header = (t) => '<div class="sectionTitle">' + esc(t) + '</div>'
const rows = (entries) =>
  '<dl>' + entries.map(([k, v]) => '<dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd>').join('') + '</dl>'
const item = (type, key, label, sub, right = '', selected = false) =>
  `<button class="item ${selected ? 'selected' : ''}" data-${type}="${esc(key)}"><div class="between"><b>${esc(label)}</b>${right}</div><small>${esc(sub)}</small></button>`
const stack = (...content) => '<div class="stack">' + content.join('') + '</div>'
const badge = (p) => tag(p.state, p.state === 'ACTIVE' ? 'green' : p.state === 'FAILED' ? 'amber' : '')
const labels = { pages: '页面检查', plugins: '插件依赖', actions: '动作目录', events: '生命周期' }
labels.semantic = '语义会话'
let tab = location.hash === '#semantic' ? 'semantic' : 'pages',
  surfaceId,
  browseId,
  nodeId,
  pluginId,
  actionId,
  paused = false,
  data,
  last = '',
  compact = true
function clients() {
  const all = data.surfaces
  if (!all.some((s) => s.id === surfaceId))
    surfaceId = (all.find((s) => s.sample?.platform === 'web') ?? all[0])?.id
  $('#clients').innerHTML =
    all
      .map((s) => {
        const m = s.sample,
          platform = m?.platform,
          ok = s.status === 'settled'
        return `<button data-client="${esc(s.id)}" class="client ${surfaceId === s.id ? 'selected' : ''}">
      <span class="between"><span class="row"><span class="icon ${esc(platform)}"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.7">${icons[platform] ?? icons.web}</svg></span>
      <span><b>${esc(names[platform] ?? '客户端')}</b> <span class="small">${m ? esc(m.width + '×' + m.height + (platform === 'tui' ? ' cells' : platform === 'macos' ? ' pt' : ' px')) : ''}</span></span></span>
      ${tag((statuses[s.status] ?? s.status) + ' ' + (m?.revision ?? '–') + '/' + s.sent, ok ? 'green' : 'amber')}</span>
      <span class="between"><span class="stat"><small>焦点</small>${code(m?.focus)}</span><span class="stat"><small>可见</small>${code(ok ? m?.visible.length : null)}</span><span class="stat"><small>输入长度</small>${code(m?.composerLength)}</span></span></button>`
      })
      .join('') ||
    '<div class="panel full">' + empty('还没有渲染客户端。请在另一个窗口打开应用。') + '</div>'
  return all.find((s) => s.id === surfaceId)
}

function pages(ui, client) {
  const page = ui.pages.find((p) => p.id === (browseId ?? ui.page)) ?? ui.pages.find((p) => p.selected)
  const node = ui.nodes.find((n) => n.id === nodeId)
  const frame = client?.status === 'settled' ? client.sample : null
  const directory = panel(
    '页面目录',
    tag(ui.pages.length),
    '<div class="list">' +
      ui.pages
        .map((p) =>
          item(
            'page',
            p.id,
            p.title,
            p.id + '  ·  #' + p.owner.uid,
            p.selected ? tag('当前', 'green') : tag('未打开'),
            p.id === page?.id,
          ),
        )
        .join('') +
      '</div>',
  )
  const slots = panel(
    '插槽与贡献',
    tag(ui.composition.declared.length),
    ui.composition.declared
      .map((s) => {
        const parts = ui.composition.contributions.filter((p) => p.slot === s.name)
        return pad(
          '<b>' +
            esc(s.declaredBy.plugin) +
            '</b><br>' +
            code(s.name) +
            (parts
              .map(
                (c) =>
                  '<div class="occupant">' +
                  code(c.owner.plugin) +
                  '<br>' +
                  tag(statuses[c.status], c.mounted ? 'green' : '') +
                  ' ' +
                  tag('#' + c.owner.uid) +
                  '<p>' +
                  esc(c.purpose) +
                  '</p></div>',
              )
              .join('') || '<p>暂无贡献</p>'),
        )
      })
      .join('') +
      ui.composition.contributions
        .filter((c) => c.status === 'unmatched')
        .map((c) => pad(code(c.slot) + '<p>' + esc(c.owner.plugin) + ' · 无匹配插槽</p>'))
        .join('') || empty('当前没有插槽'),
  )
  const depths = new Map([['root', -1]])
  const tree = ui.nodes
    .map((n) => {
      const depth = 1 + (depths.get(n.parent) ?? -1)
      depths.set(n.id, depth)
      if (compact && /^cm-.*-(b|t)$/.test(n.id)) return ''
      const glyph = { button: '↗', textbox: '⌨', log: '☷', text: 'T', list: '☷' }[n.role] ?? '◇'
      const active = frame?.focus === n.id ? 'focus' : frame?.visible.includes(n.id) ? 'yes' : ''
      return `<button class="node ${n.id === nodeId ? 'selected' : ''}" style="--depth:${depth}" data-node="${esc(n.id)}" data-role="${esc(n.role)}" title="${esc(n.id + ' · ' + n.role + ' · ' + n.owner.plugin)}">
      ${depth ? '<i class="elbow"></i>' : ''}<span class="led ${active}"></span><span class="glyph">${glyph}</span><code class="id">${esc(n.id)}</code><span class="kind">${esc(n.role)}</span><span class="kind">${esc(n.owner.plugin)}</span></button>`
    })
    .join('')
  const structure = panel(
    '宿主组件树 · ' + ui.nodes.length,
    '<button class="segment" data-compact="1">' +
      (compact ? '展开消息子节点' : '精简消息') +
      '</button>',
    '<div class="help">' +
      esc(names[frame?.platform] ?? '尚未确认') +
      '　<span style="color:#138361">● 可见</span>　<span style="color:#346bc7">● 焦点</span>　○ 未报告可见</div><div class="tree">' +
      tree +
      '</div>',
  )
  const selectedClient = client?.sample
  const observations = client
    ? panel(
        '当前端的观测',
        tag(names[selectedClient?.platform] ?? '等待'),
        pad(
          rows([
            ['连接', client.id.slice(0, 8)],
            ['宿主提交', client.hostRevision],
            [
              '绘制 / 发送',
              (selectedClient?.background ? '–' : (selectedClient?.revision ?? '–')) +
                ' / ' +
                client.sent,
            ],
            ['选中节点', selectedClient?.selection.join(', ') || '无'],
            ['上报时间', client.reportedAt ? new Date(client.reportedAt).toLocaleTimeString() : '未知'],
          ]),
        ),
      )
    : ''
  const description = page
    ? panel(
        '页面描述',
        tag(page.mounted ? '已挂载' : '未挂载', page.mounted ? 'green' : ''),
        pad(
          '<h3>' +
            esc(page.title) +
            '</h3><p>' +
            esc(page.purpose) +
            '</p><p>' +
            page.keywords.map((k) => tag(k)).join(' ') +
            '</p>',
        ) +
          pad(
            rows([
              ['提供者', page.owner.plugin + ' #' + page.owner.uid],
              ['页面 ID', page.id],
              ['根节点', page.root],
              ...page.regions.map((r) => [r.label, r.role]),
            ]),
          ) +
          (page.actions.length
            ? pad(
                header('已声明的动作') +
                  page.actions
                    .map(
                      (a) =>
                        '<button class="chip" data-command="' +
                        esc(a.id) +
                        '">' +
                        esc(a.id) +
                        ' ↗</button>',
                    )
                    .join(''),
              )
            : ''),
      )
    : ''
  const detail = node
    ? panel(
        '节点详情',
        '<button data-clear="1" class="segment">返回描述</button>',
        pad(
          rows([
            ['ID', node.id],
            ['归属', node.owner.plugin + ' #' + node.owner.uid],
            ['类型', node.kind],
            ['语义', node.role],
            ['父节点', node.parent],
            ['订阅', node.events.join(', ') || '无'],
            ['禁用', node.disabled ? '是' : '否'],
            ['可见', !frame ? '未知' : frame.visible.includes(node.id) ? '是' : '未报告'],
          ]),
        ),
      )
    : description
  const state = panel(
    '状态投影',
    tag('白名单', 'violet'),
    ui.state
      .filter((s) => s.values)
      .map((s) =>
        pad(
          header(s.id) +
            rows(
              Object.entries(s.values).map(([k, v]) => [
                k === 'pending' && s.id === 'todo' ? '待开始' : (fields[k] ?? k),
                typeof v === 'boolean' ? (v ? '是' : '否') : v,
              ]),
            ),
        ),
      )
      .join('') || empty('无公开状态'),
  )
  return stack(directory, slots, observations) + structure + stack(detail, state)
}

function plugins() {
  const list = data.plugins
  const f = list.find((f) => f.uid === pluginId) ?? list.find((f) => f.name === 'chat') ?? list[0]
  if (!f) return empty('没有已注册插件')
  const byId = (id) => list.find((p) => p.uid === id)
  const incoming = list.filter((p) => p.requires.some((d) => d.provider === f.uid))
  const label = (p) => esc(p.name) + ' #' + esc(p.uid)
  const jump = (p) =>
    '<button class="chip" data-plugin="' + esc(p.uid) + '">' + label(p) + ' ↗</button>'
  const edges = (source, trail = []) =>
    source.requires
      .map((d) => {
        const target = byId(d.provider)
        return (
          '<div class="linkrow"><div>' +
          label(source) +
          '</div><strong>→</strong><div>' +
          code(d.key) +
          '<br>' +
          (target ? jump(target) : tag('未解析', 'amber')) +
          '</div></div>' +
          (target && !trail.includes(target.uid) ? edges(target, [...trail, source.uid]) : '')
        )
      })
      .join('')
  return (
    panel(
      '纤程实例',
      tag(list.length),
      '<div class="list">' +
        list.map((p) => item('plugin', p.uid, p.name, '#' + p.uid, badge(p), p.uid === f.uid)).join('') +
        '</div>',
    ) +
    panel(
      '依赖路径',
      badge(f),
      pad('<h3>' + label(f) + '</h3><p>左侧组件依赖右侧服务，点击提供者追踪下一层。</p>') +
        pad(edges(f) || '没有声明依赖'),
    ) +
    stack(
      panel(
        '实例归属',
        tag('#' + f.uid),
        pad(
          rows([
            ['插件', f.name],
            ['父 Fiber', f.parent],
            ['提供服务', f.provides.join(', ') || '无'],
            ['拥有节点', data.ui.nodes.filter((n) => n.owner.uid === f.uid).length],
          ]),
        ),
      ),
      panel('直接依赖方', tag(incoming.length), pad(incoming.map(jump).join('') || '无直接依赖方')),
      panel(
        '最近变化',
        '',
        pad(
          data.history
            .filter((h) => h.uid === f.uid)
            .slice(0, 5)
            .map(
              (h) =>
                '<p>' +
                esc(new Date(h.time).toLocaleTimeString()) +
                '　' +
                code(h.from + ' → ' + h.to) +
                '</p>',
            )
            .join('') || '暂无记录',
        ),
      ),
    )
  )
}
function actions(ui) {
  const list = ui.actions
  const a = list.find((a) => a.id === actionId) ?? list[0]
  if (!a) return empty('暂时没有已声明的动作')
  const status = (a) =>
    tag(a.enabled ? '可用' : (statuses[a.reason] ?? a.reason), a.enabled ? 'green' : '')
  return (
    panel(
      '动作目录',
      tag(list.length),
      '<div class="list">' +
        list.map((x) => item('action', x.id, x.label, x.id, status(x), a.id === x.id)).join('') +
        '</div>',
    ) +
    panel(
      '动作描述',
      status(a),
      pad('<h3>' + esc(a.label) + '</h3>' + code(a.id) + '<p>' + esc(a.description) + '</p>') +
        pad(
          rows([
            ['来源', a.source],
            ['绑定节点', a.node],
            ['插件', a.owner.plugin + ' #' + a.owner.uid],
            ['绑定状态', a.bound ? '已绑定' : '尚未绑定'],
            ['影响范围', a.affects.join(' · ')],
          ]),
        ) +
        pad(
          header('调用限制') +
            tag(a.allowAgent ? '允许 Agent' : '仅用户', 'violet') +
            ' ' +
            (a.destructive ? tag('清除数据', 'amber') : '') +
            (a.external ? tag('调用外部模型', 'amber') : '') +
            '<p>这里只展示动作契约。执行时宿主会重新检查插件、节点和参数。</p>',
        ),
    ) +
    panel(
      '参数契约',
      tag('JSON Schema'),
      pad(
        header('输入') +
          '<pre>' +
          esc(JSON.stringify(a.input, null, 2)) +
          '</pre>' +
          header('输出') +
          '<pre>' +
          esc(JSON.stringify(a.output, null, 2)) +
          '</pre>',
      ),
    )
  )
}
function events() {
  return panel(
    '生命周期记录',
    tag('最近 ' + data.history.length + ' 条'),
    '<div class="tablewrap"><table><thead><tr><th>本机时间</th><th>插件</th><th>Fiber</th><th>原状态</th><th>新状态</th></tr></thead><tbody>' +
      data.history
        .map(
          (h) =>
            '<tr><td>' +
            code(
              new Date(h.time).toTimeString().slice(0, 8) + '.' + String(h.time % 1000).padStart(3, '0'),
            ) +
            '</td><td>' +
            esc(h.name) +
            '</td><td>' +
            code('#' + h.uid) +
            '</td><td>' +
            tag(h.from) +
            '</td><td>' +
            badge({ state: h.to }) +
            '</td></tr>',
        )
        .join('') +
      '</tbody></table></div>',
    'full',
  )
}
function semanticSession(state) {
  if (!state) return empty('当前宿主未挂载语义界面')
  const stats = Object.entries(state.invocations)
  const all = stats.reduce((n, [,count])=>n+count,0)
  const done = Object.values(state.accepted).reduce((n,count)=>n+count,0)
  return panel('当前订阅',tag(state.reads.length, 'green'),
    pad(state.reads.map(name=>'<p>'+code(name)+'</p>').join('')))+
    panel('操作记录',tag('成功 '+done+' / 请求 '+all),
      stats.length ? '<div class="tablewrap"><table><thead><tr><th>语义操作</th><th>请求</th><th>成功</th></tr></thead><tbody>'+
        stats.map(([id,count])=>'<tr><td>'+code(id)+'</td><td>'+count+'</td><td>'+(state.accepted[id]??0)+'</td></tr>').join('')+
        '</tbody></table></div>':empty('在 Native 页面中发送消息或更改模型后，这里会显示调用次数。'))+
    panel('可发现的操作',tag(state.actions.length),
      pad(state.actions.map(name=>'<p>'+code(name)+'</p>').join('')+
        '<p>按操作名称去重。这里只展示共享界面的订阅名称和本次运行的调用计数。</p>'))
}
function draw() {
  if (!data) return
  if (data.semantic && !$('[data-tab=semantic]')) {
    const button=document.createElement('button')
    button.dataset.tab='semantic'
    button.textContent=labels.semantic
    $('nav').append(button)
  }
  const ui = data.ui
  document
    .querySelectorAll('nav button')
    .forEach((b) => b.setAttribute('aria-current', String(tab === b.dataset.tab)))
  $('#summary').innerHTML =
    '<div class="summary"><div class="title"><h1>' +
    labels[tab] +
    '</h1>' +
    tag('Cordis ' + data.runtime, 'green') +
    '</div><div class="muted">' +
    data.plugins.length +
    ' 个 Fiber　 / 　' +
    data.surfaces.length +
    ' 个客户端　 / 　宿主版本 ' +
    esc(ui?.revision) +
    '</div></div>'
  const client = clients()
  $('#workspace').innerHTML =
    tab === 'semantic' ? semanticSession(data.semantic)
    : tab === 'events'
      ? events()
      : !ui
        ? empty('等待 UI 服务激活…')
        : tab === 'plugins'
          ? plugins()
          : tab === 'actions'
            ? actions(ui)
            : pages(ui, client)
  $('#foot').textContent = '当前页面 ' + (ui?.page ?? '—') + '　·　目录选择不改变应用路由'
}
document.addEventListener('click', (event) => {
  const b = event.target.closest('button')
  if (!b) return
  const d = b.dataset
  if (b.id === 'pause') {
    paused = !paused
    b.textContent = paused ? '继续' : '暂停'
    $('#signal').textContent = paused ? '已暂停' : '正在连接'
    $('#signal').className = ''
    if (!paused) refresh()
    return
  }
  if (d.tab) tab = d.tab
  if (d.client) surfaceId = d.client
  if (d.page) {
    browseId = d.page === data.ui.page ? undefined : d.page
    nodeId = undefined
  }
  if (d.node) nodeId = d.node
  if (d.clear) nodeId = undefined
  if (d.compact) compact = !compact
  if (d.plugin) {
    tab = 'plugins'
    pluginId = Number(d.plugin)
  }
  if (d.command || d.action) {
    tab = 'actions'
    actionId = d.command ?? d.action
  }
  draw()
})
let busy = false
async function refresh() {
  if (paused || busy) return
  busy = true
  try {
    const r = await fetch('/__cordis/inspect', {
      headers: { 'X-Cordis-Inspector': 'read' },
      cache: 'no-store',
      signal: AbortSignal.timeout(4000),
    })
    if (!r.ok) throw Error()
    const text = await r.text()
    if (paused) return
    if (last !== text) {
      const next = JSON.parse(text)
      if (data?.ui?.page !== next.ui?.page) {
        nodeId = undefined
        browseId = undefined
      }
      data = next
      draw()
      last = text
    }
    $('#signal').textContent = '实时'
    $('#signal').className = 'ok'
  } catch {
    $('#signal').textContent = '连接断开'
    $('#signal').className = ''
  } finally {
    busy = false
  }
}
refresh()
setInterval(refresh, 750)
