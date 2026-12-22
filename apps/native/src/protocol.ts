import type { MountItem, EventHandlers } from './ir'

export type WireItem =
  | Exclude<MountItem, { op: 'events' }>
  | { op: 'events'; id: string; subscriptions: (keyof EventHandlers)[] }
export interface Packet {
  type: 'snapshot' | 'delta'
  revision: number
  items: WireItem[]
}
export interface Action {
  type: 'event'
  requestId: number
  revision: number
  id: string
  event: keyof EventHandlers
  value?: string
}

export type Receipt = { type: 'result'; requestId: number } & import('./ir').ActionResult

export function encode(item: MountItem): WireItem {
  if (item.op !== 'events') return item
  const subscriptions = (['click', 'input'] as const).filter(key => !!item.handlers[key])
  return { op: 'events', id: item.id, subscriptions }
}
export function decode(
  item: WireItem,
  emit: (id: string, event: keyof EventHandlers, value?: string) => import('./ir').ActionReturn,
): MountItem {
  if (item.op !== 'events') return item
  const handlers: EventHandlers = {}
  if (item.subscriptions.includes('click')) handlers.click = value => emit(item.id, 'click', value)
  if (item.subscriptions.includes('input')) handlers.input = value => emit(item.id, 'input', value)
  return { op: 'events', id: item.id, handlers }
}
