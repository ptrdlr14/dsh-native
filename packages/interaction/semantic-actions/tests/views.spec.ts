import { describe, expect, it } from 'vitest'
import { accepts, expandViews, key, part, validateLinks, viewEntries, type ViewEntry } from '../src/views.ts'

function collection(name: string): ViewEntry {
  return {
    id: 'resource:@fixture/documents#' + name + '/entries',
    version: 1,
    subject: 'application',
    ref: 'temporary-' + name,
    kind: 'resource',
    title: 'Documents',
    implements: ['typert-resource.v1', 'document.library.v1'],
  }
}

describe('portable view contracts', () => {
  it('derives views without a task dependency or any live data in a saved reference', () => {
    const first = collection('books')
    const second = collection('papers')
    const spec = { implements: first.implements, resource: { kind: 'document.library.v1' } }
    const [list, detail] = expandViews(first, spec)
    const [other] = expandViews(second, spec)
    if (!list || !detail || !other) throw new Error('missing view')
    expect(viewEntries([first, { ...first, kind: 'command' }, { ...first, subject: 'agent' }])).toEqual([first])
    expect(list.entry.ref).toBe(detail.entry.ref)
    expect(key(list.entry)).not.toBe(key(detail.entry))
    expect(part(list.entry)).toEqual({ id: first.id, version: 1 })
    expect(accepts(detail.spec, list.spec, 'record')).toBe(true)
    expect(accepts(detail.spec, other.spec, 'record')).toBe(false)
    expect(accepts(detail.spec, list.spec, 'task')).toBe(false)
    const layout = [part(list.entry), { ...part(detail.entry), follow: { record: part(list.entry) } }]
    const lookup = new Map([list, detail].map(v => [key(v.entry), v.spec]))
    expect(validateLinks(layout, ref => lookup.get(key(ref)))).toBeUndefined()
    expect(validateLinks(layout, () => undefined)).toBeUndefined()
    expect(validateLinks(layout, () => list.spec)).toBe('link')
  })

  it('accepts a read-only instrument and rejects incomplete adjustment bindings', () => {
    const entry = { ...collection('books'), id: 'plugin.meter', implements: ['view.v1'] }
    const instrument = {
      kind: 'ranges' as const, read: part(entry), dimensions: 'axes', values: 'positions',
      series: 'history', active: 'running', revision: 'revision',
    }
    const view = { renderer: 'instrument.v1', order: 1, requires: [], instrument }
    const command = { id: 'plugin.meter.adjust', version: 1 }
    expect(expandViews(entry, { implements: entry.implements, view })).toHaveLength(1)
    const writable = { ...instrument, command }
    expect(expandViews(entry, { implements: entry.implements, view: { ...view, instrument: writable } })).toEqual([])
    expect(expandViews(entry, { implements: entry.implements, view: { ...view, instrument: {
      ...writable, controls: { adjust: 'set' }, presets: [{ name: 'one', title: 'One' }],
    } } })).toEqual([])
  })

  it('accepts the generic view trait and preserves the legacy task view shape', () => {
    for (const trait of ['view.v1', 'task-view.v1']) {
      const entry = { ...collection('books'), id: 'example.view', implements: [trait] }
      const view = { renderer: 'example.v1', order: 1, requires: ['books.v1'] }
      expect(expandViews(entry, { implements: [trait], view })).toEqual([{ entry, spec: view }])
      expect(expandViews(entry, { implements: [trait] })).toEqual([])
    }
  })
})
