import { publishSemantic } from '@deepseek-ai/dsh-semantic-actions/runtime'

// Two products deliberately share the same mass. The catalog has no knowledge of a tariff.
export function products() {
  const rows = [
    { id: 'A', revision: 1, massGrams: 3000, unitPriceFen: 1299, stock: 8 },
    { id: 'B', revision: 1, massGrams: 3000, unitPriceFen: 800, stock: 3 },
  ]
  let refresh
  const state = {
    id: 'plugin.sample.catalog',
    version: 1,
    protocol: 1,
    title: '研究商品',
    visible: () => true,
    contract: {
      implements: ['catalog.v1'],
      output: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            revision: { type: 'number' },
            massGrams: { type: 'number' },
            unitPriceFen: { type: 'number' },
            stock: { type: 'number' },
          },
        },
      },
    },
    read: () => structuredClone(rows),
  }
  return {
    state,
    mount: {
      extensions: [state],
      clients: { studio: [state], nsh: [state] },
      plugin: {
        name: 'research-products',
        inject: ['semanticActions'],
        apply(ctx) {
          refresh = publishSemantic(ctx, state)
        },
      },
    },
    revision: id => rows.find(r => r.id === id)?.revision,
    change(id, grams) {
      const row = rows.find(r => r.id === id)
      row.massGrams = grams
      row.revision++
      refresh('snapshot')
    },
  }
}
