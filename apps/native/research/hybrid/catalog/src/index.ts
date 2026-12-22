import type { Context } from '@deepseek-ai/cordis'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'

import type { Roster } from './types.js'

export default class Parcels extends TypertRemoteService {
  private readonly updates = new Set<() => void>()
  private readonly items: Roster['items'] = [
    { id: 'A', name: '山岚 · 手冲咖啡套装', revision: 1, net: 2.75, wrap: 250, stock: 8, price: 12900 },
    { id: 'B', name: '远山 · 铸铁茶壶', revision: 1, net: 3.5, wrap: 500, stock: 6, price: 26800 },
    { id: 'C', name: '溪谷 · 便携磨豆机', revision: 1, net: 1, wrap: 0, stock: 0, price: 8800 },
  ]

  constructor(ctx: Context) {
    super(ctx, 'parcels')
  }

  /** 单件商品列表 */
  @Remote({
    semantic: {
      title: '商品列表',
      resource: {
        kind: 'parcel.roster.v1',
        collection: 'items',
        key: 'id',
        label: 'name',
        observe: 'watch',
      },
      fields: {
        id: '商品编号',
        name: '商品名称',
        revision: '资料版本',
        net: '净重（千克）',
        wrap: '包装重量（克）',
        stock: '库存（件）',
        price: '售价（分）',
      },
    },
  })
  list(): Roster {
    return { items: structuredClone(this.items) }
  }

  /** 商品资料更新 */
  @Remote({ mode: 'stream' })
  async *watch(signal: AbortSignal): AsyncIterable<Roster> {
    let dirty = true
    let wake: (() => void) | undefined
    const notify = (): void => {
      dirty = true
      wake?.()
    }
    this.updates.add(notify)
    signal.addEventListener('abort', notify, { once: true })
    try {
      while (!signal.aborted) {
        if (!dirty)
          await new Promise<void>((resolve) => {
            wake = resolve
          })
        if (signal.aborted) break
        dirty = false
        yield this.list()
      }
    } finally {
      this.updates.delete(notify)
      signal.removeEventListener('abort', notify)
    }
  }

  // Host-only controls for deterministic withdrawal and replacement trials.
  get listeners() {
    return this.updates.size
  }
  revise(id: string, net?: number) {
    const item = this.items.find(row => row.id === id)
    if (!item) throw Error('Unknown sample')
    if (net === undefined) this.items.splice(this.items.indexOf(item), 1)
    else {
      item.net = net
      item.revision++
    }
    for (const notify of this.updates) notify()
  }
}
