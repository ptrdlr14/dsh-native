/**
 * Web DOM Mounter:应用 MountBatch 到真实 DOM(happy-dom)。
 *
 * 这是"接真实后端"的第一步:验证 IR 在真实浏览器环境够用。
 * 与 web.ts(FakeElement 替身)的区别:操作真实 document.createElement,
 * 有真实的 children、attributes、textContent。
 *
 * NSH 模式照搬:Mounter 集中视图树副作用,DetachBatch 合并连续移除,
 * 指令按序应用(Insert 引用 preceding items 创建的视图)。
 */

import type { MountBatch, MountItem, ViewKind } from '../ir'
import { ROOT_ID, isRemoval } from '../ir'
import { DetachBatch } from '../detach-batch'

/** DOM 标签映射(ViewKind → HTML 标签)。 */
const TAG: Partial<Record<ViewKind, string>> = {
  View: 'div',
  Text: 'span',
  Image: 'img',
  Scroll: 'div',
  Input: 'input',
  Stack: 'div',
  Modal: 'div',
  Native: 'div',
}

export interface WebDomMounter {
  apply(batch: MountBatch): void
  /** 根元素(真实 DOM)。 */
  readonly root: HTMLElement
  /** 创建的元素数。 */
  readonly created: number
  /** 把根元素挂载到容器(供浏览器渲染)。 */
  mountTo(container: HTMLElement): void
  /** 是否需要布局 frame 指令。 */
  needsLayout(): boolean
}

export function createWebDomMounter(
  doc: Document,
  renderFormatted?: (el: HTMLElement, raw: string) => void,
): WebDomMounter {
  const multiline = new Set<string>()
  const rawText = new WeakMap<HTMLElement, string>()
  const byId = new Map<string, HTMLElement>()
  const root = doc.createElement('div')
  root.id = ROOT_ID
  root.setAttribute('data-node-id', ROOT_ID)
  root.setAttribute('data-kind', 'View')
  // root 是 absolute 子元素的定位上下文
  root.style.position = 'relative'
  root.style.width = '100%'
  root.style.height = '100%'
  // border-box:让 CSS width 直接是边框盒宽,与布局引擎语义一致
  root.style.boxSizing = 'border-box'
  byId.set(ROOT_ID, root)
  let created = 0
  const defaults = new WeakMap<HTMLElement, string>()
  const keys = new WeakMap<HTMLElement, string[]>()

  const pendingDetach = new DetachBatch<string, HTMLElement, string>()

  /** 把样式键应用到真实 CSS。 */
  function applyStyleProp(el: HTMLElement, key: string, value: unknown): void {
    switch (key) {
      case 'backgroundColor':
      case 'background':
        el.style.background = String(value)
        break
      case 'color':
        el.style.color = String(value)
        break
      case 'fontSize':
        el.style.fontSize = typeof value === 'number' ? String(value) + 'px' : String(value)
        break
      case 'fontWeight':
        el.style.fontWeight = String(value)
        break
      case 'padding':
        el.style.padding = typeof value === 'number' ? String(value) + 'px' : String(value)
        break
      case 'borderRadius':
        el.style.borderRadius = typeof value === 'number' ? String(value) + 'px' : String(value)
        break
      case 'border':
        el.style.border = String(value)
        break
      case 'flexDirection':
        el.style.display = 'flex'
        el.style.flexDirection = String(value)
        break
      case 'gap':
        el.style.display = 'flex'
        el.style.gap = typeof value === 'number' ? String(value) + 'px' : String(value)
        break
      case 'display':
        el.style.display = String(value)
        break
      case 'overflow':
      case 'overflowY':
        el.style.overflowY = String(value)
        break
      case 'disabled':
        if (el.dataset.kind === 'Input') (el as HTMLInputElement).disabled = !!value
        el.setAttribute('aria-disabled', String(!!value))
        break
      case 'width':
      case 'height':
        el.style[key] = typeof value === 'number' ? String(value) + 'px' : String(value)
        break
      case 'flexGrow':
        el.style.flexGrow = String(value)
        break
      case 'semanticRole':
        el.setAttribute('role', String(value))
        break
      case 'ariaLabel':
        el.setAttribute('aria-label', String(value))
        break
      case 'expanded':
        el.setAttribute('aria-expanded', String(value))
        break
      case 'selected':
        if (value) el.setAttribute('aria-current', 'page')
        break
      case 'level':
        el.setAttribute('aria-level', String(value))
        break
      case 'placeholder':
        if (el.dataset.kind === 'Input') (el as HTMLInputElement).placeholder = String(value)
        break
      default:
        break
    }
  }

  function detachChildren(_key: string, parent: HTMLElement, children: string[]) {
    for (const childId of children) {
      const child = Array.from(parent.children).find(el => el.getAttribute('data-node-id') === childId)
      if (child) parent.removeChild(child)
    }
  }
  function flushDetach() {
    pendingDetach.flush(detachChildren)
  }

  function applyOne(item: MountItem): void {
    if (!isRemoval(item)) flushDetach()

    switch (item.op) {
      case 'create': {
        if (byId.has(item.id)) break
        const el = doc.createElement(
          item.kind === 'Input' && multiline.has(item.id) ? 'textarea' : (TAG[item.kind] ?? 'div'),
        )
        el.setAttribute('data-node-id', item.id)
        el.setAttribute('data-kind', item.kind)
        // border-box:CSS width = 边框盒宽,与布局引擎一致
        el.style.boxSizing = 'border-box'
        // Scroll 容器:可滚动
        if (item.kind === 'Scroll') {
          el.style.overflowY = 'auto'
        }
        // Input:基础样式
        if (item.kind === 'Input') {
          el.style.background = '#1e293b'
          el.style.border = '1px solid #334155'
          el.style.borderRadius = '6px'
          el.style.color = '#e2e8f0'
          el.style.padding = '8px'
          el.style.fontSize = '14px'
        }
        defaults.set(el, el.style.cssText)
        byId.set(item.id, el)
        created++
        break
      }
      case 'insert': {
        const parent = byId.get(item.parent)
        const child = byId.get(item.child)
        if (!parent || !child) break
        // NSH:先 detach 再 insert(移动语义)
        if (child.parentElement && child.parentElement !== parent) {
          child.parentElement.removeChild(child)
        }
        if (item.before) {
          const beforeEl = byId.get(item.before)
          if (beforeEl && beforeEl.parentElement === parent) {
            parent.insertBefore(child, beforeEl)
          } else {
            parent.appendChild(child)
          }
        } else {
          parent.appendChild(child)
        }
        break
      }
      case 'remove': {
        const child = byId.get(item.id)
        const parent = child?.parentElement
        if (!child || !parent) break
        const parentKey = parent.getAttribute('data-node-id') ?? ROOT_ID
        const action = pendingDetach.scheduleDetach(
          item.id,
          child.dataset.kind as ViewKind,
          () => [parentKey, parent.dataset.kind as ViewKind, parent],
          item.id,
          detachChildren,
        )
        if (action === 'immediate') child.remove()
        break
      }
      case 'delete': {
        const child = byId.get(item.id)
        const parent = child?.parentElement
        if (parent) {
          const key = parent.getAttribute('data-node-id') ?? ROOT_ID
          const action = pendingDetach.scheduleDetach(
            item.id,
            child.dataset.kind as ViewKind,
            () => [key, parent.dataset.kind as ViewKind, parent],
            item.id,
            detachChildren,
          )
          if (action === 'immediate') child.remove()
        }
        pendingDetach.discardParent(item.id)
        byId.delete(item.id)
        break
      }
      case 'text': {
        const el = byId.get(item.id)
        if (!el) break
        if (el.dataset.kind === 'Input') (el as HTMLInputElement).value = item.text
        else if (el.dataset.kind === 'Text' && renderFormatted) {
          rawText.set(el, item.text)
          renderFormatted(el, item.text)
        } else if (el.firstChild?.nodeType === 3) el.firstChild.nodeValue = item.text
        else if (item.text) el.prepend(doc.createTextNode(item.text))
        break
      }
      case 'style': {
        const el = byId.get(item.id)
        if (el) {
          if (renderFormatted && rawText.has(el) && el.dataset.styleFormat !== item.style.format) {
            el.dataset.styleFormat = typeof item.style.format === 'string' ? item.style.format : ''
            renderFormatted(el, rawText.get(el) ?? '')
          }
          for (const key of keys.get(el) ?? []) el.removeAttribute('data-style-' + key)
          keys.set(el, Object.keys(item.style))
          const { position, left, top, width, height } = el.style
          el.style.cssText = defaults.get(el) ?? ''
          if (position === 'absolute') Object.assign(el.style, { position, left, top, width, height })
          el.removeAttribute('placeholder')
          for (const key of [
            'aria-disabled',
            'aria-label',
            'aria-expanded',
            'aria-current',
            'aria-level',
          ])
            el.removeAttribute(key)
          if (el.hasAttribute('data-role-from-style')) el.removeAttribute('role')
          el.toggleAttribute('data-role-from-style', !!item.style.semanticRole)
          if (el.dataset.kind === 'Input') (el as HTMLInputElement).disabled = false
          for (const [k, v] of Object.entries(item.style)) {
            el.setAttribute(`data-style-${k}`, String(v))
            // 应用到真实 CSS
            applyStyleProp(el, k, v)
          }
        }
        break
      }
      case 'frame': {
        // 布局:把 frame 应用为 CSS 定位
        const el = byId.get(item.id)
        if (el) {
          el.style.position = 'absolute'
          el.style.left = String(item.frame.x) + 'px'
          el.style.top = String(item.frame.y) + 'px'
          el.style.width = String(item.frame.w) + 'px'
          el.style.height = String(item.frame.h) + 'px'
        }
        break
      }
      case 'events': {
        // 交互回传:把真实 DOM 事件接到 handlers
        const el = byId.get(item.id)
        if (!el) break
        const click = item.handlers.click
        el.onclick = click
          ? () => {
            if (el.getAttribute('aria-disabled') === 'true') return
            const target = el.getAttribute('data-style-submitfor')
            const field = target && (byId.get(target) as HTMLInputElement | undefined)
            if (field && field.value.trim()) {
              const content = field.value
              const draftKey = field.dataset.styleDraftkey
              void Promise.resolve(click(content))
                .then((result) => {
                  if (
                    (!result || result.accepted) &&
                      field.value === content &&
                      field.dataset.styleDraftkey === draftKey
                  ) {
                    field.value = ''
                    field.dispatchEvent(
                      new (doc.defaultView?.Event ?? Event)('input', { bubbles: true }),
                    )
                  }
                })
                .catch((err: unknown) => {
                  console.error('Submit failed', err)
                })
            } else if (!target) void click()
          }
          : null
        if (el.onclick) {
          el.setAttribute('role', el.getAttribute('data-style-semanticrole') ?? 'button')
          el.tabIndex = 0
          el.onkeydown = (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              el.click()
            }
          }
        } else {
          el.removeAttribute('role')
          el.removeAttribute('tabindex')
          el.onkeydown = null
        }
        const input = item.handlers.input
        el.oninput = input ? () => input((el as HTMLInputElement).value) : null
        break
      }
      case 'treeOrder':
        break // DOM 不需要(顺序由 DOM 管)
    }
  }

  return {
    apply(batch: MountBatch) {
      if (batch.reset) {
        root.replaceChildren()
        byId.clear()
        byId.set(ROOT_ID, root)
      }
      multiline.clear()
      for (const item of batch.items)
        if (item.op === 'style' && item.style.multiline) multiline.add(item.id)
      for (const item of batch.items) applyOne(item)
      flushDetach()
    },
    get root() {
      return root
    },
    get created() {
      return created
    },
    needsLayout() {
      return false
    },
    mountTo(container: HTMLElement) {
      container.style.position = 'relative'
      container.appendChild(root)
    },
  }
}
