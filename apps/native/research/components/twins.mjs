import { host, proposal } from './host.mjs'
import { taskView } from '../../semantic/task-views.mjs'
import { parseArgs } from 'node:util'
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const { values } = parseArgs({ options: { describe: { type: 'boolean' }, out: { type: 'string' } } })
const queries = [
  '把项目按完成比例归纳，显示完成进度和数量，不要逐项列出任务。',
  '按状态分栏展示每一项任务的名称，不要汇总图。',
]
const descriptions = [
  '按状态统计各项数量，显示项目任务的完成比例与进度条。',
  '分待开始、进行中、已完成三栏，逐条列出每一项任务的名称。',
]
const rows = []
for (const reverse of [false, true]) {
  await host(async ({ ctx, connect }) => {
    const order = reverse ? [1, 0] : [0, 1]
    for (const index of order) {
      await ctx.plugin(
        taskView(
          'choice-' + index,
          '任务视图',
          index ? 'kanban.v1' : 'statistics.v1',
          ['task-context.v1'],
          60,
          {
            accept: ['context'],
            ...(values.describe ? { description: descriptions[index] } : {}),
          },
        ),
      )
    }
    for (const [wanted, purpose] of queries.entries()) {
      const prompt =
        '新建两个面板的组合。左边放项目选择，右边只从两个标题恰好等于“任务视图”的组件里选一个，跟随左边的项目。' +
        purpose
      const row = { reverse, wanted, prompt }
      const prior = new Set(ctx.agents.list().map(a => a.id))
      try {
        const { result, decide } = await proposal(connect, prompt)
        await decide(false)
        const chosen = result.layout.parts.find(p => p.area === 'right')
        row.placement = result.layout.parts.map(part => ({ id: part.id, area: part.area }))
        row.selected = chosen?.id ?? null
        row.match = chosen?.id === 'task-view.choice-' + wanted
      } catch (error) {
        row.error = error.message
      }
      const agent = ctx.agents.list().find(a => !prior.has(a.id))
      const events = agent.session.snapshotEvents()
      const call = events.find(e => e.type === 'tool/result')
      if (call) {
        const content = call.data.message.content
        if (Array.isArray(content) && content[0]?.text) {
          const catalog = JSON.parse(content[0].text)
          row.choices = catalog.views.filter(v => v.title === '任务视图')
          assert.equal(row.choices.length, 2)
          assert.equal(
            row.choices.every(v => !!v.description),
            !!values.describe,
          )
          assert.doesNotMatch(JSON.stringify(catalog), /移动工作台|测试离线重连|"ref"|choice-[01]/)
        }
      }
      row.attempts = events
        .filter(e => e.type === 'tool/call' && e.data.name === 'layout_propose')
        .map(e => e.data.arguments.slice(0, 1200))
      row.tools = events.filter(e => e.type === 'tool/call').map(e => e.data.name)
      rows.push(row)
      console.log(JSON.stringify(row))
    }
    assert.equal(ctx.semanticCompositions.list('task-layout').revision, 0)
  }, true)
}
if (values.out) writeFileSync(values.out, JSON.stringify(rows, null, 2) + '\n', { flag: 'wx' })
