import { runStudy } from '../study.mjs'

export async function checkNative(home, port, ticket, fixtures, interactive = false) {
  await runStudy(
    home,
    import.meta.dirname,
    interactive,
    {
      name: 'components',
      local: { port, ticket, fixtures },
      files: { 'preview.mjs': 'research/components/preview.mjs', 'channel.mjs': 'channel.mjs' },
    },
    `
await app.waitFor('移动工作台')
await app.press('移动工作台')
await app.waitFor('2 / 3')
await app.press('调整输入区布局')
await app.waitFor('已选 · 调整输入区布局')
await shot('detail')
await app.press('插件中心')
await app.waitFor('1 / 2')
await app.waitFor('请在看板中选择任务')
if(app.shows('调整输入区布局'))throw Error('Stale selection')
await app.press('独立筛选')
await app.waitFor('id:left-0')
await app.press('id:left-0')
await app.press('id:right-1')
await app.waitFor('1 / 2')
await app.waitFor('3 项任务')
await shot('split')
await app.press('id:left-2')
await app.waitFor('1 项任务')
if(!app.shows('1 / 2'))throw Error('Crossed selections')
await app.press('等待选择')
await app.waitFor('等待项目选择')
await app.press('移动工作台')
await app.waitFor('2 / 3')
await app.press('不限项目')
await app.waitFor('等待项目选择')
`,
  )
  console.log('OK AppKit uses the Studio graph with an independent read-only Semantic connection.')
}
