import { z } from 'zod'
import { publishSemantic } from '@deepseek-ai/dsh-semantic-actions/runtime'

// In-memory sink. The action knows no shipping endpoint or catalog plugin.
export const draftSchema = z.strictObject({
  lines: z
    .array(
      z.strictObject({
        product: z.strictObject({
          source: z.string().min(1),
          id: z.string().min(1),
          version: z.int().positive(),
        }),
        revision: z.int().positive(),
        quantity: z.int().positive(),
        unitPriceFen: z.int().nonnegative(),
      }),
    )
    .length(1),
  delivery: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('pickup'), point: z.string().min(1) }),
    z.strictObject({
      kind: z.literal('courier'),
      feeFen: z.int().nonnegative(),
      days: z.int().positive(),
      speed: z.enum(['标准', '加急']),
      insured: z.boolean(),
    }),
  ]),
})
export function orders() {
  const writes = []
  let barrier, after
  const submit = {
    id: 'plugin.sample.orders',
    version: 1,
    protocol: 1,
    title: '写入模拟订单',
    guarded: true,
    contract: { implements: ['order.create.v1'], input: z.toJSONSchema(draftSchema) },
    visible: () => true,
    async invoke(input, _signal, _resolve, operation) {
      const parsed = draftSchema.safeParse(input)
      if (!parsed.success) return { ok: false, error: 'invalid' }
      const pause = barrier
      barrier = undefined
      if (pause) {
        pause.entered.resolve()
        await pause.resume.promise
      }
      operation.commit(() => {
        writes.push(parsed.data)
      })
      after?.()
      after = undefined
      return { ok: true, data: { ordinal: writes.length } }
    },
  }
  return {
    submit,
    writes,
    plugin: {
      name: 'research-orders',
      inject: ['semanticActions'],
      apply(ctx) {
        publishSemantic(ctx, submit)
      },
    },
    pause() {
      return (barrier = { entered: Promise.withResolvers(), resume: Promise.withResolvers() })
    },
    onCommit(callback) {
      after = callback
    },
  }
}
