/**
 * @cordis-ui-native — 最小 flexbox 布局引擎(纯 TS,无平台依赖)
 *
 * NSH 用 Taffy;这里写一个 mini 版:column/row flex + padding + gap + 固定尺寸,
 * 够让 UI "有形状"。frame 指令由此产出。
 *
 * 模型:每个节点是一个 box,有 kind/text/style/children。
 * 布局:root 撑满容器,子节点按 flex 方向排列。
 */

import type { ViewKind } from './ir'

/** 布局输入:一棵组件树。 */
export interface LayoutNode {
  id: string
  kind: ViewKind
  text?: string
  style?: Record<string, unknown>
  children?: string[]
}

/** 布局输出:frame(id → 矩形)。 */
export interface Frame {
  x: number
  y: number
  w: number
  h: number
}

export interface LayoutResult {
  frames: Map<string, Frame>
}

/** 数值样式读取(带默认)。 */
function num(style: Record<string, unknown> | undefined, key: string, def: number): number {
  const v = style?.[key]
  return typeof v === 'number' ? v : def
}

function str(style: Record<string, unknown> | undefined, key: string, def: string): string {
  const v = style?.[key]
  return typeof v === 'string' ? v : def
}

/** 估算文本尺寸(无真实排版,按字符宽估算)。 */
function measureText(text: string, fontSize: number): { w: number; h: number } {
  const lines = text.split('\n')
  const charW = fontSize * 0.6
  const maxChars = Math.max(...lines.map(l => l.length), 1)
  return { w: maxChars * charW, h: lines.length * fontSize * 1.4 }
}

/**
 * 布局一棵树。
 *
 * @param nodes id → 节点
 * @param rootId 根节点 id
 * @param width 容器宽度
 * @param height 容器高度
 */
export function layout(
  nodes: Map<string, LayoutNode>,
  rootId: string,
  width: number,
  height: number,
): LayoutResult {
  const frames = new Map<string, Frame>()

  /** 估算子树基础宽(flex 预计算用):固定宽优先,否则 padding + max(文本宽, 子元素宽之和)。 */
  function estimateBaseWidth(node: LayoutNode): number {
    const style = node.style
    if (style && typeof style['width'] === 'number') return style['width']
    const padding = num(style, 'padding', 0)
    const gap = num(style, 'gap', 0)
    let w = padding * 2
    if (node.text) {
      const fs = num(style, 'fontSize', 14)
      w = Math.max(w, measureText(node.text, fs).w)
    }
    for (const cid of node.children ?? []) {
      const c = nodes.get(cid)
      if (c) w += estimateBaseWidth(c) + gap
    }
    return w
  }

  function layoutNode(id: string, x: number, y: number, w: number, _h: number): void {
    const node = nodes.get(id)
    if (!node) return

    const style = node.style
    const padding = num(style, 'padding', 0)
    const gap = num(style, 'gap', 0)
    const dir = str(style, 'flexDirection', 'column') === 'row' ? 'row' : 'column'

    // 尺寸语义(正确的 flexbox):
    //   宽:指定了用指定值;没指定则撑满父内容宽(w)。
    //   高:指定了用指定值;没指定则按内容算(文本/子节点之和 + padding),
    //       不跟父高取 max —— 否则子元素会层层撑爆。
    const hasW = style && typeof style['width'] === 'number'
    const hasH = style && typeof style['height'] === 'number'
    // w=0 表示"按内容算宽"(row 子元素用);否则撑满父内容宽
    const contentMode = w === 0
    let bw = hasW ? (style['width'] as number) : contentMode ? 0 : w

    const childIds = node.children ?? []
    let bh: number
    // Scroll 容器:没指定高时给一个默认高度(否则内容撑爆,无法滚动)
    const isScroll = node.kind === 'Scroll'
    if (hasH) {
      bh = style['height'] as number
    } else if (isScroll) {
      bh = 300 // Scroll 默认高度
    } else {
      // 高度按内容算
      let contentH = padding * 2
      if (node.text) {
        const fs = num(style, 'fontSize', 14)
        const m = measureText(node.text, fs)
        contentH = Math.max(contentH, m.h)
      }
      for (const cid of childIds) {
        const cf = frames.get(cid)
        contentH += (cf ? cf.h : 0) + gap
      }
      bh = contentH
    }

    // 内容宽模式:按文本/子节点算宽(row 子元素用)
    if (contentMode && !hasW) {
      let contentW = padding * 2
      if (node.text) {
        const fs = num(style, 'fontSize', 14)
        const m = measureText(node.text, fs)
        contentW = Math.max(contentW, m.w)
      }
      for (const cid of childIds) {
        const cf = frames.get(cid)
        contentW += (cf ? cf.w : 0) + gap
      }
      bw = contentW
    }

    frames.set(id, { x, y, w: bw, h: bh })

    // 排布子节点:子元素可用宽 = 父内容宽(bw - padding*2),可用高 = 父内容高
    const innerW = bw - padding * 2
    const innerH = bh - padding * 2
    let cx = x + padding
    let cy = y + padding

    // flex-grow(row):有 flexGrow 子元素时,先算非 grow 子元素基础宽,
    // 剩余空间平分给 grow 子元素(sidebar 固定宽 + main 填充剩余的场景)
    const hasGrow =
      dir === 'row' &&
      childIds.some((cid) => {
        const c = nodes.get(cid)
        return !!c && num(c.style, 'flexGrow', 0) > 0
      })

    if (hasGrow) {
      const growIds = new Set(
        childIds.filter((cid) => {
          const c = nodes.get(cid)
          return !!c && num(c.style, 'flexGrow', 0) > 0
        }),
      )
      let fixedSum = 0
      for (const cid of childIds) {
        if (growIds.has(cid)) continue
        const c = nodes.get(cid)
        if (c) fixedSum += estimateBaseWidth(c)
      }
      const totalGap = gap * Math.max(0, childIds.length - 1)
      const remaining = Math.max(0, innerW - fixedSum - totalGap)
      const growW = growIds.size > 0 ? remaining / growIds.size : 0

      for (const cid of childIds) {
        const child = nodes.get(cid)
        if (!child) continue
        const cw = growIds.has(cid) ? growW : estimateBaseWidth(child)
        layoutNode(cid, cx, cy, cw, innerH)
        cx += (frames.get(cid)?.w ?? cw) + gap
      }
    } else {
      for (const cid of childIds) {
        const child = nodes.get(cid)
        if (!child) continue
        // 子元素没指定宽时,撑满父内容宽;没指定高时,按内容算(下面 layoutNode 处理)
        const childHasW = child.style && typeof child.style['width'] === 'number'
        // column:子元素撑满父内容宽;row:子元素传 0 触发内容宽模式(按内容算宽)
        const cw = childHasW ? (child.style?.['width'] as number) : dir === 'column' ? innerW : 0
        if (dir === 'column') {
          layoutNode(cid, cx, cy, cw, innerH)
          cy += (frames.get(cid)?.h ?? 0) + gap
        } else {
          layoutNode(cid, cx, cy, cw, innerH)
          cx += (frames.get(cid)?.w ?? 0) + gap
        }
      }
    }
  }

  layoutNode(rootId, 0, 0, width, height)
  return { frames }
}
