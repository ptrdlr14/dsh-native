import { mount, cleanup, signal, View, Scroll } from 'nsh'
import { Window } from 'nsh/desktop'
import { Label, Action, Space } from './src/ui'
import { credential } from './src/transport'
import { ScalarForm } from './src/BasicForm'
import { sections } from './src/QueryPanel'
import type { FormField, OutputSchema } from './src/navigation'
import { channel } from './research/hybrid/wire.mjs'
import local from './local.mjs'

type Row = { id: string; name: string; [field: string]: string | number }
type Projection = {
  source?: { contract: { fields: Record<string, string> } }
  target?: { entry: { ref: string }; spec: { output: OutputSchema } }
  fields: FormField[]
  record?: Row
  rows: Row[]
  select: (row: Row) => boolean
  canRun: boolean
  following: boolean
  weight?: number
  status: string
  result?: unknown
}

function Study() {
  const state = signal<Projection>()
  const status = signal('正在连接')
  let client: ReturnType<typeof channel> | undefined,
    closed = false
  cleanup(() => {
    closed = true
    client?.close()
  })
  function disconnected() {
    if (!closed) {
      state.set(undefined)
      status.set('连接已断开')
    }
  }
  void credential(local.port)
    .then((auth) => {
      if (closed) return
      if (auth.role !== 'nsh') throw Error('Wrong role')
      const ws = new WebSocket('ws://localhost:' + String(local.port) + '/semantic/v1')
      client = channel(
        ws,
        local.approved,
        { token: auth.token, versions: [1], features: ['snapshot.v1', 'catalog.v1'] },
        (next: Projection) => {
          state.set(next)
          status.set(next.following ? '跟随当前商品' : '已连接')
        },
        disconnected,
        disconnected,
      )
    })
    .catch(disconnected)
  const rows = () => state()?.rows ?? []
  const labels = () => state()?.source?.contract.fields ?? {}
  const record = () => state()?.record
  const data = () => (state()?.result ? sections(state()?.result, state()?.target?.spec.output) : [])
  const formula = () =>
    local.approved.plan.terms
      .map(
        ({ key, factor }) =>
          (labels()[key] ?? key) +
          ' ' +
          String(record()?.[key] ?? '—') +
          (factor === 1 ? '' : ' × ' + String(factor)),
      )
      .join(' ＋ ')
  return (
    <Scroll class="flex-1 bg-background" contentClass="gap-4 p-7">
      <View class="flex-row items-center">
        <Label text="商品配送工作台" size={23} weight={650} />
        <Space />
        <Label text={status()} tone="primary" />
      </View>
      <View class="flex-row gap-4">
        <View class="flex-1 p-4 gap-3 bg-layer border border-border rounded-2xl">
          <View class="flex-row items-center">
            <Label text="商品列表" size={16} weight={600} />
            <Space />
            <Label text={'实时 · ' + String(rows().length) + ' 条'} tone="muted-foreground" size={13} />
          </View>
          <Each of={rows()} key={row => row.id}>
            {row => (
              <Action
                id={'product-' + row().id}
                text={row().name}
                label={row().name}
                selected={record()?.id === row().id}
                onPress={() => {
                  state()?.select(row())
                }}
              />
            )}
          </Each>
        </View>
        <View class="flex-1 p-4 gap-2 bg-layer border border-border rounded-2xl">
          <Label text="商品详情" weight={600} size={16} />
          <If when={!record()}>
            <Label text="请选择一件商品" tone="muted-foreground" />
          </If>
          <Each of={Object.entries(record() ?? {})} key={pair => pair[0]}>
            {pair => (
              <View class="flex-row items-center">
                <Label text={labels()[pair()[0]] ?? pair()[0]} size={13} tone="muted-foreground" />
                <Space />
                <Label text={String(pair()[1])} />
              </View>
            )}
          </Each>
        </View>
      </View>
      <View class="p-4 gap-3 bg-layer border border-border rounded-2xl">
        <View class="flex-row items-center">
          <Label text="运费试算" size={16} weight={600} />
          <Space />
          <Label text="本地示例费率 · 不创建订单" tone="muted-foreground" size={13} />
        </View>
        <If
          when={state()?.canRun}
          else={
            <Label text={state()?.target ? '等待商品选择' : '等待运费服务'} tone="muted-foreground" />
          }
        >
          <View class="flex-row items-center gap-3 p-3 rounded-xl bg-badge">
            <Label text={formula()} size={13} wrap />
            <Space />
            <Label text={'包裹总重 ' + String(state()?.weight) + ' kg'} tone="primary" weight={600} />
          </View>
          <View class="flex-row gap-5">
            <View class="flex-1 gap-2">
              <ScalarForm
                id="quote"
                fields={state()?.fields ?? []}
                busy={state()?.status === 'loading'}
                submit={state()?.following ? '重新试算' : '试算并跟随商品'}
                changed={() => {
                  client?.clear()
                }}
                run={async (input) => {
                  await client?.run(input)
                }}
              />
              <Label
                text="切换商品自动报价，修改配送选项后请再次确认。"
                size={12}
                tone="muted-foreground"
              />
            </View>
            <View class="flex-1 gap-3 p-2">
              <If when={!data().length}>
                <Label
                  text={
                    state()?.status === 'loading'
                      ? '正在试算…'
                      : state()?.status === 'failed'
                        ? '请核对输入后重试'
                        : '请选择配送方式和保价选项'
                  }
                  tone="muted-foreground"
                />
              </If>
              <Each of={data()} key="index">
                {group => (
                  <View class="gap-1">
                    <Label text={group().title} weight={550} tone="muted-foreground" size={13} />
                    <Each of={group().items} key="index">
                      {item => (
                        <Label
                          text={item()}
                          size={group().items.length === 1 ? 20 : 13}
                          weight={group().items.length === 1 ? 600 : 400}
                        />
                      )}
                    </Each>
                  </View>
                )}
              </Each>
            </View>
          </View>
        </If>
      </View>
    </Scroll>
  )
}
mount(() => (
  <Window id="main" title="Cordis · 混合组合实验" defaultSize={{ width: 1040, height: 840 }}>
    <Study />
  </Window>
))
