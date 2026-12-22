import { Context, Service } from '@deepseek-ai/cordis'
import type { AgentHandle } from '@deepseek-ai/dsh-agent'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { randomUUID } from 'node:crypto'
import { conversationScope } from '../../src/conversation-events.ts'
import { rejected } from '../../src/actions.ts'
import type { ConversationPort, ChatSnapshot } from '../../src/contracts.ts'
type LmMessage = ConversationPort['view']['messages'][number]
import type { TodoItem } from '@deepseek-ai/dsh-tool-todo'

declare module '@deepseek-ai/cordis' {
  interface Context {
    nativeSession: { readonly agent?: AgentHandle['agent'] }
  }
}

interface ArchivedThread {
  sessionId: string
  key: string
  route: { provider: string; model: string }
}
interface Journal {
  remember(thread: ArchivedThread): Promise<void>
  flush(): Promise<void>
}

type Agent = AgentHandle['agent']
interface Cards {
  designing: boolean
  withoutActionCards(text: string): string
  snapshot(agent: Agent, id: string): ChatSnapshot | undefined
  begin(agent: Agent, peer?: object): Promise<void>
  end(agent: Agent, id?: string, peer?: object): unknown
  operate(agent: Agent, peer: object, args: unknown, signal: AbortSignal): Promise<unknown>
}
function transcript(agent: Agent, cards?: Cards) {
  const events = agent.session.snapshotEvents()
  return events.flatMap((e): LmMessage[] => {
    const message =
      e.type === 'user/message' && e.data.source?.kind === 'user'
        ? e.data
        : e.type === 'assistant/message'
          ? e.data.message
          : null
    if (!message) return []
    const text = message.content
      .map(b =>
        b.type !== 'text'
          ? ''
          : message.role === 'assistant' && cards
            ? cards.withoutActionCards(b.text)
            : b.text,
      )
      .join('')
      .trim()
    const card = message.role === 'assistant' ? cards?.snapshot(agent, message.id) : undefined
    if (card) return [{ role: message.role, content: text, card }]
    if (cards?.designing && message.role === 'assistant' &&
      message.content.some(b => b.type === 'text' && b.text.includes('semantic-design') &&
        cards.withoutActionCards(b.text) !== b.text.replaceAll('\r\n', '\n'))) {
      return [{ role: message.role, content: [text, '未收到可用的表单方案，请重新生成。'].filter(Boolean).join('\n\n') }]
    }
    return text ? [{ role: message.role, content: text }] : []
  })
}

interface Thread {
  key: string
  handle?: AgentHandle
  route?: { provider: string; model: string }
  messages: LmMessage[]
  error: string
  title: string
  pending?: string
  turn?: string
  stopped?: boolean
  finish?: () => void
}
function freshThread(): Thread {
  return { key: randomUUID(), messages: [], error: '', title: '' }
}
// Navigation selects one local view. Remote callers address the exact live Agent.
export class HarnessConversation extends Service implements ConversationPort {
  static inject = ['agents', 'agentLoop', 'llm', 'sessionProjections']
  private readonly host: Context
  readonly configurable: boolean
  get hasModel() {
    return !!(this.current.route ?? this.route())
  }
  private readonly route: () => { provider: string; model: string } | undefined
  private get model() {
    return this.current.route?.model ?? this.route()?.model ?? '请选择模型'
  }
  private current = freshThread()
  private blank = this.current
  readonly preferences = { markdown: true, large: false, modifier: false }
  private threads = new Map<string, Thread>()
  private get handle() {
    return this.current.handle
  }
  private readonly owners = new WeakMap<AgentHandle['agent'], Thread>()
  get workspace() {
    return this
  }
  get key() {
    return this.current.key
  }
  get history() {
    return [...this.threads.values()]
      .reverse()
      .map(({ key, title }) => ({ key, title: title || '新会话' }))
  }
  get trace() {
    return this.session?.snapshotEvents().map(e => e.type) ?? []
  }
  private switchTo(next: Thread) {
    if (this.pending || this.disposed) return rejected('busy')
    this.current = next
    this.host.emit(this.scope, 'conversation/reset')
    this.publishTodos()
    this.changed()
  }
  start() {
    if (this.current.title || this.current.handle) {
      if (this.blank.title) this.blank = freshThread()
      return this.switchTo(this.blank)
    }
  }
  select(key: string) {
    const thread = this.threads.get(key)
    if (!thread) return rejected('missing')
    return this.switchTo(thread)
  }
  stop() {
    return this.cancel(this.current)
  }
  private cancel(thread: Thread) {
    if (!thread.pending || this.disposed) return rejected('inactive')
    thread.stopped = true
    thread.handle?.agent.cancel({ kind: 'user' })
  }
  private epoch = 0
  private get pending() {
    return this.current.pending ?? ''
  }
  owns(agent: AgentHandle['agent']) {
    const thread = this.owners.get(agent)
    return !!thread && this.threads.get(thread.key) === thread && thread.handle?.agent === agent
  }
  readThread(agent: AgentHandle['agent']) {
    if (!this.owns(agent)) return
    const t = this.owners.get(agent)!
    return {
      title: t.title || '新会话',
      model: t.route?.model,
      turn: t.turn ?? null,
      pending: t.pending ?? '',
      error: t.error,
      count: t.messages.length,
    }
  }
  historyPage(agent: AgentHandle['agent'], before?: number) {
    if (!this.owns(agent)) return
    const thread = this.owners.get(agent)!
    const end = Math.min(before ?? thread.messages.length, thread.messages.length)
    let from = end,
      size = 0
    // Leave headroom for JSON framing and multibyte text in the transport.
    while (from > 0 && end - from < 20) {
      const cost = Buffer.byteLength(JSON.stringify(thread.messages[from - 1]))
      if (size && size + cost > 256 * 1024) break
      size += cost
      from--
    }
    return {
      from,
      messages: thread.messages.slice(from, end).map(m => ({ ...m })),
      ...(before === undefined ? { pending: thread.pending ?? '' } : {}),
    }
  }
  private readonly journal?: Journal
  private readonly cards?: Cards
  async updateCard(agent: Agent, saved: ChatSnapshot) {
    const thread = this.owners.get(agent)
    const last = thread?.messages.at(-1)
    if (!last || last.card?.id !== saved.id) throw Error('Card retired')
    last.card = saved
    this.changed()
    await this.journal?.flush()
  }
  operateCard(agent: Agent, peer: object, args: unknown, signal: AbortSignal) {
    if (!this.cards || !this.owns(agent) || this.owners.get(agent)?.turn) return rejected('inactive')
    return this.cards.operate(agent, peer, args, signal)
  }
  async restore(saved: readonly ArchivedThread[]) {
    if (!this.journal || this.threads.size) throw Error('Invalid restore state')
    for (const row of saved) {
      let interrupted = false
      const handle = await this.host.agents.resume({
        resumeSessionId: SessionId(row.sessionId),
        agentOptions: { ...row.route, maxTokens: this.cards?.designing ? 4096 : 1024 },
        setup: (_, agent) => {
          if (agent.inbox.nextTurn.length || agent.inbox.nextStep.length) {
            interrupted = true
            agent.inbox.clear()
          }
        },
      })
      const messages = transcript(handle.agent, this.cards)
      const last = handle.agent.session
        .snapshotEvents()
        .filter(e => e.type === 'turn/end')
        .at(-1)
      const thread: Thread = {
        ...freshThread(),
        key: row.key,
        handle,
        route: row.route,
        messages,
        title: Array.from(messages.find(m => m.role === 'user')?.content ?? '')
          .slice(0, 32)
          .join(''),
        error:
          interrupted || (last && last.data.reason.kind !== 'completed')
            ? '上一轮未完成，请核对历史。'
            : '',
      }
      this.threads.set(thread.key, thread)
      this.owners.set(handle.agent, thread)
    }
  }

  private async openThread(thread: Thread, route: ArchivedThread['route'], signal?: AbortSignal) {
    const sessionId = SessionId('native-' + randomUUID())
    const handle = await this.host.agents.create({
      sessionId,
      agentOptions: { ...route, maxTokens: this.cards?.designing ? 4096 : 1024 },
      signal,
    })
    try {
      signal?.throwIfAborted()
      await this.journal?.remember({ sessionId, key: thread.key, route })
      return handle
    } catch (error) {
      await handle.dispose()
      throw error
    }
  }

  async createThread(route: { provider: string; model: string }, signal: AbortSignal) {
    signal.throwIfAborted()
    if (this.disposed) throw Error('inactive')
    const epoch = this.epoch
    const thread = freshThread()
    const handle = await this.openThread(thread, route, signal)
    if (signal.aborted || epoch !== this.epoch || this.disposed) {
      await handle.dispose()
      throw Error('cancelled')
    }
    thread.route = { ...route }
    thread.handle = handle
    this.threads.set(thread.key, thread)
    this.owners.set(handle.agent, thread)
    this.changed()
    return handle.agent
  }
  selectThread(agent: AgentHandle['agent']) {
    if (!this.owns(agent)) return rejected('inactive')
    return this.switchTo(this.owners.get(agent)!)
  }
  async sendTo(agent: AgentHandle['agent'], content: string, peer?: object) {
    if (!this.owns(agent)) return rejected('inactive')
    let card: unknown
    const result = await this.submit(this.owners.get(agent)!, content, peer, (value) => {
      card = value
    })
    return result ?? (card ? { card } : undefined)
  }
  stopTurn(agent: AgentHandle['agent'], turn: string) {
    if (!this.owns(agent)) return rejected('inactive')
    const thread = this.owners.get(agent)!
    if (thread.turn !== turn) return rejected('stale')
    return this.cancel(thread)
  }
  private get messages() {
    return this.current.messages
  }
  private get error() {
    return this.current.error
  }
  private disposed = false
  private readonly scope: ReturnType<typeof conversationScope>
  constructor(
    ctx: Context,
    config: {
      model: string
      history?: Journal
      cards?: Cards
      route?: () => { provider: string; model: string } | undefined
    },
  ) {
    super(ctx, 'conversation')
    this.host = ctx
    this.journal = config.history
    this.cards = config.cards
    this.configurable = !!config.route
    this.route = config.route ?? (() => ({ provider: 'magpie', model: config.model }))
    this.scope = conversationScope(ctx)
    const self = this
    ctx.provide('nativeSession', {
      get agent() {
        return self.handle?.agent
      },
    })
    ctx.on('agent/status', ({ agent, status }) => {
      if (status === 'idle') this.owners.get(agent)?.finish?.()
    })
    ctx.sessionProjections.onChanged((session, key) => {
      if (key === 'todos' && this.handle?.agent.session === session) this.publishTodos()
    })
    ctx.effect(() => async () => {
      this.disposed = true
      await this.release()
    })
  }
  get summary() {
    return {
      model: this.model,
      messages: this.messages.length,
      pending: !!this.pending,
      hasError: !!this.error,
    }
  }
  get view() {
    return {
      model: this.model,
      messages: this.messages.map(m => ({ ...m })),
      pending: this.pending,
      error: this.error,
    }
  }
  get session() {
    return this.handle?.agent.session
  }
  get items(): TodoItem[] | null {
    if (!this.session) return null
    const todos = this.host.sessionProjections.getProjections(this.session, ['todos']).values.todos
    return todos?.map(({ content, status }) => ({ content, status })) ?? null
  }
  private publishTodos() {
    try {
      this.host.emit(this.scope, 'todo/write', { todos: this.items ?? [] })
    } catch (e) {
      console.error('Todo projection listener failed', e)
    }
  }
  private changed() {
    try {
      this.host.emit(this.scope, 'conversation/changed')
    } catch (e) {
      console.error('Conversation listener failed', e)
    }
  }
  private async release() {
    this.epoch++
    const threads = [...this.threads.values()]
    this.threads.clear()
    this.current = this.blank = freshThread()
    for (const thread of threads) {
      thread.finish?.()
      const handle = thread.handle
      if (!handle) continue
      this.owners.delete(handle.agent)
      if (handle.agent.status === 'running') handle.agent.cancel({ kind: 'user' })
      await handle.dispose()
    }
  }
  async reset() {
    if (this.disposed) return rejected('inactive')
    const cleanup = this.release()
    this.host.emit(this.scope, 'conversation/reset')
    this.changed()
    await cleanup
  }
  send(value = '') {
    return this.submit(this.current, value)
  }
  private async submit(thread: Thread, value: string, peer?: object, offer?: (value: unknown) => void) {
    const content = value.trim()
    if (!content || thread.pending || this.disposed || thread.handle?.agent.status === 'running')
      return rejected('busy')
    const route = thread.route ?? this.route()
    if (!route) return rejected('missing-model')
    if (content.length > 16000) return rejected('invalid')
    const epoch = this.epoch
    thread.turn = randomUUID()
    thread.pending = content
    thread.error = ''
    thread.stopped = false
    thread.title ||= Array.from(
      content
        .replace(/^\/todo\s+/, '')
        .replace(/\s+/g, ' ')
        .split(/[。？！?\n]/)[0] || content,
    )
      .slice(0, 32)
      .join('')
    this.threads.delete(thread.key)
    this.threads.set(thread.key, thread)
    try {
      if (this.current === thread) this.host.emit(this.scope, 'conversation/turn-start')
      this.changed()
      if (!thread.handle) {
        const handle = await this.openThread(thread, route)
        if (epoch !== this.epoch) {
          await handle.dispose()
          return rejected('cancelled')
        }
        thread.route = route
        thread.handle = handle
        this.owners.set(handle.agent, thread)
        if (thread.stopped) throw Error('Stopped before followup')
      }
      const agent = thread.handle.agent
      await this.cards?.begin(agent, peer)
      if (epoch !== this.epoch || thread.stopped) throw Error('Cancelled')
      const start = agent.session.seq
      const idle = new Promise<void>((resolve) => {
        thread.finish = resolve
      })
      agent.followup(
        createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: content }] }),
      )
      await idle
      if (epoch !== this.epoch) return rejected('cancelled')
      const events = agent.session.snapshotEvents()
      const end = events.filter(e => e.type === 'turn/end').at(-1)
      if (thread.stopped || !end || end.seq < start || end.data.reason.kind !== 'completed')
        throw Error('Turn did not complete')
      const last = events.findLast(e => e.type === 'assistant/message')
      if (last?.type === 'assistant/message' && last.seq >= start && last.data.turn === end.data.turn)
        offer?.(this.cards?.end(agent, last.data.message.id, peer))
      thread.messages = transcript(agent, this.cards)
      await this.journal?.flush()
    } catch {
      if (epoch !== this.epoch) return rejected('cancelled')
      thread.error = thread.stopped ? '已停止生成' : 'DSH 未能完成本轮请求，请检查模型或工具状态。'
    } finally {
      if (epoch === this.epoch) {
        if (thread.handle) this.cards?.end(thread.handle.agent)
        thread.pending = ''
        thread.turn = undefined
        thread.finish = undefined
        this.changed()
      }
    }
    if (thread.error) return rejected(thread.stopped ? 'cancelled' : 'failed')
  }
}

export class HarnessTodos extends Service {
  static inject = ['conversation', 'sessionProjections']
  private readonly source: ConversationPort
  constructor(ctx: Context) {
    super(ctx, 'todos')
    this.source = ctx.conversation
  }
  get items() {
    return this.source.items ?? null
  }
}
