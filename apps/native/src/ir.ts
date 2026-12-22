/**
 * @cordis-ui-native — 平台无关的渲染指令 IR
 *
 * 从 NSH 的 MountItem 迁移(v0.2:词汇表对齐 NSH,增量语义对齐 NSH 的 shadow tree)。
 *
 * 关键设计(NSH 验证过的):
 *   - IR 天然是增量的:core 维护 shadow tree,diff 出变化,只发变更指令。
 *     后端不需要幂等,收到的全是要执行的。
 *   - Remove 和 Delete 分离:Remove 从父视图脱离但保留,Delete 销毁。
 *   - 指令必须按序应用:Insert 引用 preceding items 创建的视图。
 */

/** 语义视图类型(NSH 的 ViewKind,先收敛到 8 个)。 */
export type ViewKind = 'View' | 'Text' | 'Image' | 'Scroll' | 'Input' | 'Stack' | 'Modal' | 'Native'

/** 一条渲染指令(对齐 NSH 的 MountItem 变体)。 */
export type MountItem =
  /** 创建视图,初始 detached 不可见。 */
  | { op: 'create'; id: string; kind: ViewKind }
  /** 插入/移动 child 到 parent,before 指定兄弟(无则追加)。 */
  | { op: 'insert'; parent: string; child: string; before?: string }
  /** 从父视图脱离,保留视图本身。 */
  | { op: 'remove'; id: string }
  /** 销毁视图。 */
  | { op: 'delete'; id: string }
  /** 设置文本内容。 */
  | { op: 'text'; id: string; text: string }
  /** 设置视觉样式。 */
  | { op: 'style'; id: string; style: Record<string, unknown> }
  /** 设置帧(布局结果)。 */
  | { op: 'frame'; id: string; frame: { x: number; y: number; w: number; h: number } }
  /** 逻辑树顺序(终端焦点遍历用,与绘制顺序无关)。 */
  | { op: 'treeOrder'; order: string[] }
  /** 绑定事件处理器(交互回传):后端把真实事件接到这些回调。 */
  | { op: 'events'; id: string; handlers: EventHandlers }

/** 事件处理器:后端在真实事件触发时调用。 */
export type ActionResult = { accepted: true } | { accepted: false; reason: string }
export type ActionReturn = void | ActionResult | Promise<void | ActionResult>
export interface EventHandlers {
  click?: (value?: string) => ActionReturn
  input?: (value: string) => ActionReturn
}

/** 一次 commit 的指令批(按序应用)。 */
export interface MountBatch {
  reset?: boolean
  revision?: number
  items: MountItem[]
}

/** 根容器 id(NSH 用 ROOT_ID 常量表达"根是共享契约")。 */
export const ROOT_ID = 'root'

/** 空批。 */
export const EMPTY_BATCH: MountBatch = { items: [] }

/** 判断指令是否是移除类(Remove / Delete),NSH 的 is_removal。 */
export function isRemoval(item: MountItem): boolean {
  return item.op === 'remove' || item.op === 'delete'
}
