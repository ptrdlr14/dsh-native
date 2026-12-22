/** Pure composition graph shared by the Host and renderers. */
import type { ViewReference, ViewSpec } from './views.ts'

import { decimalSum, type RecordBinding } from './read-values.ts'
export { decimalSum, createReadQueue, projectRecord, type ReadQueue, type RecordBinding } from './read-values.ts'

/** Wait for a read only while its calling scope is live. Late settlement stays observed.
 * @param result - an already issued read with cooperative provider cancellation.
 * @param signal - deadline or caller withdrawal.
 * @returns the original value, or rejection on withdrawal without claiming the provider stopped.
 */
export async function waitForRead<T>(result: Promise<T>, signal: AbortSignal): Promise<T> {
  let cancel!: () => void
  const stopped = new Promise<never>((_, reject) => {
    cancel = () => { reject(signal.reason instanceof Error ? signal.reason : new Error('aborted')) }
    if (signal.aborted) cancel()
    else signal.addEventListener('abort', cancel, { once: true })
  })
  try {
    return await Promise.race([result, stopped])
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

/** A declared value contract. A consumer may strengthen the minimum at its position. */
export interface Port {
  readonly type: string
  readonly source?: string
  readonly required?: boolean
  /** Optional representation for a domain-specific type. */
  readonly representation?: 'number' | 'string' | 'boolean' | 'integer' | 'resource' | 'json'
}

/** Check and describe the exact fields consumed by a record-bound form.
 * @param source - authorized collection view.
 * @param target - authorized generated read form.
 * @param rule - a placement-local field projection.
 * @returns the portable signature, or undefined for a mismatched source, type or parameter.
 */
export function recordSignature(source: ViewSpec, target: ViewSpec, rule: Omit<RecordBinding, 'signature'>): string | undefined {
  if (source.renderer !== 'collection.v1' || source.source !== rule.source || target.renderer !== 'form.v1') return
  const props = target.input?.properties
  const rows = source.rowFields
  if (!props || !rows || !Object.hasOwn(props, rule.field) || !['integer', 'number'].includes(props[rule.field]?.type ?? '')) return
  const remaining = new Set(Object.keys(props))
  remaining.delete(rule.field)
  if (rule.manual.some(name => !remaining.delete(name)) || remaining.size) return
  const used = new Set<string>()
  if (!rule.terms.length || rule.terms.length > 3) return
  for (const { key, factor } of rule.terms) {
    if (used.has(key) || !Object.hasOwn(rows, key) || !['integer', 'number'].includes(rows[key]?.type ?? '') ||
      ![0.001, 0.01, 0.1, 1, 10, 100, 1000].includes(factor)) return
    used.add(key)
  }
  return JSON.stringify([rule.source, source.recordKey, [...used].map(k => [k, rows[k]]), target.input, target.output])
}

/** A group of declared numeric parameters and results from an authorized method. */
export interface NumericGroup {
  readonly inputs?: Readonly<Record<string, unknown>>
  readonly outputs?: Readonly<Record<string, unknown>>
}

/** A conversion with explicit operands. Field aliases are local to one compilation. */
export interface NumericLink {
  readonly to: string
  readonly terms: readonly { readonly from: string; readonly factor: number }[]
}

/** A pure view of an existing graph. Calling evaluate never invokes a provider. */
export interface NumericPlan {
  readonly graph: Flow
  orderFor(index: number): number[]
  evaluate(values: Readonly<Record<string, unknown>>): Record<string, number>
}

/**
 * Lower named numeric method arguments to ordinary ports and required edges.
 * @param groups - one position per method in declaration order.
 * @param mapping - projection-local aliases to qualified fields.
 * @param links - checked numeric sums.
 * @returns an immutable-by-contract graph with demand and snapshot evaluators.
 */
export function compileNumeric(
  groups: readonly NumericGroup[], mapping: Readonly<Record<string, string>>, links: readonly NumericLink[],
): NumericPlan {
  function requireField<T>(value: T | undefined): T {
    if (value === undefined) throw Error('missing field')
    return value
  }
  const specs = new Map<string, ViewSpec>()
  const producer = new Map<string, string>()
  const consumer = new Map<string, string>()
  const positions = new Map<string, number>()
  const aliases = new Map(Object.entries(mapping).map(([alias, name]) => [name, alias]))
  if (aliases.size !== Object.keys(mapping).length || [...aliases.keys()].some(key => key === '__proto__')) throw Error('invalid aliases')
  const inputs = new Map<string, Record<string, Port>>()
  const formulas = new Map<string, Map<string, { port: string; factor: number }[]>>()
  const parts = groups.map((group, i) => {
    const id = 'g' + String(i)
    positions.set(id, i)
    const fields = Object.create(null) as Record<string, Port>
    const outputs = Object.create(null) as Record<string, Port>
    for (const name of Object.keys(group.outputs ?? {})) {
      const alias = aliases.get(name)
      if (!alias || producer.has(alias)) throw Error('invalid source')
      outputs[alias] = { type: 'number' }
      producer.set(alias, id)
    }
    for (const name of Object.keys(group.inputs ?? {})) {
      const alias = aliases.get(name)
      if (!alias || consumer.has(alias)) throw Error('invalid target')
      consumer.set(alias, id)
    }
    inputs.set(id, fields)
    specs.set(id, { renderer: 'numeric', order: i, requires: [], inputs: fields, outputs })
    return { id, version: 1, instance: id }
  })
  const edges: Link[] = []
  for (const { to, terms } of links) {
    const id = consumer.get(to)
    if (!id || !terms.length || terms.length > 3) throw Error('invalid target')
    const group = formulas.get(id) ?? new Map<string, { port: string; factor: number }[]>()
    if (group.has(to)) throw Error('duplicate target')
    const seen = new Set<string>()
    group.set(to, terms.map(({ from, factor }, i) => {
      const source = producer.get(from)
      if (!source || seen.has(from)) throw Error('invalid source')
      seen.add(from)
      decimalSum([{ value: 1, factor }])
      const port = to + '_' + String(i)
      requireField(inputs.get(id))[port] = { type: 'number', required: true }
      edges.push({ from: { node: source, port: from }, to: { node: id, port } })
      return { port, factor }
    }))
    formulas.set(id, group)
  }
  const graph = compileFlow([{ id: 'reads', parts, links: edges }], 'reads', v => specs.get(v.id))
  if (graph.conflicts.size) throw Error('invalid link')
  const indexed = new Map([...graph.nodes].map(([k, node]) => [k, requireField(positions.get(node.view.id))]))
  return {
    graph,
    orderFor(index) {
      const visible = new Set([...graph.nodes.keys()].filter(k => indexed.get(k) === index))
      if (!visible.size) throw Error('missing target')
      const demand = demandFor(graph, visible)
      return graph.order.filter(k => demand.has(k)).map(k => requireField(indexed.get(k)))
    },
    evaluate(values) {
      const filled: Record<string, number> = {}
      propagate(graph, (node, args) => {
        const projected = [...formulas.get(node.view.id) ?? []].map(([to, terms]) => [
          requireField(mapping[to]), decimalSum(terms.map(t => ({ value: args[t.port] as number, factor: t.factor }))),
        ] as const)
        for (const [name, value] of projected) filled[name] = value
        return Object.fromEntries(Object.keys(node.spec?.outputs ?? {}).map(alias => [alias, values[requireField(mapping[alias])]]))
      }, {}, { strict: true })
      return filled
    },
  }
}

/** A direct child slot and the name it exposes on one side of its boundary. */
export interface Endpoint {
  readonly node: string
  readonly port: string
}

interface Link {
  readonly from: Endpoint
  readonly to: Endpoint
  readonly required?: boolean | undefined
}
/** An explicit occurrence ID keeps links stable when sibling views share a definition. */
export interface Occurrence extends ViewReference { readonly instance?: string | undefined }
/** A persisted narrowing request. Only a caller's live, authorized data can satisfy it. */
export interface ContextBinding {
  readonly dimension?: string | undefined
  readonly source: ViewReference
  readonly id: string
}
interface Placement { readonly context?: ContextBinding | undefined }
interface Leaf extends Occurrence, Placement {
  readonly binding?: RecordBinding | undefined
  readonly follow?: Readonly<Record<string, Occurrence | undefined>> | undefined
}
interface Layout {
  readonly id: string
  readonly parts: readonly (Leaf | (Placement & { layout: string; instance: string }))[]
  readonly links?: readonly Link[] | undefined
  readonly inputs?: Readonly<Record<string, Endpoint>> | undefined
  readonly outputs?: Readonly<Record<string, Endpoint>> | undefined
}
interface Socket { node: string; port: string; contract?: Port | undefined }
interface Boundary {
  inputs: Map<string, Socket>
  outputs: Map<string, Socket>
}
interface Edge { from: Socket; to: Socket; required: boolean }
interface Node {
  readonly binding?: RecordBinding | undefined
  path: string[]
  contexts: readonly ContextBinding[]
  view: ViewReference
  inputs: Edge[]
  consumers: Edge[]
  spec: ViewSpec | undefined
  required: Set<string>
  demanded: Set<string>
}

/** A topologically ordered graph of actual leaf occurrences. No business data is stored here. */
export interface Flow {
  readonly order: readonly string[]
  readonly nodes: ReadonlyMap<string, Node>
  readonly inputs: ReadonlyMap<string, Socket>
  readonly outputs: ReadonlyMap<string, Socket>
  readonly conflicts: ReadonlySet<string>
}

/** Resolve a sibling address. Legacy layouts use their unique definition key.
 * @param view - a leaf occurrence or nested layout.
 * @returns the stable sibling address.
 */
export function slot(view: Occurrence | { layout: string; instance: string }): string {
  return 'layout' in view ? view.instance : view.instance ?? view.id + '@' + String(view.version)
}

/**
 * Normalize legacy selection traits alongside named input/output contracts.
 * @param spec - live presentation metadata.
 * @param side - consumer or producer.
 * @returns named contracts including source-qualified record identities.
 */
export function ports(spec: ViewSpec, side: 'inputs' | 'outputs'): Map<string, Port> {
  const result = new Map<string, Port>(Object.entries(spec[side] ?? {}))
  const legacy = side === 'inputs' ? spec.accept ?? [] : spec.publish ? [spec.publish] : []
  for (const type of legacy) {
    if (!result.has(type)) result.set(type, { type, ...type === 'record' && spec.source ? { source: spec.source } : {} })
  }
  return result
}

/**
 * Expand explicit child interfaces, validate links and compute dependency order.
 * Missing providers stay pending. Known mismatches are reported separately so
 * an existing definition can remain stored while the bad edge is inactive.
 * @param layouts - all definitions, with unique stable identifiers.
 * @param root - definition to instantiate.
 * @param resolve - live, authorized view lookup.
 * @returns one plan with independent paths for repeated instances.
 * @throws Error for invalid topology, ambiguous producers or budget overflow.
 */
export function compileFlow(
  layouts: readonly Layout[], root: string, resolve: (view: ViewReference) => ViewSpec | undefined,
): Flow {
  const definitions = new Map(layouts.map(l => [l.id, l]))
  const nodes = new Map<string, Node>()
  const conflicts = new Set<string>()
  const wired = new Set<string>()
  let budget = 96
  function expand(id: string, path: string[], stack: string[], parents: readonly ContextBinding[] = []): Boundary {
    const definition = definitions.get(id)
    if (!definition) throw new Error('missing')
    if (stack.includes(id)) throw new Error('cycle')
    if (stack.length >= 6) throw new Error('depth')
    const children = new Map<string, Boundary>()
    const links = [...definition.links ?? []]
    for (const part of definition.parts) {
      if (--budget < 0) throw new Error('expansion')
      const address = slot(part)
      if (children.has(address)) throw new Error('invalid')
      const next = [...path, address]
      const contexts = part.context ? [...parents, part.context] : parents
      if ('layout' in part) {
        children.set(address, expand(part.layout, next, [...stack, id], contexts))
        continue
      }
      const view = { id: part.id, version: part.version }
      const base = resolve(view)
      const binding = part.binding
      const spec = base && binding ? {
        ...base, inputs: { ...base.inputs, record: { type: 'record', source: binding.source, required: true } },
      } : base
      const node = JSON.stringify(next)
      if (spec && binding && base?.renderer !== 'form.v1') conflicts.add(node)
      const boundary: Boundary = { inputs: new Map(), outputs: new Map() }
      const required = new Set<string>()
      if (spec) for (const side of ['inputs', 'outputs'] as const) {
        for (const [port, contract] of ports(spec, side)) {
          boundary[side].set(port, { node, port, contract })
          if (side === 'inputs' && contract.required) required.add(port)
        }
      }
      nodes.set(node, { path: next, contexts, view, binding, inputs: [], consumers: [], spec, required, demanded: new Set() })
      children.set(address, boundary)
      for (const [port, ref] of Object.entries(part.follow ?? {})) {
        if (ref) links.push({ from: { node: slot(ref), port }, to: { node: address, port } })
      }
    }
    function socket(side: 'inputs' | 'outputs', endpoint: Endpoint): Socket {
      const child = children.get(endpoint.node)
      if (!child) throw new Error('link')
      const found = child[side].get(endpoint.port)
      if (found) return found
      const node = JSON.stringify([...path, endpoint.node])
      if (!nodes.has(node)) throw new Error('link')
      return { node, port: endpoint.port }
    }
    function get(socket: Socket): Node {
      const result = nodes.get(socket.node)
      if (!result) throw new Error('link')
      return result
    }
    const address = (socket: Socket) => JSON.stringify([socket.node, socket.port])
    for (const link of links) {
      const from = socket('outputs', link.from)
      const to = socket('inputs', link.to)
      const source = get(from)
      const target = get(to)
      if (wired.has(address(to))) throw new Error('link')
      wired.add(address(to))
      const a = from.contract
      const b = to.contract
      if ((source.spec && !a) || (target.spec && !b) ||
          (a && b && (a.type !== b.type || a.source !== b.source ||
          (a.representation && b.representation && a.representation !== b.representation) ||
          (a.type === 'record' && (!a.source || source.view.version !== target.view.version))))) conflicts.add(to.node)
      if (target.binding && to.port === 'record' && source.spec && target.spec &&
        recordSignature(source.spec, target.spec, target.binding) !== target.binding.signature) conflicts.add(to.node)
      const edge = { from, to, required: !!(link.required || b?.required) }
      target.inputs.push(edge)
      source.consumers.push(edge)
      if (edge.required) target.required.add(to.port)
    }
    const result: Boundary = { inputs: new Map(), outputs: new Map() }
    const exposed = new Set<string>()
    for (const side of ['inputs', 'outputs'] as const) {
      for (const [alias, target] of Object.entries(definition[side] ?? {})) {
        const value = socket(side, target)
        if (get(value).spec && !value.contract) conflicts.add(value.node)
        if (side === 'inputs') {
          if (wired.has(address(value)) || exposed.has(address(value))) throw new Error('link')
          exposed.add(address(value))
        }
        result[side].set(alias, value)
      }
    }
    return result
  }
  const boundary = expand(root, [], [])
  const order: string[] = []
  const remaining = new Map<string, number>()
  for (const [id, node] of nodes) {
    remaining.set(id, node.inputs.length)
    if (!node.inputs.length) order.push(id)
  }
  for (const id of order) {
    for (const { to } of nodes.get(id)?.consumers ?? []) {
      const count = (remaining.get(to.node) ?? 0) - 1
      remaining.set(to.node, count)
      if (count === 0) order.push(to.node)
    }
  }
  if (order.length !== nodes.size) throw new Error('cycle')
  // Demand travels backwards before any evaluator runs. An exposed output or
  // mandatory link requests the producer and all of its mandatory ancestors.
  for (const output of boundary.outputs.values()) nodes.get(output.node)?.demanded.add(output.port)
  for (const id of [...order].reverse()) {
    const node = nodes.get(id)
    if (!node) continue
    for (const edge of node.inputs) {
      if (edge.required || node.demanded.size) nodes.get(edge.from.node)?.demanded.add(edge.from.port)
    }
  }
  return { order, nodes, inputs: boundary.inputs, outputs: boundary.outputs, conflicts }
}

/** Compute the live subgraph for a particular client without mutating a shared plan.
 * @param flow - compiled graph.
 * @param visible - active occurrence IDs, defaulting to presentable leaves.
 * @param exported - requested public outputs, defaulting to all.
 * @param excluded - positions that cannot run for the current scope.
 * @returns active positions and their requested output names.
 */
export function demandFor(
  flow: Flow, visible?: ReadonlySet<string>, exported?: ReadonlySet<string>, excluded?: ReadonlySet<string>,
): Map<string, Set<string>> {
  const demand = new Map<string, Set<string>>()
  const impossible = new Set<string>()
  for (const id of flow.order) {
    const node = flow.nodes.get(id)
    if (!node?.spec || flow.conflicts.has(id) || excluded?.has(id) || !compatibleContexts(node.contexts)
      || node.inputs.some(edge => edge.required && impossible.has(edge.from.node))) impossible.add(id)
  }
  function need(id: string, output?: string) {
    const node = flow.nodes.get(id)
    if (!node?.spec || flow.conflicts.has(id) || excluded?.has(id) || !compatibleContexts(node.contexts)) return
    const requested = demand.get(id) ?? new Set<string>()
    if (output) requested.add(output)
    demand.set(id, requested)
  }
  for (const [alias, port] of flow.outputs) if (!exported || exported.has(alias)) need(port.node, port.port)
  for (const id of [...flow.order].reverse()) {
    const node = flow.nodes.get(id)
    if (!node) continue
    if (visible ? visible.has(id) : !node.spec?.derived) need(id)
    if (demand.has(id) && !impossible.has(id)) for (const { from } of node.inputs) need(from.node, from.port)
  }
  return demand
}

type Values = Readonly<Record<string, unknown>>

/** Trusted local validators for domain types. Never read validators from a layout. */
export interface Evaluation {
  readonly validators?: ReadonlyMap<string, (value: unknown, port: Port) => boolean>
  readonly strict?: boolean
  readonly visible?: ReadonlySet<string>
  readonly exported?: ReadonlySet<string>
  /** Resolve against the current authorized projection, independently on every evaluation. */
  readonly context?: (binding: ContextBinding, view: ViewReference, path: readonly string[]) => boolean
}

/** Check the intersection of per-dimension restrictions without conferring access.
 * @param chain - inherited and local positions in ancestor order.
 * @returns false when two positions require different identities in the same dimension.
 */
export function compatibleContexts(chain: readonly ContextBinding[]): boolean {
  const seen = new Map<string, string>()
  for (const binding of chain) {
    const dimension = binding.dimension ?? 'project'
    const identity = JSON.stringify([binding.source.id, binding.source.version, binding.id])
    if (seen.has(dimension) && seen.get(dimension) !== identity) return false
    seen.set(dimension, identity)
  }
  return true
}

function dataObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function jsonData(value: unknown, depth = 0): boolean {
  if (depth > 32) return false
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (Array.isArray(value)) return value.every(v => jsonData(v, depth + 1))
  if (!dataObject(value)) return false
  const proto: unknown = Object.getPrototypeOf(value)
  return (proto === null || proto === Object.prototype) && Object.values(value).every(v => jsonData(v, depth + 1))
}

/** Check a value at both ends of a link. References identify data and convey no authority.
 * @param port - declared field and source constraints.
 * @param value - candidate input or output.
 * @param options - local domain checks and unknown type policy.
 * @returns whether the value may cross this port.
 */
export function acceptsValue(port: Port, value: unknown, options: Evaluation = {}): boolean {
  const check = options.validators?.get(port.type)
  const kind = port.representation ?? port.type
  try {
    switch (kind) {
      case 'number': if (typeof value !== 'number' || !Number.isFinite(value)) return false; break
      case 'integer': if (!Number.isSafeInteger(value)) return false; break
      case 'boolean': if (typeof value !== 'boolean') return false; break
      case 'string': if (typeof value !== 'string') return false; break
      case 'json': if (!jsonData(value)) return false; break
      case 'resource':
        if (!dataObject(value) || !port.source || value.source !== port.source ||
          typeof value.id !== 'string' || !value.id || !Number.isSafeInteger(value.version) ||
          Number(value.version) < 1 || Object.keys(value).some(k => !['source', 'version', 'id'].includes(k))) return false
        break
      case 'context':
      case 'task':
      case 'record':
        if (!dataObject(value) || !Object.keys(value).length) return false
        break
      default:
        if (!check && (options.strict || !jsonData(value))) return false
    }
    return !check || Object.is(check(value, port), true)
  } catch {
    return false
  }
}
// Port objects cross a branch boundary. Never freeze or mutate provider-owned objects.
function readonlyValue(value: unknown, copies: WeakMap<object, unknown>, depth = 0): unknown {
  if (typeof value === 'function') throw new TypeError('function on value port')
  if (value === null || typeof value !== 'object') return value
  if (copies.has(value)) return copies.get(value)
  if (depth > 32) throw new RangeError('port depth')
  const out = Array.isArray(value)
    ? value.map((child: unknown) => readonlyValue(child, copies, depth + 1))
    : Object.fromEntries(Object.entries(value).map(([key, child]) => [key, readonlyValue(child, copies, depth + 1)]))
  Object.freeze(out)
  copies.set(value, out)
  copies.set(out, out)
  return out
}

/**
 * Evaluate a fresh snapshot. Nodes see their named inputs and downstream
 * requirements. Missing mandatory values block only their dependent branch.
 * @param flow - compiled occurrence graph.
 * @param run - trusted client evaluator. Return only declared, available outputs.
 * @param incoming - values offered to this root's public inputs.
 * @param options - value validators for domain types.
 * @returns exported values, per-occurrence outputs and inactive positions.
 */
export function propagate(
  flow: Flow, run: (node: Node, inputs: Values) => Values, incoming: Values = {}, options: Evaluation = {},
): { outputs: Values; values: Map<string, Values>; blocked: Map<string, string> } {
  const values = new Map<string, Values>()
  const blocked = new Map<string, string>()
  const copies = new WeakMap<object, unknown>()
  const excluded = new Set<string>()
  for (const [id, node] of flow.nodes) {
    if (!compatibleContexts(node.contexts) ||
      node.contexts.some(binding => !options.context?.(binding, node.view, node.path))) excluded.add(id)
  }
  const demand = demandFor(flow, options.visible, options.exported, excluded)
  for (const id of flow.order) {
    const node = flow.nodes.get(id)
    if (!node?.spec || flow.conflicts.has(id)) {
      blocked.set(id, node?.spec ? 'incompatible' : 'unavailable')
      continue
    }
    if (excluded.has(id)) {
      blocked.set(id, 'context')
      continue
    }
    const demanded = demand.get(id)
    if (!demanded) continue
    const input = new Map<string, unknown>()
    for (const [alias, target] of flow.inputs) {
      if (target.node === id && Object.hasOwn(incoming, alias)) input.set(target.port, incoming[alias])
    }
    for (const { from, to } of node.inputs) {
      const upstream = values.get(from.node)
      if (upstream && Object.hasOwn(upstream, from.port)) input.set(to.port, upstream[from.port])
    }
    const contracts = ports(node.spec, 'inputs')
    if ([...input].some(([name, value]) => {
      const port = contracts.get(name)
      return !port || !acceptsValue(port, value, options)
    })) {
      blocked.set(id, 'invalid-input')
      continue
    }
    if ([...node.required].some(name => input.get(name) === undefined)) {
      blocked.set(id, 'required')
      continue
    }
    try {
      const args = Object.fromEntries([...input].map(([key, v]) => [key, readonlyValue(v, copies)]))
      const result = run({ ...node, demanded }, Object.freeze(args))
      const allowed = ports(node.spec, 'outputs')
      const entries = Object.entries(result).filter(([k, v]) => allowed.has(k) && v !== undefined)
      if (entries.some(([name, value]) => {
        const port = allowed.get(name)
        return !port || !acceptsValue(port, value, options)
      })) {
        blocked.set(id, 'invalid-output')
        continue
      }
      const output = Object.fromEntries(entries.map(([key, v]) => [key, readonlyValue(v, copies)]))
      values.set(id, Object.freeze(output))
    } catch {
      blocked.set(id, 'evaluation-failed')
    }
  }
  const outputs = new Map<string, unknown>()
  for (const [alias, source] of flow.outputs) {
    if (options.exported && !options.exported.has(alias)) continue
    const out = values.get(source.node)
    if (out && Object.hasOwn(out, source.port)) outputs.set(alias, out[source.port])
  }
  return { outputs: Object.fromEntries(outputs), values, blocked }
}
