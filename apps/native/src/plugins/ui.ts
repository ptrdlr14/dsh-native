import { button, validateComponents } from '../sdk.ts'
import { canMount } from '../lifecycle.ts'
import { Context, Service } from '@deepseek-ai/cordis'
import type { UiComponent, UiKernel } from '../plugin'

declare module '@deepseek-ai/cordis' {
  interface Context {
    ui: UiService
  }
}

import { rejected } from '../actions.ts'
import { describeEntry, ownerInfo, project, type Description } from '../discovery.ts'
const sidebarSlot = 'shell.sidebar'
interface Part extends Description {
  id: string
  slot: string
  owner: Context
  order: number
  render: () => UiComponent[]
}
export interface Page extends Description {
  id: string
  title: string
  presentation?: 'dialog'
  icon?: string
  order?: number
  slots?: Record<string, { parent: string; before?: string }>
  /** The first node is the page root. Node IDs are unique within the mounted tree. */
  render(): UiComponent[]
}
interface Contribution extends Page {
  owner: Context
  activate: () => void
}

/** Cordis supplies the calling plugin's context through the service proxy. */
export class UiService extends Service {
  static inject = ['uiKernel']
  private readonly shell: Context
  private readonly kernel: UiKernel
  private catalog = new Map<string, Contribution>()
  private parts = new Set<Part>()
  private partRoots = new Map<Part, string>()
  private pageRoot?: string
  private sequence = 0
  private mounted = new Map<string, () => void>()
  private selected?: Contribution
  private userSelected = false
  private rendered?: Contribution
  private backdrop?: Contribution
  constructor(ctx: Context) {
    super(ctx, 'ui')
    this.shell = ctx
    this.kernel = ctx.uiKernel
  }
  get active() {
    return this.selected?.id
  }
  private get ordered() {
    return [...this.catalog.values()]
      .filter(p => canMount(p.owner))
      .sort((a, b) => (a.order ?? 100) - (b.order ?? 100) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  }
  get routes() {
    return this.ordered.map(p => p.id)
  }

  pages() {
    return this.describe()
  }
  describe(id?: string) {
    return this.ordered
      .filter(p => id === undefined || id === p.id)
      .map(p => ({
        id: p.id,
        title: p.title,
        order: p.order ?? 100,
        ...describeEntry(p),
        owner: ownerInfo(p.owner),
        selected: this.selected === p,
        mounted: this.rendered === p && !!this.pageRoot && !!this.kernel.getComponent(this.pageRoot),
        root: this.rendered === p ? (this.pageRoot ?? null) : null,
        slots: Object.entries(p.slots ?? {}).map(([name, { parent, before }]) => ({
          name,
          parent,
          before: before ?? null,
        })),
      }))
  }
  composition() {
    const declared = this.describe().flatMap(p =>
      p.slots.map(s => ({ ...s, page: p.id, declaredBy: p.owner })),
    )
    if ([...this.parts].some(part => part.slot === sidebarSlot))
      declared.push({
        name: sidebarSlot,
        parent: 'sidebar',
        before: 'sb-footer',
        page: 'shell',
        declaredBy: ownerInfo(this.shell),
      })
    const contributions = [...this.parts]
      .filter(p => canMount(p.owner))
      .map((p) => {
        const root = this.partRoots.get(p)
        const selected = p.slot === sidebarSlot || !!this.rendered?.slots?.[p.slot]
        const mounted = !!root && !!this.kernel.getComponent(root)
        return {
          id: p.id,
          slot: p.slot,
          order: p.order,
          owner: ownerInfo(p.owner),
          ...describeEntry(p),
          registered: true,
          selected,
          mounted,
          root: mounted ? root : null,
          status: mounted
            ? 'mounted'
            : selected
              ? 'empty'
              : declared.some(s => s.name === p.slot)
                ? 'off-page'
                : 'unmatched',
        }
      })
    return { declared, contributions }
  }
  actions() {
    const nodes = new Map(this.kernel.inspectNodes().map(n => [n.id, n]))
    const sources = [...this.describe(), ...this.composition().contributions]
    return sources.flatMap(source =>
      source.actions.map((action) => {
        const node = nodes.get(action.node)
        const bound =
          source.mounted && node?.owner.uid === source.owner.uid && node.events.includes('click')
        const reason = !source.owner.active
          ? 'inactive'
          : !source.mounted
            ? 'unmounted'
            : !bound
              ? 'missing'
              : node.disabled
                ? 'disabled'
                : null
        return { ...action, owner: source.owner, source: source.id, bound, enabled: !reason, reason }
      }),
    )
  }
  describeAction(id: string) {
    return this.actions().find(a => a.id === id)
  }
  /** Host-only semantics. No command endpoint is exposed by the inspector. */
  run(id: string, input: unknown, caller: 'user' | 'agent' = 'agent') {
    const a = this.describeAction(id)
    if (!a) return Promise.resolve(rejected('unknown'))
    if (caller !== 'user' && !a.allowAgent) return Promise.resolve(rejected('forbidden'))
    if (a.reason) return Promise.resolve(rejected(a.reason))
    if (
      a.input.type === 'string'
        ? typeof input !== 'string' || !input.trim() || input.length > 16000
        : input !== null
    )
      return Promise.resolve(rejected('invalid'))
    return this.kernel.actions.dispatch(a.node, 'click', typeof input === 'string' ? input : undefined)
  }
  private validate(source: Description) {
    const ids = new Set(
      [...this.catalog.values(), ...this.parts].flatMap(p => (p.actions ?? []).map(a => a.id)),
    )
    for (const cmd of source.actions ?? []) {
      if (
        !/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/.test(cmd.id) ||
        ids.has(cmd.id) ||
        !cmd.affects.length
      )
        throw Error('Invalid or duplicate command ' + cmd.id)
      ids.add(cmd.id)
    }
  }
  surfaces() {
    return this.kernel.surfaceReports()
  }
  surface(id: string) {
    return this.surfaces().find(s => s.id === id)
  }
  snapshot() {
    const state = [...this.ordered, ...this.parts].flatMap(source =>
      source.projection && ownerInfo(source.owner).active
        ? [{ id: source.id, owner: ownerInfo(source.owner), values: project(source.projection) }]
        : [],
    )
    return {
      revision: this.kernel.revision,
      page: this.active ?? null,
      pages: this.describe(),
      composition: this.composition(),
      nodes: this.kernel.inspectNodes(),
      state,
      actions: this.actions(),
    }
  }

  /** A contribution belongs to its own plugin, even when rendered inside another page. */
  contribute(
    slot: string,
    render: () => UiComponent[],
    options: number | (Description & { id: string; order?: number }) = 0,
  ) {
    const info =
      typeof options === 'number'
        ? { id: 'anonymous-' + String(++this.sequence), order: options }
        : options
    const order = info.order ?? 0
    if (!info.id || [...this.parts].some(p => p.slot === slot && p.id === info.id))
      throw Error('Duplicate or empty slot contribution')
    if (!Number.isFinite(order)) throw Error('Slot order must be finite')
    const part: Part = { ...info, slot, render, owner: this.ctx, order }
    const refresh = () => {
      if (slot === sidebarSlot || this.selected?.slots?.[slot]) this.draw()
    }
    this.validate(part)
    this.parts.add(part)
    part.owner.effect(() => () => {
      this.parts.delete(part)
      this.partRoots.delete(part)
      refresh()
    })
    refresh()
    return refresh
  }

  page(page: Page) {
    const owner = this.ctx
    if (!/^[a-z][a-z0-9-]*$/.test(page.id) || this.catalog.has(page.id))
      throw Error('Invalid or duplicate page: ' + page.id)
    const entry: Contribution = {
      ...page,
      owner,
      activate: () => {
        this.navigate(page.id)
      },
    }
    this.validate(entry)
    this.catalog.set(page.id, entry)
    if (!this.userSelected) this.selected = this.ordered[0]
    owner.effect(() => () => {
      if (this.catalog.get(page.id) !== entry) return
      this.catalog.delete(page.id)
      if (this.selected === entry) {
        this.userSelected = false
        this.selected = this.ordered[0]
      }
      this.draw()
    })
    this.draw()
    return () => {
      if (this.selected === entry) this.draw()
    }
  }

  navigate(id: string) {
    const next = this.catalog.get(id)
    if (!next) return
    if (next === this.selected) {
      this.userSelected = true
      return
    }
    const previous = this.selected
    const priorBackdrop = this.backdrop
    if (next.presentation === 'dialog' && previous?.presentation !== 'dialog') this.backdrop = previous
    if (next.presentation !== 'dialog') this.backdrop = undefined
    this.selected = next
    try {
      this.draw()
      this.userSelected = true
    } catch (error) {
      this.selected = previous
      this.backdrop = priorBackdrop
      throw error
    }
  }

  dismiss() {
    if (this.selected?.presentation !== 'dialog') return
    const target =
      this.backdrop && this.ordered.includes(this.backdrop)
        ? this.backdrop
        : this.ordered.find(p => p.presentation !== 'dialog')
    if (target) this.navigate(target.id)
  }

  private draw() {
    if (!canMount(this.shell)) return
    if (this.selected && !canMount(this.selected.owner)) this.selected = this.ordered[0]
    const page = this.selected
    const nodes = (page?.render() ?? []).map(node => ({ ...node, children: node.children?.slice() }))
    if (nodes[0]) nodes[0].style = { variant: 'page', ...nodes[0].style }
    const behind =
      page?.presentation === 'dialog' && this.backdrop && this.ordered.includes(this.backdrop)
        ? this.backdrop
        : undefined
    const background =
      behind?.render().map((node, i) => ({
        ...node,
        events: node.events?.click ? { click: () => rejected('inactive') } : undefined,
        style: { ...(i === 0 ? { variant: 'page', inert: true } : {}), ...node.style },
      })) ?? []
    const nav = this.ordered.map(p => 'sb-nav-' + p.id)
    const entries: [UiComponent, Context][] = [
      [
        {
          id: 'shell',
          kind: 'View',
          style: { variant: 'shell', flexDirection: 'row', gap: 0 },
          children: [
            'sidebar',
            ...background.slice(0, 1).map(n => n.id),
            ...nodes.slice(0, 1).map(n => n.id),
          ],
        },
        this.shell,
      ],
      [
        {
          id: 'sidebar',
          kind: 'View',
          style: { variant: 'sidebar', backgroundColor: '#1a1d27', padding: 12, gap: 8 },
          children: ['sb-title', ...nav, 'sb-footer'],
        },
        this.shell,
      ],
      [
        {
          id: 'sb-title',
          kind: 'Text',
          text: 'Cordis',
          style: { variant: 'brand', fontSize: 18, fontWeight: 'bold' },
        },
        this.shell,
      ],
      [
        {
          id: 'sb-footer',
          kind: 'Text',
          text: 'Cordis UI Native',
          style: { variant: 'footer', fontSize: 12, color: '#9ca3af' },
        },
        this.shell,
      ],
    ]
    for (const p of this.ordered)
      entries.push([
        button({
          id: 'sb-nav-' + p.id,
          label: p.title,
          variant: 'navigation',
          icon: p.icon,
          selected: p === page,
          style: { padding: 10, borderRadius: 8, backgroundColor: p === page ? '#1e3a5f' : '#1a1d27' },
          press: p.activate,
        }),
        p.owner,
      ])
    if (behind) for (const node of background) entries.push([node, behind.owner])
    if (page) for (const node of nodes) entries.push([node, page.owner])
    // Insertion order is affected by async activation. Use the contribution's
    // declared priority and stable root ID, never the order in which it woke up.
    const visible = [...this.parts].flatMap((part) => {
      const anchor =
        part.slot === sidebarSlot ? { parent: 'sidebar', before: 'sb-footer' } : page?.slots?.[part.slot]
      if (!anchor || !canMount(part.owner)) return []
      const extra = part.render()
      return extra.length ? [{ part, anchor, extra, id: extra[0].id }] : []
    })
    visible.sort((a, b) => a.part.order - b.part.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    for (const { part, anchor, extra } of visible) {
      const children = entries.find(([n]) => n.id === anchor.parent)?.[0].children
      const at = anchor.before ? children?.indexOf(anchor.before) : children?.length
      if (!children || at === undefined || at < 0) throw Error('Missing anchor: ' + part.slot)
      children.splice(at, 0, extra[0].id)
      for (const node of extra) entries.push([node, part.owner])
    }
    validateComponents(entries.map(([node]) => node))
    const ids = new Set(entries.map(([node]) => node.id))
    if (ids.size !== entries.length) throw Error('Duplicate UI id in page ' + (page?.id ?? 'unknown'))
    const next = new Map<string, () => void>()
    this.kernel.transaction(() => {
      for (const [id, dispose] of this.mounted) {
        if (!ids.has(id) || (this.rendered !== page && nodes.some(n => n.id === id))) dispose()
      }
      for (const [node, owner] of entries) next.set(node.id, this.kernel.register(node, owner))
    })
    this.partRoots = new Map(visible.map(v => [v.part, v.id]))
    this.pageRoot = nodes[0]?.id
    this.mounted = next
    this.rendered = page
  }
}
