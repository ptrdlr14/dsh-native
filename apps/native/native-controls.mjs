// Web-only focus, keyboard and placement behavior for the Native shell.
// Actions still go through the mounted Cordis controls.
const find = (variant) => document.querySelector('[data-style-variant="' + variant + '"]')
const node = (id) => document.querySelector('[data-node-id="' + id + '"]')
const rail = document.getElementById('toggle-sidebar')
const key = 'cordis.native.welcome.dismissed'
let prompted = false,
  activeDialog,
  activeSearch,
  previousFocus,
  pendingModel = false

function welcome() {
  prompted = true
  try {
    if (localStorage.getItem(key)) return
  } catch {
    /* Session-only dismissal. */
  }
  const dialog = document.createElement('dialog')
  dialog.className = 'nativeWelcome'
  dialog.setAttribute('aria-labelledby', 'welcome-title')
  dialog.innerHTML = `<header><strong id="welcome-title">开始使用</strong><button aria-label="关闭" autofocus></button></header>
    <p>添加自定义模型提供商，即可开始使用。你的项目和文件保存在本地。</p>
    <footer><button>稍后设置</button><button class="setup">添加模型</button></footer>`
  document.body.append(dialog)
  dialog.addEventListener(
    'close',
    () => {
      dialog.remove()
      try {
        localStorage.setItem(key, 'yes')
      } catch {
        /* Storage can be disabled. */
      }
      if (pendingModel) find('model')?.click()
      else document.querySelector('textarea')?.focus({ preventScroll: true })
    },
    { once: true },
  )
  dialog.onclick = (e) => {
    if (e.target === dialog) {
      const box = dialog.getBoundingClientRect()
      if (e.clientX > box.left && e.clientX < box.right && e.clientY > box.top && e.clientY < box.bottom)
        return
    } else if (!e.target.closest('button')) return
    pendingModel = !!e.target.closest('.setup')
    dialog.close()
  }
  dialog.showModal()
}
function place() {
  const menu = document.querySelector('[data-style-variant=choices][data-style-anchor]')
  if (!menu) return
  const name = menu.dataset.styleAnchor
  const anchor = find(
    { workspace: 'location', permissions: 'permission', add: 'composerAdd' }[name] ?? name,
  )
  if (!anchor) return
  const rect = anchor.getBoundingClientRect()
  const composer = find('composer')?.getBoundingClientRect()
  if (name === 'add' && composer) menu.style.width = composer.width + 'px'
  const width = menu.offsetWidth,
    height = menu.offsetHeight
  const above = rect.top - height - 6
  const below = ['preset', 'workspace'].includes(name)
  const left =
    name === 'add' && composer ? composer.left : name === 'model' ? rect.right - width : rect.left
  const top =
    name === 'add' && composer
      ? composer.top - height - 5
      : below && rect.bottom + height + 6 < innerHeight
        ? rect.bottom + 6
        : above >= 10
          ? above
          : rect.bottom + 6
  menu.style.left = Math.max(10, Math.min(left, innerWidth - width - 10)) + 'px'
  menu.style.top = Math.max(10, Math.min(top, innerHeight - height - 10)) + 'px'
}
function refresh() {
  if (!prompted && !find('dialogLayer') && find('hero') && find('model')?.textContent === '请选择模型')
    welcome()
  if (pendingModel && node('model-setup')) {
    pendingModel = false
    node('model-setup').click()
  }
  const search = find('railSearch')?.querySelector('input')
  if (search && activeSearch !== search) {
    if (document.body.classList.contains('collapsed')) rail.click()
    search.focus({ preventScroll: true })
  }
  activeSearch = search
  const dialog = find('settingsWindow')
  if (dialog && !activeDialog) {
    previousFocus = document.activeElement
    find('dialogLayer').setAttribute('aria-label', '设置')
    node('settings-close')?.focus({ preventScroll: true })
  } else if (!dialog && activeDialog) {
    const target = previousFocus?.isConnected ? previousFocus : find('account')
    target?.focus({ preventScroll: true })
  }
  activeDialog = dialog
  if (dialog) {
    const body = find('settingsBody')
    if (body.dataset.styleTab !== body.dataset.shownTab) {
      body.dataset.shownTab = body.dataset.styleTab
      body.scrollTop = 0
    }
  }
  place()
}

document.addEventListener(
  'keydown',
  (e) => {
    if (e.isComposing) return
    if (document.querySelector('.nativeWelcome[open]')) {
      e.stopPropagation()
      return
    }
    if (e.key === 'Escape') {
      const close =
        find('composerDismiss') ?? (!activeDialog && !find('dismissPop') && node('search-close'))
      if (close) {
        e.preventDefault()
        e.stopImmediatePropagation()
        close.click()
        return
      }
    }
    if (activeDialog && e.key === 'Tab') {
      const items = [...activeDialog.querySelectorAll('input,button,[role=button]')].filter(
        (el) => el.offsetWidth && !el.disabled && el.getAttribute('aria-disabled') !== 'true',
      )
      if (!items.length) return
      const at = items.indexOf(document.activeElement)
      const next = items[(at + (e.shiftKey ? -1 : 1) + items.length) % items.length]
      e.preventDefault()
      next.focus()
      return
    }
    if (!activeDialog && e.key.toLowerCase() === 'f' && e.altKey && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      if (activeSearch) activeSearch.focus()
      else node('find-sessions')?.click()
    }
  },
  true,
)
document.addEventListener(
  'pointerdown',
  (e) => {
    const btn = e.target.closest('[aria-label="会话操作"]')
    if (btn)
      document.body.style.setProperty(
        '--thread-menu-top',
        Math.min(innerHeight - 58, btn.getBoundingClientRect().bottom + 3) + 'px',
      )
  },
  true,
)
window.addEventListener('resize', place)
const target = document.getElementById('render-target')
new MutationObserver(refresh).observe(target, {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: ['data-style-tab', 'data-style-anchor'],
})
refresh()
