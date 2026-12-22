/**
 * @cordis-ui-native — 渲染后端契约
 *
 * 从 NSH 的 MountSink trait 迁移:一个必需方法 + 可选能力查询(默认 false)。
 * 后端通过 Cordis 服务 `uiSink` 提供;一个 surface 一个 sink。
 */

import type { MountBatch } from './ir'

/** 渲染后端契约。 */
export interface MountSink {
  viewport?(): { width: number; height: number }
  /** 必需:每个 commit 调一次,按序应用。 */
  submit(batch: MountBatch): void

  /** 可选:是否需要逻辑树顺序(终端焦点遍历)。默认 false。 */
  needsTreeOrder?(): boolean

  /** 可选:是否需要控件内部状态(终端高亮选项)。默认 false。 */
  needsProjectedStates?(): boolean

  /** 可选:是否需要布局 frame 指令(有布局引擎的后端)。默认 false。 */
  needsLayout?(): boolean
}

/** 能力查询的统一读取(处理可选方法缺省)。 */
export function sinkNeedsLayout(sink: MountSink): boolean {
  return sink.needsLayout?.() ?? false
}

/** 能力查询的统一读取(处理可选方法缺省)。 */
export function sinkNeedsTreeOrder(sink: MountSink): boolean {
  return sink.needsTreeOrder?.() ?? false
}

export function sinkNeedsProjectedStates(sink: MountSink): boolean {
  return sink.needsProjectedStates?.() ?? false
}
