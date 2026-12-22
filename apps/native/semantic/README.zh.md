# DSH Semantic v1 · 本地开发协议

[English](README.md) | 中文

这个版本把一个运行中的 DSH Agent 当作一条可寻址会话。它与 Native 应用共享同一个 Cordis 根，通过 `ctx.agents.list()` 查找仍存活的会话，读取原版 sessionProjections，使用原版 ScopedLayers 和 CommandRuntime。没有单独启动 SDK 服务端，也没有把 Typert 目录里的所有方法开放给外部。协议目前只在 Native 入口启用。

## 运行

从 Fork 根目录运行。依赖和模型设置见 [Native 启动说明](../README.zh.md)。默认端口 5180，可用 NATIVE_PORT 改写。多实例为各自指定独立 DSH_NATIVE_HOME。

```sh
pnpm native
# 另一个终端
pnpm semantic list
pnpm semantic watch
pnpm semantic describe 1
pnpm semantic progress 1
pnpm run test:semantic
```

先在工作区发一条消息以创建会话。新建空白页本身不会创建 Agent。可以通过 /todo 请求生成任务。会话序号是这次连接发现的顺序，不能持久化或当作业务 ID。最后一条 progress 命令会向所选 Session 追加命令生命周期事件，既不发送模型请求，也不修改任务列表。

- `GET /semantic/` 提供独立浏览器页面，仅消费协议。也会随构建写入 dist/semantic/index.html。需要同源 WebSocket 服务。
- `/semantic/v1/progress` 用于本机同源网页，只允许 progress 身份。第一帧为 `{"op":"hello"}`。同源检查用于防止其他网站直接发起请求，不能认证本机的任意进程。
- `/semantic/v1` 用于本机没有 Origin 的 CLI，第一帧需要 hello 和 token 两个字段。启动时分别生成 `~/.cache/cordis-ui-native/semantic-<port>-progress` 和 `semantic-<port>-operator`，权限 0600。文件不进入项目或浏览器，客户端不得打印 token 或将它放入 URL。正常关闭时只删除本实例签发的内容。开发部署为单个 OS 用户，不提供远程身份系统。

Swift 客户端使用单独的本机 desktop 凭据。它可以读取模型列表与已管理的会话，创建会话、发送、停止、翻页，观察任务来源，并通过 task-layout.plan 获取指定存储版本在当前授权下的组合计划。计划包含各位置的依赖和上下文限制。该角色无权配对、安装插件、保存布局、写入 Profile 或审批。
- 默认两种本机身份均能枚举活跃会话的临时引用。progress 只能看运行状态和任务计数。operator 可读取 Todo 条目的 content 和 status，并且本次只允许触发 dsh.command.progress。双方都没有读取对话内容、模型密钥和任意服务的能力。这些限制适用于新通道，原始 /cordis 工作区仍按本地单用户可信设备设计。
- 每个连接对应一个 DSH Peer。可信宿主可通过 connect({role,sessions,commands},notify) 再收窄 SessionId 和命令集合，并通过返回句柄 setGrant 更新授权。省略 sessions 表示所有活跃会话，空数组表示无会话。命令默认仅 dsh.command.progress。客户端无权指定角色或权限。跨用户部署必须先接入真实认证和独立授权。

## 工作区扩展与配对

`/semantic/workspace/` 是独立的 HTML 客户端，不需要 React、DSH 源包、UI Native 或 npm 依赖。应用首次载入时由开发宿主发出 HttpOnly 浏览器会话 Cookie。浏览器只连接同源 `/semantic/v1/workspace`，发出 hello。尚未配对时会收到限时 120 秒的配对码。请只对自己打开的页面执行页面提示的本机命令。CLI 读取权限 0600 的 workspace 凭据完成批准，不把该凭据返回给页面。已配对的同一浏览器可复用该会话，直到浏览器会话结束或宿主重启。静态构建需要有对应的会话签发和 WebSocket 服务。

workspace 权限包括调用模型（可能发生费用）、阅读本机工作区的活跃会话、修改允许的模型字段、保存组合、检查本连接的绑定。该权限只能授予可信本机操作者。旧 progress 和 operator 无权配对或使用工作区动作。此环境是本地开发工具，不适用于公网、多租户或加载不可信的同源脚本。

| 语义 ID | 用途及约束 |
|---|---|
| conversation.list / create | 列出本工作区管理的活跃会话，按当前授权模型创建新 Agent。没有模型时返回 missing-model |
| conversation.detail / history / older | 具体 Agent 的状态、当前轮次和历史。每页最多 20 条，以 from 作为下一次 before。仅投影用户和回答文本 |
| conversation.send / stop | 发给绑定的 Agent，禁止客户端改写目标。每个 Agent 同时一轮，停止必须携带当前 turn。断线不自动重试或中止已受理的业务 |
| settings.models / provider / select | 从 DSH 脱敏描述中解析 llm-pi-ai 的 Schemastery 节点，投影允许字段。新增和编辑传 revision。仅支持宿主授权端点，密钥保留在宿主。选择影响新会话 |
| composition.list / save / remove | 保存同一 Profile 的具名有序资源引用，按 revision 检查冲突。克隆时省略 id。文件为 profiles/native/native-compositions.json，单进程原子替换，不支持多宿主并写 |

工作区命令由 `describe` 提供 JSON Schema，宿主通过相同 Zod 输入定义严格校验，再调用受信领域适配器。斜杠命令沿用 CommandRuntime。两类动作都检查绑定和授权，语义层不暴露任意方法或执行代码的入口。

```sh
pnpm run test:workspace
pnpm semantic inspect
```

CLI inspect 显示 **CLI 自己的** 绑定和订阅。网页检查器展示其当前 WebSocket，二者不聚合其他客户端。检查结果仅含元数据，绑定编号不能直接用于 invoke。

## 请求与回执

[核心帧的 JSON Schema](protocol-v1.schema.json)与[兼容测试向量](protocol-v1.json)覆盖协商与订阅。hello 可带 versions 和 features，省略时使用旧版 v1。服务端返回支持的功能交集与限额。无共同版本时关闭连接。功能协商不会授予业务权限。Node 客户端 watch 返回基线与释放方法，序号断裂时终止对应游标。

本机 reader 凭据和浏览器 /semantic/v1/reader 只公开 tasks.v1 数据，可能含任务正文。只读配对不授予工作区身份。浏览器工作区组合请求可以传入用户明确指定的项目范围。宿主观察来源，失效或 composer.revoke 时终止本轮授权，模型只得到范围限制说明。已有子组合和端口使用临时编号。审批预览只携带实际引用的子定义。

握手成功收到 type 为 ready 的消息，内含 protocol 1 和 role。随后请求带严格递增的正整数 requestId。回复为 `{type:"result",requestId,ok:true,data}` 或 `{type:"result",requestId,ok:false,error}`。未知或已失效引用统一返回 unavailable。断线会使全部引用、订阅失效。无确认的操作结果未知，不自动重试。

| 操作 | 参数 | 结果 |
|---|---|---|
| discover | 无 | revision 和 entries。每条含 subject、ref、id、version、title、kind、access |
| describe | ref | 当前可见的契约、关系、字段或输入约束 |
| observe | ref，可用保留字 catalog | subscription、seq=0、value 初始快照 |
| unobserve | subscription | 取消当前连接的一个订阅 |
| invoke | ref 和契约指定的 input，受保护的写入可选传 attempt 键 | 工作区动作返回领域结果，原有 /progress 命令接受空对象并返回 commandId 和文本 |
| inspect | 无，仅完整 workspace 凭据 | 当前连接可见的绑定代次、来源、作用域、关系、访问级别与订阅计数 |

每条订阅独立计数。变化时发送 `{type:"update",subscription,seq,value}`，value 为完整替换值。更新可以合并，目录 revision 和订阅 seq 无须相等。状态未变时不发送。撤回发送 `{type:"end",subscription,reason:"retired"}` 并释放监听。订阅序号断档后重新获得授权快照。当前每连接最多 64 个订阅，最多 32 个在途请求，输入上限 64 KiB，输出积压超过 1 MiB 断开。没有跨连接重放或持久命令去重。

## 独立客户端

`semantic-client.mjs` 只依赖 Node 内置 API。可以单独复制到其他目录运行，不需要安装 Cordis、DSH 或 Native UI 包。使用具有内置 WebSocket 的 Node。在客户端发起订阅前就装好事件回调。

```js
import { openSemantic } from './apps/native/semantic-client.mjs'

const client = await openSemantic({ port: 5180, onEvent: console.log })
try {
  const result = await client.request('discover')
  const tasks = result.data.entries.find(entry => entry.id === 'dsh.session.tasks')
  if (tasks) {
    const initial = await client.request('observe', { ref: tasks.ref })
    console.log(initial.data.value)
    await client.request('unobserve', { subscription: initial.data.subscription })
  }
} finally {
  client.close()
}
```

<a id="service-actions"></a>
## 服务操作

在新 Profile 已配对的工作区打开“服务操作”。已有 Profile 保留原配置，测试请用独立 DSH_NATIVE_HOME。在另一终端对同一端口执行以下命令。

```sh
pnpm semantic example load presets
pnpm semantic example load labels
pnpm semantic example unload labels
pnpm semantic example unload presets
pnpm run test:actions
```

[语义操作包](../../../packages/interaction/semantic-actions/README.zh.md)从已激活的 Typert 方法推导严格输入输出契约。Native Profile 向未收窄的工作区 Peer 提供三个经选择的读取操作。含私密配置的 Profile 不应开放 agentPresets/read。示例使用两个本地演示角色。

加载 presets 后执行列表操作。作者建议将 presets.id 作为 agentPreset 的来源。选中一项，核对填入的字段后再执行。加载 labels 只更改部分标题和字段名称，保留原始关联。浏览器仅在本地存储用户设置的字段关系。注册变化后旧引用失效。运行 `pnpm semantic actions agent-preset.read.v1` 可按能力发现操作，不依赖显示名称。CLI 使用完整工作区凭据，不执行发现的操作。

## 实时资源

配对后访问 `/semantic/workspace/#resources`。两个终端使用同一个端口。先加载 presets 再加载 reviewer，卸载时顺序相反。示例只使用本地演示数据。

```sh
pnpm semantic example load presets
pnpm semantic example load reviewer
pnpm semantic example unload reviewer
pnpm run test:resources
```

按 typert-resource.v1 发现资源，describe 返回行主键、标签与当前获准的关联。observe 在序号 0 返回完整初始快照。同一绑定的多个观察者共享一条 Gateway 流，各自单独计数。最后释放、断开或撤权都会停止该流。中断时重新订阅获取新基线。选择记录显示字段，点击关联按钮才单独读取文档。替换快照会清除已读取的详情，仅保留主键仍存在的选择。打开页面不会触发详情读取。

[组合工作台](STUDIO.md)可混合实时集合、选中记录、显式读取表单和任务面板。宿主通过 studioReads 和 studioRelations 将额外开放的能力限定为指定的本地示例。规划器可以发现视图和要求，不能观察这些集合或调用操作。预览可观察获准的集合，但没有可执行方法引用。运行 `pnpm run test:mixed` 验证订阅和权限。

## 插件扩展

[跨来源看板](TASKS.md) 通过授权后的目录条目 implements 发现 tasks.v1 资源，支持只读投影和有版本检查的状态转换。任务专用的浏览器通道不下发其他工作区资源。


[records.v1 集合契约](RECORDS.md) 允许插件以字段、关系和结构化命令声明集合。通用工作区可以据此生成列表、详情、表单、进度和组合卡片。

以下为一个最小的可信宿主插件，挂载后每条活跃会话多一个状态条目。只应在 summary 中返回允许所有进度观察者读取的 JSON。自定义来源变化时调用 ctx.semantic.invalidate()。运行时代为跟踪 Agent 生命周期、Todo 变化和命令目录变更。读取函数必须同步、无副作用。未配置读取器的层级不会获得该层结果。

```js
export const name = 'example-meter'
export const inject = ['semantic']
export function apply(ctx) {
  ctx.semantic.define({
    id: 'example.meter', version: 1, title: '状态',
    relation: 'hasStatus',
    contract: { summary: { implements: ['status'], fields: { status: 'string' } } },
    summary: agent => ({ status: agent.status }),
  })
}
```

通过 ctx.semantic.service 传入已注入的服务名和显式同步选择函数 select。用命令定义发布命令，仅在接受单个文本参数时启用 acceptsText。作用域工具需显式提供工具定义，可信授权的 tools 列表还须包含其语义 ID。该列表默认为空。宿主按 Agent 解析确切定义，并通过 tools.execute 执行，原有守卫继续生效。

受保护的动作设置 guarded，在写入点通过 run 的第五个参数调用 operation.commit。可选授权回调 permit 可按目录项和输入收窄权限。同一会话内重复的 attempt 键会返回 duplicate。遇到 outcome-unknown 时，先核对当前资源，再决定是否再次写入。

所有权由调用插件的 Fiber 承担。不同作用域用 DSH ScopedLayers 解析，同层同 id 和版本冲突，撤回局部贡献时可恢复祖先。同一命令的声明必须引用在 DSH 注册的确切 handler。版本相同、标题相同不意味着可复用绑定。每次调用前复核身份、Agent 及有效定义，随后在当前同步步骤通过 DSH commands.execute 选择实现。撤销 abort 对应的信号，已执行的业务效应无法自动回滚，异步处理器必须配合取消。

Native 将本地 Agent 投影、命令执行和角色过滤规则交给[共享宿主运行时](../../../packages/interaction/semantic-actions/README.zh.md)。同步读取结果在同一绑定内共享，直到收到失效通知或最后一个订阅释放。临时读取失败后，数据恢复时应再次通知宿主，持有旧引用的消费者需跟随新目录条目。

## 现阶段限制

这是进程内受信插件与本机客户端的实验。会话持久化需显式启用，生成期间显示运行状态，最终回复按回合更新。资源工作区为平面组合，任务工作台另支持可独立编辑的嵌套副本。组合实例遇到缺少的契约时保留原引用并提示不可用。未自动开放 Typert 的全部方法，未实现第三方代码沙箱。目录变更仍需全量重算，尚未验证大规模负载。
