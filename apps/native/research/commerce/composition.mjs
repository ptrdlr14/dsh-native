import { compileFlow, propagate } from '@deepseek-ai/dsh-semantic-actions/views'

// Trial metadata supplied by the integrator. Names identify example conventions only.
const port = (type, representation = 'integer') => ({ type, representation })
const required = p => ({ ...p, required: true })
const product = { ...port('sample.product.v1', 'resource'), source: 'plugin.sample.catalog' }
const gram = port('mass.g.v1')
const kg = port('mass.kg.v1', 'number')
const yuan = port('freight.CNY.v1', 'number')
const fen = port('freight.CNY.fen.v1')
const days = port('duration.days.v1')
const edge = (from, output, to, input) => ({
  from: { node: from, port: output },
  to: { node: to, port: input },
})
const list = ['product', 'weigh', 'quote', 'money', 'order']
export const layout = {
  id: 'checkout',
  parts: list.map(id => ({ id, version: 1, instance: id })),
  links: [
    edge('product', 'mass', 'weigh', 'grams'),
    edge('weigh', 'weight', 'quote', 'weight'),
    edge('quote', 'total', 'money', 'amount'),
    edge('money', 'fee', 'order', 'fee'),
    edge('quote', 'days', 'order', 'days'),
    ...['product', 'revision', 'price'].map(key => edge('product', key, 'order', key)),
  ],
  outputs: { draft: { node: 'order', port: 'draft' } },
}
const specs = {
  product: {
    outputs: {
      product,
      mass: gram,
      price: port('item.CNY.fen.v1'),
      revision: port('catalog.revision.v1'),
      stock: port('stock.count.v1'),
    },
  },
  weigh: { inputs: { grams: required(gram) }, outputs: { weight: kg } },
  quote: { inputs: { weight: required(kg) }, outputs: { total: yuan, days } },
  money: { inputs: { amount: required(yuan) }, outputs: { fee: fen } },
  order: {
    inputs: {
      product: required(product),
      price: required(port('item.CNY.fen.v1')),
      revision: required(port('catalog.revision.v1')),
      fee: required(fen),
      days: required(days),
    },
    outputs: { draft: port('sample.order.v1', 'json') },
  },
}
export function plan({ order = list, from = 'mass', missing, rawQuote } = {}) {
  const l = structuredClone(layout)
  l.parts = order.map(id => l.parts.find(item => item.id === id))
  l.links[0].from.port = from
  return compileFlow([l], l.id, ({ id }) =>
    id === missing ? undefined : id === 'quote' && rawQuote ? rawQuote : specs[id],
  )
}
export function calculate(flow, chosen, options, answer) {
  let args
  const result = propagate(
    flow,
    (node, input) => {
      switch (node.view.id) {
        case 'product':
          return chosen
            ? {
                product: { source: product.source, id: chosen.id, version: 1 },
                revision: chosen.revision,
                price: chosen.unitPriceFen,
                stock: chosen.stock,
                mass: chosen.massGrams,
              }
            : {}
        case 'weigh':
          return { weight: input.grams / 1000 }
        case 'quote':
          args = { weight: input.weight, ...options }
          return answer ? { total: answer.total, days: answer.days } : {}
        case 'money': {
          // Reject fractional fen or precision loss. This example uses integer-yuan tariffs.
          const fee = input.amount * 100
          return Number.isSafeInteger(fee) && fee >= 0 ? { fee } : {}
        }
        case 'order':
          return {
            draft: {
              lines: [
                {
                  product: input.product,
                  revision: input.revision,
                  quantity: 1,
                  unitPriceFen: input.price,
                },
              ],
              delivery: { kind: 'courier', feeFen: input.fee, days: input.days, ...options },
            },
          }
        default:
          throw Error('Unknown node')
      }
    },
    {},
    { strict: true },
  )
  return { args, draft: result.outputs.draft, blocked: [...result.blocked.values()] }
}
