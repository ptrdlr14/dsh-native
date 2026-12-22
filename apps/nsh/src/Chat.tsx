import { View, List, signal, token, cleanup, type ViewRef } from 'nsh'
import { PalettePanel } from './Panels'
import { Action, Label, Space, Icon, Choice, Commands, Field, BubbleText, SuggestionBox } from './ui'
import { ChatCard } from './ChatCard'
import { routeKey, type Store } from './store'

function Composer(p: { s: Store; width: number; hero: boolean }) {
  const s = p.s,
    height = signal(52)
  const anchor=signal<ViewRef>()
  const model = () => s.detail().model ?? s.model()?.model ?? '请选择模型'
  return (
    <View style={{ width: p.width }}>
      <If when={p.hero}>
        <View class="flex-row items-center h-7 gap-1 pl-1 mb-2">
          <Action
            kind="pill"
            icon="directory"
            size={14}
            text={s.folder()}
            label="选择工作区"
            end="angle"
            onPress={() => {
              s.panel.set('workspaces')
            }}
          />
          <Action
            kind="pill"
            icon="preset"
            size={14}
            text={s.todoMode() ? '待办模式' : '标准模式'}
            label="选择模式"
            end="angle"
            onPress={() => {
              s.panel.set('presets')
            }}
          />
        </View>
      </If>
      <View
        testID="composer"
        ref={(v)=>{anchor.set(v)}}
        style={{
          backgroundColor: token('layer'),
          borderWidth: 0.5,
          borderColor: token('border'),
          borderRadius: 28,
          padding: 8,
          gap: 12,
          boxShadow: '0px 3px 16px 1px ' + token('shadowink'),
        }}
      >
        <View style={{ height: s.draft() ? height() : 52 }}>
          <Field
            id="message"
            label="消息"
            placeholder="描述你想要构建的内容，/ 调用指令，@ 引用对话"
            multi
            auto
            size={s.prefs().size}
            value={s.draft()}
            onChange={(value) => {
              s.edit(value)
              if (value === '/') s.panel.set('commands')
              if (/(^|\s)@$/.test(value) && s.sessions().length) s.panel.set('mentions')
            }}
            onSubmit={() => {
              void s.send()
            }}
            onHeight={(n) => {
              height.set(Math.max(52, Math.min(180, Math.ceil(n))))
            }}
          />
        </View>
        <View class="flex-row items-center gap-2 h-[34px]">
          <Commands
            id="add"
            kind="soft"
            icon="add"
            size={15}
            label="添加"
            top
            items={[
              {
                text: '快捷指令',
                icon: 'hint',
                onPress: () => {
                  s.panel.set('commands')
                },
              },
              {
                text: '设置会话目标',
                icon: 'compass',
                onPress: () => {
                  s.right.set(true)
                },
              },
              {
                text: '选择模型',
                icon: 'models',
                onPress: () => {
                  s.settings('模型')
                },
              },
              {
                text: '快捷键',
                icon: 'hint',
                onPress: () => {
                  s.panel.set('shortcuts')
                },
              },
            ]}
          />
          <Action
            id="permission"
            kind="pill"
            icon="permission"
            size={14}
            label="权限"
            text={p.width > 480 ? '工作区内修改' : ''}
            tone="muted-foreground"
            end="angle"
            onPress={() => {
              s.panel.set('access')
            }}
          />
          <Space />
          <View style={{ maxWidth: Math.min(280, p.width * 0.45), marginRight: 10 }}>
            <If
              when={!s.selected() && s.models()?.entries.length}
              else={
                <Commands
                  id="model-picker"
                  kind="pill"
                  text={model()}
                  label="选择模型"
                  tone="muted-foreground"
                  top
                  arrow
                  items={[
                    { text: s.selected() ? model() : '暂无可用模型', disabled: true, onPress: () => {} },
                    { text: '模型设置', icon: 'gear', onPress: () => s.settings('模型') },
                  ]}
                />
              }
            >
              <Choice
                id="model-choice"
                label="选择模型"
                plain
                value={s.choice()}
                tone="muted-foreground"
                items={(s.models()?.entries ?? []).map(r => ({ value: routeKey(r), title: r.model }))}
                change={(v) => {
                  s.choice.set(v)
                }}
              />
            </If>
          </View>
          <If
            when={s.detail().turn}
            else={
              <Action
                id="send"
                kind="send"
                label="发送消息"
                icon="send"
                size={17}
                disabled={!s.draft().trim() || s.sending()}
                onPress={() => {
                  void s.send()
                }}
              />
            }
          >
            <Action id="stop" kind="send" label="停止生成" onPress={s.stop}>
              <View class="bg-primary-foreground size-3 rounded-[3px]" />
            </Action>
          </If>
        </View>
      </View>
      <SuggestionBox width={p.width} anchor={anchor()} open={s.panel()==='commands'||s.panel()==='mentions'} close={()=>{s.panel.set('')}}>
        <PalettePanel s={s}/>
      </SuggestionBox>
      <If when={s.notice() && !s.panel()}>
        <View class="mx-3 mt-3">
          <Label text={s.notice()} size={13} wrap tone="danger" />
        </View>
      </If>
    </View>
  )
}

function Timeline(p: { s: Store; width: number }) {
  const s = p.s
  cleanup(() => {
    s.chat(undefined)
  })
  return (
    <View class="flex-1 w-full items-center">
      <View class="h-[50px] justify-center" style={{ width: p.width, paddingHorizontal: 42 }}>
        <Label text={s.title()} weight={500} center />
      </View>
      <If when={s.history().from > s.earlier().length}>
        <Action
          id="previous"
          kind="link"
          label="更早消息"
          text={s.paging() ? '加载中…' : '查看更早消息'}
          tone="muted-foreground"
          onPress={() => {
            void s.previous()
          }}
        />
      </If>
      <List
        class="flex-1 w-full"
        each={s.messages()}
        keyExtractor={(_, i) => String(s.history().from - s.earlier().length + i)}
        ref={(ref) => {
          s.chat(ref)
        }}
        estimatedItemSize={68}
        initialScrollAtEnd
      >
        {message => (
          <View
            style={{ width: p.width, alignSelf: 'center', paddingHorizontal: 14, paddingVertical: 11 }}
          >
            <If
              when={message().role === 'user'}
              else={
                <View class="gap-3">
                  <If when={message().content}>
                    <BubbleText
                      value={message().content}
                      size={s.prefs().size}
                      markdown={s.prefs().markdown}
                    />
                  </If>
                  <If when={message().card}>
                    {card => <ChatCard s={s} snapshot={card()} />}
                  </If>
                </View>
              }
            >
              <View class="self-end rounded-[18px] px-4 py-2.5 bg-badge" style={{ maxWidth: '86%' }}>
                <Label text={message().content} size={s.prefs().size} wrap />
              </View>
            </If>
          </View>
        )}
      </List>
      <If when={s.detail().turn}>
        <View style={{ width: p.width, padding: 14, gap: 10 }}>
          <Label text={s.history().pending ?? ''} wrap />
          <Label text="正在生成…" tone="faint" />
        </View>
      </If>
      <If when={s.detail().error && !s.notice()}>
        <Label text={s.detail().error ?? ''} tone="danger" />
      </If>
    </View>
  )
}

export function Chat(p: { s: Store }) {
  const s = p.s,
    available = signal(980)
  const width = () =>
    Math.max(240, Math.min(Math.max(712, available() * 0.64 + 36), 952, available() - 32))
  const hero = () => !s.selected() || (!s.messages().length && !s.detail().turn && !s.detail().error)
  return (
    <View
      class="flex-1 items-center bg-background pt-2 pr-[7px]"
      onLayout={(e) => {
        available.set(e.bounds.size.width)
      }}
    >
      <If when={hero()} else={<Timeline s={s} width={width()} />}>
        <Space />
        <View class="flex-row items-center justify-center gap-[10px] mb-6 h-8">
          <Icon name="whaleLarge" width={34} height={25} />
          <Label text="探索未至之境" size={26} weight={500} />
          <View class="bg-badge rounded-full px-2" style={{ marginTop: -8, marginLeft: -3 }}>
            <Label text="预览版" size={12} tone="badge-ink" weight={500} />
          </View>
        </View>
      </If>
      <Composer s={s} hero={hero()} width={width()} />
      <If when={hero()} else={<View class="h-6" />}>
        <Space />
      </If>
      <If when={!s.sidebar()}>
        <View class="absolute top-[11px] left-3 flex-row gap-1">
          <Action
            id="expand"
            kind="icon"
            icon="collapse"
            label="展开侧栏"
            tone="muted-foreground"
            onPress={() => {
              s.sidebar.set(true)
            }}
          />
          <Action
            kind="icon"
            icon="compose"
            label="新建会话"
            onPress={() => {
              s.select('')
            }}
          />
        </View>
      </If>
      <If when={!s.right()}>
        <View class="absolute top-[11px] right-3">
          <Action
            id="tools"
            kind="icon"
            icon="panel"
            size={15}
            label="打开右侧栏"
            tone="muted-foreground"
            onPress={() => {
              s.right.set(true)
            }}
          />
        </View>
      </If>
    </View>
  )
}
