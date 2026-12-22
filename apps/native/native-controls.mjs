// Web-only focus, keyboard and placement behavior for the Native shell.
// Actions still go through the mounted Cordis controls.
const find = variant => document.querySelector('[data-style-variant="' + variant + '"]')
const node = id => document.querySelector('[data-node-id="' + id + '"]')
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
  dialog.onclick = e => {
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
// A title reference inserts plain text from the current sidebar. Never read a thread's messages.
let suggestions, slashEditor
function dismissTitles() {
  if (!suggestions) return
  suggestions.field.removeAttribute('aria-controls')
  suggestions.field.removeAttribute('aria-activedescendant')
  suggestions.menu.remove()
  suggestions = undefined
}
function showTitles(field) {
  dismissTitles()
  if (field.selectionStart !== field.value.length || field.selectionEnd !== field.selectionStart) return
  const match = field.value.match(/(?:^|\s)@([^\s@]{0,60})$/u)
  if (!match || find('composerDismiss') || find('dialogLayer')) return
  const query = match[1].toLowerCase()
  const items = Array.from(document.querySelectorAll('[data-style-variant=history]'))
    .filter(item => item.getAttribute('aria-label')?.toLowerCase().includes(query))
    .slice(0, 8)
  if (!items.length) return
  const menu = document.createElement('div')
  menu.className = 'nativeTitles'
  menu.id = 'native-titles'
  menu.setAttribute('role', 'listbox')
  menu.setAttribute('aria-label', '会话标题')
  const anchor = find('composer').getBoundingClientRect()
  const above = anchor.top >= innerHeight - anchor.bottom
  Object.assign(menu.style, {
    width: anchor.width + 'px',
    left: anchor.left + 'px',
    maxHeight: Math.max(40, (above ? anchor.top : innerHeight - anchor.bottom) - 16) + 'px',
    [above ? 'bottom' : 'top']: (above ? innerHeight - anchor.top : anchor.bottom) + 6 + 'px',
  })
  const original = field.value
  const key = field.dataset.styleDraftkey
  const choose = i => {
    const item = items[i]
    dismissTitles()
    if (
      !item.isConnected ||
      !field.isConnected ||
      field.dataset.styleDraftkey !== key ||
      field.value !== original
    )
      return
    field.setRangeText(
      item.getAttribute('aria-label') + ' ',
      original.length - match[1].length,
      original.length,
      'end',
    )
    field.focus({ preventScroll: true })
    field.dispatchEvent(new Event('input', { bubbles: true }))
  }
  const options = items.map((item, i) => {
    const option = document.createElement('button')
    option.type = 'button'
    option.id = 'native-title-' + i
    option.tabIndex = -1
    option.setAttribute('role', 'option')
    option.textContent = item.getAttribute('aria-label')
    option.onmousedown = e => e.preventDefault()
    option.onclick = () => choose(i)
    menu.append(option)
    return option
  })
  document.body.append(menu)
  field.setAttribute('aria-controls', menu.id)
  let index = 0
  const move = delta => {
    index = (index + delta + options.length) % options.length
    options.forEach((el, i) => el.setAttribute('aria-selected', String(i === index)))
    field.setAttribute('aria-activedescendant', options[index].id)
    options[index].scrollIntoView({ block: 'nearest' })
  }
  move(0)
  suggestions = { menu, field, key, items, move, accept: () => choose(index) }
}
document.addEventListener('input', e => {
  const field = e.target
  if (field !== node('chat-input') || e.isComposing) return
  if (field.value === '/' && !find('composerDismiss')) {
    node('composer-add')?.click()
    slashEditor = field
  } else if (slashEditor === field) {
    slashEditor = undefined
    if (node('cmd-goal')) find('composerDismiss')?.click()
  }
  showTitles(field)
})
document.addEventListener(
  'click',
  e => {
    if (!slashEditor) return
    const field = slashEditor
    slashEditor = undefined
    if (
      field.isConnected &&
      field.value === '/' &&
      e.target.closest('[data-style-variant=commandChoice]:not([aria-disabled=true])')
    ) {
      field.value = ''
      field.dispatchEvent(new Event('input', { bubbles: true }))
    }
  },
  true,
)
document.addEventListener('focusout', e => {
  if (suggestions && e.target === suggestions.field) dismissTitles()
})
window.addEventListener('resize', dismissTitles)
function refresh() {
  if (
    suggestions &&
    (!suggestions.field.isConnected ||
      suggestions.key !== suggestions.field.dataset.styleDraftkey ||
      suggestions.items.some(item => !item.isConnected) ||
      find('dialogLayer'))
  )
    dismissTitles()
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
  e => {
    if (e.isComposing) return
    if (suggestions && e.target === suggestions.field) {
      if (['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(e.key) && !e.shiftKey) {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (e.key === 'Escape') dismissTitles()
        else if (e.key === 'Enter') suggestions.accept()
        else suggestions.move(e.key === 'ArrowDown' ? 1 : -1)
        return
      }
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Tab'].includes(e.key)) dismissTitles()
    }
    if (document.querySelector('.nativeWelcome[open]')) {
      e.stopPropagation()
      return
    }
    if (e.key === 'Escape') {
      slashEditor = undefined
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
        el => el.offsetWidth && !el.disabled && el.getAttribute('aria-disabled') !== 'true',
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
  e => {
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
