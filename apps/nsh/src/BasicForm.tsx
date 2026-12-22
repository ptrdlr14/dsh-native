import { signal, View } from 'nsh'
import { Field, Action, Label, Choice } from './ui'
import type { Store } from './store'
import type { Entry } from './transport'
import type { FormField } from './navigation'

export function ScalarForm(p: {
  fields: FormField[]
  id: string
  submit: string
  busy: boolean
  revision?: () => number | undefined
  changed?: () => void
  run: (args: Record<string, unknown>) => Promise<void>
}) {
  const values = signal<Record<string, string>>({})
  const revision = () => p.revision?.()
  let edited: number | undefined
  function set(name: string, value: string) {
    p.changed?.()
    edited ??= revision()
    values.update(previous => ({ ...previous, [name]: value }))
  }
  function input() {
    const args: Record<string, unknown> = {}
    for (const field of p.fields) {
      if (p.revision && field.name === 'revision') {
        args.revision = edited ?? revision()
        continue
      }
      const raw = values()[field.name]
      if (!raw || (field.type !== 'string' && !raw.trim())) {
        if (field.required) return
        continue
      }
      const value =
        field.type === 'string' ? raw : field.type === 'boolean' ? raw === 'true' : Number(raw)
      if (
        typeof value === 'number' &&
        (!Number.isFinite(value) ||
          (field.type === 'integer' && !Number.isSafeInteger(value)) ||
          (field.minimum !== undefined && value < field.minimum) ||
          (field.maximum !== undefined && value > field.maximum))
      )
        return
      if (field.choices && !field.choices.includes(value)) return
      args[field.name] = value
    }
    return args
  }
  return (
    <View class="gap-3 p-4 rounded-xl bg-layer border border-border">
      <Each of={p.fields.filter(f => !p.revision || f.name !== 'revision')} key={v => v.name}>
        {field => (
          <View class="gap-2">
            <Label text={field().title} />
            <If
              when={field().choices || field().type === 'boolean'}
              else={
                <Field
                  id={'field-' + field().name}
                  label={field().title}
                  value={values()[field().name] ?? ''}
                  onChange={(v) => {
                    set(field().name, v)
                  }}
                />
              }
            >
              <Choice
                id={'choice-' + field().name}
                label={field().title}
                value={values()[field().name] ?? ''}
                items={(field().choices ?? [true, false]).map(v => ({
                  title: typeof v === 'boolean' ? (v ? '是' : '否') : String(v),
                  value: String(v),
                }))}
                change={(v) => {
                  set(field().name, v)
                }}
              />
            </If>
          </View>
        )}
      </Each>
      <Action
        id={p.id}
        kind="primary"
        text={p.submit}
        label={p.submit}
        disabled={p.busy || !input()}
        onPress={() => {
          const args = input()
          if (args && !p.busy)
            void p.run(args).finally(() => {
              edited = undefined
            })
        }}
      />
    </View>
  )
}

export function BasicForm(p: { s: Store; action: Entry; fields: FormField[] }) {
  const s = p.s
  return (
    <ScalarForm
      id={'submit-' + p.action.id}
      submit={p.action.title}
      busy={s.changing()}
      fields={p.fields}
      revision={() => (s.payload() as { revision?: number } | undefined)?.revision}
      run={async (args) => {
        if (
          s.navigation
            .choices()
            .find(c => c.id === s.active())
            ?.forms.some(f => f.action.ref === p.action.ref)
        )
          await s.run(p.action.id, args)
      }}
    />
  )
}
