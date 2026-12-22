import { describe, expect, it } from 'vitest'
import { acceptsValue, compileFlow, propagate, type ViewReference, type ViewSpec } from '../src/views.ts'

const leaf = (id: string) => ({ id, version: 1 })
const endpoint = (node: string, port: string) => ({ node, port })
const number = { type: 'quantity.v1' }
const common = { order: 1, renderer: 'fixture', requires: [] }
const specs: Record<string, ViewSpec> = {
  source: { ...common, outputs: { amount: number } },
  scale: { ...common, inputs: { value: { ...number, required: true } }, outputs: { doubled: number } },
  output: { ...common, inputs: { result: number } },
}
const resolve = (ref: ViewReference) => specs[ref.id]
const unit = {
  id: 'unit', parts: [leaf('scale')],
  inputs: { raw: endpoint('scale@1', 'value') }, outputs: { computed: endpoint('scale@1', 'doubled') },
}
const root = {
  id: 'root',
  parts: [leaf('output'), { layout: 'unit', instance: 'a' }, { layout: 'unit', instance: 'b' }, leaf('source')],
  inputs: { other: endpoint('b', 'raw') },
  outputs: { second: endpoint('b', 'computed') },
  links: [
    { from: endpoint('a', 'computed'), to: endpoint('output@1', 'result'), required: true },
    { from: endpoint('source@1', 'amount'), to: endpoint('a', 'raw') },
  ],
}

describe('named composite ports', () => {
  it('skips unused pure nodes and recomputes reverse demand for each active sink', () => {
    const graph = compileFlow([root, unit], root.id, v => ({ ...specs[v.id]!, derived: true }))
    const seen: string[] = []
    const run = (visible: string[]) => propagate(graph, (node) => {
      seen.push(node.view.id)
      return { amount: 1, doubled: 2 }
    }, {}, { visible: new Set(visible), exported: new Set() })
    run([])
    expect(seen).toEqual([])
    run(['["output@1"]'])
    expect(seen).toEqual(['source', 'scale', 'output'])
    expect(run([]).values.size).toBe(0)
  })
  it('intersects ancestor and leaf context with live scope and never leaks across siblings', () => {
    const workspace = { dimension: 'workspace', source: leaf('repo'), id: 'a' }
    const folder = { dimension: 'folder', source: leaf('repo'), id: 'docs' }
    const group = { id: 'group', parts: [
      { ...leaf('output'), instance: 'yes', context: folder },
      { ...leaf('output'), instance: 'no', context: { ...workspace, id: 'b' } },
    ] }
    const tree = { id: 'main', parts: [{ layout: 'group', instance: 'ctx', context: workspace }, leaf('output')] }
    const graph = compileFlow([tree, group], tree.id, resolve)
    const run = (allowed: boolean) => propagate(graph, () => ({}), {}, { context: source => allowed && source.source.id === 'repo' })
    expect(propagate(graph, () => ({})).values.size).toBe(1)
    expect([...run(true).blocked.keys()]).toEqual(['["ctx","no"]'])
    expect(run(false).values.size).toBe(1)
    expect(run(true).values.size).toBe(2)
  })
  it('validates both sides of a typed edge and confines failure to the affected branch', () => {
    const one = { ...unit, parts: [{ ...leaf('scale'), instance: 'a' }, { ...leaf('scale'), instance: 'b' }],
      inputs: { a: endpoint('a', 'value'), b: endpoint('b', 'value') },
      outputs: { a: endpoint('a', 'doubled'), b: endpoint('b', 'doubled') } }
    const port = { type: 'number' }
    const flow = compileFlow([one], 'unit', () => ({ ...common, inputs: { value: port }, outputs: { doubled: port } }))
    const run = (bad: unknown) => propagate(flow, (_, v) => ({ doubled: v.value === 7 ? 'wrong' : v.value }), { a: bad, b: 0 })
    expect([...run('bad').blocked.values()]).toEqual(['invalid-input'])
    expect([...run(7).blocked.values()]).toEqual(['invalid-output'])
    expect(run(NaN).outputs).toEqual({ b: 0 })
    expect(run(7).outputs).toEqual({ b: 0 })
  })
  it('checks resource identity and contains failed domain validators', () => {
    const type = { type: 'resource', source: 'invoice' }
    const ref = { source: 'invoice', version: 1, id: '7' }
    expect(acceptsValue(type, ref)).toBe(true)
    for (const bad of [{ ...ref, source: 'customer' }, { ...ref, ref: 'temporary' }, { ...ref, version: 0 }])
      expect(acceptsValue(type, bad)).toBe(false)
    expect(acceptsValue(number, 1, { strict: true })).toBe(false)
    expect(acceptsValue(number, 1, { validators: new Map([[number.type, () => { throw Error('domain') }]]) })).toBe(false)
    expect(acceptsValue({ ...number, representation: 'integer' }, 1.5)).toBe(false)
  })
  it('propagates demand upstream and independent values downstream, including zero', () => {
    const graph = compileFlow([unit, root], 'root', resolve)
    const order: string[] = []
    const results = propagate(graph, (node, inputs) => {
      order.push(node.view.id)
      if (node.view.id === 'source') {
        expect([...node.demanded]).toEqual(['amount'])
        return { amount: 5, secret: 'never exported' }
      }
      if (node.view.id === 'scale') return { doubled: Number(inputs.value) * 2 }
      expect(inputs.result).toBe(10)
      return {}
    }, { other: 0 })
    expect(order.indexOf('source')).toBeLessThan(order.indexOf('output'))
    expect(results.outputs).toEqual({ second: 0 })
    expect(results.blocked.size).toBe(0)
    expect(JSON.stringify([...results.values])).not.toContain('secret')
  })
  it('withdraws only the dependent chain and does not retain values between evaluations', () => {
    const missing = compileFlow([root, unit], 'root', ref => ref.id === 'source' ? undefined : resolve(ref))
    expect(missing.conflicts.size).toBe(0)
    const run = propagate(missing, () => ({ doubled: 4 }), { other: 2 })
    expect(run.blocked.size).toBe(3)
    expect(run.outputs).toEqual({ second: 4 })
    expect(propagate(compileFlow([root, unit], 'root', resolve), () => ({})).outputs).toEqual({})
  })
  it('rejects cross-boundary cycles, duplicate writers and incompatible types', () => {
    const other = { ...root, inputs: {}, links: [
      { from: endpoint('a', 'computed'), to: endpoint('b', 'raw') },
      { from: endpoint('b', 'computed'), to: endpoint('a', 'raw') },
    ] }
    expect(() => compileFlow([unit, other], 'root', resolve)).toThrow('cycle')
    expect(() => compileFlow([unit, { ...root, links: [...root.links, ...root.links] }], 'root', resolve)).toThrow('link')
    const wrong = compileFlow([root, unit], 'root', ref => ref.id === 'source'
      ? { ...common, outputs: { amount: { type: 'name.v1' } } } : resolve(ref))
    expect(wrong.conflicts.size).toBe(1)
    expect(propagate(wrong, () => ({ amount: 1 })).blocked.size).toBe(3)
  })
})
