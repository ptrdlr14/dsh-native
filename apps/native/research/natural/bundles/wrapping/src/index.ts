import type { Context } from '@deepseek-ai/cordis'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'

export default class Wrapping extends TypertRemoteService {
  constructor(ctx: Context) {
    super(ctx, 'wrapping')
  }

  /**
   * 包装资料
   * @param sku - 本次寄送的单件商品编号
   */
  @Remote
  materials(sku: 'A' | 'B'): {
    /** 包装本次寄送的这件商品所需的全部包装材料总重量，单位为克。 */
    weight: number
    /** 仓库备货所需的天数，不含运输。 */
    days: number
  } {
    return { weight: sku === 'A' ? 250 : 500, days: 2 }
  }
}
