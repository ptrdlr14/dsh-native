import { createWebDomMounter } from '../src/mounters/web-dom'
import { decode, type Action, type Packet, type Receipt } from '../src/protocol'
import { installInspector } from './inspector'

import { renderContent } from './content'
const m = createWebDomMounter(document, renderContent)
// Search and settings can mount their own inputs before the composer.
const editor = () => m.root.querySelector<HTMLTextAreaElement>('textarea[data-node-id="chat-input"]')
const drafts = new Map<string, string>()
function resizeEditor() {
  const field = editor()
  if (field instanceof HTMLTextAreaElement) {
    field.style.height = 'auto'
    field.style.height = Math.min(200, field.scrollHeight + (field.dataset.styleDraftkey ? 0 : 2)) + 'px'
  }
}
m.root.addEventListener('input', resizeEditor)
const sidebar = document.querySelector<HTMLButtonElement>('#toggle-sidebar')!
const compact = matchMedia('(max-width:1000px)')
function setOpen(open: boolean) {
  document.body.classList.toggle('collapsed', !open)
  document.body.classList.toggle('expandedRail', open && compact.matches)
  sidebar.setAttribute('aria-expanded', String(open))
}
setOpen(!compact.matches)
compact.onchange = () => setOpen(!compact.matches)
sidebar.onclick = () => setOpen(document.body.classList.contains('collapsed'))
document.querySelector('#shade')!.addEventListener('click', () => setOpen(false))
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const close = m.root.querySelector<HTMLElement>(
      '[data-style-variant="dismissPop"],[data-style-variant="scrim"]',
    )
    if (close) {
      close.click()
      return
    }
    if (compact.matches) setOpen(false)
  }
  if (e.altKey && (e.ctrlKey || e.metaKey) && ['KeyN', 'Comma'].includes(e.code)) {
    e.preventDefault()
    m.root
      .querySelector<HTMLElement>(
        e.code === 'KeyN'
          ? '[data-style-variant=newSession]'
          : '[data-style-variant=navigation][data-style-icon=settings]',
      )
      ?.click()
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
    e.preventDefault()
    sidebar.click()
  }
})
m.root.addEventListener('click', (e) => {
  const variant = (e.target as HTMLElement).closest<HTMLElement>('[role=button]')?.dataset.styleVariant
  if (
    compact.matches &&
    variant &&
    ['history', 'newSession', 'navigation', 'railItem', 'popupRow'].includes(variant)
  )
    setOpen(false)
})

installInspector(m.root)
const details = document.querySelector('details')!
const log = document.getElementById('log')!
const target = document.getElementById('render-target')!
let revision = 0
function inspect() {
  if (!details.open) return
  document.getElementById('dom-tree')!.textContent = windowInspector()
}
function windowInspector() {
  return Array.from(
    m.root.querySelectorAll<HTMLElement>('[data-node-id]'),
    el => el.dataset.nodeId + ' ← ' + el.parentElement?.dataset.nodeId,
  ).join('\n')
}
details.addEventListener('toggle', inspect)
function connect() {
  const ws = new WebSocket('/cordis')
  let serial = 0
  const controller = new AbortController()
  let queued = false
  const schedule = () => {
    if (document.hidden) {
      if (ws.readyState === WebSocket.OPEN && revision)
        ws.send(
          JSON.stringify({
            type: 'observed',
            platform: 'web',
            revision,
            width: innerWidth,
            height: innerHeight,
            focus: null,
            selection: [],
            visible: [],
            composerLength: Array.from(editor()?.value ?? '').length,
            background: true,
          }),
        )
      return
    }
    if (queued) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      if (ws.readyState !== WebSocket.OPEN || !revision) return
      const visible: string[] = []
      for (const el of m.root.querySelectorAll<HTMLElement>('[data-node-id]')) {
        const rect = el.getBoundingClientRect()
        let left = Math.max(rect.left, 0),
          top = Math.max(rect.top, 0),
          right = Math.min(rect.right, innerWidth),
          bottom = Math.min(rect.bottom, innerHeight)
        for (let a = el.parentElement; a && a !== m.root; a = a.parentElement) {
          if (a.dataset.kind !== 'Scroll' && a.scrollHeight <= a.clientHeight) continue
          const clip = a.getBoundingClientRect()
          left = Math.max(left, clip.left)
          top = Math.max(top, clip.top)
          right = Math.min(right, clip.right)
          bottom = Math.min(bottom, clip.bottom)
        }
        if (
          right > left &&
          bottom > top &&
          visible.length < 512 &&
          el.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2))
        )
          visible.push(el.dataset.nodeId!)
      }
      const field = editor()
      const focus = (document.activeElement as HTMLElement)?.dataset.nodeId ?? null
      const range = getSelection()
      const anchor =
        range?.anchorNode?.parentElement?.closest<HTMLElement>('[data-node-id]')?.dataset.nodeId
      const selection =
        field && field.selectionStart !== field.selectionEnd
          ? [field.dataset.nodeId]
          : range && !range.isCollapsed && anchor
            ? [anchor]
            : []
      ws.send(
        JSON.stringify({
          type: 'observed',
          platform: 'web',
          revision,
          width: innerWidth,
          height: innerHeight,
          focus,
          selection,
          visible,
          composerLength: Array.from(field?.value ?? '').length,
        }),
      )
    })
  }
  for (const event of [
    'input',
    'focusin',
    'focusout',
    'selectionchange',
    'resize',
    'scroll',
    'visibilitychange',
  ])
    window.addEventListener(event, schedule, { capture: true, signal: controller.signal })
  const heartbeat = setInterval(schedule, 5000)
  const pending = new Map<number, (result: Receipt) => void>()
  function emit(id: string, event: Action['event'], value?: string) {
    const requestId = ++serial
    return new Promise<Receipt>((resolve) => {
      if (ws.readyState !== WebSocket.OPEN || !revision) {
        resolve({ type: 'result', requestId, accepted: false, reason: 'offline' })
        return
      }
      // An accepted submission may return after its editor was unmounted.
      const submitted = editor()
      const key = event === 'click' && value !== undefined ? submitted?.dataset.styleDraftkey : undefined
      pending.set(requestId, (result) => {
        if (key && result.accepted) {
          if (drafts.get(key) === value) drafts.delete(key)
          const current = editor()
          if (
            current &&
            current !== submitted &&
            current.dataset.styleDraftkey === key &&
            current.value === value
          ) {
            current.value = ''
            resizeEditor()
          }
        }
        resolve(result)
      })
      const action: Action = { type: 'event', revision, requestId, id, event, value }
      ws.send(JSON.stringify(action))
    })
  }
  ws.onmessage = ({ data }) => {
    const packet: Packet | Receipt = JSON.parse(data)
    if (packet.type === 'result') {
      pending.get(packet.requestId)?.(packet)
      pending.delete(packet.requestId)
      schedule()
      document.getElementById('action-status')!.textContent = packet.accepted
        ? ''
        : '操作未完成，请检查当前状态后重试'
      return
    }
    const reset = packet.type === 'snapshot'
    if (!reset && (!revision || packet.revision !== revision + 1)) {
      ws.close()
      return
    }
    revision = packet.revision
    const previous = editor()
    const key = previous?.dataset.styleDraftkey
    const timeline = m.root.querySelector<HTMLElement>('[data-style-variant="timeline"]')
    const wasTrace = timeline?.firstElementChild?.getAttribute('data-style-variant') === 'eventRow'
    const pinned = !timeline || timeline.scrollHeight - timeline.clientHeight - timeline.scrollTop < 70
    m.apply({ reset, revision, items: packet.items.map(i => decode(i, emit)) })
    if (!m.root.isConnected) {
      target.replaceChildren()
      m.mountTo(target)
    }
    const dialog = m.root.querySelector<HTMLElement>('[data-style-variant=dialogLayer]')
    const rail = m.root.querySelector<HTMLElement>('[data-style-variant=sidebar]')
    if (rail) rail.inert = !!dialog
    sidebar.inert = !!dialog
    if (dialog) {
      dialog.setAttribute('role', 'dialog')
      dialog.setAttribute('aria-modal', 'true')
    }
    for (const el of m.root.querySelectorAll<HTMLElement>('[data-style-inert]')) el.inert = true
    if (!dialog) {
      const page = m.root.querySelector<HTMLElement>('[data-style-variant=page]')
      if (page) page.inert = false
    }
    target.inert = false
    log.textContent = '已连接 · ' + packet.type + ' #' + revision
    target.dataset.status = 'online'
    inspect()
    schedule()
    const list = m.root.querySelector<HTMLElement>('[data-style-variant="timeline"]')
    const field = editor()
    const next = field?.dataset.styleDraftkey
    if (previous !== field || key !== next) {
      if (key && previous?.value) drafts.set(key, previous.value)
      if (next && field) {
        field.value = drafts.get(next) ?? ''
        drafts.delete(next)
      }
      while (drafts.size > 40) drafts.delete(drafts.keys().next().value!)
    }
    const isTrace = list?.firstElementChild?.getAttribute('data-style-variant') === 'eventRow'
    if (list && (pinned || key !== next || wasTrace !== isTrace))
      list.scrollTop = isTrace ? 0 : list.scrollHeight
    resizeEditor()
    if (dialog && packet.items.some(item => item.op === 'create' && item.kind === 'Input')) {
      const first = dialog.querySelector<HTMLInputElement>('input')
      first?.focus({ preventScroll: true })
      first?.scrollIntoView({ block: 'nearest' })
    }
    if (
      !dialog &&
      !compact.matches &&
      packet.items.some(i => i.op === 'style' && i.style.component === 'Input' && !i.style.disabled)
    )
      if (field?.tagName === 'TEXTAREA') field.focus({ preventScroll: true })
  }
  ws.onclose = () => {
    for (const [requestId, resolve] of pending)
      resolve({ type: 'result', requestId, accepted: false, reason: 'offline' })
    controller.abort()
    clearInterval(heartbeat)
    pending.clear()
    revision = 0
    target.inert = true
    target.dataset.status = 'offline'
    if (!m.root.isConnected) target.textContent = '无法连接到本机 Cordis 宿主'
    log.textContent = '连接已断开，正在重连…'
    setTimeout(connect, 1000)
  }
}
m.root.addEventListener('keydown', (e) => {
  if (
    e.key !== 'Enter' ||
    e.isComposing ||
    e.shiftKey ||
    !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
  )
    return
  if (e.target.dataset.styleSendmodifier === 'true' && !e.ctrlKey && !e.metaKey) return
  e.preventDefault()
  const id = e.target.dataset.nodeId
  for (const el of m.root.querySelectorAll<HTMLElement>('[data-style-submitfor]')) {
    if (el.getAttribute('data-style-submitfor') === id) {
      el.click()
      break
    }
  }
})
document.addEventListener('click', (event) => {
  const target = event.target instanceof Element && event.target.closest<HTMLElement>('[data-style-variant="cardSave"]')
  const id = target && target.dataset.styleLayout
  if (id && /^[0-9a-f-]{36}$/i.test(id))
    window.open('/semantic/studio/#' + id, '_blank', 'noopener')
})
document.getElementById('open-inspector')?.addEventListener('click', (event) => {
  event.preventDefault()
  window.open('/inspector.html', '_blank', 'popup,noopener,width=1260,height=860')
})
connect()
