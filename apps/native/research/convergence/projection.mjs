import assert from 'node:assert/strict'
import { compileFlow, propagate } from '@deepseek-ai/dsh-semantic-actions/views'

// A witness for the sample, not a dispatcher. A read node only consumes the response
// already recorded for the same method and exact input in the same test case.
export function projectSample(plan, offers) {
  const specs = new Map(),
    steps = new Map(),
    links = [],
    paths = new Map()
  const record = { type: 'record', source: 'sample-catalog' }
  const node = (id, fn) => {
    specs.set(id, { renderer: 'audit', order: 0, requires: [], inputs: {}, outputs: {} })
    steps.set(id, fn)
  }
  const link = (from, output, to, input, port = { type: 'number' }) => {
    specs.get(from).outputs[output] = port
    specs.get(to).inputs[input] = { ...port, required: true }
    links.push({
      from: { node: from + '@1', port: output },
      to: { node: to + '@1', port: input },
      required: true,
    })
  }
  node('selection', (_, sample) => ({ record: sample.record }))
  node('detail', ({ record }) => ({ sku: record.sku }))
  specs.get('detail').outputs.sku = { type: 'string' }
  node('project', ({ record }) => ({ sku: record.sku }))
  node('controls', (_, sample) => sample.controls)
  link('selection', 'record', 'detail', 'record', record)
  link('selection', 'record', 'project', 'record', record)
  node('display', args => args)
  for (const [i, o] of offers.entries()) {
    const id = 'read-' + i
    node(id, (args, sample) => {
      const step = sample.trace[i]
      assert.deepEqual(args, step.args)
      return {
        ...step.output,
        ...Object.fromEntries(Object.entries(args).map(([k, v]) => ['arg-' + k, v])),
      }
    })
    for (const side of ['input', 'output'])
      for (const [key, f] of Object.entries(o[side].properties)) {
        paths.set(o.id + '.' + side + '.' + key, { id, key, side, type: f.type })
      }
  }
  for (const field of plan.fields) {
    const name = paths.get(field.targets[0]).key
    for (const path of field.targets) {
      const target = paths.get(path)
      link(name === 'sku' ? 'project' : 'controls', name, target.id, target.key, { type: target.type })
    }
  }
  for (const [i, rule] of plan.links.entries()) {
    const id = 'formula-' + i,
      target = paths.get(rule.to)
    node(id, args => ({ value: rule.terms.reduce((v, t, j) => v + t.factor * args['x' + j], 0) }))
    for (const [j, term] of rule.terms.entries()) {
      const source = paths.get(term.from)
      link(source.id, source.key, id, 'x' + j)
    }
    link(id, 'value', target.id, target.key)
  }
  for (const { from } of plan.results) {
    const { id, key, side, type } = paths.get(from)
    link(id, side === 'input' ? 'arg-' + key : key, 'display', key, { type })
    specs.get('display').outputs[key] = { type }
  }
  const methods = offers.map((_, i) => 'read-' + i)
  const other = [...specs.keys()].filter(id => !methods.includes(id))
  const orders = new Set()
  let layouts = 0,
    replays = 0,
    checks = 0,
    blocked = 0
  function* permutations(ids) {
    if (!ids.length) yield []
    for (const id of ids) for (const rest of permutations(ids.filter(x => x !== id))) yield [id, ...rest]
  }
  return samples => {
    for (const names of permutations(methods))
      for (const reverse of [false, true]) {
        const layout = {
          id: 'sample',
          parts: [...names, ...other].map(id => ({ id, version: 1 })),
          links: reverse ? [...links].reverse() : links,
        }
        const graph = compileFlow([layout], layout.id, part => specs.get(part.id))
        assert.equal(graph.conflicts.size, 0)
        layouts++
        function evaluate(sample) {
          const calls = []
          const result = propagate(
            graph,
            (n, args) => {
              const name = n.view.id
              if (name.startsWith('read-')) calls.push(name)
              return steps.get(name)(args, sample)
            },
            {},
            { strict: true },
          )
          return { calls, result }
        }
        const empty = evaluate({ controls: samples[0].controls })
        assert.equal(empty.calls.length, 0)
        assert.equal(empty.result.blocked.get('["display@1"]'), 'required')
        blocked++
        for (const sample of samples) {
          const { calls, result } = evaluate(sample)
          assert.equal(result.blocked.size, 0)
          assert.deepEqual(result.values.get('["display@1"]'), sample.expected)
          assert.equal(result.values.get('["detail@1"]').sku, sample.record.sku)
          assert.deepEqual(new Set(calls), new Set(methods))
          assert.equal(calls.length, methods.length)
          orders.add(calls.join(' > '))
          checks += calls.length
          replays++
        }
      }
    return {
      nodes: specs.size,
      links: links.length,
      layouts,
      replays,
      checkedInputs: checks,
      emptySelection: blocked,
      orders: [...orders].sort(),
    }
  }
}
