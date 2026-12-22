import { z } from 'zod'

const key = z.string().regex(/^[a-z][a-z0-9.-]{0,95}$/)
const reference = z.strictObject({ id: key, version: z.int().positive() })
const label = z.string().trim().min(1).max(80)
const field = z.strictObject({
  key: z
    .string()
    .regex(/^[a-z][a-zA-Z0-9_]*$/)
    .refine((k) => k !== 'constructor'),
  label,
  target: reference.optional(),
  choices: z.record(z.string(), label).optional(),
  progress: z.boolean().optional(),
})
const spec = z.strictObject({
  ...reference.shape,
  title: label,
  singular: label,
  primary: z.string(),
  group: label,
  fields: z.array(field).min(1).max(16),
})

// A collection is one subscription. Rows have stable keys within its current
// binding. Writes target the revision actually displayed by the caller.
export function defineCollection(ctx, contract, provider) {
  const shape = spec.parse(contract)
  const names = new Set(shape.fields.map((f) => f.key))
  if (
    !names.has(shape.primary) ||
    names.size !== shape.fields.length ||
    names.has('id') ||
    names.has('revision')
  )
    throw Error('Invalid collection columns')
  const { id, version, title } = shape
  const common = { global: true, workspace: true, version }
  const actions = {}
  for (const mode of ['create', 'update']) {
    const op = provider[mode]
    if (!op) continue
    const ref = { id: id + '.' + mode, version }
    const input = z.strictObject({
      ...(mode === 'update' ? { id: z.string().min(1).max(96), revision: z.int().nonnegative() } : {}),
      values: op.input,
    })
    const schema = z.toJSONSchema(input, { io: 'input' }).properties.values
    if (
      schema.type !== 'object' ||
      schema.additionalProperties !== false ||
      Object.keys(schema.properties).some((k) => !names.has(k))
    )
      throw Error('Record form must be a strict object of declared fields')
    ctx.semantic.define({
      ...common,
      ...ref,
      relation: mode,
      title: (mode === 'create' ? '新建' : '编辑') + shape.singular,
      action: {
        input,
        effect: 'records-write',
        guarded: op.guarded === true,
        async run(_, value, signal, _resolve, operation) {
          signal.throwIfAborted()
          const result = await op.run(value, signal, operation)
          if (result?.accepted !== false) ctx.semantic.invalidate()
          return result
        },
      },
    })
    actions[mode] = ref
  }
  ctx.semantic.define({
    ...common,
    id,
    title,
    relation: 'collection',
    contract: { read: { implements: ['collection', 'records.v1'], records: { ...shape, actions } } },
    read() {
      const ids = new Set()
      return provider.list().map((row) => {
        if (
          typeof row.id !== 'string' ||
          !row.id ||
          ids.has(row.id) ||
          !Number.isSafeInteger(row.revision) ||
          row.revision < 0
        )
          throw Error('Invalid record identity')
        ids.add(row.id)
        const result = { id: row.id, revision: row.revision }
        for (const key of names) {
          const value = row[key]
          if (value != null && !['string', 'number', 'boolean'].includes(typeof value))
            throw Error('Invalid record value')
          result[key] = value ?? null
        }
        return result
      })
    },
  })
}
