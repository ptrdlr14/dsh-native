/** Data-only composition contracts and structural validation. */
import { compileFlow, slot, key as viewKey } from '@deepseek-ai/dsh-semantic-actions/views'
import { z } from 'zod'
// Persist only declarative, versioned references. Never save live refs or values.
// A client resolves them independently for its own authorized session.
const part = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9.-]{0,95}$/),
  version: z.int().positive(),
})
const flat = z.strictObject({
  id: z.uuid(),
  title: z.string().trim().min(1).max(60),
  parts: z.array(part).min(1).max(12),
})
const revision = z.int().nonnegative()
const context = z.strictObject({
  dimension: z.string().regex(/^[a-z][a-z0-9.-]{0,62}$/).optional(),
  source: part,
  id: z.string().min(1).max(128),
}).optional()
const nested = z.strictObject({
  layout: z.uuid(),
  instance: z.uuid(),
  context,
})
// Keep the persisted task-layout namespace for existing profiles. A live panel
// pins the generating method, not its connection ref or the user's selection.
const viewPart = part.extend({
  id: z.union([
    part.shape.id,
    z
      .string()
      .max(320)
      .regex(/^(resource|record|form):[\w@./-]+#[\w$.-]+\/[\w$.-]+$/),
  ]),
})
const fieldName = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,95}$/).refine(n => !['constructor', 'prototype'].includes(n))
const numericField = z.object({ type: z.enum(['number', 'integer']) })
const signature = z.tuple([
  z.string(), fieldName, z.array(z.tuple([fieldName, numericField])).min(1).max(3),
  z.object({ properties:z.record(fieldName,z.object({ type:z.string() })) }), z.object({}),
])
const binding = z.strictObject({
  source: viewPart.shape.id.refine(v => v.startsWith('resource:')),
  field: fieldName,
  terms: z.array(z.strictObject({
    key: fieldName,
    factor: z.number().refine(v => [0.001, 0.01, 0.1, 1, 10, 100, 1000].includes(v)),
  })).min(1).max(3),
  manual: z.array(fieldName).max(6),
  trigger: z.enum(['manual', 'follow']),
  signature: z.string().min(1).max(8192),
}).refine((v) => {
  if (new Set(v.terms.map(t => t.key)).size !== v.terms.length ||
    new Set([v.field, ...v.manual]).size !== v.manual.length + 1) return false
  try {
    const [source, , fields, input] = signature.parse(JSON.parse(v.signature))
    return source === v.source && fields.length === v.terms.length &&
      v.terms.every((term, i) => fields[i]?.[0] === term.key) &&
      ['number','integer'].includes(input.properties[v.field]?.type ?? '') &&
      Object.keys(input.properties).length === v.manual.length + 1 && v.manual.every(k => Object.hasOwn(input.properties,k))
  } catch { return false }
})
const placed = viewPart.extend({ instance: z.uuid().optional() })
const targetPart = part.extend({ instance: z.uuid().optional() })
const portName = z.string().regex(/^[a-z][a-zA-Z0-9_.-]{0,62}$/).refine(name => !['constructor', 'prototype'].includes(name))
const endpoint = z.strictObject({ node: z.string().min(1).max(350), port: portName })
const expose = z.record(portName, endpoint).refine(value => Object.keys(value).length <= 32)
const link = z.strictObject({ from: endpoint, to: endpoint, required: z.boolean().optional() })

/** Recursive layout definition, including the identity required for persisted definitions. */
export const studioLayout = flat.extend({
  inputs: expose.optional(),
  outputs: expose.optional(),
  links: z.array(link).max(64).optional(),
  parts: z
    .array(
      z.union([
        placed.extend({
          binding: binding.optional(),
          context,
          area: z.enum(['auto', 'left', 'center', 'right', 'bottom']).optional(),
          follow: z
            .strictObject({
              context: targetPart.optional(),
              task: targetPart.optional(),
              record: placed.optional(),
            })
            .optional(),
        }),
        nested,
      ]),
    )
    .min(1)
    .max(12),
})

/** Strict create and replace inputs for each collection. Creation omits the layout ID. */
export const saveInputs = {
  composition: flat.extend({ id: z.uuid().optional(), revision }),
  'task-layout': studioLayout.extend({ id: z.uuid().optional(), revision }),
}
/** A removal must identify a definition at the expected collection revision. */
export const removeInput = z.strictObject({ id: z.uuid(), revision })
// Only the store may assign a parent. At most 96 expanded parts per public root.
const savedLayout = studioLayout.extend({ owner: z.uuid().optional() })

/** Stored document shapes. Validate the whole graph with layoutError after parsing. */
export const documents = {
  composition: z.strictObject({ revision, layouts: z.array(flat).max(64) }),
  'task-layout': z.strictObject({ revision, layouts: z.array(savedLayout).max(64 * 97) }),
}
/** Persisted definition including its identity and direct children. */
export type CompositionDefinition = z.infer<typeof savedLayout>
type Leaf = Exclude<CompositionDefinition['parts'][number], { layout: string }>

// The store is a graph of definitions. Expansion counts occurrences, including
// repeated references. Check every root because editing a child can grow its parents.
/**
 * Validate every root, including ancestors of an edited child.
 * @param layouts - complete graph of definitions.
 * @returns the first structural error or undefined.
 */
export function layoutError(layouts: readonly Pick<CompositionDefinition, 'id' | 'parts'>[]): string | undefined {
  const defs = new Map(layouts.map(l => [l.id, l]))
  if (defs.size !== layouts.length) return 'invalid'
  for (const root of layouts) {
    let count = 0
    const active = new Set()
    function check(def: Pick<CompositionDefinition, 'id' | 'parts'> | undefined): string | undefined {
      if (!def) return 'missing'
      if (active.has(def.id)) return 'cycle'
      if (active.size >= 6) return 'depth'
      active.add(def.id)
      const seen = new Set()
      const local = new Map(def.parts.filter((p): p is Leaf => !('layout' in p)).map(p => [slot(p), p]))
      const checked = new Set()
      const path = new Set()
      function checkLinks(p: Leaf): string | undefined {
        if (checked.has(p)) return
        if (path.has(p)) return 'cycle'
        path.add(p)
        for (const [port, target] of Object.entries(p.follow ?? {})) {
          if (!target) continue
          if (
            port === 'record' &&
            (!p.id.startsWith('record:') ||
              target.id !== 'resource:' + p.id.slice(7) ||
              p.version !== target.version)
          )
            return 'link'
          if (port !== 'record' && (p.id.includes(':') || target.id.includes(':'))) return 'link'
          const next = local.get(slot(target))
          if (!next || viewKey(next) !== viewKey(target)) return 'link'
          const error = checkLinks(next)
          if (error) return error
        }
        path.delete(p)
        checked.add(p)
      }
      const reserved = new Set()
      for (const p of local.values()) {
        if (p.area && ['left', 'center', 'right'].includes(p.area)) {
          if (reserved.has(p.area)) return 'area'
          reserved.add(p.area)
        }
        const error = checkLinks(p)
        if (error) return error
      }
      for (const item of def.parts) {
        const key = slot(item)
        if (seen.has(key)) return 'invalid'
        seen.add(key)
        if (++count > 96) return 'expansion'
        if ('layout' in item) {
          const error = check(defs.get(item.layout))
          if (error) return error
        }
      }
      active.delete(def.id)
    }
    const error = check(root)
    if (error) return error
    try {
      compileFlow(layouts, root.id, () => undefined)
    } catch (cause) {
      return cause instanceof Error ? cause.message : 'invalid'
    }
  }
}
