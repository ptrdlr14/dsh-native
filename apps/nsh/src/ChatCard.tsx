import { signal, View } from 'nsh'
import { ScalarForm } from './BasicForm'
import type { ChatSnapshot, Store } from './store'
import { Action, Label } from './ui'

export function ChatCard(p: { s: Store; snapshot: ChatSnapshot }) {
  const saved = signal<{ source: string; number: number }>()
  const busy = signal(false)
  const expanded = signal(false)
  const saving = signal(false)
  const preview = () => !!live()?.review && !p.snapshot.results.length
  const changed = signal(false)
  const error = signal('')
  let revision = 0
  const live = () => {
    const card = p.s.liveCard()
    return card?.id === p.snapshot.id && !p.s.detail().turn ? card : undefined
  }
  function edit() {
    revision++
    changed.set(true)
    error.set('')
  }
  async function run(input: Record<string, unknown>) {
    if (busy()) return
    edit()
    const current = revision
    busy.set(true)
    try {
      await p.s.readCard(p.snapshot.id, input)
      if (current === revision) changed.set(false)
    } catch {
      if (current === revision) error.set('查询失败，请检查输入或重新请求表单。')
    } finally {
      busy.set(false)
    }
  }
  async function saveOrOpen() {
    if (saving()) return
    if (preview()) {
      p.s.retireCard()
      return
    }
    const item = saved()
    if (item) {
      p.s.openCapability(item.source)
      p.s.chooseCopy(item.number)
      return
    }
    try {
      saving.set(true)
      saved.set(await p.s.saveCard(p.snapshot.id))
    } catch {
      error.set('添加失败，请检查权限或工作台容量。')
    } finally {
      saving.set(false)
    }
  }
  return (
    <View class="gap-3 p-3 rounded-2xl bg-badge">
      <View class="flex-row items-center justify-between gap-2">
        <Label text={p.snapshot.title} weight={600} />
        <If when={live()}>
          <Action
            id="chat-save"
            kind="link"
            disabled={saving()}
            label={preview() ? '放弃方案' : '添加或打开工作台副本'}
            text={preview() ? '放弃方案' : saved() ? '打开副本 ' + String(saved()?.number) : '添加到工作台'}
            onPress={() => {
              void saveOrOpen()
            }}
          />
        </If>
      </View>
      <If when={live()?.review}>
        {lines => (
          <View class="gap-2">
            <Label text={lines()[0]} tone="muted-foreground" size={13} wrap />
            <Label text={lines()[1]} tone="muted-foreground" size={13} wrap />
            <Action id="chat-review" kind="link" label="计算规则" text={expanded() ? '收起计算规则' : '查看计算规则'}
              onPress={() => { expanded.set(!expanded()) }} />
            <Each of={expanded() ? lines().slice(2) : []} key="index">
              {line => <Label text={line()} size={13} wrap />}
            </Each>
          </View>
        )}
      </If>
      <If
        when={live()}
        else={
          <Label
            text={p.snapshot.inputs.length
              ? '历史快照 · ' + p.snapshot.inputs.map(v => v.label + ' ' + v.value).join(' · ')
              : '历史快照 · 未查询'}
            size={13}
            tone="muted-foreground"
            wrap
          />
        }
      >
        {card => (
          <ScalarForm id="chat-query" fields={card().fields} busy={busy()}
            submit={busy() ? '正在查询…' : preview() ? '确认试算' : '查询'} changed={edit} run={run} />
        )}
      </If>
      <If when={error() && live()}><Label text={error()} tone="danger" wrap /></If>
      <Each of={live() && changed() ? [] : p.snapshot.results} key="index">
        {row => (
          <View class="flex-row items-center gap-3">
            <Label text={row().label} tone="muted-foreground" size={13} />
            <View class="flex-1"><Label text={row().value} weight={500} wrap /></View>
          </View>
        )}
      </Each>
    </View>
  )
}
