# tasks.v1 · 跨来源任务契约

[任务组合工作台与可选的 task-due.v1 日期能力](STUDIO.md)

一个来源是一份当前观察者有权读取的语义集合。看板按授权目录中的 implements 发现 tasks.v1，按 ref 订阅，按当前 subject 内的操作契约 ID 和版本解析移动动作。它不导入任何业务插件。代码见 [通用消费者](board.mjs)、[独立页面](board.html)、[注册函数](task-list.mjs)。

## 开发环境

在 native-ui 工作树启动 `pnpm native`。首次打开 `/semantic/workspace/` 或 `/semantic/board/` 后，按页面提示从本机 CLI 批准配对。启动时不会自动挂载示例。可用已配置模型通过 /todo 创建会话任务。以下命令需在同一 Fork 根目录运行，非默认端口先设置 NATIVE_PORT。

```sh
pnpm semantic example load projects
pnpm semantic example load checks
pnpm semantic example status checks
pnpm semantic example unload projects
pnpm semantic example load projects
pnpm run test:board
```

两个固定示例的装卸只接受持有本机工作区凭据的非浏览器 CLI 请求。没有网络包下载或自选代码执行。只有本地开发实例提供这些控制。生产构建输出静态页面，配对和 WebSocket 仍要求连接宿主服务。

## 数据和绑定

- 可见的 read 描述符通过 implements 声明 tasks.v1，tasks.titleField 指出 items 元素中用于显示标题的属性。每次通知以完整 items 数组替换。status 取 pending、in_progress、completed。context 可选，只显示当前观察者有权读到的补充说明。
- 只读列表可以没有 ID 或单项操作。DSH Todo 的 titleField 是 content，保留原有投影结构。模型的整表写入不代表浏览器有单条修改权。progress 观察者的摘要不含本契约。
- 可写来源提供 tasks.move 的 id 和 version，操作契约的 effect 为 task-transition。每行包含来源内唯一 id、非负整数 revision 及当前允许的 moves 数组。行身份是本次来源 ref 与 id 的组合。禁止按文案去重或按数组下标写回。
- invoke 传递目标动作的 ref 和严格对象 {id,revision,status}。宿主重新查询行、检查版本、检查状态边，再委托业务服务。持久化层仍要在提交时重新检查版本，异步实现也应检查 signal。不会把一张卡片转移到另一来源。
- 读与写引用均按 Peer 和激活代次隔离。来源撤回、动作变更、授权收窄后旧引用不再有效。即使回退到同名实现，仍需重新发现。客户端不自动重放失败写入。
- /semantic/v1/board 复用本机工作区配对，连接对目录再次裁剪，限任务集合及任务状态操作。受信宿主可以用 actionIds 白名单继续限制写入。配对仍是浏览器的 workspace 授权，不适合当作向陌生用户公开分享的只读链接。插件受信且同进程，声明不是代码沙箱。

## 给现有服务添加一个来源

```js
import { defineTaskList } from '../semantic/task-list.mjs'

export const name = 'reading-queue'
export const inject = ['semantic', 'reading']

export function apply(ctx) {
  defineTaskList(ctx, {
    id: 'reading.queue',
    title: '阅读清单',
    read: () => ctx.reading.list().map(book => ({
      id: book.id,
      title: book.name,
      revision: book.revision,
      status: book.finished ? 'completed' : 'pending',
      moves: [book.finished ? 'pending' : 'completed'],
    })),
    move: ({ id, revision, status }, signal) =>
      ctx.reading.mark(id, revision, status === 'completed', signal),
  })
}
```

这里假设已有能按版本提交的 reading 服务。服务在其他入口更新数据时应通过所属插件调用 ctx.semantic.invalidate()。只读提供者可省略 move 并返回空 moves。此辅助函数用于 workspace 全局资源，Agent 作用域的只读适配见 [contributions.mjs](contributions.mjs)。

## 当前限制

每个来源一个订阅，另有目录订阅，沿用每连接 64 个订阅的开发上限。没有大集合分页、跨来源事务、任意状态流程引擎或离线队列。材料为真实 DSH 投影、两个本机示例和一个冲突测试来源，尚未验证真实 GitHub 或 Linear 账号。会话序号只用于当前看板展示。
