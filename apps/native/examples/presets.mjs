// Host-controlled fixtures only. A preset document can contain private config,
// so this demo owns an empty registry and installs no external presets.
import Registry from '@deepseek-ai/dsh-agent-preset-registry'
import Preset from '@deepseek-ai/dsh-agent-preset'
import * as persona from '@deepseek-ai/dsh-persona'
import { TYPERT } from '../../../packages/preset/agent-preset-registry/lib/typert.host.js'

export const name = 'example-agent-preset-roster'
export const inject = ['typert', 'loader', 'agents', 'sessionProjections']
export async function apply(ctx) {
  if (ctx.get('agentPresets')) throw Error('An existing agent preset registry owns this profile')
  const key = 'semantic-preset-persona'
  const builtins = ctx.loader.builtins
  if (Object.hasOwn(builtins, key)) throw Error('Preset persona already registered')
  ctx.effect(() => {
    builtins[key] = persona
    return () => {
      delete builtins[key]
    }
  })
  await ctx.plugin(Registry, { default: 'reader' })
  for (const [id, name, description, prefix] of [
    ['reader', '阅读助手', '提炼文章中的要点', '总结材料并列出待核实的信息。'],
    ['editor', '文字编辑', '精简段落并解释改动', '保留原意，给出简明的改写建议。'],
  ]) {
    await ctx.plugin(Preset, {
      id,
      name,
      description,
      plugins: [{ id: 'style', name: 'cordis:' + key, config: { prefix } }],
    })
  }
  ctx.typert.register(TYPERT)
}
