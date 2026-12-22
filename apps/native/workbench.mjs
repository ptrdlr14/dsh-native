import { button, input, toolbar, label, list } from './src/sdk.ts'
const btn = (id, title, variant, press, icon, extra = {}) =>
  button({
    id,
    label: title,
    variant,
    press,
    icon,
    ...extra,
    style: { ariaLabel: title, ...extra.style },
  })
const icon = (id, title, name, press) => btn(id, title, 'railIcon', press, name)
const group = (id, variant, children) => list(id, children, { variant, gap: 0 })
const bar = (id, variant, children) => toolbar(id, children, { variant, gap: 0 })
const text = (id, value, variant) => label(id, value, { variant })

export const sidebar = {
  name: 'session-sidebar',
  inject: ['ui', 'nativeSurface'],
  apply(ctx) {
    const ws = ctx.nativeSurface.workspace
    let popup = '',
      expanded = true,
      searching = false,
      filter = '',
      grouping = 0,
      sort = 1,
      visibility = 0,
      right = false,
      split = false,
      maximized = false
    const archived = new Set()
    const recent = new Map()
    const groups = ['默认工作区'],
      folders = new Map()
    let current = 0
    function show(next) {
      popup = popup === next ? '' : next
      refresh()
    }
    function route(id) {
      popup = ''
      ctx.ui.navigate(id)
      refresh()
    }
    async function open(key) {
      if (ctx.nativeSurface.summary.pending) return
      const result = key && key !== ws.key ? await ws.select(key) : key ? undefined : await ws.start()
      if (result?.accepted === false) return result
      recent.set(ws.key, Date.now())
      searching = false
      filter = ''
      if (key) current = folders.get(key) ?? 0
      else folders.set(ws.key, current)
      route('chat')
      return result
    }
    function menu() {
      if (!popup) return []
      const row = (id, title, fn, image) => btn(id, title, 'popupRow', fn, image)
      const notice = message => () => show(message)
      const pick = (id, title, selected, fn, image) =>
        btn(
          id,
          title,
          'viewChoice',
          () => {
            fn()
            show('')
          },
          image,
          { selected },
        )
      const menus = {
        account: [
          row('open-settings', '设置', () => route('settings'), 'settings'),
          row(
            'feedback',
            '意见反馈',
            notice('可在本地开发工具中检查运行状态，当前未连接反馈服务。'),
            'feedback',
          ),
          row(
            'sign-in',
            '登录',
            notice('本机使用自定义模型提供商，尚未启用 DeepSeek 账户登录。'),
            'person',
          ),
        ],
        more: [
          row('browse', '浏览更多插件', () => route('market'), 'catalog'),
          row(
            'create-plugin',
            '创建你的插件',
            notice('本机支持独立的 DSH 组合包和 Native Adapter。'),
            'add',
          ),
        ],
        view: [
          text('groups-heading', '分组方式', 'menuCaption'),
          ...['按工作区', '按工作区树', '单列表'].map((title, i) =>
            pick(
              'group-' + i,
              title,
              grouping === i,
              () => {
                grouping = i
                expanded = true
              },
              ['directory', 'folderOpen', 'list'][i],
            ),
          ),
          text('sort-heading', '排序方式', 'menuCaption'),
          ...['手动排序', '最近更新'].map((title, i) =>
            pick(
              'sort-' + i,
              title,
              sort === i,
              () => {
                sort = i
              },
              i ? 'clock' : 'list',
            ),
          ),
          text('filter-heading', '筛选会话', 'menuCaption'),
          ...['隐藏已归档', '全部对话（显示已归档）', '仅显示已归档'].map((title, i) =>
            pick(
              'visibility-' + i,
              title,
              visibility === i,
              () => {
                visibility = i
              },
              ['archiveOff', 'messages', 'archive'][i],
            ),
          ),
        ],
        tools: [
          row('goals', '会话与目标', () => route('session'), 'session'),
          row('plugin-market', '插件市场', () => route('market'), 'catalog'),
        ],
        workspace: [
          bar('folder-form', 'searchForm', [
            input({ id: 'folder-name', label: '工作区名称' }),
            button({
              id: 'make-folder',
              label: '添加',
              submitFor: 'folder-name',
              press: v => {
                if (v?.trim() && !groups.includes(v.trim())) groups.push(v.trim())
                show('')
              },
            }),
          ]),
          text('folder-note', '创建本地会话分组，不授予文件访问权限。', 'description'),
        ],
      }
      return [
        btn('dismiss-pop', '关闭', 'dismissPop', () => show('')),
        group(
          'rail-menu',
          'floatingMenu',
          popup.startsWith('thread:')
            ? [
                row(
                  'archive-thread',
                  archived.has(popup.slice(7)) ? '取消归档' : '归档会话',
                  () => {
                    const key = popup.slice(7)
                    if (archived.has(key)) archived.delete(key)
                    else archived.add(key)
                    show('')
                  },
                  'archive',
                ),
              ]
            : (menus[popup] ?? [
                text('notice', popup, 'description'),
                row('notice-close', '关闭', () => show('')),
              ]),
        ),
      ]
    }
    function pane(i) {
      const key = i ? 'second-' : ''
      const card = (id, title, desc, image, fn) => {
        const root = btn(key + id, title, 'toolCard', fn, image)
        if (!desc) return root
        return [
          { ...root, text: undefined, children: [key + id + '-label', key + id + '-desc'] },
          text(key + id + '-label', title, 'toolName'),
          text(key + id + '-desc', desc, 'toolDescription'),
        ]
      }
      return group(key + 'tool-pane', 'toolPane', [
        bar(key + 'pane-header', 'paneHeader', [
          label(key + 'right-title', '开始', { variant: 'rightTitle', icon: 'compass' }),
          ...(split
            ? [
                icon(key + 'close-split', '关闭分栏', 'close', () => {
                  split = false
                  refresh()
                }),
              ]
            : []),
          ...(!split
            ? [
                icon('split-pane', '分栏', 'split', () => {
                  split = true
                  refresh()
                }),
              ]
            : []),
          ...(!split || i
            ? [
                icon('maximize-pane', maximized ? '退出全屏' : '全屏', 'maximize', () => {
                  maximized = !maximized
                  refresh()
                }),
              ]
            : []),
        ]),
        group(key + 'tool-options', 'toolOptions', [
          label(key + 'compass', '', { variant: 'compass', icon: 'compassLarge' }),
          card('files-guide', '工作区文件', '浏览会话工作区的文件', 'files', () =>
            show('此配置没有启用文件访问权限。'),
          ),
          card('term-guide', '新建终端', '在会话工作区运行命令', 'terminal', () =>
            show('此配置没有加载终端插件。'),
          ),
          card('tools-guide', '更多工具', '', 'tools', () => show('tools')),
        ]),
      ])
    }
    const refresh = ctx.ui.contribute(
      'shell.sidebar',
      () => {
        if (!ctx.ui.routes.includes('chat')) return []
        const busy = ctx.nativeSurface.summary.pending
        const history = ws.history
        const savedKeys = new Set(history.map(t => t.key))
        if (!savedKeys.has(ws.key)) history.unshift({ key: ws.key, title: '新会话' })
        if (sort) history.sort((a, b) => (recent.get(b.key) ?? 0) - (recent.get(a.key) ?? 0))
        else history.reverse()
        const visible = history.filter(
          t =>
            t.title.toLowerCase().includes(filter.toLowerCase()) &&
            (visibility === 1 || archived.has(t.key) === (visibility === 2)),
        )
        const threads = items =>
          items.map(({ key, title }) =>
            bar('thread-row-' + key, 'threadRow', [
              btn('thread-' + key, title, 'history', () => open(key), undefined, {
                selected: key === ws.key && ['chat', 'settings'].includes(ctx.ui.active),
                disabled: busy,
                style: { flat: grouping === 2, archived: archived.has(key) },
              }),
              ...(savedKeys.has(key)
                ? [icon('thread-more-' + key, '会话操作', 'dots', () => show('thread:' + key))]
                : []),
            ]),
          )
        return group('workspace', 'dshShell', [
          btn('brand-link', '新建会话', 'wordmark', () => open(), 'whale'),
          btn('session-new', '新会话', 'newSession', () => open(), 'compose', { disabled: busy }),
          btn('plugins-link', '插件', 'railItem', () => route('plugins'), 'catalog', {
            selected: ['market', 'plugins'].includes(ctx.ui.active),
          }),
          btn('jobs-link', '自动化任务', 'railItem', () => route('automation'), 'clock', {
            selected: ctx.ui.active === 'automation',
          }),
          btn('global-more', '更多', 'railItem', () => show('more'), 'more'),
          ...(searching
            ? [
                bar('find-bar', 'railSearch', [
                  input({
                    id: 'query',
                    label: '搜索会话名称',
                    style: { ariaLabel: '搜索会话名称' },
                    change: value => {
                      filter = value
                      refresh()
                    },
                  }),
                  icon('search-close', '关闭搜索', 'close', () => {
                    searching = false
                    filter = ''
                    refresh()
                  }),
                ]),
              ]
            : [
                bar('workspace-actions', 'railHeader', [
                  text('workspace-title', '工作区', 'railTitle'),
                  icon('find-sessions', '搜索会话', 'search', () => {
                    searching = true
                    popup = ''
                    refresh()
                  }),
                  icon('views', '视图选项', 'filters', () => show('view')),
                  icon('add-workspace', '添加工作区', 'folderPlus', () => show('workspace')),
                ]),
              ]),
          group('thread-list', 'threadList', [
            ...(grouping === 2
              ? threads(visible)
              : groups.flatMap((title, i) => {
                  const matches = visible.filter(t => (folders.get(t.key) ?? 0) === i)
                  if (filter && !matches.length) return []
                  const opened = grouping === 1 || !!filter || (expanded && current === i)
                  return [
                    btn(
                      'folder-' + i,
                      title,
                      'workspace',
                      () => {
                        if (current !== i) {
                          current = i
                          expanded = true
                          open()
                        } else {
                          expanded = !expanded
                          if (grouping === 1) grouping = 0
                          refresh()
                        }
                      },
                      opened ? 'folderOpen' : 'directory',
                    ),
                    ...(opened ? threads(matches) : []),
                  ]
                })),
            ...(filter && !visible.length ? [text('no-sessions', '没有匹配的会话', 'railEmpty')] : []),
          ]),
          ...ctx.ui
            .pages()
            .filter(
              p =>
                !['settings', 'chat', 'plugins', 'market', 'automation', 'session', 'profile'].includes(
                  p.id,
                ),
            )
            .map(p => btn('custom-' + p.id, p.title, 'railItem', () => route(p.id), 'library')),
          btn('account-menu', '更多', 'account', () => show('account'), 'dots', {
            style: { ariaLabel: '账号菜单' },
          }),
          btn(
            'open-right',
            right ? '收起右侧边栏' : '打开右侧边栏',
            'rightToggle',
            () => {
              right = !right
              maximized = false
              refresh()
            },
            'panel',
          ),
          ...(right
            ? [
                list('right-pane', [pane(0), ...(split ? [pane(1)] : [])], {
                  variant: 'rightPane',
                  split,
                  maximized,
                  gap: 0,
                }),
              ]
            : []),
          ...menu(),
        ]).map(n =>
          n.id === 'workspace'
            ? { ...n, style: { ...n.style, theme: ws.preferences.theme ?? 0 } }
            : n.id === 'rail-menu'
              ? {
                  ...n,
                  style: { ...n.style, placement: popup.startsWith('thread:') ? 'thread' : popup },
                }
              : n,
        )
      },
      {
        id: 'session-sidebar',
        purpose: '工作区导航、会话历史和账号菜单',
        actions: [
          {
            id: 'session.new',
            node: 'session-new',
            label: '新会话',
            description: '保留并切换会话',
            affects: ['navigation'],
          },
        ],
      },
    )
    ctx.effect(() => ctx.nativeSurface.subscribe(refresh))
  },
}

export const automation = {
  name: 'native-automation',
  inject: ['ui', 'nativeSurface'],
  apply(ctx) {
    let active = 0
    async function create() {
      if (ctx.nativeSurface.summary.pending) return
      const result = await ctx.nativeSurface.workspace.start()
      if (result?.accepted === false) return result
      ctx.ui.navigate('chat')
    }
    const refresh = ctx.ui.page({
      id: 'automation',
      order: 11,
      title: '自动化任务',
      render: () =>
        group('page', 'globalPage', [
          bar('jobs-header', 'globalHeader', [
            text('jobs-title', '自动化任务', 'globalTitle'),
            btn('jobs-add', '新建', 'solid', create, 'add'),
          ]),
          bar(
            'job-filter',
            'jobFilter',
            ['全部', '已开启', '已结束'].map((label, i) =>
              btn(
                'filter-' + i,
                label,
                'chip',
                () => {
                  active = i
                  refresh()
                },
                undefined,
                { selected: active === i },
              ),
            ),
          ),
          input({ id: 'job-search', label: '搜索自动化任务' }),
          text('jobs-empty', '还没有自动化任务，在会话中创建的任务会显示在这里', 'emptyJobs'),
          btn('jobs-empty-add', '新建自动化任务', 'outline', create),
        ]),
    })
  },
}

export const settings = {
  name: 'workspace-settings',
  inject: ['ui', 'nativeSurface'],
  apply(ctx) {
    let tab = 0,
      theme = 0,
      hint = '',
      code = true,
      details = true,
      fold = true
    let pluginQuery = '',
      expandedPlugin = '',
      expandedMode = ''
    const prefs = ctx.nativeSurface.workspace.preferences
    const directory = () => {
      const available = ctx.nativeSurface.plugins
      const labels = {
        agent: ['智能体', '创建与管理当前工作区的智能体。'],
        'agent-loop': ['Agent 循环', '控制 Agent 派发工具调用的方式。'],
        'tool-todo': ['待办事项', '记录任务和进度，维护当前会话的待办列表。'],
        session: ['会话存储', '记录会话消息、工具调用和运行事件。'],
        'session-projection': ['会话投影', '为界面提供对话内容和任务进度。'],
        'system-prompt': ['系统提示词', '为当前智能体提供角色与行为说明。'],
        tools: ['工具', '管理 Agent 可以使用的工具。'],
        'tool-registry-native': ['原生工具注册表', '限定当前 Profile 可调用的工具。'],
        llm: ['模型', '管理已配置的模型与服务提供商。'],
        'llm-pi-ai': ['模型提供商', '连接当前宿主中配置的模型接口。'],
        settings: ['设置', '提供宿主设置与配置项。'],
        'config-editor': ['配置编辑器', '校验并保存当前 Profile 的配置。'],
        typert: ['类型注册表', '提供插件的类型和公开方法描述。'],
        'typert-gateway': ['调用网关', '将授权请求发送给已激活的服务。'],
        'remote-access': ['访问控制', '检查调用权限并通知授权变更。'],
        'plugin-manager': ['插件管理', '管理已安装的插件。'],
        'plugin-market': ['插件市场', '浏览可用插件与兼容性信息。'],
        'semantic-actions': ['语义操作', '提供可发现的操作、表单和实时资源。'],
        goal: ['会话目标', '跟踪当前会话的目标与完成状态。'],
        'session-stats': ['会话统计', '统计每轮模型请求的用量。'],
        'session-data-persisted': ['会话数据', '维护当前宿主的会话状态。'],
      }
      for (const item of available)
        if (item.kit) {
          labels[item.id] = [
            item.id,
            '独立插件 · ' +
              (item.version ?? '未知版本') +
              ' · ' +
              (item.failed ? '需要检查' : item.loaded ? '已启用' : '已停用'),
          ]
        }
      const ids = [...new Set(available.map(e => e.id))].filter(id => id && labels[id])
      ids.sort((a, b) => Object.keys(labels).indexOf(a) - Object.keys(labels).indexOf(b))
      const results = ids.filter(id =>
        [id, ...labels[id]].join(' ').toLowerCase().includes(pluginQuery.toLowerCase()),
      )
      return [
        text('builtin-title', '内置插件', 'modelHeading'),
        text('builtin-intro', '查看内置部署的插件列表', 'settingsIntro'),
        bar('builtins-filter', 'catalogFilter', [
          input({
            id: 'builtin-query',
            label: '搜索插件',
            change: v => {
              pluginQuery = v
              refresh()
            },
          }),
        ]),
        bar('builtin-scope', 'builtinScope', [
          text('builtin-scope-title', '会话与应用插件', 'settingName'),
          text('builtin-count', results.length + ' 个插件', 'scopePill'),
        ]),
        group(
          'builtin-grid',
          'settingsGrid',
          results.map(id => {
            const [title, desc] = labels[id]
            const button = btn(
              'builtin-' + id,
              title,
              'builtinCard',
              toggle(() => {
                expandedPlugin = expandedPlugin === id ? '' : id
              }),
              'angle',
              { style: { expanded: expandedPlugin === id } },
            )
            const fields = [
              text(id + '-name', title, 'builtinTitle'),
              text(id + '-desc', desc, 'builtinDesc'),
              text(id + '-key', id, 'builtinKey'),
            ]
            if (expandedPlugin === id)
              fields.push(
                text(
                  id + '-state',
                  available.find(e => e.id === id)?.loaded ? '已加载' : '未激活',
                  'builtinDesc',
                ),
              )
            return [{ ...button, text: undefined, children: fields.map(x => x.id) }, ...fields]
          }),
        ),
        ...(!results.length ? [text('builtin-empty', '没有匹配的插件', 'railEmpty')] : []),
      ]
    }
    const presets = () => [
      text('preset-title', 'Agent 预设', 'modelHeading'),
      text(
        'preset-info',
        '选择新会话的工作方式。日常对话使用「标准模式」，整理任务时使用「待办模式」。',
        'settingsIntro',
      ),
      text('preset-internal', '内置', 'presetCaption'),
      group(
        'preset-grid',
        'settingsGrid',
        [
          [
            '标准模式',
            'standard',
            '处理日常问题与资料。Agent 会根据当前已启用的工具和权限完成任务。',
            '输入问题直接开始会话。',
          ],
          [
            '待办模式',
            'todo',
            '将想法整理成待办事项，跟踪任务状态。不会自动执行清单中的任务。',
            '输入目标后自动使用 /todo 整理任务。',
          ],
        ].map(([title, id, desc, help], i) => {
          const selected = Number(!!prefs.preferTodo) === i
          return list(
            'mode-' + id,
            [
              bar(id + '-head', 'presetHead', [
                text(id + '-title', title, 'builtinTitle'),
                text(
                  id + '-badge',
                  selected ? '新任务默认' : '内置',
                  selected ? 'selectedBadge' : 'presetBadge',
                ),
                text(id + '-code', id, 'presetCode'),
              ]),
              text(id + '-description', desc, 'presetDescription'),
              ...(expandedMode === id ? [text(id + '-detail', help, 'builtinDesc')] : []),
              bar(id + '-actions', 'presetActions', [
                btn(
                  id + '-help',
                  '如何使用',
                  'presetAction',
                  toggle(() => {
                    expandedMode = expandedMode === id ? '' : id
                  }),
                ),
                btn(
                  id + '-default',
                  selected ? '已设为默认' : '设为默认',
                  'presetAction',
                  toggle(() => {
                    prefs.preferTodo = !!i
                  }),
                  undefined,
                  { disabled: selected },
                ),
              ]),
            ],
            { variant: 'presetCard', selected, gap: 8 },
          )
        }),
      ),
    ]
    const toggle = fn => () => {
      fn()
      refresh()
    }
    const explain = msg =>
      toggle(() => {
        hint = msg
      })
    const row = (id, title, description, control) =>
      bar('row-' + id, 'settingRow', [
        group('desc-' + id, 'settingText', [
          text('label-' + id, title, 'settingName'),
          ...(description ? [text('sub-' + id, description, 'settingDesc')] : []),
        ]),
        control,
      ])
    const option = (id, str, fn) => btn(id, str, 'option', fn)
    const adjustFont = delta =>
      toggle(() => {
        prefs.fontSize = Math.min(24, Math.max(12, (prefs.fontSize ?? 14) + delta))
        prefs.large = prefs.fontSize >= 18
      })
    const general = () => [
      row(
        'permission',
        '权限',
        '选择新会话的默认权限模式',
        option(
          'permission-option',
          '工作区内修改',
          explain('本地已限制为待办工具，未授权文件或 Shell。'),
        ),
      ),
      row('lang', '语言', '', option('lang-option', '中文', explain('当前 Native 工作区已加载中文。'))),
      group('appear', 'appearance', [
        text('appear-label', '外观', 'settingName'),
        bar(
          'themes',
          'themeRow',
          ['浅色', '深色', '跟随系统'].map((t, i) =>
            btn(
              'theme-' + i,
              t,
              'theme',
              toggle(() => {
                theme = i
                prefs.theme = i
              }),
              ['sun', 'moon', 'monitor'][i],
              { selected: i === theme },
            ),
          ),
        ),
      ]),
      row(
        'font',
        '字号大小',
        '仅影响会话内容的字号',
        bar('font-control', 'fontControl', [
          btn(
            'font',
            String(prefs.fontSize ?? 14),
            'fontSize',
            toggle(() => {
              prefs.fontSize = 14
              prefs.large = false
            }),
          ),
          group('font-arrows', 'fontArrows', [
            icon('font-up', '增大字号', 'up', adjustFont(1)),
            icon('font-down', '减小字号', 'down', adjustFont(-1)),
          ]),
        ]),
      ),
      row(
        'steps',
        '工作步骤展示',
        '选择希望看到多少工具调用细节',
        option(
          'steps',
          details ? '详细' : '简略',
          toggle(() => {
            details = !details
            prefs.summaryTrace = !details
          }),
        ),
      ),
      row(
        'fold',
        '工作步骤收起时机',
        '选择何时自动收起工作步骤',
        option(
          'fold',
          fold ? '回答结束后' : '从不',
          toggle(() => {
            fold = !fold
            prefs.keepTrace = !fold
          }),
        ),
      ),
      row(
        'code',
        '显示代码工作视图',
        '开启后，显示轨迹、本轮代码差异，可选择完整的 Agent 预设切换',
        btn(
          'code',
          code ? '开启' : '关闭',
          'switch',
          toggle(() => {
            code = !code
            prefs.hideTrace = !code
          }),
          undefined,
          { selected: code },
        ),
      ),
      row(
        'keys',
        '快捷键',
        '查看和编辑当前可用的快捷键和输入操作',
        btn(
          'keys',
          '编辑快捷键',
          'editKeys',
          toggle(() => {
            prefs.modifier = !prefs.modifier
            hint = prefs.modifier ? '⌘ / Ctrl + Enter 发送' : 'Enter 发送，Shift + Enter 换行'
          }),
        ),
      ),
      row(
        'busy',
        '繁忙时的发送行为',
        '智能体运行时 Enter 键和发送按钮的行为；Cmd/Ctrl+Enter 使用另一行为',
        option('busy', '排队发送', explain('当前 Native 配置仅支持单个在途请求。')),
      ),
      row(
        'md',
        '回复格式',
        '',
        option(
          'set-markdown',
          prefs.markdown ? 'Markdown' : '纯文本',
          toggle(() => {
            prefs.markdown = !prefs.markdown
          }),
        ),
      ),
    ]
    const close = () => {
      hint = ''
      tab = 0
      pluginQuery = ''
      ctx.nativeSurface.editing = false
      ctx.ui.dismiss()
    }
    const refresh = ctx.ui.page({
      id: 'settings',
      title: '设置',
      presentation: 'dialog',
      order: 20,
      slots: { 'settings.models': { parent: 'settings-body' } },
      render: () => {
        if (prefs.modelSetup) {
          prefs.modelSetup = false
          tab = 1
          ctx.nativeSurface.editing = true
          hint = ''
        }
        const body = group(
          'settings-body',
          'settingsBody',
          tab === 0 ? general() : tab === 1 ? [] : tab === 2 ? directory() : presets(),
        )
        body[0].style.tab = tab
        return group('settings-dialog', 'dialogLayer', [
          btn('settings-dismiss', '关闭', 'scrim', close),
          group('settings-window', 'settingsWindow', [
            bar('settings-top', 'settingsTop', [
              text('set-header', '设置', 'settingsTitle'),
              btn(
                'config-path',
                '打开配置文件',
                'outline',
                explain('当前配置位于 apps/native/.state/profiles/native/cordis.patch.yml'),
              ),
              icon('settings-close', '关闭', 'close', close),
            ]),
            bar('settings-columns', 'settingsColumns', [
              group(
                'settings-nav',
                'settingsNav',
                ['通用设置', '模型', '内置插件', 'Agent 预设'].map((s, i) =>
                  btn(
                    i === 1 ? 'models' : 'settings-tab-' + i,
                    s,
                    'settingsTab',
                    toggle(() => {
                      if (tab !== i) {
                        pluginQuery = ''
                        expandedPlugin = ''
                        expandedMode = ''
                      }
                      tab = i
                      ctx.nativeSurface.editing = i === 1
                      hint = ''
                    }),
                    ['gear', 'models', 'sliders', 'preset'][i],
                    { selected: i === tab },
                  ),
                ),
              ),
              body,
            ]),
            ...(hint
              ? [
                  btn(
                    'clear-hint',
                    hint,
                    'settingsHint',
                    toggle(() => {
                      hint = ''
                    }),
                  ),
                ]
              : []),
          ]),
        ])
      },
    })
  },
}
