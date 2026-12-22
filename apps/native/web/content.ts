import MarkdownIt from 'markdown-it'

// Model output is untrusted. Keep HTML disabled and never fetch remote images.
const md = new MarkdownIt({ html: false, breaks: true })
md.disable('image')
md.renderer.rules.link_open = (tokens, i, opts, _, renderer) => {
  const link = tokens[i]
  if (!/^https?:\/\//i.test(String(link.attrGet('href') ?? ''))) link.attrSet('href', '#')
  link.attrSet('rel', 'noopener noreferrer')
  link.attrSet('target', '_blank')
  return renderer.renderToken(tokens, i, opts)
}
export function renderContent(el: HTMLElement, text: string) {
  if (el.dataset.styleFormat !== 'markdown') {
    el.textContent = text
    return
  }
  el.innerHTML = md.render(text)
  for (const block of [...el.querySelectorAll('pre'), el]) {
    const copy = el.ownerDocument.createElement('button')
    copy.type = 'button'
    copy.className = 'copy'
    copy.title = block === el ? '复制回复' : '复制代码'
    copy.setAttribute('aria-label', copy.title)
    const value = block === el ? text : (block.textContent ?? '')
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(value)
        copy.dataset.done = 'true'
      } catch {
        copy.textContent = '复制失败'
      }
      setTimeout(() => {
        delete copy.dataset.done
        copy.textContent = ''
      }, 1600)
    }
    block.append(copy)
  }
}
