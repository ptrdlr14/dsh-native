import { el, labels, sourceName, flatten, button } from './elements.mjs'
export function render({ root, sources, move, links, pick }) {
  const all = flatten(sources)
  const lanes = el('div', 'lanes')
  for (const [status, label] of Object.entries(labels)) {
    const lane = el('div', 'lane ' + status)
    const group = all.filter(({ row }) => row.status === status)
    const head = el('h3', 'dot', label)
    head.append(el('small', '', group.length))
    lane.append(head)
    for (const { source, row } of group) {
      const card = el('article')
      const origin = el('small', '', sourceName(source))
      if (row.due) origin.append(el('time', '', row.due.slice(5).replace('-', '/')))
      const active = links.task?.row === row
      const title = button(row.title, () => (active ? pick() : pick(source, row)), row.title)
      title.className = 'choose-task'
      title.dataset.choice = String(all.findIndex((t) => t.row === row))
      title.setAttribute('aria-pressed', String(active))
      card.classList.toggle('chosen', active)
      card.append(origin, title)
      const foot = el('div', 'row')
      foot.append(el('small', '', row.context ?? ''))
      if (row.moves.length) {
        const select = el('select')
        select.setAttribute('aria-label', row.title + ' · ' + sourceName(source))
        select.add(new Option('移动至…', ''))
        for (const state of row.moves) select.add(new Option(labels[state], state))
        select.onchange = async () => {
          if (!select.value) return
          select.disabled = true
          try {
            await move(source, row, select.value)
          } finally {
            select.value = ''
            select.disabled = false
          }
        }
        foot.append(select)
      } else foot.append(el('small', '', '只读'))
      card.append(foot)
      lane.append(card)
    }
    lanes.append(lane)
  }
  root.append(lanes)
}
