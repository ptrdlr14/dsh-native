import { publishSemantic } from '@deepseek-ai/dsh-semantic-actions/runtime'

// This business plugin supplies no renderer, entry, layout or client code.
export function createExtension() {
  const common = { version: 1, protocol: 1, visible: () => true }
  let value = { temperature: 21, revision: 0 }
  let changed
  const state = {
    ...common,
    id: 'plugin.climate.room',
    title: '模拟室温',
    contract: { implements: ['temperature.v1'] },
    read: () => value,
  }
  const set = {
    ...common,
    id: 'plugin.climate.set',
    title: '设置温度',
    guarded: true,
    contract: {
      implements: ['action'],
      target: state.id,
      input: {
        type: 'object',
        additionalProperties: false,
        required: ['temperature', 'revision'],
        properties: {
          temperature: { type: 'integer', title: '目标温度 °C', minimum: 10, maximum: 35 },
          revision: { type: 'integer' },
        },
      },
    },
    invoke(input, _signal, _resolve, operation) {
      if (
        !input ||
        Object.keys(input).length !== 2 ||
        !Number.isInteger(input.temperature) ||
        input.temperature < 10 ||
        input.temperature > 35
      )
        return { ok: false, error: 'invalid' }
      if (input.revision !== value.revision) return { ok: false, error: 'conflict' }
      operation.commit(() => {
        value = { temperature: input.temperature, revision: value.revision + 1 }
        changed('snapshot')
      })
      return { ok: true, data: { revision: value.revision } }
    },
  }
  const extensions = [state, set]
  return {
    extensions,
    clients: { studio: extensions, nsh: extensions, preview: [state] },
    plugin: {
      name: 'climate-example',
      inject: ['semanticActions'],
      apply(ctx) {
        changed = publishSemantic(ctx, state)
        publishSemantic(ctx, set)
      },
    },
  }
}
