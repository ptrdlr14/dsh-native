import type { Context } from '@deepseek-ai/cordis'
import { Remote, TypertRemoteService, type RemoteInvocation } from '@deepseek-ai/dsh-typert-protocol'

declare module '@deepseek-ai/cordis' {
  interface Context {
    linkedTrial: {
      read(
        invocation: RemoteInvocation,
        selection: { sku: string; speed: string; insured: boolean },
      ): Promise<{ weight: number; summary: string }>
    }
  }
}

export default class LinkedQuote extends TypertRemoteService {
  static inject = ['linkedTrial', 'merchandise', 'wrapping', 'shipping', 'deliveryPreview']

  constructor(ctx: Context) {
    super(ctx, 'linkedQuote')
  }

  /**
   * 配送联算
   * @param sku - 商品编号
   * @param speed - 配送方式
   * @param insured - 是否保价
   */
  @Remote
  async calculate(
    sku: 'A' | 'B',
    speed: '标准' | '加急',
    insured: boolean,
  ): Promise<{
    /** 包裹总重（公斤） */
    weight: number
    /** 配送预览 */
    summary: string
  }> {
    const invocation = this.ctx.invocation
    if (!invocation) throw Error('Missing caller')
    return this.ctx.linkedTrial.read(invocation, { sku, speed, insured })
  }
}
