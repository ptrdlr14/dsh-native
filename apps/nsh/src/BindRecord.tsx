import { computed, signal, View } from 'nsh'
import { Action, Choice, Label } from './ui'
import type { Store } from './store'
import type { ReadForm, Collection } from './navigation'
import type { RecordBinding } from './read-values'

export function signature(source: Collection, form: ReadForm) {
  return JSON.stringify([
    source.id,
    source.key,
    source.collection,
    source.fields,
    form.id,
    form.fields,
    form.output,
  ])
}
const numeric = (v: { type: string }) => v.type === 'number' || v.type === 'integer'
export function BindRecord(p: {
  s: Store
  form: ReadForm
  rule?: RecordBinding
  save: (binding?: RecordBinding) => void
}) {
  const targets = (p.form.fields ?? []).filter(numeric)
  const enabled = signal(false),
    source = signal(''),
    field = signal(''),
    trigger = signal('manual')
  const terms = signal<{ key: string; factor: number }[]>([])
  const row = computed(() => p.s.navigation.collections().find(c => c.id === source()))
  const choices = computed(() =>
    Object.entries(row()?.fields ?? {})
      .filter(([, f]) => numeric(f))
      .map(([value, f]) => ({ value, title: f.description ?? value })),
  )
  const key = signal(''),
    factor = signal('1')
  return (
    <View class="gap-2">
      <If when={p.rule}>
        {rule => (
          <View class="gap-2">
            <Label
              text={
                rule().field +
                ' = ' +
                rule()
                  .terms.map(t => t.key + ' × ' + String(t.factor))
                  .join(' + ') +
                (rule().trigger === 'follow' ? ' · 首次读取后跟随选择' : ' · 手动读取')
              }
              wrap
            />
            <Action label="移除换算" text="移除换算" kind="option" onPress={() => p.save(undefined)} />
          </View>
        )}
      </If>
      <If when={!p.rule && targets.length > 0 && p.s.navigation.collections().length > 0}>
        <Action
          label="从列表填入参数"
          text={enabled() ? '取消换算' : '从列表填入参数'}
          kind="option"
          onPress={() => enabled.set(!enabled())}
        />
        <If when={enabled()}>
          <Choice
            id="bind-source"
            label="记录来源"
            value={source()}
            items={p.s.navigation.collections().map(c => ({ value: c.id, title: c.title }))}
            change={(v) => {
              source.set(v)
              terms.set([])
              key.set('')
            }}
          />
          <Choice
            id="bind-target"
            label="填入参数"
            value={field()}
            items={targets.map(f => ({ value: f.name, title: f.title }))}
            change={v => field.set(v)}
          />
          <Each of={terms()} key={t => t.key}>
            {t => (
              <Action
                label="删除加数"
                text={t().key + ' × ' + String(t().factor) + '  移除'}
                kind="option"
                onPress={() => terms.update(list => list.filter(v => v.key !== t().key))}
              />
            )}
          </Each>
          <Choice
            id="bind-key"
            label="来源字段"
            value={key()}
            items={choices()}
            change={v => key.set(v)}
          />
          <Choice
            id="bind-factor"
            label="换算倍率"
            value={factor()}
            items={[1, 0.001, 0.01, 0.1, 10, 100, 1000].map(v => ({
              value: String(v),
              title: '× ' + String(v),
            }))}
            change={v => factor.set(v)}
          />
          <Action
            label="加入公式"
            text="加入公式"
            kind="option"
            disabled={!key() || terms().length >= 3 || terms().some(t => t.key === key())}
            onPress={() => {
              terms.update(list => [...list, { key: key(), factor: Number(factor()) }])
              key.set('')
              factor.set('1')
            }}
          />
          <Choice
            id="bind-trigger"
            label="触发方式"
            value={trigger()}
            items={[
              { value: 'manual', title: '手动读取' },
              { value: 'follow', title: '首次读取后跟随选择' },
            ]}
            change={v => trigger.set(v)}
          />
          <Action
            label="应用换算"
            text="应用换算"
            kind="primary"
            disabled={!field() || !row() || !terms().length}
            onPress={() => {
              const c = row()
              if (c)
                p.save({
                  source: c.id,
                  field: field(),
                  terms: terms(),
                  manual: (p.form.fields ?? []).map(f => f.name).filter(n => n !== field()),
                  signature: signature(c, p.form),
                  trigger: trigger() === 'follow' ? 'follow' : 'manual',
                })
            }}
          />
        </If>
      </If>
    </View>
  )
}
