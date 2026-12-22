import type { Context } from '@deepseek-ai/cordis'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'

/** A local example tariff. No requests are sent to a carrier. */
export class Shipping extends TypertRemoteService {
  constructor(ctx: Context) {
    super(ctx, 'shipping')
  }

  /**
   * 运费试算
   * @param weight - 包裹重量（公斤）
   * @param speed - 配送方式
   * @param insured - 是否保价
   * @returns 本次报价及各项费用
   */
  @Remote
  quote(weight: number, speed: '标准' | '加急', insured: boolean): {
    /** 运费合计（元） */
    total: number
    /** 预计天数 */
    days: number
    /** 费用明细 */
    charges: {
      /** 项目 */
      label: string
      /** 金额（元） */
      amount: number
    }[]
  } {
    if (!Number.isFinite(weight) || weight <= 0 || weight > 100) throw Error('Weight out of range')
    // This tariff accepts whole grams. Multiplication alone can round a valid weight.
    const grams = Math.round(weight * 1000)
    if (grams / 1000 !== weight) throw Error('Weight must resolve to whole grams')
    const charges = [
      { label: '首重', amount: 8 },
      { label: '续重', amount: Math.ceil((grams - 1000) / 1000) * 3 },
      { label: '加急', amount: speed === '加急' ? 6 : 0 },
      { label: '保价', amount: insured ? 2 : 0 },
    ]
    return { total: charges.reduce((sum, item) => sum + item.amount, 0), days: speed === '标准' ? 3 : 1, charges }
  }

  /** Internal diagnostics. */
  @Remote
  diagnostics(): string {
    return 'local'
  }
}

export default Shipping
