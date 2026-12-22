import { signature } from './BindRecord'
import { projectRecord, createReadQueue, type RecordBinding } from './read-values'
import { effect, cleanup, computed, signal, View } from 'nsh'
import { Action, Label, Space } from './ui'
import type { ReadForm, OutputSchema } from './navigation'
import type { Store } from './store'
import { ScalarForm } from './BasicForm'

function format(value: unknown): string {
  if (value === null) return '—'
  if (typeof value === 'boolean') return value ? '是' : '否'
  return typeof value === 'string' ? value : JSON.stringify(value)
}
function fieldTitle(name: string, schema?: OutputSchema) {
  const text = schema?.properties?.[name]?.description
  return text && text.length <= 40 ? text : name
}
export function sections(value: unknown, schema?: OutputSchema) {
  const rows: { title: string; items: string[] }[] = []
  if (!value || typeof value !== 'object') return [{ title: '结果', items: [format(value)] }]
  const record = Array.isArray(value) ? { 结果: value } : value
  for (const [title, item] of Object.entries(record)) {
    const child = Array.isArray(value) ? schema : schema?.properties?.[title]
    const items = Array.isArray(item)
      ? item.map((row: unknown) =>
        row && typeof row === 'object' && !Array.isArray(row)
          ? Object.entries(row)
            .map(([key, field]) => fieldTitle(key, child?.items) + '  ' + format(field))
            .join('     ')
          : format(row),
      )
      : [format(item)]
    rows.push({ title: fieldTitle(title, schema), items })
  }
  return rows
}
export function QueryPanel(p: { s: Store; form: ReadForm; rule?: RecordBinding }) {
  const rule = p.rule
  const source = computed(() =>
    p.s.navigation
      .collections()
      .find(c => c.id === rule?.source && signature(c, p.form) === rule.signature),
  )
  type Row = Record<string, unknown>
  const rows = computed(() => {
    const c = source()
    if (!c) return []
    const data = p.s.dataFor(c.id) as Row | undefined
    const list = c.collection ? data?.[c.collection] : data
    return Array.isArray(list) ? (list as Row[]) : []
  })
  const selected = signal<unknown>(undefined)
  const record = computed(() => {
    const c = source()
    return c && selected() !== undefined ? rows().find(r => r[c.key] === selected()) : undefined
  })
  const derived = computed(() => {
    const current = record()
    if (!rule || !current) return
    try {
      return projectRecord(rule, current)
    } catch {
      return
    }
  })
  const queue = createReadQueue<unknown>()
  let follow: Record<string, unknown> | undefined
  let identity: string | undefined
  const busy = signal(false),
    message = signal(''),
    result = signal<ReturnType<typeof sections>>([])
  const limit = signal(10)
  let generation = 0
  const clear = () => {
    generation++
    message.set('')
    result.set([])
    limit.set(10)
  }
  function changed() {
    follow = undefined
    queue.clear()
    clear()
    busy.set(false)
  }
  effect(() => {
    const next = JSON.stringify(record())
    if (next === identity) return
    identity = next
    clear()
    busy.set(false)
    queue.clear()
    if (derived() === undefined) {
      follow = undefined
      selected.set(undefined)
      return
    }
    if (follow) void read(follow)
  })
  cleanup(() => {
    queue.close()
    generation++
  })
  const fields = computed(() => (p.form.fields ?? []).filter(f => f.name !== rule?.field))
  async function read(args: Record<string, unknown>) {
    const action = p.form.action
    if (!action || (rule && derived() === undefined)) return
    clear()
    const current = generation
    busy.set(true)
    try {
      const params = rule ? { ...args, [rule.field]: derived() } : args
      const value = await queue.run(JSON.stringify([identity, params]), () =>
        p.s.performRead(p.form.ref, action, params),
      )
      if (current !== generation || value === undefined) return
      if (rule?.trigger === 'follow') follow = args
      const items = sections(value, p.form.output)
      result.set(items)
      if (!items.length) message.set('没有结果')
    } catch {
      if (current === generation) {
        follow = undefined
        message.set('读取失败，请检查参数和当前权限。')
      }
    } finally {
      if (current === generation) busy.set(false)
    }
  }
  return (
    <View class="gap-3">
      <If when={rule}>
        <If when={source()} else={<Label text="等待原列表或表单契约恢复" tone="faint" />}>
          {c => (
            <View class="gap-2">
              <Label text={c().title} weight={600} />
              <Each of={rows()} key={r => String(r[c().key])}>
                {row => (
                  <Action
                    label={String(row()[c().label] ?? row()[c().key])}
                    text={String(row()[c().label] ?? row()[c().key])}
                    kind="option"
                    selected={selected() === row()[c().key]}
                    onPress={() => selected.set(row()[c().key])}
                  />
                )}
              </Each>
              <If when={record()}>
                {r => (
                  <Label
                    text={Object.entries(r())
                      .map(([k, v]) => (c().fields[k]?.description ?? k) + ' ' + format(v))
                      .join(' · ')}
                    wrap
                  />
                )}
              </If>
              <Label
                text={
                  derived() === undefined
                    ? '请选择一条有效记录'
                    : rule?.field + ' = ' + String(derived())
                }
              />
            </View>
          )}
        </If>
      </If>
      <If
        when={p.form.action && p.form.fields}
        else={<Label text={p.form.action ? '该参数类型暂不支持' : '等待读取授权'} tone="faint" />}
      >
        <ScalarForm
          id={'read-' + p.form.id}
          fields={fields()}
          busy={busy() || (!!rule && derived() === undefined)}
          submit={busy() ? '正在读取…' : '执行读取'}
          run={read}
          changed={changed}
        />
      </If>
      <If when={message()}>{value => <Label text={value()} tone="danger" />}</If>
      <Each of={result()} key="index">
        {row => (
          <View class="border-t border-border pt-2 gap-2">
            <View class="flex-row items-center gap-2">
              <Label text={row().title} weight={600} />
              <Space />
              <If when={row().items.length !== 1}>
                <Label text={String(row().items.length) + ' 项'} tone="faint" />
              </If>
            </View>
            <Each of={row().items.slice(0, limit())} key="index">
              {item => <Label text={item()} tone="muted-foreground" wrap />}
            </Each>
            <If when={row().items.length > limit()}>
              <Action
                label="显示更多"
                text="显示更多"
                kind="option"
                onPress={() => {
                  limit.update(n => n + 10)
                }}
              />
            </If>
          </View>
        )}
      </Each>
    </View>
  )
}
