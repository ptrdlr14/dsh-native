import { button, input, label, toolbar, type Fragment } from '../sdk.ts'
import type { ChatForm, ChatSnapshot } from '../contracts.ts'

function text(value: unknown) {
  return typeof value === 'boolean' ? (value ? '是' : '否') : String(value)
}

export function chatCards(refresh: () => void) {
  let current: ChatForm | undefined
  let saved = '', saving = false, expanded = false
  let values: Record<string, unknown> = {}
  let rawValues: Record<string, string> = {}
  let busy = false,
    changed = false,
    error = ''
  return (snapshot: ChatSnapshot, form: ChatForm | undefined, index: number): Fragment => {
    const root = 'chat-card-' + String(index)
    const controls: Fragment[] = []
    if (form && form !== current) {
      current = form
      saved = ''
      saving = expanded = false
      values = {}
      rawValues = {}
      busy = changed = false
      error = ''
    }
    const change = (key: string, value: unknown) => {
      if (form !== current || busy) return
      values = { ...values, [key]: value }
      changed = true
      error = ''
      refresh()
    }
    const title = label(root + '-title', snapshot.title, { variant: 'cardTitle' })
    if (form) {
      const preview = form.review
      const tried = !!snapshot.results.length
      if (preview) {
        controls.push([label(root + '-summary', preview[0], { variant: 'cardNote' })])
        controls.push([label(root + '-outputs', preview[1], { variant: 'cardNote' })])
        controls.push([button({
          id: root + '-more', variant: 'cardMore', label: expanded ? '收起计算规则' : '查看计算规则',
          press() {
            expanded = !expanded
            refresh()
          },
        })])
        if (expanded) for (const [i, text] of preview.slice(2).entries())
          controls.push([label(root + '-rule-' + String(i), text, { variant: 'cardRule' })])
      }
      let ready = true
      for (const [i, field] of form.fields.entries()) {
        const key = root + '-' + String(i)
        const choices = field.choices ?? (field.type === 'boolean' ? [true, false] : undefined)
        const selected = values[field.name]
        if (selected === undefined) ready = false
        controls.push(
          toolbar(
            key,
            [
              label(key + '-label', field.title, { variant: 'cardName' }),
              ...(choices
                ? choices.map((value, j) =>
                  button({
                    id: key + '-v' + String(j),
                    label: text(value),
                    variant: 'cardOption',
                    selected: selected === value,
                    disabled: busy,
                    press: () => {
                      change(field.name, value)
                    },
                  }),
                )
                : [
                  input({
                    id: key + '-value',
                    label: field.title,
                    disabled: busy,
                    value: rawValues[field.name] ?? '',
                    change: (raw) => {
                      if (form !== current || busy) return
                      rawValues[field.name] = raw
                      change(
                        field.name,
                        raw.trim() && Number.isFinite(Number(raw)) ? Number(raw) : undefined,
                      )
                    },
                  }),
                ]),
            ],
            { variant: 'cardFields' },
          ),
        )
      }
      controls.push(toolbar(root + '-actions', [
        preview && !tried ? button({
          id: root + '-dismiss', label: '放弃方案', variant: 'cardSave',
          press() {
            form.dismiss()
          },
        }) : button({
          id: root + '-save',
          label: saved ? '已添加 · 打开工作台' : saving ? '正在添加…' : '添加到工作台',
          variant: 'cardSave',
          style: saved ? { layout: saved } : {},
          disabled: saving,
          async press() {
            if (current !== form || saved || saving) return
            saving = true
            error = ''
            refresh()
            try {
              const id = await form.save()
              if (current === form) saved = id
            } catch {
              if (current === form) error = '添加失败，请检查权限或工作台容量。'
            } finally {
              if (current === form) {
                saving = false
                refresh()
              }
            }
          },
        }),
        button({
          id: root + '-run',
          label: busy ? '正在查询…' : preview && !tried ? '确认试算' : '查询',
          variant: 'cardRun',
          disabled: !ready || busy,
          async press() {
            if (current !== form || busy || !ready) return
            busy = true
            changed = true
            error = ''
            refresh()
            try {
              await form.run({ ...values })
              if (current === form) changed = false
            } catch {
              if (current === form) error = '查询失败，请检查输入或重新请求表单。'
            } finally {
              if (current === form) {
                busy = false
                refresh()
              }
            }
          },
        }),
      ], { variant: 'cardActions' }))
      if (error) controls.push([label(root + '-error', error, { variant: 'notice' })])
    } else {
      controls.push([
        label(
          root + '-saved',
          snapshot.inputs.length
            ? '历史快照 · ' + snapshot.inputs.map(row => row.label + ' ' + row.value).join(' · ')
            : '历史快照 · 未查询',
          { variant: 'cardNote' },
        ),
      ])
    }
    const results = !form || !changed ? snapshot.results : []
    return toolbar(
      root,
      [
        title,
        ...controls,
        ...results.map((row, i) =>
          toolbar(
            root + '-result' + String(i),
            [
              label(root + '-key' + String(i), row.label, { variant: 'cardName' }),
              label(root + '-text' + String(i), row.value, { variant: 'cardValue' }),
            ],
            { variant: 'cardResult' },
          ),
        ),
      ],
      { variant: 'chatCard', flexDirection: 'column', gap: 12 },
    )
  }
}
