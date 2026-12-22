import type { Context } from '@deepseek-ai/cordis'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'

export default class DeliveryPreview extends TypertRemoteService {
  constructor(ctx: Context) {
    super(ctx, 'deliveryPreview')
  }

  /**
   * 本次寄送的配送费用预览
   * @param fee - 本次运费试算返回的运费合计，单位为人民币分。
   * @param days - 本次运费试算返回的预计天数，单位为天。
   */
  @Remote
  preview(fee: number, days: number): { summary: string } {
    if (!Number.isSafeInteger(fee) || fee < 0 || !Number.isSafeInteger(days) || days <= 0)
      throw Error('Invalid preview')
    return { summary: `运费 ${fee} 分，预计 ${days} 天` }
  }
}
