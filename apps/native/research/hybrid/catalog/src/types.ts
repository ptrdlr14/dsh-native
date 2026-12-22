export interface Roster {
  items: {
    /** 商品编号 */
    id: string
    /** 商品名称 */
    name: string
    /** 商品资料修订号，资料修改时递增 */
    revision: number
    /** 单件商品净重，不含任何包装，单位为千克 */
    net: number
    /** 此件商品寄送所需的全部包装材料总重，单位为克 */
    wrap: number
    /** 可售库存件数 */
    stock: number
    /** 商品售价，人民币分 */
    price: number
  }[]
}
