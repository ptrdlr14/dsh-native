/**
 * Data-only view resolution shared by Host validation, Agent planning and
 * clients. The caller supplies a per-Peer catalog, never a global method list.
 * @module @deepseek-ai/dsh-semantic-actions/views
 */

import type { Flow, Port } from './ports.ts'
export { waitForRead, createReadQueue, type ReadQueue, recordSignature, projectRecord, compileNumeric, type NumericPlan, type NumericLink, type NumericGroup, type RecordBinding, decimalSum, compileFlow, ports, propagate, slot, acceptsValue, demandFor, compatibleContexts, type ContextBinding, type Evaluation, type Occurrence, type Endpoint, type Port, type Flow } from './ports.ts'

/** The only identity fields saved for a leaf definition. */
export interface ViewReference {
  readonly id: string
  readonly version: number
}

/** One live application catalog entry. */
export interface ViewEntry extends ViewReference {
  readonly ref: string
  readonly title: string
  readonly kind: string
  readonly subject: string
  readonly implements: readonly string[]
}

/** Data-only diagnostics for each authorized occurrence. */
export interface ViewDiagnostic {
  readonly node: string
  readonly status: string
  readonly missing: readonly string[]
  readonly upstream: readonly string[]
}

/** Explain compatibility without disclosing hidden provider identities or runtime values.
 * @param graph - occurrence graph resolved against the current Peer.
 * @param renderers - implementations supported by this client.
 * @param traits - available data capabilities.
 * @param blocked - per-node evaluation failures.
 * @returns ordered diagnostic records for a developer inspector.
 */
export function diagnoseViews(
  graph: Flow, renderers: ReadonlySet<string>, traits: ReadonlySet<string>, blocked: ReadonlyMap<string, string> = new Map(),
): ViewDiagnostic[] {
  return graph.order.map((id) => {
    const node = graph.nodes.get(id)
    const spec = node?.spec
    const missing = spec?.requires.filter(t => !traits.has(t)) ?? []
    const upstream = [...new Set(node?.inputs.map(e => e.from.node))]
    const status = !spec ? 'unavailable' : graph.conflicts.has(id) ? 'incompatible'
      : !spec.derived && !renderers.has(spec.renderer) ? 'unsupported-renderer'
        : missing.length ? 'missing-trait' : blocked.get(id) ?? 'ready'
    return { node: id, status, missing, upstream }
  })
}

/** Binding names for numeric measurements, manual adjustments and recorded sequences. */
export interface Instrument {
  readonly kind: 'measurements' | 'ranges' | 'sequence' | 'playback'
  readonly read: ViewReference
  readonly command?: ViewReference
  readonly dimensions: string
  readonly values: string
  readonly series: string
  readonly revision: string
  readonly active: string
  readonly controls?: Readonly<Partial<Record<'adjust' | 'preset' | 'record' | 'recall' | 'remove' | 'play' | 'stop' | 'acquire' | 'release', string>>>
  readonly presets?: readonly { readonly name: string; readonly title: string }[]
}

function validInstrument(spec: Instrument | undefined): boolean {
  const field = (v: unknown) => typeof v === 'string' && v.length > 0
  const reference = (v: ViewReference | undefined) => !!v && field(v.id) && Number.isSafeInteger(v.version) && v.version > 0
  if (!spec || !reference(spec.read) || ![spec.values, spec.dimensions, spec.series, spec.active, spec.revision].every(field)) return false
  if (!['measurements', 'ranges', 'sequence', 'playback'].includes(spec.kind)) return false
  if (!spec.command) return true
  if (!reference(spec.command)) return false
  const controls = spec.controls
  if (spec.kind === 'ranges') return field(controls?.adjust) && (!spec.presets || (field(controls?.preset) &&
    Array.isArray(spec.presets) && spec.presets.every((preset: { name: string; title: string } | null) =>
    field(preset?.name) && field(preset?.title))))
  if (spec.kind === 'sequence') return [controls?.record, controls?.recall, controls?.remove].every(field)
  if (spec.kind === 'playback') return field(controls?.play) && field(controls?.stop)
  return true
}

/** A renderer's source requirements and local selection ports. */
export interface ViewSpec {
  /** Optional model-visible purpose. Include only shareable static text, never record values. */
  readonly description?: string
  /** Derived nodes only run when their outputs are consumed. */
  readonly derived?: boolean
  readonly inputs?: Readonly<Record<string, Port>>
  readonly outputs?: Readonly<Record<string, Port>>
  readonly renderer: string
  /** The public scalar parameter schema of a generated form. */
  readonly input?: { readonly properties?: Readonly<Record<string, { readonly type?: string }>> }
  /** The generated result schema used to pin a reviewed form. */
  readonly output?: unknown
  /** Collection key and fields, without row data. */
  readonly recordKey?: string | undefined
  readonly rowFields?: Readonly<Record<string, { readonly type?: string }>> | undefined
  readonly entry?: { readonly key: string; readonly title: string; readonly intent?: string }
  readonly instrument?: Instrument
  readonly order: number
  readonly requires: readonly string[]
  readonly source?: string
  readonly publish?: string
  readonly accept?: readonly string[]
}

/** Renderable projection. Multiple choices may share the same underlying ref. */
export interface ViewChoice {
  readonly entry: ViewEntry
  readonly spec: ViewSpec
}

interface Contract {
  readonly implements: readonly string[]
  readonly resource?: { readonly kind: string; readonly key?: string; readonly collection?: string }
  readonly output?: unknown
  readonly view?: ViewSpec
}

/**
 * Compute the local lookup key.
 * @param reference - versioned definition.
 * @returns a stable key within one layout.
 */
export function key(reference: ViewReference): string {
  return reference.id + '@' + String(reference.version)
}

/**
 * Strip connection identity before persisting.
 * @param entry - authorized catalog entry.
 * @returns only the durable reference.
 */
export function part(entry: ViewReference): ViewReference {
  return { id: entry.id, version: entry.version }
}

/**
 * Select application resources eligible for view expansion.
 * @param entries - visible catalog.
 * @returns explicit views, legacy task views and live collections.
 */
export function viewEntries(entries: readonly ViewEntry[]): ViewEntry[] {
  return entries.filter(entry => entry.subject === 'application' && entry.kind === 'resource'
    && ['view.v1', 'task-view.v1', 'typert-resource.v1'].some(trait => entry.implements.includes(trait)))
}

/**
 * Derive separately placeable collection and selected-record views from one
 * resource. No business data or additional Host registration is needed.
 * @param entry - a current catalog binding.
 * @param contract - its authorized description.
 * @param detailTitle - localized title for the selected-record view.
 * @returns available view definitions, retaining the source binding.
 */
export function expandViews(entry: ViewEntry, contract: Contract, detailTitle = entry.title + ' · Record'): ViewChoice[] {
  if (entry.implements.includes('typert-resource.v1')) {
    const spec = contract.resource
    if (!spec?.kind || !entry.id.startsWith('resource:') || !entry.implements.includes(spec.kind)) return []
    const source = entry.id
    const requires = [spec.kind]
    type Rows = { items?: { properties?: ViewSpec['rowFields'] } }
    const output = contract.output as (Rows & { properties?: Record<string, Rows> }) | undefined
    const rowFields = (spec.collection ? output?.properties?.[spec.collection] : output)?.items?.properties
    return [
      { entry, spec: { renderer: 'collection.v1', order: 40, requires, source, publish: 'record', recordKey: spec.key, rowFields } },
      {
        entry: { ...entry, id: 'record:' + source.slice('resource:'.length), title: detailTitle },
        spec: { renderer: 'record.v1', order: 41, requires, source, accept: ['record'] },
      },
    ]
  }
  const spec = contract.view
  if (!contract.implements.some(t => t === 'view.v1' || t === 'task-view.v1') || typeof spec?.renderer !== 'string'
    || !Array.isArray(spec.requires) || !spec.requires.every(t => typeof t === 'string') || !Number.isFinite(spec.order)) return []
  if (spec.renderer === 'instrument.v1' && !validInstrument(spec.instrument)) return []
  if (spec.entry && (typeof spec.entry.key !== 'string' || typeof spec.entry.title !== 'string')) return []
  return [{ entry, spec }]
}

/**
 * Check an edge between live siblings. A record must belong to the exact
 * selected collection, even if another resource uses the same row keys.
 * @param target - receiving view.
 * @param producer - publishing view.
 * @param type - input port.
 * @returns whether the resolved pair agrees on the selection contract.
 */
export function accepts(target: ViewSpec | undefined, producer: ViewSpec | undefined, type: string): boolean {
  return !!target?.accept?.includes(type) && producer?.publish === type
    && (type !== 'record' || (!!target.source && target.source === producer.source))
}

type LayoutPart =
  | (ViewReference & { readonly follow?: Readonly<Record<string, ViewReference | undefined>> | undefined })
  | { readonly layout: string }

/**
 * Reject proven incompatibilities while keeping temporarily missing definitions.
 * Structural checks such as cycles and duplicate occurrences precede this check.
 * @param parts - direct children of one composition.
 * @param resolve - find a view in the caller's authorized catalog.
 * @returns the link diagnostic or undefined when no mismatch is known.
 */
export function validateLinks(parts: readonly LayoutPart[], resolve: (part: ViewReference) => ViewSpec | undefined): 'link' | undefined {
  for (const item of parts) {
    if ('layout' in item) continue
    const target = resolve(item)
    for (const [type, ref] of Object.entries(item.follow ?? {})) {
      if (!ref) continue
      const producer = resolve(ref)
      if (target && !target.accept?.includes(type)) return 'link'
      if (producer && producer.publish !== type) return 'link'
      if (target && producer && !accepts(target, producer, type)) return 'link'
    }
  }
  return undefined
}
