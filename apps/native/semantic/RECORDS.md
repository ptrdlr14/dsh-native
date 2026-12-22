# records.v1 · 陌生领域的记录集合

实验目标是让已经运行的通用客户端通过资源契约生成可交互页面。客户端必须认识 records.v1、基础字段类型和语义协议。它无需导入领域包、业务 CSS、脚本或具体资源 ID。

## 复测

在 Fork 目录启动 `pnpm native`，浏览器打开 `/semantic/workspace/`，按页面提示完成配对。第一次加载前可以记录页面加载时间和工作区文件哈希。另一个本机终端执行下列命令。非默认端口要与宿主使用相同的 NATIVE_PORT。

```sh
pnpm semantic example status
pnpm semantic example load
pnpm semantic example unload
pnpm semantic example load
pnpm run test:records
```

只有通过本机 workspace 凭据连接的 CLI 才能控制固定示例。配对浏览器可以读写记录，不能执行该装卸请求。入口没有接收包名、任意文件路径或脚本的参数。示例默认不自动挂载。装卸操作由宿主串行处理并等待 Cordis 的激活或释放。业务数据在独立 Profile 的 example-projects.json 保存，卸载不删除。进程重启后需再次加载。

## 声明方式

```js
import { z } from 'zod'
import { defineCollection } from '../semantic/records.mjs'

export const name = 'reading-list'
export const inject = ['semantic']
export function apply(ctx) {
  const rows = []
  defineCollection(ctx, {
    id: 'reading.books', version: 1, group: '阅读',
    title: '书单', singular: '书籍', primary: 'title',
    fields: [
      {key:'title',label:'书名'},
      {key:'read',label:'读过'},
    ],
  }, {
    list: () => rows,
    create: {
      input: z.strictObject({title:z.string().trim().min(1),read:z.boolean()}),
      run({values}) {
        const row={id:crypto.randomUUID(),revision:1,...values}
        rows.push(row)
        return {id:row.id,revision:1}
      },
    },
  })
}
```

这是最小的进程内示例。正式使用见 ../examples/projects.mjs 和 ../examples/project-store.mjs。依赖声明和注册归属沿用 Cordis。只有完整 workspace 角色可见。每个集合最多自动派生两个操作，未提供操作时不会生成相应按钮。

- 集合描述为 `implements: ['collection','records.v1']`，records 包含标题、组别、主字段、字段顺序和操作契约引用。版本及 ID 均参与解析。
- 每行必须含稳定字符串 id、非负整数 revision。读取只投影声明过的字段。target 引用另一个集合的 id 与 version；字段值是该集合中的记录 ID。客户端据此生成链接和反向查询，表单中使用下拉框。choices 用于枚举显示名，progress 表示 0 到 100 的百分比。
- create 输入为 `{values}`，update 输入为 `{id,revision,values}`。实际可写字段由操作的 Zod 严格对象通过 describe 提供。当前支持平面字符串、布尔、数字、整数、枚举和单个引用。未支持的结构不能静默转成可写字段。宿主校验结构，领域服务负责引用完整性、乐观并发和业务校验。
- 作为副作用触发的写入应返回 `{id,revision}` 或 `{accepted:false,reason}`。成功后适配器调用 invalidate。外部数据变化时由插件触发 invalidate。异步操作需要在写入前检查取消信号。
- 表单草稿只在当前浏览器保留。冲突保留编辑中的字段并要求重新读取。不再有效的绑定关闭表单。引用的目标资源撤回时关系降级。组合只保存集合 ID、版本和顺序，重新挂载使用新 ref。
- 本机示例每种记录限制 180 条，同一 Profile 只允许一个写入进程。当前读取为整份集合，反向关系在客户端计算，不适合大型数据集。生产系统还需分页、记录级权限、复杂关系约束及安全的第三方代码部署机制。

## 验证覆盖

test-records.mjs 在隔离目录中运行两个工作区 Peer、一个操作员和一个进度观察者。覆盖同一命令重复加载、跨连接引用、字段白名单、枚举与关联完整性、两个写入者竞争、派生进度、撤回结束帧、旧引用、重装恢复、第二个非相关数据模型及单根身份。浏览器手工验收结果见相邻 cordis-ui-native/DSH-SEMANTIC-RECORDS.md。
