// One client per shared Native presentation tree. Transport credentials, raw
// refs and session IDs stay in this Fiber, never in MountBatch or Inspector.
import { readAction } from './read-plan.mjs'
import { randomUUID } from 'node:crypto'

const globals = ['settings.models', 'conversation.list', 'conversation.focus', 'plugins.catalog']
const focused = [
  'conversation.detail',
  'conversation.history',
  'conversation.trace',
  'dsh.session.tasks',
  'conversation.goal',
]
const actions = [
  'settings.provider',
  'settings.select',
  'plugins.refresh',
  'goal.create',
  'goal.pause',
  'goal.resume',
  'goal.complete',
  'conversation.new',
  'conversation.create',
  'conversation.select',
  'conversation.send',
  'conversation.card',
  'conversation.pin',
  'conversation.stop',
  'conversation.older',
]
const reject = reason => ({ accepted: false, reason })

export const surface = {
  name: 'native-semantic-surface',
  inject: ['semantic', 'ui'],
  async apply(ctx, chatReads = []) {
    const listeners = new Set()
    const subscriptions = new Map()
    const slots = new Map()
    const calls = new Map()
    const accepted = new Map()
    const drafts = new Map()
    const subjects = new Map()
    const preferences = { markdown: true, large: false, modifier: false }
    let blank = randomUUID()
    let directory,
      entries = [],
      closed = false,
      queued,
      opening = false,
      failure = ''
    let earlier = [],
      before,
      loading = false
    let activeCard,
      cardEpoch = 0
    function retireCard() {
      cardEpoch++
      const old = activeCard
      activeCard = undefined
      if (old && !closed) void invoke(entry('conversation.card', old.subject), { token: old.token })
    }
    const grant = {
      role: 'workspace',
      surface: true,
      chatSurface: true,
      resourceIds: [...globals, ...focused, ...chatReads.map(id => 'form:' + id)],
      actionIds: [...actions, ...chatReads.map(readAction)],
      commands: [],
    }
    const peer = ctx.semantic.connect(grant, notify)
    function clear() {
      closed = true
      subscriptions.clear()
      slots.clear()
      drafts.clear()
      subjects.clear()
      entries = []
      earlier = []
      before = undefined
      failure = ''
    }
    const disconnected = () => {
      clear()
      for (const refresh of [...listeners]) refresh()
    }
    peer.signal.addEventListener('abort', disconnected, { once: true })
    ctx.effect(() => () => {
      peer.signal.removeEventListener('abort', disconnected)
      clear()
      listeners.clear()
      peer.close()
    })

    function read(id) {
      const slot = slots.get(id)
      if (!slot || !focused.includes(id)) return slot?.value
      const subject = selected()
      return subject && entry(id, subject)?.ref === slot.ref ? slot.value : undefined
    }
    function selected() {
      const sid = read('conversation.focus')?.sessionId
      return sid && subjects.get(sid)
    }
    function entry(id, subject = 'application') {
      return entries.find(e => e.id === id && e.version === 1 && e.subject === subject)
    }
    function emit() {
      if (!closed) for (const refresh of [...listeners]) refresh()
    }
    function catalog(next) {
      entries = next.filter(e => e.version === 1)
      if (activeCard && activeCard.sources.some(ref => !entries.some(e => e.ref === ref))) retireCard()
      subjects.clear()
      for (const entry of entries)
        if (entry.id === 'conversation.detail' && entry.sessionId)
          subjects.set(entry.sessionId, entry.subject)
      const live = new Set(subjects.values())
      for (const subject of drafts.keys()) if (!live.has(subject)) drafts.delete(subject)
    }
    function notify(frame) {
      if (closed) return
      if (frame.subscription === directory) {
        catalog(frame.type === 'update' ? frame.value.entries : [])
        schedule()
        return
      }
      const slot = subscriptions.get(frame.subscription)
      if (!slot) return
      if (frame.type === 'end') release(slot)
      else if (frame.seq !== slot.seq + 1) release(slot)
      else {
        if (slot.id === 'conversation.history' && before !== undefined) {
          const shift = frame.value.from - slot.value.from
          if (shift < 0 || shift > slot.value.messages.length) {
            earlier = []
            before = undefined
          } else earlier.push(...slot.value.messages.slice(0, shift))
        }
        if (slot.id === 'conversation.focus') failure = ''
        slot.seq = frame.seq
        slot.value = frame.value
      }
      schedule()
    }
    function release(slot) {
      slots.delete(slot.id)
      subscriptions.delete(slot.subscription)
      if (slot.id === 'conversation.history') {
        retireCard()
        earlier = []
        before = undefined
      }
      void peer.request({ op: 'unobserve', subscription: slot.subscription })
    }
    async function reconcile() {
      // Observe global state first. Only the selected Agent's private timeline
      // and task rows are needed, even if the sidebar lists hundreds of Agents.
      for (const ids of [globals, focused]) {
        const subject = ids === globals ? 'application' : selected()
        for (const id of ids) {
          const offer = subject && entry(id, subject)
          const prior = slots.get(id)
          if (prior && prior.ref !== offer?.ref) release(prior)
          if (!offer || slots.has(id) || closed) continue
          const baseline = await peer.request({ op: 'observe', ref: offer.ref })
          if (!baseline.ok || closed) continue
          if (entry(id, subject)?.ref !== offer.ref || (ids === focused && selected() !== subject)) {
            await peer.request({ op: 'unobserve', subscription: baseline.data.subscription })
            continue
          }
          const slot = { id, ref: offer.ref, ...baseline.data }
          slots.set(id, slot)
          subscriptions.set(slot.subscription, slot)
        }
      }
    }
    let dirty = false
    function schedule() {
      dirty = true
      if (!queued)
        queued = Promise.resolve()
          .then(async () => {
            try {
              do {
                dirty = false
                await reconcile()
              } while (dirty && !closed)
            } finally {
              queued = undefined
            }
            emit()
          })
          .catch(() => {
            // Never leave a stale interactive tree if the authorized projection fails.
            peer.close()
          })
      return queued
    }
    async function invoke(offer, input = {}, guard) {
      if (closed || !offer || offer.kind !== 'command') return { ok: false, error: 'unavailable' }
      calls.set(offer.id, (calls.get(offer.id) ?? 0) + 1)
      const result = await peer.request({ op: 'invoke', ref: offer.ref, input }, guard)
      if (result.ok) accepted.set(offer.id, (accepted.get(offer.id) ?? 0) + 1)
      if (queued) await queued
      return result
    }
    const baseline = await peer.request({ op: 'observe', ref: 'catalog' })
    if (!baseline.ok) throw Error('Native semantic catalog unavailable')
    directory = baseline.data.subscription
    catalog(baseline.data.value.entries)
    await schedule()
    if (closed) throw Error('Failed to initialize Native semantic subscriptions')

    function key(subject) {
      return drafts.get(subject) ?? subject
    }
    const workspace = {
      configurable: true,
      get card() {
        const card = activeCard
        if (
          !card ||
          card.subject !== selected() ||
          card.id !== read('conversation.history')?.messages.at(-1)?.card?.id
        )
          return
        return card.view
      },
      preferences,
      get canSend() {
        if (opening || !read('conversation.focus')) return false
        const subject = selected()
        return subject
          ? !!entry('conversation.send', subject) && !!read('conversation.history')
          : !read('conversation.focus').sessionId && !!entry('conversation.create')
      },
      get canStop() {
        return !!selected() && !!entry('conversation.stop', selected())
      },
      get hasModel() {
        return !!(read('conversation.detail')?.model || read('settings.models')?.selected)
      },
      get key() {
        return key(selected()) ?? (read('conversation.focus')?.sessionId ? 'unavailable' : blank)
      },
      get history() {
        const list = read('conversation.list') ?? []
        return list
          .flatMap(row => {
            const subject = subjects.get(row.sessionId)
            return subject ? [{ key: key(subject), title: row.title }] : []
          })
          .reverse()
      },
      get trace() {
        return read('conversation.trace') ?? []
      },
      get hasOlder() {
        return (before ?? read('conversation.history')?.from ?? 0) > 0
      },
      async older() {
        const slot = slots.get('conversation.history')
        const cursor = before ?? slot?.value.from
        if (!slot || !cursor || loading) return reject('inactive')
        loading = true
        try {
          const response = await invoke(entry('conversation.older', selected()), { before: cursor })
          if (!response.ok) return reject(response.error)
          if (slot !== slots.get('conversation.history') || (before ?? slot.value.from) !== cursor)
            return reject('retired')
          before = response.data.from
          earlier = [...response.data.messages, ...earlier]
          emit()
        } finally {
          loading = false
        }
      },
      async start() {
        if (opening) return reject('busy')
        const result = await invoke(entry('conversation.new'))
        if (!result.ok) return reject(result.error)
        failure = ''
      },
      async select(id) {
        if (opening) return reject('busy')
        const offer = entries.find(e => e.id === 'conversation.select' && key(e.subject) === id)
        const result = await invoke(offer)
        if (!result.ok) return reject(result.error)
        failure = ''
      },
      async stop() {
        const turn = read('conversation.detail')?.turn
        if (!turn) return reject('inactive')
        const result = await invoke(entry('conversation.stop', selected()), { turn })
        if (!result.ok) return reject(result.error)
      },
    }
    const port = {
      workspace,
      editing: false,
      leaveChat() {
        retireCard()
        emit()
      },
      get models() {
        return read('settings.models')
      },
      get plugins() {
        return read('plugins.catalog') ?? []
      },
      get items() {
        return read('dsh.session.tasks')?.items ?? []
      },
      goalState() {
        const subject = selected()
        const data = read('conversation.goal')
        const refs = new Map(
          entries.filter(e => e.subject === subject && e.id.startsWith('goal.')).map(e => [e.id, e]),
        )
        return {
          ...data,
          active: !!subject && !!data,
          disabled: this.summary.pending,
          async change(op, input) {
            if (!subject || subject !== selected()) return reject('retired')
            const response = await invoke(refs.get('goal.' + op), input)
            if (!response.ok) return reject(response.error)
          },
        }
      },
      get view() {
        const detail = read('conversation.detail'),
          history = read('conversation.history')
        return {
          model: detail?.model ?? this.models?.selected?.model ?? '请选择模型',
          messages: history ? [...earlier, ...history.messages] : [],
          error: failure || detail?.error || '',
          pending: history?.pending ?? '',
        }
      },
      get summary() {
        const detail = read('conversation.detail')
        return {
          model: detail?.model ?? this.models?.selected?.model ?? '请选择模型',
          messages: detail?.count ?? 0,
          pending: opening || !!detail?.turn,
          hasError: !!(failure || detail?.error),
        }
      },
      // Resolve once per rendered control, preserving the original activation.
      action(id) {
        const offer = entry(id)
        if (offer?.kind !== 'command') return
        const run = input => invoke(offer, input)
        run.current = () => !closed && entry(id)?.ref === offer.ref
        return run
      },
      subscribe(refresh) {
        listeners.add(refresh)
        return () => {
          listeners.delete(refresh)
        }
      },
      inspect() {
        return {
          reads: [...slots.keys()],
          actions: [...new Set(entries.filter(e => e.kind === 'command').map(e => e.id))],
          invocations: Object.fromEntries(calls),
          accepted: Object.fromEntries(accepted),
          closed,
        }
      },
      async send(content = '') {
        if (opening || read('conversation.detail')?.turn) return reject('busy')
        if (!workspace.canSend) return reject('unavailable')
        if (!content.trim() || content.trim().length > 16000) return reject('invalid')
        failure = ''
        let subject = selected()
        if (!subject) {
          if (!read('conversation.focus') || read('conversation.focus').sessionId)
            return reject('unavailable')
          const draft = workspace.key
          opening = true
          try {
            const created = await invoke(entry('conversation.create'))
            if (!created.ok) return reject(created.error)
            const select = entries.find(
              e => e.id === 'conversation.select' && e.sessionId === created.data.sessionId,
            )
            if (!select || workspace.key !== draft) return reject('retired')
            subject = select.subject
            drafts.set(subject, draft)
            const result = await invoke(select)
            if (!result.ok) {
              drafts.delete(subject)
              return reject(result.error)
            }
            blank = randomUUID()
          } finally {
            opening = false
            emit()
          }
        }
        if (!subject || subject !== selected()) return reject('retired')
        retireCard()
        const epoch = cardEpoch
        const sent = await invoke(entry('conversation.send', subject), { content })
        if (sent.ok && sent.data?.card && subject === selected() && epoch === cardEpoch) {
          const { id, token, fields, source, sources = [source], review } = sent.data.card
          const card = {
            subject,
            id,
            token,
            sources,
            view: {
              id,
              fields,
              review,
              dismiss() {
                if (activeCard === card) {
                  retireCard()
                  emit()
                }
              },
              async save() {
                if (activeCard !== card || subject !== selected()) throw Error('retired')
                const reply = await invoke(
                  entry('conversation.pin', subject),
                  { token },
                  { refs: sources, signal: peer.signal },
                )
                if (!reply.ok || !reply.data?.id) throw Error('unavailable')
                return reply.data.id
              },
              async run(input) {
                if (activeCard !== card || subject !== selected()) throw Error('retired')
                const reply = await invoke(entry('conversation.card', subject), {
                  token,
                  input,
                  ...(review ? { confirm: true } : {}),
                })
                if (!reply.ok || activeCard !== card) throw Error('retired')
                return reply.data
              },
            },
          }
          activeCard = card
          emit()
        }
        if (!sent.ok) {
          if (subject === selected() && !read('conversation.detail')?.error) {
            failure = '当前会话暂时无法发送，请检查授权和模型设置。'
            emit()
          }
          return reject(sent.error)
        }
      },
    }
    ctx.provide('nativeSurface', port)
  },
}
