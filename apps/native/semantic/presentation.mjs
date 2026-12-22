import modules from './installed.mjs'
import { el } from './elements.mjs'

const candidates = new Map()
const preferred = new Map()
const mounted = new WeakMap()

let generation = 0
export async function loadRenderers(changed, paths = []) {
  const current = ++generation
  const next = new Map()
  const installed = paths.filter(path => /^\/semantic\/studio\/kit-[a-f0-9]{64}\.mjs$/.test(path))
  for (const [index, load] of [...modules, ...installed.map(path => () => import(path))].entries()) {
    try {
      const { default: renderer } = await load()
      if (
        !renderer?.id ||
        !renderer.title ||
        !renderer.trait ||
        typeof renderer.render !== 'function' ||
        next.has(renderer.id)
      )
        continue
      next.set(renderer.id, { ...renderer, origin: installed[index - modules.length] ?? 'builtin' })
    } catch {
      console.warn('展示扩展加载失败')
    }
  }
  if (current !== generation) return
  candidates.clear()
  for (const [id, renderer] of next) candidates.set(id, renderer)
  changed()
}
function basic(root, value) {
  if (value === undefined) {
    root.append(el('p', 'empty', '等待资源恢复'))
    return
  }
  if (!value || typeof value !== 'object') {
    root.append(el('output', '', String(value)))
    return
  }
  const fields = el('dl')
  for (const [key, field] of Object.entries(value)) {
    fields.append(el('dt', '', key))
    const text = typeof field === 'object' ? JSON.stringify(field) : String(field)
    const row = el('dd', '', text)
    row.style.overflowWrap = 'anywhere'
    fields.append(row)
  }
  root.append(fields)
}

// Only a user choice can replace the client default. The preference names a placement, never a ref.
export function present(panel, view, binding, path, preview, draw, submit) {
  const { source, feed } = binding
  const options = preview
    ? []
    : [...candidates.values()].filter(
        r =>
          source?.implements.includes(r.trait) && r.kind === (view.spec.instrument?.kind ?? 'snapshot'),
      )
  const key = 'cordis-renderer:' + JSON.stringify(path)
  if (!preferred.has(key)) {
    try {
      preferred.set(key, localStorage.getItem(key) ?? '')
    } catch {
      preferred.set(key, '')
    }
  }
  const chosen = options.find(r => r.id === preferred.get(key))
  const identity = JSON.stringify([
    key,
    source?.ref,
    view.entry.ref,
    options.map(r => [r.id, r.origin]),
    chosen?.id,
    binding.actions?.map(item => item.action.ref),
  ])
  let ui = mounted.get(panel)
  if (
    !ui ||
    ui.identity !== identity ||
    (ui.select && !panel.contains(ui.select)) ||
    (ui.root && !panel.contains(ui.root))
  ) {
    ui = { identity }
    mounted.set(panel, ui)
    panel.replaceChildren()
    if (options.length) {
      const select = el('select')
      select.dataset.choiceRenderer = ''
      select.setAttribute('aria-label', view.entry.title + ' · 展示方式')
      select.style.cssText = 'float:right;max-width:52%;padding:4px 8px;font-size:13px'
      select.add(new Option('默认展示', ''))
      for (const item of options) select.add(new Option(item.title, item.id))
      select.value = chosen?.id ?? ''
      select.onchange = () => {
        if (!select.isConnected || mounted.get(panel) !== ui) return
        preferred.set(key, select.value)
        try {
          if (select.value) localStorage.setItem(key, select.value)
          else localStorage.removeItem(key)
        } catch {}
        draw()
      }
      ui.select = select
      panel.append(select)
    }
    if (chosen || view.automatic) {
      ui.root = el('div', 'live-panel')
      ui.root.style.cssText = 'clear:both;padding-top:12px'
      panel.append(el('h2', '', view.entry.title), ui.root)
      if (!preview)
        for (const { action, fields } of binding.actions ?? []) {
          const form = el('form', 'instrument')
          for (const f of fields) {
            if (f.name === 'revision') continue
            const row = el('label', 'row', f.title)
            const input = el(f.choices || f.type === 'boolean' ? 'select' : 'input')
            input.name = f.name
            if (input.tagName === 'SELECT') {
              input.add(new Option('请选择', ''))
              for (const value of f.choices ?? [true, false])
                input.add(new Option(String(value), String(value)))
            } else if (f.type !== 'string') {
              input.type = 'number'
              input.step = f.type === 'integer' ? '1' : 'any'
              if (f.minimum != null) input.min = f.minimum
              if (f.maximum != null) input.max = f.maximum
            }
            input.setAttribute('aria-label', f.title)
            input.required = f.required
            row.append(input)
            form.append(row)
          }
          const send = el('button', 'primary', action.title)
          form.append(send)
          let edited
          form.oninput = () => {
            edited ??= ui.value?.revision
          }
          form.onsubmit = async event => {
            event.preventDefault()
            if (
              send.disabled ||
              !form.isConnected ||
              mounted.get(panel) !== ui ||
              feed?.status !== 'ready'
            )
              return
            const values = new FormData(form),
              input = {}
            for (const f of fields) {
              const value = values.get(f.name)
              if (f.name === 'revision') input.revision = edited ?? ui.value?.revision
              else if (value !== '')
                input[f.name] =
                  f.type === 'string' ? value : f.type === 'boolean' ? value === 'true' : Number(value)
            }
            send.disabled = true
            try {
              await submit(action, input)
              edited = undefined
            } finally {
              send.disabled = false
            }
          }
          panel.append(form)
        }
    }
  }
  if (!ui.root) return false
  const value = feed?.value
  if (ui.value === value && ui.ready) return true
  ui.value = value
  ui.ready = true
  ui.root.replaceChildren()
  try {
    if (!chosen || value === undefined) basic(ui.root, value)
    else chosen.render(ui.root, structuredClone(value))
  } catch {
    ui.root.replaceChildren(el('small', '', '展示不可用，显示基础数据'))
    basic(ui.root, value)
  }
  return true
}
