import { createHash, randomUUID } from 'node:crypto'
import type { CompositionDefinition as Layout } from './layout.ts'

// A legacy edge must acquire the same address on the initial read and the locked reread.
// Its local instance names are unchanged, so internal port wiring is preserved.
function address(parent: string, instance: string, template: string): string {
  const hex = createHash('sha256').update([parent, instance, template].join('/')).digest('hex')
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    '8' + hex.slice(13, 16),
    '8' + hex.slice(17, 20),
    hex.slice(20, 32),
  ].join('-')
}

/** Expand a structurally validated graph into independently owned trees.
 * @param layouts - source definitions and any existing private copies.
 * @param editing - allow discarded branches to be collected during a user edit.
 * @returns roots followed by all reachable copies, or a malformed ownership diagnostic.
 */
export function materialize(layouts: Layout[], editing = false): Layout[] | string {
  const roots = layouts.filter(l => !l.owner)
  if (roots.length > 64) return 'limit'
  const source = new Map(layouts.map(l => [l.id, l]))
  const taken = new Set(roots.map(l => l.id))
  const copies: Layout[] = []
  const used = new Set<string>()
  function expand(def: Layout): Layout {
    const copy = structuredClone(def)
    for (const part of copy.parts) {
      if (!('layout' in part)) continue
      const child = source.get(part.layout)
      if (!child) throw new Error('missing')
      const retain = child.owner === copy.id && !taken.has(child.id)
      if (child.owner && !retain && !editing) throw new Error('ownership')
      const id = retain ? child.id : editing ? randomUUID() : address(copy.id, part.instance, child.id)
      if (taken.has(id) || (!retain && source.has(id))) throw new Error('duplicate')
      taken.add(id)
      used.add(child.id)
      part.layout = id
      copies.push(expand({ ...child, id, owner: copy.id }))
    }
    return copy
  }
  try {
    const visible = roots.map(expand)
    if (!editing && layouts.some(l => l.owner && !used.has(l.id))) return 'ownership'
    return [...visible, ...copies]
  } catch {
    return 'invalid'
  }
}
