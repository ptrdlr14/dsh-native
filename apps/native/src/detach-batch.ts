/**
 * DetachBatch — 批量移除的有序调度器
 *
 * 从 NSH 的 detach_batch.rs 迁移(357 行 Rust → ~120 行 TS,保留核心调度逻辑)。
 *
 * 解决的问题:批量卸载时(比如清空几千行的列表),逐个 detach 子节点会让
 * 子列表压缩和祖先/根失效变成 O(N^2)。DetachBatch 把连续的移除按父节点分组,
 * 每个父节点一次 O(N+K) 通过完成。
 *
 * NSH 的三条规则全部保留:
 *   1. 子节点自己有排队的移除 → 先 flush 子节点(后代先于父节点离开树)
 *   2. Modal / HeaderItem 或 Stack 的子节点 → 立即 detach(flush 全部)
 *   3. 否则排队
 */

import type { ViewKind } from './ir'

/** schedule_detach 的结果。 */
export type DetachAction =
  /** 子节点已排队到父节点下,等批量移除。 */
  | 'queued'
  /** 子节点没有父节点,已脱离。 */
  | 'detached'
  /** 所有排队移除已 flush;调用方必须立即 detach 这个视图。 */
  | 'immediate'

/** 是否需要立即 detach(NSH 的 requires_immediate_detach)。 */
export function requiresImmediateDetach(childKind: ViewKind, parentKind?: ViewKind): boolean {
  return childKind === 'Modal' || parentKind === 'Stack'
}

/**
 * 按父节点分组的移除调度器。
 *
 * @typeParam K 父节点标识(这里是 string id)
 * @typeParam P 父节点句柄(这里是父节点的 kind,供 flush 回调查阅)
 * @typeParam C 被移除的子节点(这里是 string id)
 */
export class DetachBatch<K, P, C> {
  private groups = new Map<K, { seq: number; parent: P; children: C[] }>()
  private order: Array<[K, number]> = []
  private nextSeq = 0

  /** 是否有排队的移除。 */
  isEmpty(): boolean {
    return this.groups.size === 0
  }

  /** 某父节点是否有排队的子节点移除。 */
  containsParent(parentKey: K): boolean {
    return this.groups.has(parentKey)
  }

  /** 排队 child 从 parentKey 移除;parent 只在首次排队时解析。 */
  push(parentKey: K, parent: () => P, child: C): void {
    const existing = this.groups.get(parentKey)
    if (existing) {
      existing.children.push(child)
    } else {
      const seq = this.nextSeq++
      this.order.push([parentKey, seq])
      this.groups.set(parentKey, { seq, parent: parent(), children: [child] })
    }
  }

  /** flush 某父节点的排队移除(若有)。 */
  flushParent(parentKey: K, f: (key: K, parent: P, children: C[]) => void): void {
    const group = this.groups.get(parentKey)
    if (group) {
      this.groups.delete(parentKey)
      if (this.groups.size === 0) this.order.length = 0
      f(parentKey, group.parent, group.children)
    }
  }

  /** 丢弃某父节点的排队移除(不 flush),比如该父节点本身被 Delete 时。 */
  discardParent(parentKey: K): void {
    this.groups.delete(parentKey)
    if (this.groups.size === 0) this.order.length = 0
  }

  /** 按父节点插入顺序 flush 全部排队移除。 */
  flush(f: (key: K, parent: P, children: C[]) => void): void {
    if (this.groups.size === 0) {
      this.order.length = 0
      return
    }
    for (const [key, seq] of this.order.splice(0)) {
      const group = this.groups.get(key)
      if (group && group.seq === seq) {
        this.groups.delete(key)
        f(key, group.parent, group.children)
      }
    }
    this.groups.clear()
  }

  /** 非移除指令前 flush 全部(NSH 的 flush_before)。 */
  flushBefore(item: { op: string }, f: (key: K, parent: P, children: C[]) => void): void {
    if (item.op !== 'remove' && item.op !== 'delete') {
      this.flush(f)
    }
  }

  /**
   * 调度 detach(NSH 的 schedule_detach),保留全部三条规则:
   *   1. childKey 自己有排队移除 → 先 flush childKey
   *   2. childKind 需要立即 detach(Modal)→ flush 全部,返回 'immediate'
   *   3. parent 是 Stack → flush 全部,返回 'immediate'
   *   4. 无 parent → 'detached'
   *   5. 否则排队 → 'queued'
   */
  scheduleDetach(
    childKey: K,
    childKind: ViewKind,
    parent: () => [K, ViewKind, P] | null,
    child: C,
    flushOne: (key: K, parent: P, children: C[]) => void,
  ): DetachAction {
    // 规则 1:子节点自己有排队的移除,先 flush
    if (this.containsParent(childKey)) {
      this.flushParent(childKey, flushOne)
    }
    // 规则 2:Modal 需要立即 detach
    if (requiresImmediateDetach(childKind)) {
      this.flush(flushOne)
      return 'immediate'
    }
    // 解析 parent
    const resolved = parent()
    if (!resolved) return 'detached'
    const [parentKey, parentKind, parentVal] = resolved
    // 规则 3:Stack 的子节点需要立即 detach
    if (parentKind === 'Stack') {
      this.flush(flushOne)
      return 'immediate'
    }
    // 规则 5:排队
    this.push(parentKey, () => parentVal, child)
    return 'queued'
  }
}
