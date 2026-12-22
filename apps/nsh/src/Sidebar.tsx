import { View, List, computed } from 'nsh'
import { Action, Label, Space, Icon, Commands, Field } from './ui'
import type { Store } from './store'

export function Sidebar(p: { s: Store }) {
  const s = p.s
  type Row = { id: string; folder?: string; session?: ReturnType<typeof s.filtered>[number] }
  const opened = (name: string) =>
    !name || !!s.query() || s.grouping() === 'tree' || (s.folder() === name && s.expanded())
  const rows = computed(() => {
    const flat = s.grouping() === 'flat'
    const byFolder = new Map<string, Row[]>()
    for (const item of s.filtered()) {
      const name = flat ? '' : (s.groups().get(item.sessionId) ?? '默认工作区')
      const list = byFolder.get(name) ?? []
      list.push({ id: 'thread:' + item.sessionId, session: item })
      byFolder.set(name, list)
    }
    const result: Row[] = []
    for (const name of flat ? [''] : s.folders()) {
      if (name) result.push({ id: 'folder:' + name, folder: name })
      if (!opened(name)) continue
      if ((flat || s.folder() === name) && !s.selected() && !s.query() && s.visibility() !== 'archived')
        result.push({ id: 'new' })
      result.push(...(byFolder.get(name) ?? []))
    }
    return result
  })
  const search = () => {
    s.show('chat')
    s.searching.set(!s.searching())
    s.query.set('')
  }
  return (
    <View class="flex-1 bg-rail px-3 pt-[6px] pb-[10px] border-r border-border" style={{ width: 280 }}>
      <View class="flex-row items-center h-[60px] pl-1 gap-2">
        <Icon name="whale" width={24} height={18} />
        <Icon name="wordmark" width={156} height={24} />
        <Space />
        <Action
          id="collapse"
          icon="collapse"
          kind="icon"
          label="收起侧栏"
          tone="muted-foreground"
          onPress={() => {
            s.sidebar.set(false)
          }}
        />
      </View>
      <View class="mt-1 mx-[2px] mb-3">
        <Action
          id="new"
          icon="compose"
          size={14}
          kind="new"
          text="新会话"
          label="新建会话"
          onPress={() => {
            s.select('')
          }}
        />
      </View>
      <View class="mx-[2px] gap-[2px]">
        <Action
          id="plugins"
          text="插件"
          label="插件"
          icon="catalog"
          selected={s.page() === 'plugins'}
          onPress={() => {
            s.show('plugins')
          }}
        />
        <Action
          id="jobs"
          text="自动化任务"
          label="自动化任务"
          icon="clock"
          selected={s.page() === 'jobs'}
          onPress={() => {
            s.show('jobs')
          }}
        />
        <Each of={s.navigation.choices().filter(item => item.available)} key={item => item.id}>
          {item => (
            <Action
              id={item().intent}
              label={item().title}
              text={item().title}
              icon={item().icon}
              selected={s.page() === 'capability' && s.active() === item().id}
              onPress={() => {
                s.openCapability(item().id)
              }}
            >
              <Space />
              <If when={item().badge}>
                <View class="rounded-md bg-badge px-1.5">
                  <Label text={item().badge ?? ''} size={11} tone="badge-ink" />
                </View>
              </If>
            </Action>
          )}
        </Each>
        <Commands
          id="extras"
          label="更多工具"
          text="更多"
          icon="more"
          items={[
            {
              text: '会话工具',
              icon: 'tools',
              onPress: () => {
                s.right.set(true)
              },
            },
            { text: '搜索会话', icon: 'search', onPress: search },
            {
              text: '快捷键',
              icon: 'hint',
              onPress: () => {
                s.panel.set('shortcuts')
              },
            },
          ]}
        />
      </View>
      <View class="flex-row items-center mt-3 mb-2 pl-1 gap-1 h-7">
        <Label text="工作区" tone="faint" />
        <Space />
        <Action
          id="search"
          icon="search"
          size={14}
          kind="icon"
          tone="muted-foreground"
          label="搜索会话"
          onPress={search}
        />
        <Commands
          id="filters"
          label="视图选项"
          icon="filters"
          size={15}
          tone="muted-foreground"
          kind="icon"
          items={[
            {
              text: '按工作区',
              onPress: () => s.grouping.set('workspace'),
            },
            { text: '按工作区树', onPress: () => s.grouping.set('tree') },
            { text: '单列表', onPress: () => s.grouping.set('flat') },
            {
              text: '最近更新',
              icon: 'clock',
              onPress: () => {
                s.recent.set(true)
              },
            },
            {
              text: '最早创建',
              icon: 'filters',
              onPress: () => {
                s.recent.set(false)
              },
            },
            { text: '隐藏已归档', onPress: () => s.visibility.set('active') },
            { text: '全部对话（显示已归档）', onPress: () => s.visibility.set('all') },
            { text: '仅显示已归档', onPress: () => s.visibility.set('archived') },
          ]}
        />
        <Action
          id="folders"
          icon="folderPlus"
          size={15}
          kind="icon"
          tone="muted-foreground"
          label="管理工作区"
          onPress={() => {
            s.panel.set('workspaces')
          }}
        />
      </View>
      <If when={s.searching()}>
        <View class="flex-row items-center gap-1 mb-1">
          <View class="flex-1">
            <Field
              id="query"
              label="搜索会话标题"
              placeholder="搜索会话标题"
              auto
              value={s.query()}
              onChange={(v) => {
                s.query.set(v)
              }}
            />
          </View>
          <Action id="end-search" icon="close" kind="icon" label="结束搜索" onPress={search} />
        </View>
      </If>
      <If when={(!!s.query() || s.visibility() === 'archived') && !s.filtered().length}>
        <View class="px-7 py-2">
          <Label text={s.query() ? '未找到相关会话' : '还没有已归档的会话'} tone="faint" size={13} />
        </View>
      </If>
      <List class="flex-1" each={rows()} estimatedItemSize={34} keyExtractor={row => row.id}>
        {row => (
          <View>
            <If when={row().folder}>
              {name => (
                <Action
                  id={name() === '默认工作区' ? 'workspace' : undefined}
                  label={(opened(name()) ? '折叠' : '展开') + name()}
                  onPress={() => {
                    if (s.folder() === name() && s.grouping() === 'workspace')
                      s.expanded.set(!s.expanded())
                    else s.switchFolder(name())
                  }}
                >
                  <Icon name={opened(name()) ? 'folderOpen' : 'directory'} tone="folder" />
                  <Label text={name()} />
                </Action>
              )}
            </If>
            <If when={row().id === 'new'}>
              <Action
                id="blank"
                kind="history"
                text="新会话"
                label="空白会话"
                selected={s.page() === 'chat'}
                onPress={() => s.select('')}
              />
            </If>
            <If when={row().session}>
              {t => (
                <View class="flex-row items-center mb-[2px]">
                  <View class="flex-1">
                    <Action
                      kind="history"
                      label={t().title}
                      text={t().title}
                      selected={s.page() === 'chat' && s.selected() === t().sessionId}
                      onPress={() => s.select(t().sessionId)}
                    >
                      <If when={t().running}>
                        <View class="size-1.5 rounded-full bg-primary" />
                      </If>
                    </Action>
                  </View>
                  <Commands
                    id={'thread-' + t().sessionId}
                    label={'会话选项 · ' + t().title}
                    icon="dots"
                    kind="icon"
                    tone="faint"
                    items={[
                      {
                        text: s.archived().has(t().sessionId) ? '取消归档' : '归档会话',
                        onPress: () => s.toggleArchive(t().sessionId),
                      },
                    ]}
                  />
                </View>
              )}
            </If>
          </View>
        )}
      </List>
      <View class="flex-row items-center">
        <View class="flex-1">
          <Commands
            id="more"
            label="更多选项"
            text="更多"
            icon="dots"
            top
            items={[
              {
                text: '设置',
                icon: 'gear',
                onPress: () => {
                  s.settings()
                },
              },
              {
                text: '模型',
                icon: 'models',
                onPress: () => {
                  s.settings('模型')
                },
              },
              {
                text: '连接设置',
                icon: 'refresh',
                onPress: () => {
                  s.settings('连接')
                },
              },
              {
                text: '关于 Cordis Desktop',
                icon: 'info',
                onPress: () => {
                  s.panel.set('about')
                },
              },
            ]}
          />
        </View>
        <If when={!s.online()}>
          <Action
            id="offline"
            kind="link"
            label="连接宿主"
            text={s.status()}
            tone="faint"
            onPress={() => {
              s.settings('连接')
            }}
          />
        </If>
      </View>
    </View>
  )
}
