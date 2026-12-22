import { writeFileSync } from 'node:fs'
import { host, proposal, goal } from './host.mjs'
import { parseArgs } from 'node:util'

export const guidance =
  '使用 layout_propose 时，只有用户要求将组合端口开放给父组合才填写 expose，公开名必须以小写英文字母开头，只含 ASCII 字母、数字、点、下划线和短横线。每个位置提供 N 编号，links 中的 from 和 to 只能用位置编号。用 links 时不要重复填写 context 或 task。选择变化需要同时传给每个使用者。只提交完整的视图和连接。'

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      out: { type: 'string' },
      prompt: { type: 'string' },
      baseline: { type: 'boolean' },
      guide: { type: 'boolean' },
    },
  })
  await host(async ({ ctx, connect }) => {
    if (!values.baseline)
      ctx.systemPrompt.section({ name: 'research:component-ports', order: 990, text: guidance })
    if (values.guide) await ctx.plugin(await import('../../examples/meter.mjs'))
    try {
      const { result, decide } = await proposal(connect, values.prompt ?? goal)
      const { layout, definitions } = result
      console.log(JSON.stringify(layout))
      await decide(false)
      if (ctx.semanticCompositions.list('task-layout').revision !== 0) throw Error('Unexpected write')
      if (values.out)
        writeFileSync(values.out, JSON.stringify({ layout, definitions }, null, 2) + '\n', {
          flag: 'wx',
        })
    } finally {
      const events = ctx.agents.list()[0]?.session.snapshotEvents() ?? []
      for (const e of events.filter(e => e.type === 'assistant/message'))
        for (const call of e.data.message.content.filter(b => b.type === 'tool-call'))
          console.log(call.name, call.arguments)
      console.log(
        'approval decisions',
        events.filter(e => e.type === 'approval/decided').map(e => e.data.outcome),
      )
    }
  }, true)
}
