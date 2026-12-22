export const labels = { pending: '待开始', in_progress: '进行中', completed: '已完成' }
export function el(tag, cls = '', text = '') {
  const e = document.createElement(tag)
  e.className = cls
  e.textContent = text
  return e
}
export function button(text, fn, label = text) {
  const b = el('button', '', text)
  b.type = 'button'
  b.setAttribute('aria-label', label)
  b.onclick = fn
  return b
}
export const sourceName = (s) => s.entry.title + (s.ordinal ? ' · 会话 ' + s.ordinal : '')
export const flatten = (sources) =>
  sources.flatMap((source) => source.rows.map((row) => ({ source, row })))
