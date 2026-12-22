// Deliberately a Host-only DSH bundle. No UI imports, network, subprocess or disk permissions.
export const name = 'native-library-host'
const records = [
  ['plugins','插件开发','Cordis 生命周期','先声明依赖。插件退出时，运行时撤销该实例登记的效应。'],
  ['plugins','插件开发','原生适配器','提供者就绪后再装配页面。适配器可以独立更新，无须改动服务。'],
  ['render','渲染协议','快照与增量','初次连接接收快照。连接版本不连续时，重新获取完整状态。'],
  ['render','渲染协议','动作回执','按请求编号确认结果，仅清除已受理且没有再次编辑的草稿。'],
]
export function apply(ctx) {
  ctx.provide('nativeLibrary', {
    version:'1.0.0',
    list(){return records.map(([key,category,title,body])=>({key,category,title,body}))},
  })
}
