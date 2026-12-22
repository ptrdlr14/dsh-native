import { View, Scroll, List, signal, windowSize, type JSX } from 'nsh'
import { Action, Label, Space, Icon, Choice, Field, Sheet, Palette } from './ui'
import { Updates } from './Updates'
import type { Glyph } from './ui/icons'
import { routeKey, type Store, type Route, type Panel } from './store'

const sections: { title: string; icon: Glyph }[] = [
  { title: '通用设置', icon: 'gear' },
  { title: '模型', icon: 'models' },
  { title: '内置插件', icon: 'sliders' },
  { title: 'Agent 预设', icon: 'preset' },
  { title: '连接', icon: 'refresh' },
  { title: '软件更新', icon: 'down' },
]
const schemes = [
  { title: '浅色', value: 'light', icon: 'sun' },
  { title: '深色', value: 'dark', icon: 'moon' },
  { title: '跟随系统', value: 'system', icon: 'monitor' },
] as const

function Row(p: { title: string; hint?: string; children: JSX.Element }) {
  return (
    <View class="flex-row items-center border-b border-border py-4 gap-3">
      <View class="flex-1 gap-1">
        <Label text={p.title} weight={500} />
        <If when={p.hint}>
          <Label text={p.hint ?? ''} tone="faint" size={12} wrap />
        </If>
      </View>
      {p.children}
    </View>
  )
}
function General(p: { s: Store }) {
  const s = p.s
  return (
    <Scroll class="flex-1" contentClass="pb-6">
      <Row title="权限" hint="选择新会话的默认权限模式">
        <Label text="工作区内修改" tone="muted-foreground" size={13} />
      </Row>
      <Row title="语言">
        <Label text="中文" tone="muted-foreground" size={13} />
      </Row>
      <View class="py-4 gap-2 border-b border-border">
        <Label text="外观" weight={500} />
        <View class="flex-row gap-2">
          <Each of={schemes} key={item => item.value}>
            {v => (
              <Action
                id={'theme-' + v().value}
                label={v().title}
                kind="tile"
                selected={s.prefs().scheme === v().value}
                onPress={() => {
                  s.prefer({ scheme: v().value })
                }}
              >
                <Icon name={v().icon} />
                <Label text={v().title} size={13} />
              </Action>
            )}
          </Each>
        </View>
      </View>
      <Row title="字号大小" hint="仅影响会话内容的字号">
        <Choice
          id="font"
          label="字号大小"
          value={String(s.prefs().size)}
          items={[13, 14, 16, 18].map(n => ({ value: String(n), title: String(n) + ' px' }))}
          change={(v) => {
            s.prefer({ size: Number(v) })
          }}
        />
      </Row>
      <Row title="消息格式" hint="设置助手回复的显示方式">
        <Choice
          id="markdown"
          label="消息格式"
          value={s.prefs().markdown ? 'md' : 'text'}
          items={[
            { title: 'Markdown', value: 'md' },
            { title: '纯文本', value: 'text' },
          ]}
          change={(v) => {
            s.prefer({ markdown: v === 'md' })
          }}
        />
      </Row>
      <Row title="工作步骤展示" hint="查看当前会话的目标和运行轨迹">
        <Action
          kind="option"
          label="打开会话工具"
          text="会话工具"
          onPress={() => {
            s.panel.set('')
            s.right.set(true)
          }}
        />
      </Row>
      <Row title="快捷键" hint="查看当前可用的快捷操作">
        <Action
          kind="option"
          label="查看快捷键"
          text="查看快捷键"
          onPress={() => {
            s.panel.set('shortcuts')
          }}
        />
      </Row>
    </Scroll>
  )
}
function Models(p: { s: Store }) {
  const s = p.s,
    provider = signal(''),
    name = signal(''),
    model = signal(''),
    form = signal(false),
    editing = signal(false)
  let revision: number | undefined
  const url = () => s.models()?.fields.find(f => f.id === 'url')?.default ?? ''
  function open(r?: Route) {
    revision = s.models()?.revision
    name.set(r?.name ?? 'Magpie')
    provider.set(r?.provider ?? 'magpie')
    model.set(r?.model ?? 'selfhost/qwen')
    editing.set(!!r)
    form.set(true)
    s.notice.set('')
  }
  async function submit() {
    const ok = await s.run('settings.provider', {
      provider: provider(),
      model: model(),
      name: name(),
      url: url(),
      revision,
      edit: editing(),
    })
    if (ok) {
      s.choice.set(provider() + '/' + model())
      form.set(false)
    }
  }
  return (
    <Scroll class="flex-1" contentClass="pb-5 gap-4">
      <Label text="模型" size={20} weight={600} />
      <Label text="为新会话选择默认模型。已有会话保持原模型。" tone="faint" wrap />
      <Each of={s.models()?.entries ?? []} key={routeKey}>
        {r => (
          <View class="bg-secondary rounded-[20px] p-4 gap-3">
            <View class="flex-row items-center gap-2">
              <Label text={r().name} weight={600} />
              <Label text={r().provider} tone="faint" size={12} />
              <Space />
              <If when={s.choice() === routeKey(r())}>
                <Label text="已选择" tone="primary" size={12} />
              </If>
            </View>
            <Label text={r().model} wrap />
            <View class="flex-row items-center gap-2">
              <Space />
              <If when={r().editable && s.can('settings.provider')}>
                <Action
                  kind="option"
                  label={'编辑 ' + r().name}
                  text="编辑"
                  onPress={() => {
                    open(r())
                  }}
                />
              </If>
              <Action
                kind="primary"
                text={s.can('settings.select') ? '设为默认' : '用于新会话'}
                label={'选择 ' + r().model}
                onPress={() => {
                  const v = r()
                  if (!s.can('settings.select')) s.choice.set(routeKey(v))
                  else
                    void s.run('settings.select', { provider: v.provider, model: v.model }).then((ok) => {
                      if (ok) s.choice.set(routeKey(v))
                    })
                }}
              />
            </View>
          </View>
        )}
      </Each>
      <If when={!s.models()?.entries.length && !form()}>
        <View class="p-4 rounded-[20px] bg-secondary gap-3">
          <Label text="尚未配置模型" weight={600} />
          <Label
            text="添加自定义模型提供商后即可开始会话。密钥由本机宿主管理。"
            tone="muted-foreground"
            wrap
          />
        </View>
      </If>
      <If
        when={s.can('settings.provider')}
        else={
          <Action
            kind="option"
            label="切换到可配置的宿主"
            text="连接支持配置的宿主"
            onPress={() => {
              s.tab.set('连接')
            }}
          />
        }
      >
        <If
          when={form()}
          else={
            <Action
              kind="option"
              id="provider-add"
              icon="add"
              label="添加自定义模型提供商"
              text="添加自定义模型提供商"
              onPress={() => {
                open()
              }}
            />
          }
        >
          <View class="bg-secondary rounded-[18px] p-4 gap-2">
            <Label text={editing() ? '编辑提供商' : '自定义模型提供商'} weight={600} />
            <Label text="提供商 ID" size={12} />
            <If when={!editing()} else={<Label text={provider()} />}>
              <Field
                id="provider"
                label="提供商 ID"
                value={provider()}
                onChange={(v) => {
                  provider.set(v)
                }}
              />
            </If>
            <Label text="名称" size={12} />
            <Field
              id="provider-name"
              label="名称"
              value={name()}
              onChange={(v) => {
                name.set(v)
              }}
            />
            <Label text="API 地址" size={12} />
            <Label text={url()} size={13} tone="muted-foreground" wrap />
            <Label text="模型 ID" size={12} />
            <Field
              id="provider-model"
              label="模型 ID"
              value={model()}
              onChange={(v) => {
                model.set(v)
              }}
            />
            <Label text="使用宿主环境中的 MAGPIE_API_KEY" tone="faint" size={12} />
            <View class="flex-row justify-end gap-2">
              <Action
                kind="option"
                label="取消"
                text="取消"
                onPress={() => {
                  form.set(false)
                }}
              />
              <Action
                id="provider-save"
                kind="primary"
                label="保存"
                text="保存"
                onPress={() => {
                  void submit()
                }}
                disabled={s.changing() || !provider() || !model() || !url()}
              />
            </View>
          </View>
        </If>
      </If>
    </Scroll>
  )
}

function Connection(p: { s: Store }) {
  const s = p.s,
    value = signal(String(s.port()))
  const valid = () => /^\d{1,5}$/.test(value()) && Number(value()) > 0 && Number(value()) <= 65535
  return (
    <View class="gap-4">
      <Label text="连接本机宿主" weight={600} size={19} />
      <Label
        text={s.status() + ' · localhost:' + String(s.port())}
        tone={s.online() ? 'primary' : 'danger'}
      />
      <Label text="Native 端口" weight={500} />
      <Field
        id="port"
        label="端口"
        value={value()}
        onChange={(v) => {
          value.set(v)
        }}
        onSubmit={() => {
          if (valid()) s.reconnect(Number(value()))
        }}
      />
      <If when={s.role() === 'desktop'}>
        <Label
          text="兼容连接支持会话、模型选择和任务读取。模型配置、插件目录与目标需要新版宿主。"
          wrap
          tone="muted-foreground"
        />
      </If>
      <Label text="仅连接本机。请先保存或清空草稿，再切换端口。" wrap tone="faint" size={13} />
      <View class="flex-row justify-end">
        <Action
          kind="primary"
          id="reconnect"
          label="连接"
          text="连接"
          disabled={!valid() || (s.hasDrafts() && Number(value()) !== s.port())}
          onPress={() => {
            s.reconnect(Number(value()))
          }}
        />
      </View>
    </View>
  )
}
const labels: Record<string, string[]> = {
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
const pluginIcons: Record<string, Glyph> = {
  settings: 'gear',
  'config-editor': 'sliders',
  'agent-loop': 'loop',
  llm: 'models',
  'llm-pi-ai': 'models',
  agent: 'subagent',
  'tool-todo': 'clock',
  tools: 'tools',
  'remote-access': 'permission',
  goal: 'compass',
  session: 'directory',
  'system-prompt': 'hint',
  'session-projection': 'panel',
}
function Plugins(p: { s: Store }) {
  const s = p.s,
    query = signal('')
  const items = () =>
    s
      .plugins()
      .filter(item =>
        [item.id, ...(labels[item.id] ?? [])]
          .join(' ')
          .toLowerCase()
          .includes(query().trim().toLowerCase()),
      )
  return (
    <View class="flex-1 gap-3">
      <View class="flex-row items-center">
        <Label text="内置插件" weight={600} size={18} />
        <Space />
        <If when={s.can('plugins.refresh')}>
          <Action
            kind="icon"
            icon="refresh"
            label="检查插件"
            onPress={() => {
              void s.run('plugins.refresh')
            }}
          />
        </If>
      </View>
      <Field
        id="plugin-query"
        label="搜索插件"
        placeholder="搜索插件"
        value={query()}
        onChange={(v) => {
          query.set(v)
        }}
      />
      <If
        when={!s.plugins().length}
        else={
          <If when={!items().length}>
            <Label text="没有匹配的插件" tone="faint" />
          </If>
        }
      >
        <Label
          wrap
          text="当前宿主没有提供插件目录。请在连接设置中选择新版宿主。"
          tone="muted-foreground"
        />
      </If>
      <List each={items()} keyExtractor={x => x.id} class="flex-1" estimatedItemSize={75}>
        {row => (
          <View class="flex-row items-center gap-3 py-3 border-b border-border">
            <View class="border border-border size-10 rounded-xl items-center justify-center">
              <Icon name={pluginIcons[row().id] ?? 'catalog'} size={19} tone="primary" />
            </View>
            <View class="flex-1 gap-1">
              <Label text={labels[row().id]?.[0] ?? row().id} weight={500} />
              <Label
                text={
                  row().kit
                    ? '独立插件 · ' + (row().version ?? '未知版本')
                    : (labels[row().id]?.[1] ?? row().id)
                }
                wrap
                tone="faint"
                size={12}
              />
            </View>
            <Label
              text={row().failed ? '需要检查' : row().loaded ? '已加载' : '未加载'}
              tone="muted-foreground"
              size={13}
            />
          </View>
        )}
      </List>
    </View>
  )
}
export function Directory(p: { s: Store }) {
  const s = p.s
  return (
    <View class="flex-1 px-12 py-7 gap-6 bg-background">
      <View class="flex-row gap-2 items-center">
        <Label size={21} weight={600} text={s.page() === 'plugins' ? '插件' : '自动化任务'} />
        <Space />
        <If when={s.page() === 'jobs'}>
          <Action
            id="jobs-new"
            kind="primary"
            label="新建"
            text="新建"
            onPress={() => {
              s.select('')
              s.todoMode.set(true)
            }}
          />
        </If>
        <Action
          id="back-chat"
          kind="icon"
          label="返回会话"
          icon="close"
          onPress={() => {
            s.page.set('chat')
          }}
        />
      </View>
      <If
        when={s.page() === 'plugins'}
        else={
          <View class="flex-1 items-center justify-center gap-4">
            <Icon name="clock" size={36} tone="hint" />
            <Label text="还没有自动化任务" weight={500} size={17} />
            <Label
              text="当前宿主不提供定时执行。可在会话中创建待办清单。"
              tone="muted-foreground"
              wrap
            />
            <Action
              kind="option"
              label="新建待办会话"
              text="新建待办会话"
              onPress={() => {
                s.select('')
                s.todoMode.set(true)
              }}
            />
          </View>
        }
      >
        <Plugins s={s} />
      </If>
    </View>
  )
}
function WorkspacePicker(p: { s: Store }) {
  const s = p.s
  const name = signal('')
  return (
    <View class="gap-3">
      <View class="flex-row gap-2 items-center">
        <View class="flex-1">
          <Field
            id="folder-name"
            label="工作区名称"
            placeholder="工作区名称"
            value={name()}
            onChange={v => name.set(v)}
            onSubmit={() => s.addFolder(name())}
          />
        </View>
        <Action
          id="folder-add"
          kind="primary"
          label="添加工作区"
          text="添加"
          disabled={!name().trim() || name().trim().length > 60 || s.folders().includes(name().trim())}
          onPress={() => s.addFolder(name())}
        />
      </View>
      <Label text="会话分组仅在当前窗口内生效，不授予文件访问权限。" tone="muted-foreground" wrap />
      <Each of={s.folders()} key="index">
        {item => (
          <Action
            kind="row"
            label={item()}
            text={item()}
            selected={s.folder() === item()}
            icon="folderOpen"
            onPress={() => s.switchFolder(item())}
          />
        )}
      </Each>
      <Action label="连接设置" text="连接设置" kind="option" onPress={() => s.settings('连接')} />
    </View>
  )
}
function Presets(p: { s: Store }) {
  const s = p.s
  return (
    <View class="gap-4">
      <Label text="Agent 预设" size={18} weight={600} />
      <Label
        text="选择工作方式。待办模式会在消息前添加 /todo，不会自动执行任务。"
        wrap
        tone="faint"
        size={13}
      />
      <View class="flex-row gap-3">
        <Each of={['标准模式', '待办模式']}>
          {(title, i) => (
            <Action
              kind="tile"
              selected={s.todoMode() === (i() === 1)}
              label={title()}
              onPress={() => {
                s.todoMode.set(i() === 1)
                if (s.panel() === 'presets') s.panel.set('')
              }}
            >
              <Label text={title()} weight={500} />
              <Label text={i() === 1 ? '计划与进度' : '日常对话'} tone="faint" size={12} />
            </Action>
          )}
        </Each>
      </View>
    </View>
  )
}

export function PalettePanel(p: { s: Store }) {
  const s = p.s
  const mentions = () => s.panel() === 'mentions'
  const commands = [
    { id: 'goal', label: '目标', keywords: ['goal'], group: '会话' },
    { id: 'todo', label: '待办', keywords: ['todo'], group: '会话' },
    { id: 'search', label: '搜索会话', keywords: ['search'], group: '会话' },
    { id: 'access', label: '权限', keywords: ['permission'], group: '设置' },
    { id: 'models', label: '模型设置', keywords: ['model'], group: '设置' },
    { id: 'settings', label: '通用设置', keywords: ['settings'], group: '设置' },
  ]
  return (
    <Palette
      title={mentions() ? '插入会话标题' : '搜索指令'}
      items={
        mentions()
          ? s.sessions().map(t => ({ id: t.sessionId, label: t.title, keywords: [], group: '会话标题' }))
          : [
            ...s.navigation.choices().map(item => ({
              id: 'open:' + item.id,
              label: item.title,
              keywords: [item.intent],
              group: '工具',
            })),
            ...commands,
          ]
      }
      cancel={() => {
        s.panel.set('')
      }}
      choose={(id) => {
        if (mentions()) {
          const item = s.sessions().find(t => t.sessionId === id)
          if (item) s.edit(s.draft() + item.title + ' ')
          s.panel.set('')
          return
        }
        if (s.draft() === '/') s.edit('')
        s.panel.set('')
        if (id === 'todo') s.edit('/todo ' + s.draft())
        if (id === 'models') s.settings('模型')
        if (id === 'settings') s.settings()
        if (id.startsWith('open:')) s.openCapability(id.slice(5))
        if (id === 'goal') s.right.set(true)
        if (id === 'access') s.panel.set('access')
        if (id === 'search') {
          s.sidebar.set(true)
          s.searching.set(true)
        }
      }}
    />
  )
}
const titles: Record<Panel, string> = {
  '': '',
  welcome: '开始使用',
  settings: '设置',
  workspaces: '工作区',
  presets: '选择模式',
  access: '权限',
  about: '关于 Cordis Desktop',
  plugins: '插件',
  automation: '自动化任务',
  shortcuts: '快捷键',
  commands: '快捷指令',
  mentions: '引用会话标题',
}
export function Panels(p: { s: Store }) {
  const s = p.s
  const welcome = () => s.panel() === 'welcome'
  const settings = () => s.panel() === 'settings'
  const large = () => settings() || s.panel() === 'plugins'
  return (
    <Sheet
      open={!!s.panel() && s.panel() !== 'commands' && s.panel() !== 'mentions'}
      title={titles[s.panel()]}
      compact={welcome()}
      close={() => {
        if (welcome()) return s.finishWelcome()
        s.panel.set('')
        s.notice.set('')
      }}
      width={Math.min(welcome() ? 380 : large() ? 800 : 500, windowSize().width - 60)}
      height={Math.min(welcome() ? 188 : large() ? 800 : 345, windowSize().height - 72)}
    >
      <If when={welcome()}>
        <Label text="添加自定义模型提供商，即可开始使用。你的项目和文件保存在本地。" wrap />
        <Space />
        <View class="flex-row justify-end gap-2">
          <Action
            id="welcome-later"
            label="稍后设置"
            text="稍后设置"
            kind="outline"
            onPress={() => s.finishWelcome()}
          />
          <Action
            id="welcome-add"
            label="添加模型"
            text="添加模型"
            kind="primary"
            onPress={() => s.finishWelcome(true)}
          />
        </View>
      </If>
      <If when={settings()}>
        <View class="flex-row flex-1 gap-5">
          <View class="w-[164px] gap-1">
            <Each of={sections} key={a => a.title}>
              {item => (
                <Action
                  kind="tab"
                  id={'tab-' + item().title}
                  selected={s.tab() === item().title}
                  label={item().title}
                  icon={item().icon}
                  text={item().title}
                  onPress={() => {
                    s.notice.set('')
                    s.tab.set(item().title)
                  }}
                />
              )}
            </Each>
          </View>
          <View class="flex-1 px-4">
            <If when={s.tab() === '通用设置'}>
              <General s={s} />
            </If>
            <If when={s.tab() === '模型'}>
              <Models s={s} />
            </If>
            <If when={s.tab() === '连接'}>
              <Connection s={s} />
            </If>
            <If when={s.tab() === '软件更新'}>
              <Updates s={s} />
            </If>
            <If when={s.tab() === '内置插件'}>
              <Plugins s={s} />
            </If>
            <If when={s.tab() === 'Agent 预设'}>
              <Presets s={s} />
            </If>
          </View>
        </View>
      </If>
      <If when={!settings() && !welcome()}>
        <View class="flex-1 px-3 pt-2 gap-3">
          <If when={s.panel() === 'plugins'}>
            <Plugins s={s} />
          </If>
          <If when={s.panel() === 'presets'}>
            <Presets s={s} />
          </If>
          <If when={s.panel() === 'shortcuts'}>
            <Each
              of={[
                '新会话 · ⌘ N',
                '搜索会话 · ⌘ K',
                '切换侧栏 · ⌘ B',
                '会话工具 · ⇧ ⌘ B',
                '设置 · ⌘ ,',
                '关闭弹窗 · Escape',
              ]}
            >
              {t => <Label text={t()} />}
            </Each>
          </If>
          <If when={s.panel() === 'access'}>
            <Label text="工作区内修改" weight={600} />
            <Label
              text="工具执行范围由宿主授权。此客户端不能扩大权限或绕过审批。"
              wrap
              tone="muted-foreground"
            />
          </If>
          <If when={s.panel() === 'workspaces'}>
            <WorkspacePicker s={s} />
          </If>
          <If when={s.panel() === 'automation'}>
            <Label text="当前宿主尚未开放自动化任务。" wrap />
            <Label text="会话目标和任务进度可以在右侧工具栏查看。" tone="muted-foreground" wrap />
            <Action
              label="查看会话工具"
              text="查看会话工具"
              kind="option"
              onPress={() => {
                s.panel.set('')
                s.right.set(true)
              }}
            />
          </If>
          <If when={s.panel() === 'about'}>
            <Label text="Cordis Desktop · 0.1.0" size={20} weight={600} />
            <Label
              text="基于 Native Shell 和 DSH Semantic 的独立实验客户端，非 DeepSeek 官方发行。"
              tone="muted-foreground"
              wrap
            />
            <Label text={s.status() + ' · localhost:' + String(s.port())} />
          </If>
        </View>
      </If>
      <If when={s.notice()}>
        <Label text={s.notice()} tone="danger" wrap />
      </If>
    </Sheet>
  )
}
