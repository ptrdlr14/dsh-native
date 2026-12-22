import type { UiComponent } from './plugin.ts'
import type { ActionReturn } from './ir.ts'

export const nativeApi = 1 as const
export const platforms = ['web', 'tui', 'macos'] as const
export type Platform = (typeof platforms)[number]
export type Support = 'native' | 'composed' | 'unavailable'
export const catalog = {
  Button: { kind: 'View', role: 'button', event: 'click', support: ['native', 'composed', 'native'] },
  Input: { kind: 'Input', role: 'textbox', event: 'input', support: ['native', 'composed', 'native'] },
  List: { kind: 'Scroll', role: 'list', event: null, support: ['composed', 'composed', 'composed'] },
  Tree: { kind: 'Scroll', role: 'tree', event: null, support: ['composed', 'composed', 'composed'] },
  Table: { kind: 'Scroll', role: 'table', event: null, support: ['composed', 'composed', 'composed'] },
  Menu: { kind: 'View', role: 'menu', event: null, support: ['composed', 'composed', 'composed'] },
  Dialog: { kind: 'View', role: 'dialog', event: null, support: ['composed', 'composed', 'composed'] },
  Toolbar: { kind: 'View', role: 'toolbar', event: null, support: ['composed', 'composed', 'composed'] },
} as const
export type Component = keyof typeof catalog
export function support(kind: Component, platform: Platform): Support {
  return catalog[kind]?.support[platforms.indexOf(platform)] ?? 'unavailable'
}
type Style = NonNullable<UiComponent['style']>
type Common = { id: string; label: string; disabled?: boolean; style?: Style }
type ButtonProps = Common & {
  press: (value?: string) => ActionReturn
  submitFor?: string
  icon?: string
  variant?: string
  selected?: boolean
}
type InputProps = Common & { change?: (value: string) => ActionReturn; value?: string }
type Branch = { key: string; label: string; children?: Branch[] }
export type Fragment = UiComponent[]
export type Child = UiComponent | Fragment

function check(id: string, label: string) {
  if (
    typeof id !== 'string' ||
    !id.trim() ||
    id === 'root' ||
    typeof label !== 'string' ||
    !label.trim()
  )
    throw Error('Component needs an id and label')
}
export function button(p: ButtonProps): UiComponent {
  check(p.id, p.label)
  if (
    typeof p.press !== 'function' ||
    (p.submitFor !== undefined && (!p.submitFor || p.submitFor === p.id))
  )
    throw Error('Invalid button binding')
  return {
    id: p.id,
    kind: 'View',
    role: 'button',
    text: p.label,
    style: {
      padding: 8,
      borderRadius: 7,
      ...p.style,
      component: 'Button',
      variant: p.variant ?? (p.submitFor ? 'primary' : 'button'),
      disabled: !!p.disabled,
      ...(p.selected === undefined ? {} : { selected: p.selected }),
      ...(p.icon ? { icon: p.icon } : {}),
      ...(p.submitFor ? { submitFor: p.submitFor } : {}),
    },
    events: { click: p.press },
  }
}
export function input(p: InputProps): UiComponent {
  check(p.id, p.label)
  if (p.change !== undefined && typeof p.change !== 'function') throw Error('Invalid input handler')
  return {
    id: p.id,
    kind: 'Input',
    role: 'textbox',
    text: p.value ?? '',
    style: { flexGrow: 1, ...p.style, component: 'Input', placeholder: p.label, disabled: !!p.disabled },
    events: p.change ? { input: p.change } : undefined,
  }
}
export function label(id: string, text: string, style: Style = {}): UiComponent {
  return { id, kind: 'Text', text, style }
}
function group(
  kind: Exclude<Component, 'Input' | 'Button'>,
  id: string,
  children: Child[],
  style: Style = {},
): Fragment {
  const specs = catalog[kind]
  const groups = children.map(c => (Array.isArray(c) ? c : [c])).filter(c => c.length)
  const nodes = groups.flat()
  if (!id || new Set([id, ...nodes.map(n => n.id)]).size !== nodes.length + 1)
    throw Error('Duplicate or empty component id: ' + id)
  return [
    {
      kind: specs.kind,
      id,
      role: specs.role,
      style: { component: kind, gap: 8, ...style },
      children: groups.map(g => g[0].id),
    },
    ...nodes,
  ]
}
export const toolbar = (id: string, children: Child[], style?: Style) =>
  group('Toolbar', id, children, { flexDirection: 'row', ...style })
export const list = (id: string, children: Child[], style?: Style) =>
  group('List', id, children, { flexGrow: 1, ...style })
export const menu = (id: string, items: ButtonProps[]) =>
  group(
    'Menu',
    id,
    items.map(p => button({ ...p, variant: 'menuItem' })),
  )
// Inline, explicitly controlled confirmation. No implicit OS modal loop.
export function dialog(id: string, title: string, body: string, actions: ButtonProps[]): Fragment {
  check(id, title)
  if (!actions.length) throw Error('Dialog needs an exit action')
  return group(
    'Dialog',
    id,
    [
      label(id + '-title', title, { fontWeight: 'bold' }),
      label(id + '-body', body),
      toolbar(id + '-actions', actions.map(button)),
    ],
    { padding: 12, variant: 'panel', ariaLabel: title },
  )
}
export function table(
  id: string,
  columns: string[],
  rows: { key: string; cells: string[] }[],
  style?: Style,
): Fragment {
  if (!columns.length || rows.some(row => row.cells.length !== columns.length))
    throw Error('Invalid table shape')
  const row = (key: string, cells: string[], heading = false): Fragment => {
    const cellsUI = cells.map((v, i) => ({
      ...label(id + '-' + key + '-' + String(i), v, {
        flexGrow: 1,
        fontWeight: heading ? 'bold' : 'normal',
      }),
      role: heading ? 'columnheader' : 'cell',
    }))
    return [
      {
        id: id + '-' + key,
        kind: 'View',
        role: 'row',
        style: { gap: 12, flexDirection: 'row', variant: 'tableRow', padding: 6 },
        children: cellsUI.map(n => n.id),
      },
      ...cellsUI,
    ]
  }
  return group('Table', id, [row('header', columns, true), ...rows.map(r => row(r.key, r.cells))], {
    flexGrow: 1,
    ...style,
  })
}
export function tree(
  id: string,
  roots: Branch[],
  expanded: ReadonlySet<string>,
  select: (key: string) => ActionReturn,
): Fragment {
  const children: UiComponent[] = []
  function visit(b: Branch, depth: number) {
    const branch = !!b.children?.length,
      open = branch && expanded.has(b.key)
    children.push({
      ...button({
        id: id + '-' + b.key,
        label: '　'.repeat(depth) + (branch ? (open ? '▾ ' : '▸ ') : '· ') + b.label,
        press: () => select(b.key),
        variant: 'treeItem',
        style: { level: depth + 1, ...(branch ? { expanded: open } : {}) },
      }),
      role: 'treeitem',
    })
    if (open)
      b.children?.forEach((child) => {
        visit(child, depth + 1)
      })
  }
  roots.forEach((r) => {
    visit(r, 0)
  })
  return group('Tree', id, children, { flexGrow: 1 })
}

// Check the finished page after slots are incorporated, independent of declaration order.
export function validateComponents(nodes: UiComponent[]) {
  const byId = new Map(nodes.map(n => [n.id, n]))
  for (const n of nodes) {
    const name = n.style?.component
    if (name === undefined) continue
    if (typeof name !== 'string' || !Object.hasOwn(catalog, name)) throw Error('Unknown component')
    const spec = catalog[name as Component]
    if (spec.kind !== n.kind || (n.role !== spec.role && !(name === 'Button' && n.role === 'treeitem')))
      throw Error('Invalid primitive for ' + name)
    if (name === 'Button' && !n.events?.click) throw Error('Button requires a click action')
    const target = n.style?.submitFor
    if (target !== undefined && (typeof target !== 'string' || byId.get(target)?.kind !== 'Input'))
      throw Error('Unbound submitFor')
  }
}
