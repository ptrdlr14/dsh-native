import { computed, effect, cleanup, View, Scroll, signal } from 'nsh'
import { QueryPanel } from './QueryPanel'
import { BindRecord } from './BindRecord'
import type { LocalPart, Store } from './store'
import { Action, Commands, JointSlider, Label, Space } from './ui'

type Axis = { name: string; label: string; unit: string; min: number; max: number }
type Panel = ReturnType<Store['navigation']['choices']>[number]['panels'][number]
function Instrument(p: { s: Store; part: LocalPart; panel: Panel }) {
  const s = p.s
  const data = () => s.dataFor(p.part.source) as Record<string, unknown> | undefined
  const spec = p.panel.spec
  const axes = () => data()?.[spec.dimensions] as Axis[] | undefined
  const values = () => data()?.[spec.values] as number[] | undefined
  const frames = () => data()?.[spec.series] as number[][] | undefined
  const running = () => !!data()?.[spec.active]
  const ready = () =>
    Array.isArray(axes()) &&
    Array.isArray(values()) &&
    axes()?.length === values()?.length &&
    axes()?.every(
      (a: Axis | null) =>
        a && typeof a.name === 'string' && Number.isFinite(a.min) && Number.isFinite(a.max),
    ) &&
    values()?.every(Number.isFinite)
  const writable = () => !!p.panel.command && spec.kind !== 'measurements'
  const busy = () => running() || s.changing()
  const revision = () => data()?.[spec.revision]
  const pending = signal<{ name: string; value: number; revision: unknown }>()
  async function send(key: string, fields: Record<string, unknown> = {}, version = revision()) {
    const current = s.navigation
      .choices()
      .find(r => r.id === p.part.source)
      ?.panels.find(v => v.id === p.part.view)
    const action = spec.controls?.[key]
    if (
      !action ||
      !current?.command ||
      current.ref !== p.panel.ref ||
      current.command.ref !== p.panel.command?.ref ||
      !ready()
    )
      return
    await s.run(current.command.id, { action, revision: version, ...fields })
    pending.set(undefined)
  }
  return (
    <If when={ready()} else={<Label text="等待有效读数" tone="faint" />}>
      <If when={spec.kind === 'measurements' || spec.kind === 'ranges'}>
        <Each of={axes() ?? []} key={a => a.name}>
          {(axis, i) => (
            <View class="flex-row items-center gap-3">
              <View style={{ width: 100 }}>
                <Label text={axis().label} />
              </View>
              <View class="flex-1">
                <If when={writable()}>
                  <JointSlider
                    id={'axis-' + p.part.source + '-' + axis().name}
                    label={axis().label}
                    min={axis().min}
                    max={axis().max}
                    disabled={busy()}
                    value={values()?.[i()] ?? 0}
                    preview={(value) => {
                      pending.set({
                        name: axis().name,
                        value,
                        revision: pending()?.revision ?? revision(),
                      })
                    }}
                    change={(value) => {
                      void send(
                        'adjust',
                        { joint: axis().name, value },
                        pending()?.revision ?? revision(),
                      )
                    }}
                  />
                </If>
              </View>
              <Label
                tone="primary"
                text={
                  String(pending()?.name === axis().name ? pending()?.value : values()?.[i()]) +
                  axis().unit
                }
              />
            </View>
          )}
        </Each>
        <If when={writable()}>
          <If when={spec.controls?.acquire && spec.controls.release}>
            <Action
              kind="option"
              label="独占控制"
              text={data()?.leased ? '释放控制权' : '独占控制 30 秒'}
              disabled={busy()}
              onPress={() => {
                void send(data()?.leased ? 'release' : 'acquire')
              }}
            />
          </If>
          <View class="flex-row gap-2">
            <Each of={spec.presets ?? []} key={v => v.name}>
              {v => (
                <Action
                  id={'preset-' + p.part.source + '-' + v().name}
                  kind="option"
                  label={v().title}
                  text={v().title}
                  disabled={busy()}
                  onPress={() => {
                    void send('preset', { name: v().name })
                  }}
                />
              )}
            </Each>
          </View>
        </If>
      </If>
      <If when={spec.kind === 'sequence'}>
        <Each of={frames() ?? []} key="index">
          {(frame, i) => (
            <View class="flex-row items-center gap-2">
              <Label text={'姿态 ' + String(i() + 1) + '   ' + frame().join(' · ')} />
              <Space />
              <If when={writable()}>
                <Action
                  label="恢复"
                  text="恢复"
                  kind="option"
                  disabled={busy()}
                  onPress={() => {
                    void send('recall', { index: i() })
                  }}
                />
                <Action
                  label="移除"
                  text="移除"
                  kind="option"
                  disabled={busy()}
                  onPress={() => {
                    void send('remove', { index: i() })
                  }}
                />
              </If>
            </View>
          )}
        </Each>
        <If when={writable()} else={<Label text={String(frames()?.length ?? 0) + ' 个姿态 · 只读'} />}>
          <Action
            id={'capture-' + p.part.source}
            label="记录姿态"
            text="记录姿态"
            kind="option"
            disabled={busy()}
            onPress={() => {
              void send('record')
            }}
          />
        </If>
      </If>
      <If when={spec.kind === 'playback'}>
        <View class="flex-row items-center gap-3">
          <Label text={running() ? '回放中' : '已停止'} />
          <Space />
          <If when={writable()}>
            <Action
              kind="primary"
              label="回放控制"
              text={running() ? '停止回放' : '回放'}
              disabled={s.changing() || (!running() && (frames()?.length ?? 0) < 2)}
              onPress={() => {
                void send(running() ? 'stop' : 'play')
              }}
            />
          </If>
        </View>
      </If>
    </If>
  )
}

function defaults(s: Store, source: string): LocalPart[] {
  const item = s.navigation.choices().find(c => c.id === source)
  if (item?.query) return [{ source, view: source, key: 'p0' }]
  return item?.layout ?? item?.panels.map((v, i) => ({ source, view: v.id, key: 'p' + String(i) })) ?? []
}
function levels(parts: LocalPart[]): number {
  return 1 + Math.max(0, ...parts.map(part => (part.parts ? levels(part.parts) : 0)))
}
function flatten(parts: LocalPart[]): LocalPart[] {
  return parts.flatMap(item => [item, ...(item.parts ? flatten(item.parts) : [])])
}
type BranchProps = {
  s: Store
  parts: LocalPart[]
  depth: number
  path: string
  save: (items: LocalPart[]) => void
}
function Branch(p: BranchProps) {
  const s = p.s
  function replace(key: string, next: LocalPart[]) {
    p.save(p.parts.map(part => (part.key === key ? { ...part, parts: next } : part)))
  }
  function add(part: LocalPart) {
    let i = 0
    while (p.parts.some(v => v.key === 'p' + String(i))) i++
    p.save([...p.parts, { ...part, key: 'p' + String(i) }])
  }
  function reorder(key: string, delta: number) {
    const next = p.parts.slice()
    const i = next.findIndex(v => v.key === key)
    if (i < 0) return
    const [item] = next.splice(i, 1)
    if (delta) next.splice(i + delta, 0, item)
    p.save(next)
  }
  const entry = (part: LocalPart) => s.navigation.choices().find(r => r.id === part.source)
  const panel = (part: LocalPart) => entry(part)?.panels.find(v => v.id === part.view)
  const query = (part: LocalPart) => (part.source === part.view ? entry(part)?.query : undefined)
  const reads = (part: LocalPart) => {
    const q = query(part)
    return q ? [q] : []
  }
  const mounted = (part: LocalPart) => {
    const v = panel(part)
    return v ? [v] : []
  }
  const options = () =>
    s.navigation.choices().flatMap((r) => {
      const items = r.panels.map(v => ({
        text: '添加 ' + r.title + ' · ' + v.title,
        onPress: () => {
          add({ key: '', source: r.id, view: v.id })
        },
      }))
      if (r.query)
        items.push({
          text: '添加 ' + r.title,
          onPress: () => {
            add({ key: '', source: r.id, view: r.id })
          },
        })
      if ((r.panels.length || r.layout) && p.depth < 6)
        items.unshift({
          text: '插入 ' + r.title + ' 副本',
          onPress: () => {
            add({ key: '', source: r.id, view: '', parts: defaults(s, r.id) })
          },
        })
      for (const copy of s.prefs().libraries?.[r.id]?.copies ?? []) {
        const saved = copy.parts
        if (!saved || p.depth + levels(saved) > 6) continue
        items.push({
          text: '插入 ' + r.title + (copy.number ? ' · 副本 ' + String(copy.number) : ' · 默认布局'),
          onPress: () => {
            add({
              key: '',
              source: r.id,
              view: '',
              parts: JSON.parse(JSON.stringify(saved)) as LocalPart[],
            })
          },
        })
      }
      return items
    })
  return (
    <View class="gap-3">
      <Each of={p.parts} key={v => v.key}>
        {(part, i) => (
          <View class="rounded-2xl bg-layer border border-border p-4 gap-3">
            <View class="flex-row items-center gap-2">
              <Label
                weight={600}
                text={
                  part().parts
                    ? (entry(part())?.title ?? part().source) + ' · 副本'
                    : (query(part())?.title ?? panel(part())?.title ?? '等待面板恢复')
                }
              />
              <If when={!part().parts && !query(part())}>
                <Label tone="faint" size={12} text={entry(part())?.title ?? part().source} />
              </If>
              <Space />
              <Commands
                id={'edit-' + p.path + part().key}
                label="编辑位置"
                icon="dots"
                kind="icon"
                items={[
                  {
                    text: '上移',
                    disabled: i() === 0,
                    onPress: () => {
                      reorder(part().key, -1)
                    },
                  },
                  {
                    text: '下移',
                    disabled: i() === p.parts.length - 1,
                    onPress: () => {
                      reorder(part().key, 1)
                    },
                  },
                  {
                    text: '复制到本层',
                    disabled: p.parts.length >= 12,
                    onPress: () => {
                      add(JSON.parse(JSON.stringify(part())) as LocalPart)
                    },
                  },
                  {
                    text: '移除此项',
                    onPress: () => {
                      reorder(part().key, 0)
                    },
                  },
                ]}
              />
            </View>
            <If
              when={part().parts}
              else={
                <View class="gap-2">
                  <Each of={mounted(part())} key={v => v.ref + '/' + (v.command?.ref ?? '')}>
                    {v => <Instrument s={s} part={part()} panel={v()} />}
                  </Each>
                  <Each
                    of={reads(part())}
                    key={v =>
                      [
                        v.ref,
                        v.action?.ref,
                        s.currentCopy().number,
                        s.active(),
                        JSON.stringify(part().binding),
                        s.navigation.collections().find(c => c.id === part().binding?.source)?.ref,
                      ].join('/')
                    }
                  >
                    {q => (
                      <View class="gap-2">
                        <BindRecord
                          s={s}
                          form={q()}
                          rule={part().binding}
                          save={binding =>
                            p.save(p.parts.map(v => (v.key === part().key ? { ...v, binding } : v)))
                          }
                        />
                        <QueryPanel s={s} form={q()} rule={part().binding} />
                      </View>
                    )}
                  </Each>
                </View>
              }
            >
              {children => (
                <Branch
                  s={s}
                  parts={children()}
                  path={p.path + part().key + '-'}
                  depth={p.depth + 1}
                  save={(next) => {
                    replace(part().key, next)
                  }}
                />
              )}
            </If>
          </View>
        )}
      </Each>
      <If when={p.parts.length < 12}>
        <Commands
          id={'insert-' + p.path}
          label="添加组件"
          kind="option"
          text="添加组件或组合"
          icon="add"
          items={options()}
        />
      </If>
    </View>
  )
}
export function LocalWorkspace(p: { s: Store }) {
  const s = p.s
  const items = computed(() => s.currentCopy().parts ?? defaults(s, s.active()))
  effect(() => {
    s.observeParts(
      flatten(items())
        .filter(item => !item.parts)
        .map(item => item.binding?.source ?? item.source),
    )
  })
  cleanup(() => {
    s.observeParts([])
  })
  return (
    <Scroll class="flex-1" contentClass="px-6 py-4 gap-3">
      <If when={s.notice()}>{value => <Label tone="danger" text={value()} />}</If>
      <Branch
        s={s}
        parts={items()}
        depth={1}
        path="root-"
        save={(parts) => {
          if (levels(parts) > 6) {
            s.notice.set('组合最多嵌套六层')
            return
          }
          if (flatten(parts).length > 96) {
            s.notice.set('工作台最多放置 96 项')
            return
          }
          s.updateCopy({ parts })
        }}
      />
    </Scroll>
  )
}
