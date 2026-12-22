import { mount, View, Scroll, signal, cleanup } from 'nsh'
import { Window } from 'nsh/desktop'
import { Action, Label, Space } from './src/ui'
import { openStudy } from './channel.mjs'

type Item = { title: string; status?: string; select: () => void; active: boolean }
type Panel = {
  clear: () => void
  id: string
  title: string
  area: string
  renderer: string
  rows: Item[]
  projects: Item[]
  done: number
  detail?: string
  blocked: boolean
  lost: boolean
}

const modes = [
  { key: 'project', title: '项目联动' },
  { key: 'required', title: '等待选择' },
  { key: 'delivery', title: '任务详情' },
  { key: 'split', title: '独立筛选' },
]
const lanes = [
  { id: 'pending', title: '待开始' },
  { id: 'in_progress', title: '进行中' },
  { id: 'completed', title: '已完成' },
]
function TaskPanel(props: { item: () => Panel }) {
  const item = () => props.item()
  const rows = () => item().rows
  return (
    <View class="flex-1 gap-3 p-4 bg-layer border border-border rounded-2xl">
      <View class="flex-row items-center">
        <Label text={item().title} weight={600} size={16} />
        <Space />
        <If when={item().renderer === 'kanban.v1' && !item().blocked}>
          <Label text={String(rows().length) + ' 项任务'} tone="muted-foreground" size={13} />
        </If>
      </View>
      <If when={item().blocked}>
        <Label text="等待项目选择" tone="muted-foreground" />
      </If>
      <If when={!item().blocked && item().renderer === 'navigator.v1'}>
        <Action
          id={item().area + '-clear'}
          label="不限项目"
          text="不限项目"
          selected={!item().lost && !item().projects.some(r => r.active)}
          onPress={() => {
            item().clear()
          }}
        />
        <Each of={item().projects} key="index">
          {(row, i) => (
            <Action
              id={item().area + '-' + String(i())}
              label={row().title}
              text={row().title}
              selected={row().active}
              onPress={() => {
                row().select()
              }}
            />
          )}
        </Each>
      </If>
      <If when={!item().blocked && item().renderer === 'kanban.v1'}>
        <Each of={lanes} key={lane => lane.id}>
          {lane => (
            <View class="bg-secondary rounded-xl p-2 gap-1">
              <Label text={lane().title} tone="muted-foreground" size={12} />
              <Each of={rows().filter(r => r.status === lane().id)} key="index">
                {row => (
                  <Action
                    label={row().title}
                    text={row().title}
                    selected={row().active}
                    onPress={() => {
                      row().select()
                    }}
                  />
                )}
              </Each>
            </View>
          )}
        </Each>
      </If>
      <If when={!item().blocked && item().renderer === 'detail.v1'}>
        <Label
          text={item().detail ? '已选 · ' + item().detail : '请在看板中选择任务'}
          tone={item().detail ? 'primary' : 'muted-foreground'}
          wrap
        />
      </If>
      <If when={!item().blocked && item().renderer === 'statistics.v1'}>
        <Label
          text={rows().length ? String(Math.round((item().done * 100) / rows().length)) + '%' : '—'}
          weight={650}
          size={30}
        />
        <View class="h-2 rounded-lg flex-row bg-secondary">
          <View class="h-2 bg-primary rounded-lg" style={{ flexGrow: item().done }} />
          <View style={{ flexGrow: rows().length - item().done }} />
        </View>
        <View class="flex-row items-center gap-2">
          <Label text="已完成" tone="muted-foreground" />
          <Label text={String(item().done) + ' / ' + String(rows().length)} weight={600} />
        </View>
      </If>
    </View>
  )
}
function Study() {
  const panels = signal<Panel[]>([]),
    mode = signal('delivery'),
    offline = signal(false)
  let client: Awaited<ReturnType<typeof openStudy>> | undefined
  let done = false
  void openStudy(
    (list: Panel[]) => panels.set(list),
    () => {
      if (!done) {
        panels.set([])
        offline.set(true)
      }
    },
  )
    .then((c) => {
      if (done) return c.close()
      client = c
      c.select(mode())
    })
    .catch(() => {
      offline.set(true)
    })
  cleanup(() => {
    done = true
    client?.close()
  })
  return (
    <Scroll class="flex-1 bg-background" contentClass="gap-4 p-6">
      <View class="flex-row items-center">
        <Label text="组件联动实验" size={22} weight={650} />
        <Space />
        <Label text={offline() ? '已断开' : '只读预览'} tone="muted-foreground" />
      </View>
      <View class="flex-row items-center gap-2">
        <Each of={modes} key={m => m.key}>
          {m => (
            <Action
              text={m().title}
              label={m().title}
              selected={mode() === m().key}
              kind="pill"
              onPress={() => {
                mode.set(m().key)
                client?.select(m().key)
              }}
            />
          )}
        </Each>
      </View>
      <Each of={[false, true]} key="index">
        {bottom => (
          <View class="flex-row gap-3">
            <Each
              of={panels().filter(p => p.renderer && (p.area === 'bottom') === bottom())}
              key={p => p.id}
            >
              {item => <TaskPanel item={item} />}
            </Each>
          </View>
        )}
      </Each>
    </Scroll>
  )
}
mount(() => (
  <Window id="main" title="Cordis · 组件研究" defaultSize={{ width: 1120, height: 790 }}>
    <Study />
  </Window>
))
