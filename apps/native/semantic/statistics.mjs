import { el, labels, sourceName, flatten } from './elements.mjs'

export function render({ root, sources }) {
  const all = flatten(sources)
  const count = (status) => all.filter(({ row }) => row.status === status).length
  const pct = all.length ? Math.round((count('completed') * 100) / all.length) : 0
  const top = el('div', 'summary')
  const ring = el('div', 'ring', all.length ? pct + '%' : '—')
  ring.style.setProperty('--percent', pct + '%')
  const counts = el('div', 'counts')
  for (const [state, label] of Object.entries(labels)) {
    const item = el('div', state)
    item.append(el('strong', '', count(state)), el('small', 'dot', label))
    counts.append(item)
  }
  top.append(ring, counts)
  root.append(top)
  for (const s of sources) {
    const done = s.rows.filter((r) => r.status === 'completed').length
    const line = el('div', 'measure')
    const meter = el('progress')
    meter.max = s.rows.length || 1
    meter.value = done
    meter.setAttribute('aria-label', sourceName(s))
    line.append(el('span', '', sourceName(s)), meter, el('small', '', done + ' / ' + s.rows.length))
    root.append(line)
  }
}
