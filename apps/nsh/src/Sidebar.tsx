import { View, List } from 'nsh'
import { Action, Label, Space, Icon, Commands, Field } from './ui'
import type { Store } from './store'

export function Sidebar(p: { s: Store }) {
  const s = p.s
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
          label="会话排序"
          icon="filters"
          size={15}
          tone="muted-foreground"
          kind="icon"
          items={[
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
      <Action
        id="workspace"
        label={s.expanded() ? '折叠默认工作区' : '展开默认工作区'}
        onPress={() => {
          s.expanded.set(!s.expanded())
        }}
      >
        <Icon name={s.expanded() ? 'folderOpen' : 'directory'} tone="folder" />
        <Label text="默认工作区" />
      </Action>
      <If when={s.expanded()} else={<Space />}>
        <If when={!s.selected() && !s.query()}>
          <Action
            id="blank"
            kind="history"
            text="新会话"
            label="空白会话"
            selected={s.page() === 'chat'}
            onPress={() => {
              s.select('')
            }}
          />
        </If>
        <If when={s.query() && !s.filtered().length}>
          <View class="px-7 py-2">
            <Label text="未找到相关会话" tone="faint" size={13} />
          </View>
        </If>
        <List class="flex-1" each={s.filtered()} estimatedItemSize={34} keyExtractor={t => t.sessionId}>
          {t => (
            <View class="mb-[2px]">
              <Action
                kind="history"
                label={t().title}
                text={t().title}
                selected={s.page() === 'chat' && s.selected() === t().sessionId}
                onPress={() => {
                  s.select(t().sessionId)
                }}
              >
                <If when={t().running}>
                  <View class="size-1.5 rounded-full bg-primary" />
                </If>
              </Action>
            </View>
          )}
        </List>
      </If>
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
