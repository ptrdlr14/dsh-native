import { active } from './lifecycle.ts'
import type { Context } from '@deepseek-ai/cordis'
import type { EventHandlers, ActionResult } from './ir'

export interface ActionOwner {
  token: symbol
  owner: Context
  node: { events?: EventHandlers; style?: Record<string, unknown> }
  handlers?: EventHandlers
}
export const rejected = (reason: string): ActionResult => ({ accepted: false, reason })

/** Local DOM callbacks, saved references and wire events share this guard. */
export class ActionDispatcher {
  constructor(privateLookup: (id: string) => ActionOwner | undefined) {
    this.lookup = privateLookup
  }
  private readonly lookup: (id: string) => ActionOwner | undefined

  bind(id: string, token: symbol, handlers: EventHandlers, old?: ActionOwner) {
    const result: EventHandlers = {}
    for (const key of ['click', 'input'] as const) {
      const fn = handlers[key]
      if (!fn) continue
      if (
        old?.token === token &&
        old.node.events?.[key] &&
        (old.handlers?.[key] === fn || old.node.events[key] === fn)
      ) {
        result[key] = old.node.events[key] as typeof result.click
        continue
      }
      const guarded = async (value?: string): Promise<ActionResult> => {
        const current = this.lookup(id)
        if (!current || current.token !== token || current.node.events?.[key] !== guarded)
          return rejected('retired')
        if (!active(current.owner)) return rejected('inactive')
        if (current.node.style?.disabled) return rejected('disabled')
        if (key === 'input' && typeof value !== 'string') return rejected('invalid')
        try {
          const outcome = await (key === 'input'
            ? handlers.input?.(value ?? '')
            : handlers.click?.(value))
          return outcome ?? { accepted: true }
        } catch (err) {
          console.error('UI action failed', id, key, err)
          return rejected('failed')
        }
      }
      result[key] = guarded
    }
    return result
  }

  async dispatch(id: string, key: keyof EventHandlers, value?: string): Promise<ActionResult> {
    const handlers = this.lookup(id)?.node.events
    if (!handlers?.[key]) return rejected('missing')
    if (key === 'input' && typeof value !== 'string') return rejected('invalid')
    return (
      (await (key === 'input' ? handlers.input?.(value ?? '') : handlers.click?.(value))) ?? {
        accepted: true,
      }
    )
  }
}
