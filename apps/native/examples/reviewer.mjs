// This ordinary preset only contributes data to the already running roster.
import Preset from '@deepseek-ai/dsh-agent-preset'
export const name = 'example-review-preset'
export const inject = ['agentPresets']
export async function apply(ctx) {
  await ctx.plugin(Preset, {
    id: 'reviewer',
    name: '审阅助手',
    description: '检查论据并标出需要补充来源的陈述。',
    plugins: [
      {
        id: 'style',
        name: 'cordis:semantic-preset-persona',
        config: { prefix: '逐项检查论据，区分事实和推测。' },
      },
    ],
  })
}
