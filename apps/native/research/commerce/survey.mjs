// Read built descriptors only. Never call a business method or infer authorization.
import { globSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isTypertRemoteMethod } from '@deepseek-ai/dsh-typert-protocol'
import { scalarFields } from '../../../../packages/interaction/semantic-actions/src/extensions.ts'
import { possibleLinks } from '../../semantic/actions.mjs'

function shape(schema, level, depth = 0) {
  if (!schema || depth > 6) return false
  if (['number', 'integer', 'boolean', 'string'].includes(schema.type)) return true
  if (schema.type === 'object') {
    const fields = Object.entries(schema.properties ?? {})
    return (
      schema.additionalProperties === false &&
      fields.length <= 16 &&
      fields.every(
        ([name, value]) =>
          /^[a-zA-Z][\w-]{0,63}$/.test(name) &&
          !['constructor', 'prototype'].includes(name) &&
          shape(value, level, depth + 1),
      )
    )
  }
  if (level >= 2 && schema.type === 'array') return shape(schema.items, level, depth + 1)
  if (level >= 3 && schema.oneOf?.length) {
    const variants = schema.oneOf
    return (
      variants.every(s => shape(s, level, depth + 1)) &&
      Object.keys(variants[0].properties ?? {}).some(
        key =>
          variants.every(
            v => v.required?.includes(key) && typeof v.properties?.[key]?.const === 'string',
          ) && new Set(variants.map(v => v.properties[key].const)).size === variants.length,
      )
    )
  }
  return false
}

export async function survey() {
  const files = globSync('packages/*/*/lib/typert.host.js').sort()
  if (!files.length) throw Error('Build host artifacts before running this inventory')
  const methods = []
  for (const file of files) {
    const { TYPERT } = await import(pathToFileURL(resolve(file)).href)
    methods.push(...TYPERT.invocations)
  }
  const unary = methods.filter(d => isTypertRemoteMethod(d) && d.mode !== 'stream')
  const strict = unary.filter(d => d.result.jsonSchema && d.input({ strict: true }).jsonSchema)
  const global = strict.filter(d => !d.scope && !d.parameters.some(p => p.source === 'lookup'))
  const actions = global.map(d => ({
    contract: { method: d.id, input: d.input({ strict: true }).jsonSchema, output: d.result.jsonSchema },
  }))
  const counts = { flat: 0, object: 0, array: 0, taggedUnion: 0, other: 0 }
  const examples = {}
  let links = 0,
    ambiguous = 0,
    targets = 0,
    empty = 0
  const distribution = []
  for (const action of actions) {
    const { input, method } = action.contract
    if (!Object.keys(input.properties).length) empty++
    const bucket = scalarFields(input)
      ? 'flat'
      : shape(input, 1)
        ? 'object'
        : shape(input, 2)
          ? 'array'
          : shape(input, 3)
            ? 'taggedUnion'
            : 'other'
    counts[bucket]++
    examples[bucket] ??= method
    const byField = new Map()
    for (const candidate of possibleLinks(actions, action)) {
      if (candidate.from.split('#')[0] === method.split('#')[0]) continue
      links++
      byField.set(candidate.input, (byField.get(candidate.input) ?? 0) + 1)
    }
    distribution.push(...byField.values())
    targets += byField.size
    ambiguous += [...byField.values()].filter(n => n > 1).length
  }
  distribution.sort((a, b) => a - b)
  return {
    files: files.length,
    descriptors: methods.length,
    unary: unary.length,
    strict: strict.length,
    global: global.length,
    empty,
    counts,
    examples,
    syntacticOnly: {
      links,
      targets,
      ambiguous,
      min: distribution[0],
      median: distribution[Math.floor(distribution.length / 2)],
      max: distribution.at(-1),
    },
  }
}
if (import.meta.main) console.log(JSON.stringify(await survey(), null, 2))
