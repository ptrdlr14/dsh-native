import { ownerInfo } from './discovery.ts'
import type { SurfaceInfo } from './surfaces.ts'
import { AsyncLocalStorage } from 'node:async_hooks'
import { types } from 'node:util'
import { ActionDispatcher } from './actions.ts'
import { Context, Service } from '@deepseek-ai/cordis'
import { canMount, ownerOf } from './lifecycle.ts'
import { ROOT_ID, type EventHandlers, type MountItem, type ViewKind } from './ir.ts'
import type { MountSink } from './sink'
import { layout, type Frame } from './layout.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    uiKernel: UiKernel
  }
}

export interface UiComponent {
  id: string
  kind: ViewKind
  role?: string
  text?: string
  style?: Record<string, unknown>
  children?: string[]
  events?: EventHandlers
}

interface Entry {
  node: UiComponent
  owner: Context
  token: symbol
  handlers?: EventHandlers
}
interface Surface {
  sink: MountSink
  revision: number
  reset: boolean
  frames: Map<string, Frame>
}
function copy(node: UiComponent): UiComponent {
  return {
    ...node,
    children: node.children?.slice(),
    style: node.style && structuredClone(node.style),
    events: node.events && { ...node.events },
  }
}

// Forward references are allowed. Unreferenced live nodes belong to root.
function index(nodes: Map<string, Entry>) {
  const parent = new Map<string, string>()
  const children = new Map<string, string[]>()
  for (const [id, { node }] of nodes) {
    const present: string[] = []
    for (const child of node.children ?? []) {
      if (child === ROOT_ID || parent.has(child)) throw Error('Invalid or duplicate child: ' + child)
      if (!nodes.has(child)) continue
      parent.set(child, id)
      present.push(child)
    }
    children.set(id, present)
  }
  const roots = [...nodes.keys()].filter(id => !parent.has(id))
  children.set(ROOT_ID, roots)
  const order: string[] = []
  function visit(id: string) {
    order.push(id)
    for (const child of children.get(id) ?? []) visit(child)
  }
  roots.forEach(visit)
  if (order.length !== nodes.size) throw Error('Cycle in UI tree')
  return { children, order }
}
const empty = new Map<string, Entry>()
type Tree = ReturnType<typeof index>

function diff(prev: Map<string, Entry>, old: Tree, next: Map<string, Entry>, tree: Tree) {
  const items: MountItem[] = []
  const replaced = new Set<string>()
  for (const [id, entry] of prev) {
    const current = next.get(id)
    if (current?.token !== entry.token || current.node.kind !== entry.node.kind) {
      items.push({ op: 'delete', id })
      replaced.add(id)
    }
  }
  for (const [id, { node }] of next) {
    const prior = replaced.has(id) ? undefined : prev.get(id)?.node
    if (!prior) items.push({ op: 'create', id, kind: node.kind })
    if (node.text !== prior?.text) items.push({ op: 'text', id, text: node.text ?? '' })
    if (JSON.stringify(node.style) !== JSON.stringify(prior?.style))
      items.push({ op: 'style', id, style: node.style ?? {} })
    if (node.events?.click !== prior?.events?.click || node.events?.input !== prior?.events?.input)
      items.push({ op: 'events', id, handlers: node.events ?? {} })
  }
  // Move ancestors first so reversing a parent/child relation never creates a DOM cycle.
  for (const parent of [ROOT_ID, ...tree.order]) {
    const before = replaced.has(parent) ? [] : (old.children.get(parent) ?? [])
    const after = tree.children.get(parent) ?? []
    let i = 0
    while (i < after.length && after[i] === before[i] && !replaced.has(after[i])) i++
    for (; i < after.length; i++) items.push({ op: 'insert', parent, child: after[i] })
  }
  return items
}

function immutable<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const nested of Object.values(value)) immutable(nested)
  }
  return value
}
export class UiKernel extends Service {
  private observers = new Set<() => SurfaceInfo[]>()
  observeSurfaces(read: () => SurfaceInfo[]) {
    return this.ctx.effect(() => {
      this.observers.add(read)
      return () => {
        this.observers.delete(read)
      }
    })
  }
  surfaceReports() {
    return [...this.observers].flatMap(read => read())
  }
  private committedRevision = 0
  get revision() {
    return this.committedRevision
  }
  /** Structural projection only. Never publish labels, text, styles or callbacks. */
  inspectNodes() {
    const parents = new Map<string, string>()
    for (const [id, children] of this.tree.children) for (const child of children) parents.set(child, id)
    return this.tree.order.map((id) => {
      const entry = this.nodes.get(id)
      if (!entry) throw Error('Missing mounted UI node')
      const { node, owner } = entry
      return {
        id,
        kind: node.kind,
        role:
          node.role ??
          (node.kind === 'Input'
            ? 'textbox'
            : node.events?.click
              ? 'button'
              : node.kind === 'Scroll'
                ? 'list'
                : node.kind === 'Text'
                  ? 'text'
                  : 'group'),
        parent: parents.get(id) ?? ROOT_ID,
        owner: ownerInfo(owner),
        events: Object.keys(node.events ?? {}),
        disabled: node.style?.disabled === true,
      }
    })
  }
  private publications: (() => void)[] = []
  private publishing = false
  private nodes = new Map<string, Entry>()
  readonly actions = new ActionDispatcher(id => this.nodes.get(id))
  private tree = index(this.nodes)
  private draft?: Map<string, Entry>
  private transactions = new AsyncLocalStorage<{ revoked: boolean }>()
  private bindings = new Map<symbol, () => Promise<void>>()
  private surfaces = new Set<Surface>()
  private pending = new Set<string>()
  private viewport = { width: 800, height: 600 }

  constructor(ctx: Context) {
    super(ctx, 'uiKernel')
  }
  private get current() {
    return this.draft ?? this.nodes
  }
  get componentCount() {
    return this.current.size
  }
  get shadowSize() {
    return this.nodes.size + 1
  }
  get sinkCount() {
    return this.surfaces.size
  }
  get fiberBoundCount() {
    return this.bindings.size
  }
  getComponent(id: string) {
    const entry = this.current.get(id)
    return entry && copy(entry.node)
  }
  listComponents() {
    return [...this.current.values()].map(({ node: { id, kind, text } }) => ({ id, kind, text }))
  }

  transaction<T>(fn: () => T & (T extends PromiseLike<unknown> ? never : unknown)): T {
    if (this.transactions.getStore()?.revoked) throw Error('Expired UI transaction')
    if (types.isAsyncFunction(fn)) throw Error('UI transactions must be synchronous')
    const lease = { revoked: false }
    const invoke = (): T => {
      const result = this.transactions.run(lease, fn)
      if (result && typeof (result as { then?: unknown }).then === 'function') {
        // Even a non-async callback can return a promise and schedule a late write.
        lease.revoked = true
        void Promise.resolve(result).catch(() => {})
        throw Error('UI transactions must be synchronous')
      }
      return result
    }
    if (this.draft) return invoke()
    this.draft = new Map(this.nodes)
    try {
      for (const id of this.pending) this.draft.delete(id)
      const result = invoke()
      const next = this.draft
      const tree = index(next)
      const changes = diff(this.nodes, this.tree, next, tree)
      const prev = this.nodes
      if (changes.length) this.committedRevision++
      this.nodes = next
      this.tree = tree
      this.draft = undefined
      this.pending.clear()
      for (const [id, { token }] of prev) {
        if (next.get(id)?.token === token) continue
        void this.bindings.get(token)?.()
        this.bindings.delete(token)
      }
      for (const [id, { owner, token }] of next) {
        if (this.bindings.has(token)) continue
        this.bindings.set(
          token,
          owner.effect(() => () => {
            if (this.nodes.get(id)?.token !== token) return
            this.pending.add(id)
            if (this.pending.size === 1)
              queueMicrotask(() => {
                this.flush()
              })
          }),
        )
      }
      this.publish([...this.surfaces], changes)
      return result
    } finally {
      this.draft = undefined
    }
  }

  register(component: UiComponent, owner: Context = this.ctx): () => void {
    return this.transaction(() => {
      if (!canMount(owner)) throw Error('Cannot register UI during teardown')
      const { id } = component
      if (!id || id === ROOT_ID) throw Error('Invalid component id')
      const old = this.current.get(id)
      if (old && ownerOf(old.owner) !== ownerOf(owner)) throw Error('UI owner conflict: ' + id)
      const token = old?.token ?? Symbol(id)
      const node = copy(component)
      if (node.role) node.style = { ...node.style, semanticRole: node.role }
      const handlers = node.events
      if (handlers) node.events = this.actions.bind(id, token, handlers, old)
      this.current.set(id, { node, owner, token, handlers })
      return () => {
        this.transaction(() => {
          if (this.current.get(id)?.token === token) this.current.delete(id)
        })
      }
    })
  }
  remove(id: string) {
    this.transaction(() => {
      const entry = this.current.get(id)
      if (entry && ownerOf(entry.owner) !== ownerOf(this.ctx)) throw Error('UI owner conflict: ' + id)
      this.current.delete(id)
    })
  }
  flush() {
    if (this.pending.size) this.transaction(() => {})
  }
  setViewport(width: number, height: number) {
    this.viewport = { width, height }
    this.transaction(() => {})
  }
  addSink(sink: MountSink) {
    this.flush()
    const surface: Surface = { sink, revision: 0, reset: true, frames: new Map() }
    return this.ctx.effect(() => {
      this.surfaces.add(surface)
      this.publish([surface], [])
      return () => {
        this.surfaces.delete(surface)
      }
    })
  }

  // Capture this commit's tree before a local sink can trigger another commit.
  private publish(targets: Surface[], changes: MountItem[]) {
    const nodes = this.nodes,
      tree = this.tree,
      viewport = this.viewport
    this.publications.push(() => {
      for (const surface of targets)
        if (this.surfaces.has(surface)) this.send(surface, changes, nodes, tree, viewport)
    })
    if (this.publishing) return
    this.publishing = true
    try {
      while (this.publications.length) this.publications.shift()?.()
    } finally {
      this.publishing = false
    }
  }

  private send(
    surface: Surface,
    changes: MountItem[],
    committed: Map<string, Entry>,
    tree: Tree,
    viewport: { width: number; height: number },
  ) {
    const { sink, reset, frames } = surface
    try {
      const items: MountItem[] = reset
        ? [{ op: 'create', id: ROOT_ID, kind: 'View' }, ...diff(empty, index(empty), committed, tree)]
        : changes.slice()
      if (sink.needsTreeOrder?.() && items.some(i => ['create', 'insert', 'delete'].includes(i.op)))
        items.push({ op: 'treeOrder', order: tree.order.slice() })
      if (sink.needsLayout?.()) {
        const { width, height } = sink.viewport?.() ?? viewport
        const nodes = new Map<string, UiComponent>()
        nodes.set(ROOT_ID, { id: ROOT_ID, kind: 'View', children: tree.children.get(ROOT_ID) })
        for (const [id, { node }] of committed) nodes.set(id, node)
        const current = layout(nodes, ROOT_ID, width, height).frames
        for (const item of items) if (item.op === 'delete') frames.delete(item.id)
        for (const [id, frame] of current) {
          if (id !== ROOT_ID && (reset || JSON.stringify(frame) !== JSON.stringify(frames.get(id))))
            items.push({ op: 'frame', id, frame })
        }
        surface.frames = current
      }
      if (!items.length) return
      const published = items.map((item) => {
        if (item.op === 'events') return { ...item, handlers: { ...item.handlers } }
        if (item.op === 'style') return { ...item, style: structuredClone(item.style) }
        return item
      })
      sink.submit(immutable({ items: published, reset, revision: surface.revision + 1 }))
      surface.revision++
      surface.reset = false
    } catch (err) {
      surface.reset = true
      console.warn('sink submit failed:', err)
    }
  }
}
export const name = 'cordis-ui-native'
export function apply(ctx: Context) {
  ctx.plugin(UiKernel)
}
