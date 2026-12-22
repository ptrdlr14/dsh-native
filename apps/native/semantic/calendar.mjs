import { el, button, labels, sourceName, flatten } from './elements.mjs'
const pad = (n) => String(n).padStart(2, '0')
export function render({ root, sources, state, redraw, links }) {
  const focused = links.task?.row
  if (state.followed !== focused) {
    if (focused?.due || state.followed) {
      state.month = focused?.due?.slice(0, 7)
      state.selected = focused?.due
    }
    state.followed = focused
  }
  if (focused && !focused.due) root.append(el('small', 'undated', '所选任务未设置截止日期'))
  const now = new Date()
  const today = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate())
  const month = state.month ?? today.slice(0, 7)
  const [y, m] = month.split('-').map(Number)
  const rows = flatten(sources)
    .filter(({ row }) => row.due?.startsWith(month + '-'))
    .sort((a, b) => a.row.due.localeCompare(b.row.due))
  const selected = state.selected ?? rows[0]?.row.due
  const change = (n) => {
    const d = new Date(y, m - 1 + n, 1)
    state.month = n ? d.getFullYear() + '-' + pad(d.getMonth() + 1) : undefined
    state.selected = undefined
    redraw()
  }
  const bar = el('div', 'month')
  bar.append(
    el('b', '', y + ' 年 ' + m + ' 月'),
    el('small', '', rows.length + ' 项到期'),
    button('‹', () => change(-1), '上个月'),
    button('本月', () => change(0)),
    button('›', () => change(1), '下个月'),
  )
  const days = el('div', 'days')
  for (const ch of '一二三四五六日') days.append(el('small', '', ch))
  for (let i = 0; i < (new Date(y, m - 1, 1).getDay() + 6) % 7; i++) days.append(el('span'))
  for (let i = 1; i <= new Date(y, m, 0).getDate(); i++) {
    const date = month + '-' + pad(i)
    const items = rows.filter(({ row }) => row.due === date)
    const cell = button(
      i,
      () => {
        state.selected = date
        redraw()
      },
      date + ' · ' + items.length + ' 项',
    )
    cell.dataset.date = date
    cell.classList.toggle('today', date === today)
    cell.setAttribute('aria-pressed', String(date === selected))
    const dots = el('span')
    for (const { row } of items.slice(0, 3)) dots.append(el('i', 'dot ' + row.status))
    cell.append(dots)
    days.append(cell)
  }
  const agenda = el('div', 'agenda')
  for (const { source, row } of rows.filter(({ row }) => row.due === selected)) {
    const line = el('div', 'row ' + row.status)
    line.append(
      el('small', '', row.due.slice(5).replace('-', '/')),
      el('b', '', row.title),
      el('small', 'dot', labels[row.status]),
    )
    if (row === focused) line.classList.add('highlight')
    line.title = sourceName(source)
    agenda.append(line)
  }
  if (!agenda.childElementCount)
    agenda.append(el('small', '', selected ? '所选日期没有到期任务' : '本月没有到期任务'))
  root.append(bar, days, agenda)
}
