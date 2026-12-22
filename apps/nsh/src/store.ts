import { signal, batch, computed, setColorScheme, type ListRef } from 'nsh'
import { readFile, writeFile } from 'fs/promises'
import process from 'process'
import { shortcuts } from './shortcuts'
import { createUpdates } from './Updates'
import { createNavigation } from './navigation'
import { Channel, credential, type Entry } from './transport'

export type Route = { provider: string; model: string; name: string; editable: boolean }
export type Settings = {
  revision: number
  selected?: Route
  entries: Route[]
  fields: { id: string; default?: string }[]
}
type Session = { sessionId: string; title: string; model: string; running: boolean }
export type ChatSnapshot = {
  id: string
  title: string
  inputs: { label: string; value: string }[]
  results: { label: string; value: string }[]
}
type ChatForm = {
  id: string
  token: string
  source: string
  sources?: string[]
  review?: string[]
  fields: import('./navigation').FormField[]
}
type Message = { role: string; content: string; card?: ChatSnapshot }
type History = { messages: Message[]; pending?: string; from: number }
type Detail = { turn?: string; error?: string; model?: string }
type Goal = { id: string; objective: string; phase: string; revision: number }
type Task = { content: string; status: string }
type Scheme = 'light' | 'dark' | 'system'
export type Panel =
  | ''
  | 'welcome'
  | 'settings'
  | 'plugins'
  | 'automation'
  | 'workspaces'
  | 'access'
  | 'presets'
  | 'about'
  | 'shortcuts'
  | 'commands'
  | 'mentions'
const additionalSource = (id: string) => id.startsWith('plugin.') || id.startsWith('resource:')
export type LocalPart = {
  binding?: import('./read-values').RecordBinding
  key: string
  source: string
  view: string
  parts?: LocalPart[]
}
type LocalCopy = { number: number; renderer?: string; hidden?: string[]; parts?: LocalPart[] }
type Library = { selected: number; next: number; copies: LocalCopy[]; title?: string }
type Preferences = {
  welcomeDismissed?: boolean
  libraries?: Record<string, Library>
  port: number
  scheme: Scheme
  size: number
  markdown: boolean
}
type Slot = { ref: string; release?: () => void }
export const routeKey = (r: Route) => r.provider + '/' + r.model
const settingsId = 'settings.models',
  listId = 'conversation.list'
const isPort = (port: number) => Number.isInteger(port) && port > 0 && port < 65536
export function workspace(persistent = true, profile: 'lab' | 'desktop' = 'desktop') {
  const port = signal(5198),
    status = signal('正在连接'),
    online = signal(false),
    notice = signal(''),
    role = signal('')
  const prefs = signal<Preferences>({ port: 5198, scheme: 'system', size: 14, markdown: true })
  const entries = signal<Entry[]>([]),
    sessions = signal<Session[]>([]),
    models = signal<Settings>(),
    choice = signal('')
  const liveCard = signal<ChatForm>()
  const selected = signal(''),
    detail = signal<Detail>({}),
    history = signal<History>({ messages: [], from: 0 })
  const trace = signal<string[]>([]),
    tasks = signal<Task[]>([]),
    goal = signal<{ turns: number; steps: number; goal?: Goal }>()
  const plugins = signal<
      { id: string; loaded: boolean; kit?: boolean; version?: string; failed?: boolean }[]
    >([]),
    earlier = signal<Message[]>([])
  const panel = signal<Panel>(''),
    tab = signal('通用设置'),
    right = signal(false),
    full = signal(false),
    sidebar = signal(true)
  const searching = signal(false),
    query = signal(''),
    recent = signal(true),
    expanded = signal(true)
  // Keep sidebar organization local to this connection, separate from filesystem access.
  const folders = signal(['默认工作区'])
  const folder = signal('默认工作区')
  const groups = signal(new Map<string, string>())
  const archived = signal(new Set<string>())
  const visibility = signal<'active' | 'all' | 'archived'>('active')
  const grouping = signal<'workspace' | 'tree' | 'flat'>('workspace')
  const opened = signal(new Map<string, number>())
  let order = 0
  function switchFolder(name: string) {
    if (!folders().includes(name)) return
    folder.set(name)
    select('')
    expanded.set(true)
    panel.set('')
    page.set('chat')
  }
  function addFolder(value: string) {
    const name = value.trim()
    if (!name || name.length > 60 || folders().includes(name)) return
    folders.update(list => [...list, name])
    switchFolder(name)
  }
  function toggleArchive(id: string) {
    if (!sessions().some(item => item.sessionId === id)) return
    const next = new Set(archived())
    if (next.has(id)) next.delete(id)
    else next.add(id)
    archived.set(next)
  }
  const sending = signal(false),
    changing = signal(false),
    paging = signal(false)
  const todoMode = signal(false),
    page = signal<'chat' | 'plugins' | 'jobs' | 'capability'>('chat')
  const navigation = createNavigation(entries, () =>
    Object.entries(prefs().libraries ?? {}).flatMap(([id, group]) =>
      group.copies.some(copy => copy.parts) ? [{ id, title: group.title ?? id }] : [],
    ),
  )
  const active = signal('')
  const payload = signal<unknown>()
  const additional = signal(new Map<string, unknown>())
  let demand: string[] = []
  function observeParts(sources: string[]) {
    demand = [...new Set(sources.filter(id => id !== active() && additionalSource(id)))]
    sync()
  }
  function dataFor(source: string) {
    return source === active() ? payload() : additional().get(source)
  }
  const draft = signal(''),
    drafts = new Map<string, string>(),
    versions = new Map<string, number>()
  const hasDrafts = signal(false)
  const messages = computed(() => [...earlier(), ...history().messages])
  const model = computed(() => models()?.entries.find(r => routeKey(r) === choice()))
  const title = computed(() => sessions().find(t => t.sessionId === selected())?.title ?? '新会话')
  const filtered = computed(() => {
    const rows = sessions().filter(
      t =>
        (visibility() === 'all' || archived().has(t.sessionId) === (visibility() === 'archived')) &&
        t.title.toLowerCase().includes(query().trim().toLowerCase()),
    )
    return recent()
      ? rows
        .reverse()
        .sort((a, b) => (opened().get(b.sessionId) ?? 0) - (opened().get(a.sessionId) ?? 0))
      : rows
  })
  const slots = new Map<string, Slot>()
  let channel: Channel | undefined,
    retry: number | undefined,
    dead = false,
    epoch = 0,
    editorVersion = 0
  let chatList: ListRef | undefined
  const prefFile =
    persistent && process.dataDir
      ? process.dataDir + (profile === 'desktop' ? '/cordis-settings.json' : '/cordis-lab.json')
      : ''
  let saved = Promise.resolve()
  function prefer(next: Partial<Preferences>, save = true) {
    prefs.set({ ...prefs(), ...next })
    if (next.scheme) setColorScheme(next.scheme)
    if (save && prefFile) {
      const data = JSON.stringify(prefs())
      saved = saved
        .then(() => writeFile(prefFile, data))
        .catch(() => {
          notice.set('偏好设置仅在本次启动生效')
        })
    }
  }
  // Only local presentation settings live here. A copy never contains a ref or snapshot.
  const library = computed<Library>(
    () => prefs().libraries?.[active()] ?? { selected: 0, next: 1, copies: [{ number: 0 }] },
  )
  const currentCopy = computed(
    () => library().copies.find(c => c.number === library().selected) ?? library().copies[0],
  )
  function saveLibrary(next: Library) {
    const name = navigation.choices().find(item => item.id === active())?.title
    prefer({ libraries: { ...prefs().libraries, [active()]: { ...next, title: name ?? next.title } } })
  }
  function updateCopy(changes: Partial<Pick<LocalCopy, 'renderer' | 'hidden' | 'parts'>>) {
    const group = library()
    saveLibrary({
      ...group,
      copies: group.copies.map(c => (c.number === group.selected ? { ...c, ...changes } : c)),
    })
  }
  function duplicateCopy() {
    const group = library(),
      source = currentCopy()
    if (group.copies.length >= 64) return
    const parts = source.parts ?? navigation.choices().find(c => c.id === active())?.layout
    const copy = {
      ...source,
      hidden: source.hidden?.slice(),
      parts: parts ? (JSON.parse(JSON.stringify(parts)) as LocalPart[]) : undefined,
      number: group.next,
    }
    saveLibrary({ selected: copy.number, next: copy.number + 1, copies: [...group.copies, copy] })
  }
  function chooseCopy(number: number) {
    const group = library()
    if (group.copies.some(c => c.number === number)) saveLibrary({ ...group, selected: number })
  }
  function removeCopy() {
    const group = library()
    if (group.selected === 0) return
    saveLibrary({ ...group, selected: 0, copies: group.copies.filter(c => c.number !== group.selected) })
  }
  function finishWelcome(configure = false) {
    if (panel() !== 'welcome') return
    prefer({ welcomeDismissed: true })
    if (configure && online() && can('settings.provider')) settings('模型')
    else panel.set('')
  }
  function settings(page = '通用设置') {
    tab.set(page)
    panel.set('settings')
  }
  const draftKey = (sid: string) => sid || 'new:' + folder()
  function edit(text: string) {
    editorVersion++
    const key = draftKey(selected())
    versions.set(key, editorVersion)
    draft.set(text)
    if (text) drafts.set(key, text)
    else drafts.delete(key)
    hasDrafts.set(drafts.size > 0)
  }
  function find(id: string, sid = '') {
    return entries().find(e => e.version === 1 && e.id === id && (e.sessionId ?? '') === sid)
  }
  const can = (id: string, sid = '') => find(id, sid)?.kind === 'command'
  function invoke<T = unknown>(id: string, input: Record<string, unknown> = {}, sid = '') {
    const entry = find(id, sid),
      ch = channel
    if (!entry || !ch || entry.kind !== 'command') throw Error('unavailable')
    return ch.call<T>('invoke', { ref: entry.ref, input }).then((result) => {
      if (channel !== ch || entry.ref !== find(id, sid)?.ref) throw Error('retired')
      return result
    })
  }
  function clear(id: string) {
    const old = slots.get(id)
    slots.delete(id)
    old?.release?.()
    if (additionalSource(id))
      additional.update((previous) => {
        const next = new Map(previous)
        next.delete(id)
        return next
      })
    switch (id) {
      case 'capability':
        payload.set(undefined)
        break
      case listId:
        sessions.set([])
        break
      case settingsId:
        models.set(undefined)
        break
      case 'plugins.catalog':
        plugins.set([])
        break
      case 'conversation.history':
        history.set({ messages: [], from: 0 })
        earlier.set([])
        break
      case 'conversation.detail':
        detail.set({})
        break
      case 'conversation.trace':
        trace.set([])
        break
      case 'conversation.goal':
        goal.set(undefined)
        break
      case 'dsh.session.tasks':
        tasks.set([])
        break
    }
  }
  let offerWelcome = false
  function project(id: string, value: unknown) {
    if (additionalSource(id)) additional.update(previous => new Map(previous).set(id, value))
    switch (id) {
      case 'capability':
        payload.set(value)
        break
      case settingsId: {
        const data = value as Settings
        models.set(data)
        if (offerWelcome) {
          offerWelcome = false
          if (
            !prefs().welcomeDismissed &&
            !data.entries.length &&
            can('settings.provider') &&
            page() === 'chat' &&
            !selected() &&
            !draft() &&
            !panel()
          )
            panel.set('welcome')
        }
        if (data.entries.length && panel() === 'welcome') panel.set('')
        if (!model())
          choice.set(
            data.selected
              ? routeKey(data.selected)
              : data.entries.length
                ? routeKey(data.entries[0])
                : '',
          )
        break
      }
      case listId:
        sessions.set(value as Session[])
        break
      case 'plugins.catalog':
        plugins.set(value as { id: string; loaded: boolean }[])
        break
      case 'conversation.detail':
        detail.set(value as Detail)
        break
      case 'dsh.session.tasks':
        tasks.set((value as { items?: Task[] }).items ?? [])
        break
      case 'conversation.trace':
        trace.set(value as string[])
        break
      case 'conversation.goal':
        goal.set(value as { turns: number; steps: number; goal?: Goal })
        break
      case 'conversation.history': {
        const next = value as History
        const prior = history()
        if (earlier().length) {
          const shift = next.from - prior.from
          if (shift < 0 || shift > prior.messages.length) earlier.set([])
          else if (shift) earlier.set([...earlier(), ...prior.messages.slice(0, shift)])
        }
        history.set(next)
        if (!earlier().length) setTimeout(() => chatList?.scrollToEnd({ animated: false }), 50)
      }
    }
  }
  function sync() {
    const ch = channel
    if (!ch) return
    const wanted = page() === 'capability' ? demand : []
    for (const id of slots.keys()) if (additionalSource(id) && !wanted.includes(id)) clear(id)
    for (const id of [
      ...wanted,
      settingsId,
      listId,
      'plugins.catalog',
      'capability',
      'conversation.detail',
      'conversation.history',
      'conversation.goal',
      'conversation.trace',
      'dsh.session.tasks',
    ]) {
      const global = additionalSource(id) || [settingsId, listId, 'plugins.catalog'].includes(id)
      const entry =
        id === 'capability'
          ? page() === 'capability'
            ? active().startsWith('form:')
              ? undefined
              : find(active())
            : undefined
          : global || selected()
            ? find(id, global ? '' : selected())
            : undefined
      if (slots.get(id)?.ref === entry?.ref) continue
      clear(id)
      if (!entry) continue
      const slot: Slot = { ref: entry.ref }
      slots.set(id, slot)
      const current = () => channel === ch && slots.get(id) === slot
      void ch
        .observe(
          entry.ref,
          (value) => {
            if (current())
              batch(() => {
                project(id, value)
              })
          },
          () => {
            if (current()) clear(id)
          },
        )
        .then((release) => {
          if (current()) slot.release = release
          else release()
        })
        .catch(() => {
          if (current()) {
            clear(id)
            notice.set('暂时无法同步，请重新连接')
          }
        })
    }
  }
  function show(next: ReturnType<typeof page>) {
    if (next === 'capability') {
      right.set(false)
      full.set(false)
    }
    notice.set('')
    page.set(next)
    sync()
  }
  function retireCard() {
    const card = liveCard()
    liveCard.set(undefined)
    if (card && channel && selected())
      void invoke('conversation.card', { token: card.token }, selected()).catch(() => {})
  }
  async function readCard(id: string, input: Record<string, unknown>) {
    const card = liveCard()
    if (!card || card.id !== id || detail().turn) throw Error('retired')
    const data = await invoke<ChatSnapshot>(
      'conversation.card',
      { token: card.token, input, ...(card.review ? { confirm: true } : {}) },
      selected(),
    )
    if (card !== liveCard()) throw Error('retired')
    return data
  }
  async function saveCard(id: string) {
    const card = liveCard()
    if (!card || card.id !== id || detail().turn) throw Error('retired')
    const target = card.review
      ? await invoke<{ id: string; title: string }>(
        'conversation.keep',
        { token: card.token },
        selected(),
      )
      : navigation.choices().find(c => c.query?.action?.ref === card.source)
    if (card !== liveCard() || !target) throw Error('retired')
    const source = target.id
    const group = prefs().libraries?.[source] ?? { selected: 0, next: 1, copies: [{ number: 0 }] }
    if (group.copies.length >= 64) throw Error('limit')
    const number = group.next
    const copy = { number, parts: [{ key: 'p0', source, view: source }] }
    prefer({
      libraries: {
        ...prefs().libraries,
        [source]: {
          title: target.title,
          selected: number,
          next: number + 1,
          copies: [...group.copies, copy],
        },
      },
    })
    return { source, number }
  }
  function select(sid: string) {
    retireCard()
    epoch++
    page.set('chat')
    selected.set(sid)
    if (sid) {
      folder.set(groups().get(sid) ?? '默认工作区')
      opened.update(times => new Map(times).set(sid, ++order))
      expanded.set(true)
    }
    draft.set(drafts.get(draftKey(sid)) ?? '')
    notice.set('')
    sync()
  }
  function reset() {
    liveCard.set(undefined)
    entries.set([])
    for (const id of [...slots.keys()]) clear(id)
    if (panel() === 'welcome') panel.set('')
    online.set(false)
    role.set('')
  }
  function connect(number: number) {
    if (!isPort(number) || dead) return
    clearTimeout(retry)
    const old = channel
    channel = undefined
    old?.close()
    reset()
    if (number !== port()) {
      port.set(number)
      folders.set(['默认工作区'])
      folder.set('默认工作区')
      groups.set(new Map())
      archived.set(new Set())
      opened.set(new Map())
      visibility.set('active')
      drafts.clear()
      hasDrafts.set(false)
      versions.clear()
      select('')
      choice.set('')
    }
    status.set('正在连接')
    const ch = new Channel(number, () => {
      if (channel !== ch || dead) return
      channel = undefined
      reset()
      status.set('宿主未连接')
      retry = setTimeout(() => {
        connect(number)
      }, 3500)
    })
    channel = ch
    void ch
      .open()
      .then(async (auth) => {
        if (channel !== ch) return
        role.set(auth)
        await ch.observe(
          'catalog',
          (data) => {
            if (channel !== ch) return
            batch(() => {
              entries.set((data as { entries: Entry[] }).entries)
              const card = liveCard()
              if (
                card &&
                (card.sources ?? [card.source]).some(ref => !entries().some(e => e.ref === ref))
              )
                retireCard()
              void navigation.refresh(ref => ch.call('describe', { ref }))
              if (selected() && !find('conversation.detail', selected())) select('')
              sync()
              status.set('已连接')
              online.set(true)
            })
          },
          () => {
            ch.close()
          },
        )
      })
      .catch(() => {
        ch.close()
      })
  }
  async function start(fixedPort?: number, initial?: string, welcome = !fixedPort) {
    offerWelcome = welcome && !initial
    let startPort = 5180
    if (!fixedPort) {
      try {
        await credential(5198)
        startPort = 5198
      } catch {}
    }
    if (prefFile)
      try {
        const data = JSON.parse(await readFile(prefFile, 'utf8')) as Preferences
        if (
          isPort(data.port) &&
          ['light', 'dark', 'system'].includes(data.scheme) &&
          [13, 14, 16, 18].includes(data.size) &&
          typeof data.markdown === 'boolean'
        ) {
          startPort = data.port
          prefer(data, false)
        }
      } catch {}
    if (!dead && !channel) {
      prefer({ port: startPort }, false)
      connect(fixedPort ?? startPort)
      if (initial) {
        active.set(initial)
        show('capability')
      }
    }
  }
  function reconnect(n: number) {
    if (n !== port() && drafts.size) return
    prefer({ port: n })
    connect(n)
  }
  function close() {
    dead = true
    clearTimeout(retry)
    channel?.close()
    channel = undefined
  }
  function failure(e: unknown) {
    const errors: Record<string, string> = {
      cancelled: '已停止生成，草稿已保留。',
      conflict: '数据已更新，请核对后重试。',
      invalid: '请检查输入内容。',
      unavailable: '此连接没有提供该操作。',
      'not-owner': '控制权属于另一连接，请从发起窗口操作。',
      busy: '操作进行中，请稍后再试。',
      gateway: '请使用宿主允许的地址。',
      limit: '请求超过了本机限制。',
    }
    return errors[e instanceof Error ? e.message : ''] ?? '操作结果未确认，请先核对最新状态。'
  }
  function openCapability(id: string) {
    const target = navigation.choices().find(item => item.id === id)
    panel.set('')
    if (!target?.available) {
      notice.set('当前宿主未提供此能力。')
      return
    }
    active.set(id)
    if (!target.ref && !currentCopy().parts) {
      const saved = library().copies.find(copy => !!copy.parts)
      if (saved) chooseCopy(saved.number)
    }
    show('capability')
  }
  async function send() {
    if (sending() || detail().turn || !draft().trim()) return
    const text = draft().trim()
    const target = navigation
      .choices()
      .find(c => text === '/' + c.intent || text === '/compose 打开' + c.title)
    if (target) {
      if (target.available) edit('')
      openCapability(target.id)
      return
    }
    const shortcut = shortcuts.find(
      item => text === '/' + item.intent || text === '/compose 打开' + item.title,
    )
    if (shortcut) {
      notice.set(shortcut.hint)
      return
    }
    if (/^\/compose(?:\s|$)/.test(text)) {
      panel.set('')
      notice.set('创建或编辑组合请在配对的 /semantic/workspace/ 中使用 /compose。输入已保留。')
      return
    }
    if (!online()) {
      settings('连接')
      return
    }
    const route = model(),
      content = draft(),
      version = editorVersion,
      at = epoch
    let sid = selected()
    if (!sid && !route) {
      settings('模型')
      return
    }
    sending.set(true)
    notice.set('')
    try {
      if (!sid && route) {
        const result = await invoke<{ sessionId: string }>('conversation.create', {
          route: { provider: route.provider, model: route.model },
        })
        if (epoch !== at || version !== editorVersion) return
        sid = result.sessionId
        if (!find('conversation.send', sid)) {
          const ch = channel
          const next = await ch?.call<{ entries: Entry[] }>('discover')
          if (!next || channel !== ch || epoch !== at || version !== editorVersion) return
          entries.set(next.entries)
        }
        const created = sid
        groups.update(map => new Map(map).set(created, folder()))
        drafts.delete(draftKey(''))
        versions.delete(draftKey(''))
        drafts.set(sid, content)
        versions.set(sid, version)
        select(sid)
      }
      retireCard()
      const turnEpoch = epoch
      const reply = await invoke<{ card?: ChatForm } | null>(
        'conversation.send',
        {
          content:
            todoMode() && !content.trim().startsWith('/') ? '/todo ' + content.trim() : content.trim(),
        },
        sid,
      )
      if (reply?.card && turnEpoch === epoch && selected() === sid) liveCard.set(reply.card)
      if (drafts.get(sid) === content && versions.get(sid) === version) {
        drafts.delete(sid)
        hasDrafts.set(drafts.size > 0)
        if (selected() === sid) draft.set('')
      }
    } catch (e) {
      if (selected() === sid || !selected()) notice.set(failure(e))
    } finally {
      sending.set(false)
    }
  }
  async function previous() {
    const before = history().from - earlier().length,
      sid = selected()
    if (paging() || before <= 0) return
    paging.set(true)
    try {
      const page = await invoke<History>('conversation.older', { before }, sid)
      if (selected() === sid && history().from - earlier().length === before)
        earlier.set([...page.messages, ...earlier()])
    } catch (e) {
      notice.set(failure(e))
    } finally {
      paging.set(false)
    }
  }
  async function run(id: string, input: Record<string, unknown> = {}, sid = '') {
    if (changing()) return false
    changing.set(true)
    notice.set('')
    try {
      await invoke(id, input, sid)
      return true
    } catch (e) {
      notice.set(failure(e))
      return false
    } finally {
      changing.set(false)
    }
  }
  async function performRead(formRef: string, action: Entry, args: Record<string, unknown>) {
    const current = () =>
      navigation.choices().some(c => c.ref === formRef && c.query?.action?.ref === action.ref)
    if (!current() || find(action.id)?.ref !== action.ref) throw Error('retired')
    const value = await invoke(action.id, args)
    if (!current()) throw Error('retired')
    return value
  }
  function stop() {
    const turn = detail().turn
    if (turn) void run('conversation.stop', { turn }, selected())
  }
  return {
    updates: createUpdates(),
    port,
    status,
    hasDrafts,
    show,
    navigation,
    active,
    payload,
    dataFor,
    observeParts,
    openCapability,
    performRead,
    liveCard,
    retireCard,
    readCard,
    saveCard,
    library,
    currentCopy,
    updateCopy,
    chooseCopy,
    duplicateCopy,
    removeCopy,
    todoMode,
    page,
    online,
    role,
    notice,
    prefs,
    prefer,
    sessions,
    models,
    choice,
    model,
    selected,
    detail,
    history,
    trace,
    tasks,
    goal,
    plugins,
    earlier,
    messages,
    title,
    filtered,
    folders,
    folder,
    groups,
    archived,
    visibility,
    grouping,
    switchFolder,
    addFolder,
    toggleArchive,
    panel,
    finishWelcome,
    tab,
    right,
    full,
    sidebar,
    searching,
    expanded,
    query,
    recent,
    draft,
    edit,
    select,
    can,
    settings,
    send,
    run,
    stop,
    previous,
    sending,
    paging,
    changing,
    connect,
    reconnect,
    start,
    close,
    chat: (list?: ListRef) => {
      chatList = list
    },
  }
}
export type Store = ReturnType<typeof workspace>
