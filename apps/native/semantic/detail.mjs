import { el, labels, sourceName, button } from './elements.mjs'
export function render({ root, links, ask }) {
  if (!links.task) {
    root.append(
      el(
        'p',
        'empty',
        links.linked ? '请选择一项任务以查看详情。' : '尚未连接任务来源，请检查组合中的跟随设置。',
      ),
    )
    return
  }
  const { source, row } = links.task
  const list = el('dl', 'facts')
  for (const [key, value] of [
    ['来源', sourceName(source)],
    ['所属项目', row.context],
    ['当前状态', labels[row.status]],
    ['截止日期', row.due ?? '未设置'],
    ['操作范围', row.moves.length ? '可更新状态' : '只读'],
  ]) {
    if (value) list.append(el('dt', '', key), el('dd', '', value))
  }
  const action = button('带到 Agent 草稿 ↗', () => ask(source, row))
  action.className = 'primary'
  root.append(el('h3', 'task-name', row.title), list, action)
}
