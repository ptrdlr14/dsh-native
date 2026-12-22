/** Observation state for a single authorized session. */
import { setImmediate as nextTurn } from 'node:timers/promises'
import type { SemanticFrame, SemanticResult } from './runtime.ts'

interface Cursor {
  seq: number
  ready: boolean
  accepted: boolean
}

/** One cancellable Gateway stream shared by the cursors of one binding. */
export class ResourceFeed {
  private readonly controller = new AbortController()
  private readonly opened = Promise.withResolvers<void>()
  private readonly signal: AbortSignal
  private readonly cursors = new Map<string, Cursor>()
  private readonly deadline: NodeJS.Timeout
  private serialized?: string
  private reason?: string

  constructor(
    lifetime: AbortSignal,
    private readonly stream: (signal: AbortSignal) => AsyncIterable<unknown>,
    private readonly valid: () => boolean,
    private readonly notify: (frame: SemanticFrame) => void,
    private readonly remove: (subscription: string) => void,
    private readonly releaseFeed: () => void,
  ) {
    this.signal = AbortSignal.any([lifetime, this.controller.signal])
    this.signal.addEventListener('abort', () => { this.finish('retired') }, { once: true })
    this.deadline = setTimeout(() => { this.finish('timeout') }, 10000)
    this.deadline.unref()
  }

  /**
   * Join the shared stream with a new, independently numbered cursor.
   * @param subscription - unique ID allocated by the owning session.
   * @returns the current snapshot at sequence zero or a refusal if it retired while opening.
   */
  async subscribe(subscription: string): Promise<SemanticResult> {
    const cursor = { seq: 0, ready: false, accepted: false }
    this.cursors.set(subscription, cursor)
    if (this.cursors.size === 1) void this.consume()
    await this.opened.promise
    if (this.reason || !this.valid() || !this.cursors.has(subscription) || this.serialized === undefined) {
      this.release(subscription)
      return { ok: false, error: 'unavailable' }
    }
    const baseline = this.serialized
    // The response must arrive before updates, even for a late joiner.
    cursor.accepted = true
    setImmediate(() => {
      if (!this.cursors.has(subscription)) return
      cursor.ready = true
      if (this.reason || !this.valid()) this.end(subscription, cursor)
      else if (this.serialized !== baseline) this.update(subscription, cursor)
    })
    return { ok: true, data: { subscription, seq: 0, value: JSON.parse(baseline) as unknown } }
  }

  /**
   * Drop one cursor and abort the upstream stream after the last release.
   * @param subscription - ID of the cursor to stop.
   */
  release(subscription: string): void {
    this.cursors.delete(subscription)
    this.remove(subscription)
    if (this.cursors.size === 0) this.finish('released')
  }

  private update(subscription: string, cursor: Cursor): void {
    if (this.serialized === undefined) return
    this.notify({ type: 'update', subscription, seq: ++cursor.seq, value: JSON.parse(this.serialized) })
  }

  private async consume(): Promise<void> {
    try {
      for await (const snapshot of this.stream(this.signal)) {
        if (this.reason || !this.valid()) break
        const serialized = JSON.stringify(snapshot)
        if (serialized === this.serialized) continue
        this.serialized = serialized
        clearTimeout(this.deadline)
        this.opened.resolve()
        for (const [id, cursor] of this.cursors) {
          if (cursor.ready && this.valid()) this.update(id, cursor)
        }
        await nextTurn()
      }
      this.finish('ended')
    } catch {
      this.finish(this.signal.aborted ? 'retired' : 'unavailable')
    }
  }

  private end(subscription: string, cursor: Cursor): void {
    this.cursors.delete(subscription)
    this.remove(subscription)
    if (cursor.ready) this.notify({ type: 'end', subscription, reason: this.reason ?? 'retired' })
  }

  private finish(reason: string): void {
    if (this.reason) return
    this.reason = reason
    this.releaseFeed()
    clearTimeout(this.deadline)
    this.controller.abort()
    this.opened.resolve()
    for (const [id, cursor] of this.cursors) {
      if (!cursor.accepted || cursor.ready) this.end(id, cursor)
    }
    delete this.serialized
  }
}
