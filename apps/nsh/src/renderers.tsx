import { computed, View, Scroll, Text } from 'nsh'
import { BasicForm } from './BasicForm'
import { LocalWorkspace } from './workspace'
import { Extensions } from 'nsh/extensions'
import { Label, Space, Action, Choice, Commands } from './ui'
import type { Store } from './store'
import * as ui from './ui'
import type { ExtensionAPI, Presentation } from './extension-api'

export function installRenderers(s: Store, activate?: (api: ExtensionAPI) => void) {
  const api: ExtensionAPI = { ui, registerRenderer: s.navigation.register }
  activate?.(api)
  if (Extensions.list().length)
    void Extensions.activate(api).then((results) => {
      if (results.some(item => !item.ok)) s.notice.set('部分本地展示扩展加载失败。')
    })
}

export function CapabilityPage(p: { s: Store }) {
  const s = p.s
  const entry = computed(() => s.navigation.choices().find(c => c.id === s.active()))
  const selected = () => s.currentCopy().renderer
  const title = (n: number) => (n ? '副本 ' + String(n) : '默认布局')
  const chosen = computed(() => {
    const options = entry()?.matches ?? []
    if (selected()) return options.find(r => r.id === selected())
    return entry()?.primary
  })
  const portable = () =>
    !chosen() &&
    (!!entry()?.query ||
      (selected() !== 'basic' &&
        (selected() === 'panels' ||
          !!entry()?.panels.length ||
          !!entry()?.layout ||
          !!s.currentCopy().parts)))
  const visible = computed(() => {
    const renderer = chosen()
    return renderer
      ? [{ renderer, key: [entry()?.ref, entry()?.command?.ref, renderer.id].join('/') }]
      : []
  })
  function presentation(): Presentation {
    const source = entry()?.ref,
      target = entry()?.command
    const writable = () =>
      !!target &&
      entry()?.ref === source &&
      entry()?.command?.ref === target.ref &&
      s.payload() !== undefined
    return {
      payload: () => (entry()?.ref === source ? s.payload() : undefined),
      writable,
      invoke: input => (target && writable() ? s.run(target.id, input) : Promise.resolve(false)),
      sidebar: s.sidebar,
      notice: s.notice,
      online: s.online,
      changing: s.changing,
      currentCopy: s.currentCopy,
      updateCopy: s.updateCopy,
      close: () => {
        s.show('chat')
      },
    }
  }
  return (
    <View class="flex-1">
      <View class="flex-row items-center justify-end gap-2 px-6 pt-3">
        <Label text={entry()?.title ?? '等待能力恢复'} weight={600} />
        <Space />
        <Commands
          id="copies"
          label="本地布局"
          kind="option"
          icon="panel"
          text={title(s.currentCopy().number)}
          items={[
            ...s.library().copies.map(c => ({
              text: '切换到' + title(c.number),
              disabled: c.number === s.currentCopy().number,
              onPress: () => {
                s.chooseCopy(c.number)
              },
            })),
            {
              text: '复制当前布局',
              disabled: s.library().copies.length >= 64,
              onPress: s.duplicateCopy,
            },
            { text: '删除当前副本', disabled: s.currentCopy().number === 0, onPress: s.removeCopy },
          ]}
        />
        <If when={!entry()?.query}>
          <Choice
            label="展示方式"
            id="renderer"
            items={[
              { title: '基础数据', value: 'basic' },
              { title: '组合面板', value: 'panels' },
              ...(entry()?.matches ?? []).map(r => ({ title: r.title, value: r.id })),
            ]}
            value={chosen()?.id ?? (portable() ? 'panels' : 'basic')}
            change={(id) => {
              s.updateCopy({ renderer: id })
            }}
          />
        </If>
        <Action
          id="exit-capability"
          kind="icon"
          icon="close"
          label="关闭当前视图"
          onPress={() => {
            s.show('chat')
          }}
        />
      </View>
      <If
        when={chosen()}
        else={
          <If
            when={portable()}
            else={
              <Scroll class="flex-1" contentClass="p-6 gap-3">
                <If
                  when={s.payload() !== undefined}
                  else={<Label text="资源不可用，等待恢复" tone="faint" />}
                >
                  <Each
                    of={Object.entries(
                      s.payload() && typeof s.payload() === 'object'
                        ? (s.payload() as Record<string, unknown>)
                        : { value: s.payload() },
                    )}
                    key={row => row[0]}
                  >
                    {row => (
                      <View class="gap-1 py-2 border-b border-border">
                        <Label text={row()[0]} weight={500} />
                        <Text class="text-muted-foreground">{JSON.stringify(row()[1])}</Text>
                      </View>
                    )}
                  </Each>
                  <Each
                    of={entry()?.forms ?? []}
                    key={form => form.action.ref + '/' + (entry()?.ref ?? '')}
                  >
                    {form => <BasicForm s={s} action={form().action} fields={form().fields} />}
                  </Each>
                  <If when={s.notice()}>{v => <Label tone="danger" text={v()} />}</If>
                </If>
              </Scroll>
            }
          >
            <LocalWorkspace s={s} />
          </If>
        }
      >
        <Each of={visible()} key={item => item.key}>
          {item => item().renderer.render(presentation())}
        </Each>
      </If>
    </View>
  )
}
