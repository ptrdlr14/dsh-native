import { el, button, sourceName } from './elements.mjs'
export function render({ root, sources, links, pick }) {
  const list = el('div', 'projects')
  function add(source, c, title, count) {
    const b = button('', () => pick(source, c?.id), title)
    b.dataset.choice = String(list.children.length)
    b.setAttribute(
      'aria-pressed',
      String(
        !links.lost &&
          (!c
            ? !links.context
            : links.context?.ref === source.entry.ref && links.context.binding.id === c.id),
      ),
    )
    b.append(el('span', '', title))
    if (c) b.append(el('small', '', count + ' 项'))
    list.append(b)
  }
  add(undefined, undefined, '不限项目')
  for (const s of sources)
    for (const c of s.contexts) {
      add(
        s,
        c,
        sources.length > 1 ? sourceName(s) + ' · ' + c.title : c.title,
        s.rows.filter((r) => r.contextId === c.id).length,
      )
    }
  root.append(list)
  if (links.lost) root.append(el('p', 'empty', '原选择已失效，请重新选择项目'))
}
