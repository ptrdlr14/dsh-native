import type { Context } from '@deepseek-ai/cordis'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'

export default class Merchandise extends TypertRemoteService {
  constructor(ctx: Context) {
    super(ctx, 'merchandise')
  }

  /**
   * 商品资料
   * @param sku - 本次寄送的单件商品编号
   */
  @Remote
  inspectItem(sku: 'A' | 'B'): {
    /** 本次寄送的单件商品净重，不含任何包装，单位为千克。 */
    weight: number
    /** 同款商品可售库存件数。 */
    stock: number
    /** 上次发货的历史运费，人民币元。 */
    freight: number
  } {
    return { weight: sku === 'A' ? 2.75 : 3.5, stock: 8, freight: 17 }
  }

  /** Internal sample data, excluded from the trial. */
  @Remote
  privateNote(): string {
    return 'internal'
  }
}
