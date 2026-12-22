# 组合工作台与展示契约

## 组合输入、输出与跨层联动

在编辑器中展开「组合输入、输出与跨层联动」。先在子组合中把视图的输入和输出公开为具名端口，再在父组合中选择上游输出、下游输入，按需勾选「必需」。子组合的不同位置可以独立接线。没有满足的必需输入时，仅暂停依赖该值的分支。

例如，子组合包含任务看板，公开 project 输入和 selection 输出。父级把项目选择连到 project，把 selection 连到父级详情。项目切换时，之前选中的任务和详情会清空。复现示例见 [linked-layout.mjs](../examples/linked-layout.mjs)。

定义通过 inputs 和 outputs 把端口名映射到直接子项的 {node, port}。叶视图的 node 是 id@version，子组合的 node 是位置 UUID。links 的每项包含 from、to 和可选的 required。每个输入最多有一个来源，输出可以连接多个下游。接口之外的内部位置不允许直接访问。宿主保存时验证结构、环、已知类型与资源身份，缺失提供者可保留声明。值与选择仅在客户端求值时存在。旧的 follow 同级关系仍然可用。

## 混合布局

在本地验收 Profile 中加载 `presets` 和 `projects`，打开 `/semantic/studio/`。编辑组合时可分别加入实时列表、记录详情、读取操作和任务视图。为记录详情选择要跟随的同一来源列表。选中一行只显示快照字段，点击关联按钮才读取文档。独立操作面板只在点击执行后读取一次，结果是执行时的快照。

宿主、浏览器和 Agent 共用 `@deepseek-ai/dsh-semantic-actions/views`。新视图使用 view.v1，旧 task-view.v1 仍可识别。资源面板按方法全名及版本保存。一个布局可只包含实时集合，无需任务插件。移除来源后保留布局位置，旧快照、选择和临时引用不会保存。重新挂载时按当前授权解析。

多个实例引用同一集合时共享一个订阅，各自保存本地选择。布局切换后，未被引用的资源释放订阅。任务来源筛选仅影响任务组件，不改变应用级资源的访问范围。带项目条件的子组合不为其他业务域提供权限隔离。

[Agent 组合与审批](COMPOSER.md) 支持从视图目录生成提案、预览、另存和编辑。手工编辑器也可指定桌面位置。

在 Fork 根目录启动 `pnpm native`，打开 `/semantic/studio/`。首次使用需在本机批准工作区配对。可通过语义工作区的模型设置配置获准网关，然后新建会话用 /todo 产生真实任务。也可直接在宿主加载本地样例。

```sh
pnpm semantic example load checks
pnpm semantic example load projects
pnpm semantic example unload calendar
pnpm semantic example load calendar
pnpm run test:studio
```

CLI 必须与宿主使用相同 NATIVE_PORT。可分别管理 navigator、calendar、statistics、kanban、detail。装卸作用于该宿主的所有窗口。五个展示贡献会在下次启动时默认启用，两个业务示例仍需手动加载。CLI 只接受固定名称，浏览器不能加载包。

## 任务与日期

[基础任务契约](TASKS.md) 定义行、状态以及允许的转换。可在 defineTaskList 中额外传入 dated 为 true，声明支持 task-due.v1。每行可选的 due 是合法的 YYYY-MM-DD 截止日，不包含时区、时刻或提醒。没有声明此能力时辅助函数会丢弃 due。项目编辑表单复用 records.v1 已有的 date 输入。新示例 Profile 的 6 条项目任务有 5 条在创建月设置了日期。已有 Profile 不补日期，用户可以自己在任务表单中添加。

日历先按集合能力匹配，随后只显示当前月有日期的行。无日期行仍参与统计和状态看板。统计按当前筛选范围内的行数计算，不按来源等权平均。不同来源的同名任务分别计数。

## 展示插件

[task-views.mjs](task-views.mjs) 的 taskView 返回普通 Cordis 插件定义。每个贡献在当前根下有自己的 Fiber。可在受信宿主中提供另一个视图，复用客户端已知的展示方式。

```js
import { taskView } from './semantic/task-views.mjs'

const fiber = await ctx.plugin(
  taskView('scheduled', '支持日期的来源概览', 'statistics.v1', ['task-due.v1'], 40),
)
// 需要撤回时调用 await fiber.dispose()
```

此例筛选的是支持日期的来源，该来源里没有设置日期的任务也计入统计。task-view.v1 的 describe 返回 view.renderer、view.requires 和 view.order。requires 为必须同时满足的来源能力集合，order 只影响默认顺序。展示声明不增加授权。数据源适配和权限决定可见任务，来源动作决定可执行的转换。

[studio-model.mjs](studio-model.mjs) 复用 [board.mjs](board.mjs) 的目录和来源订阅，另订阅一份布局列表。每个来源在同一窗口只有一条订阅。描述响应返回时重新核对当前绑定。撤回贡献会释放对应视图实例，重新出现时通过 ID 和版本绑定到新 ref。

[studio.mjs](studio.mjs) 只使用本地渲染器映射。五个模块独立接收匹配来源、私有状态及刷新回调。新类型的渲染器需要随客户端交付。未识别的渲染器保留占位，不执行远端脚本。不同客户端可以自行解释相同契约。

## 同级组件的选择联动

从“全部可用视图”进入编辑组合。项目选择发布 context，状态看板接收 context 并发布 task，完成概览接收 context，任务详情接收 task，截止日历接收两者。点击任务标题选中或取消，状态菜单仍只负责状态操作。每个接收者可独立选择跟随来源或不跟随。

taskView 的第六个参数可声明 publish 和 accept，例如 `{publish:'task',accept:['context']}`。客户端用 [selection.mjs](selection.mjs) 解析每个实例内的同级视图。只有发布者唯一时，未保存的默认工作台才会推荐连接。已保存的定义由 follow 字段决定，不会自动补齐断开的关系。新增示例见 [navigator.mjs](navigator.mjs) 和 [detail.mjs](detail.mjs)。

```json
{
  "id": "task-view.calendar",
  "version": 1,
  "follow": {
    "context": { "id": "task-view.navigator", "version": 1 },
    "task": { "id": "task-view.kanban", "version": 1 }
  }
}
```

- 同级视图由契约 ID 和版本定位。布局存储拒绝悬空与循环引用。要移除被跟随的组件，先将相关跟随项设为“不跟随”。运行时还会检查发布和接收类型。
- 实际选择只保存在客户端的实例内。任务用当前来源 ref 与行 ID 定位；无 ID 的 Todo 行只能跟随本次快照中的对象。更新稳定记录时从当前快照重读详情。切换项目、任务消失或发布者撤回后取消旧选择。
- 日历的任务输入仅用于定位和高亮。撤回任务发布者会清除高亮，保留项目日历。项目输入会收窄范围，原项目来源失效后保持空状态，需重新选择。项目筛选不新增权限。
- “带到 Agent 草稿”在同源新窗口打开工作区。配对成功后仅向这个窗口传递所点任务的来源、项目、标题、状态、截止日期快照，缺失字段省略。点击“填入任务草稿”才创建会话并填入，再由用户发送。需要浏览器允许弹窗和通过设置添加模型。任务正文不进地址栏、布局或持久选择。
- 运行 `pnpm run test:selection` 验证。当前没有跨任意父子边界的连线、通用事件总线或持续向 Agent 广播选择。

## 机械臂工作台

运行 `pnpm run robot:lab`，打开终端输出的工作台地址并按页面提示完成本机配对。选择“机械臂实验室 · 推荐”，另存为“基础面板”。另存为新组合时，先移除四个单独的面板，再添加两次“基础面板”。保存后点击左侧“编辑副本”，仅保留关节读数。右侧点击“抓取”，左侧和 NSH 的夹爪都应变为 10%。在 NSH 点击“抬起”，两侧均应显示 12%。关闭启动器会结束这个临时宿主。

## 递归组合与项目上下文

1. 在“全部可用视图”编辑并保存“项目概览”。保留完成概览和截止日历。
2. 另存为“双项目工作台”，移除原有的叶视图，连续两次点击“＋ 项目概览”。分别选择两个项目后保存。项目列表需要先在同一宿主加载 projects 示例。
3. 在其中一个位置点击“编辑副本”，为项目概览增加状态看板。只有该副本增加看板。另一个位置和原组合保持不变。要调整绑定或移除副本，使用顶部“编辑组合”。
4. 新建组合时可继续复制“双项目工作台”。无绑定时继承上层范围，显式绑定与上层取交集。选择不同项目时显示空占位，不会扩大到其他项目。

任务布局的 parts 允许两种严格的输入结构。原有工作区 composition 保持平面格式。以下为字段类型。

```ts
type Ref = { id: string, version: number }
type View = Ref & { area?: 'auto' | 'left' | 'center' | 'right' | 'bottom', follow?: { context?: Ref, task?: Ref, record?: Ref } }
type Child = {
  layout: string    // 插入时给出来源 UUID，保存后指向当前位置的私有副本
  instance: string  // 父定义内唯一的位置 UUID，重排时保持不变
  context?: { source: Ref, id: string }
}
```

支持 task-context.v1 的应用级任务来源提供 contexts 数组，每项有来源内唯一 id 与展示标题 title。行使用 contextId 关联，context 文字仍可独立显示。defineTaskList 可以传入 contexts 回调。选择器只读取当前获准的来源快照。将 source 的契约 ID、版本与上下文 ID 持久化，不保存项目标题、会话对象、任务或临时 ref。项目改名不会改变引用。项目缺失、提供者撤回或来源版本不匹配时不回退到未过滤数据。

[DSH 组合服务](../../../packages/interaction/semantic-compositions/README.zh.md) 在保存前检查所有根的展开结果。限制为 6 层定义、每个根展开最多 96 个条目（重复出现分别计数）。直接或间接循环、重复位置、引用缺失定义均拒绝。删除原件不影响副本。移除位置会一并删除该位置拥有的子树。命令拒绝不修改 revision。task-layout.list 继续作为完整定义集合的唯一订阅。

客户端逐层保存实例状态。位置在不同祖先路径下相互独立。定义更新或排序时复用未变化的子节点，绑定目标变化时重新初始化对应子树。删除实例、切换顶层布局、筛选导致上下文消失或刷新页面都会释放相应的临时状态。重新装载会恢复已保存的结构和绑定，日历从默认日期开始。

这里的上下文用于筛选已经授权的来源。它不创建 Cordis 根或额外 Agent，也不授予或隔离访问权限。两个项目使用同一任务来源时，同一个客户端连接仍只订阅该来源一次。状态操作返回原始来源，由宿主校验引用、记录版本和转换规则。验证命令为 `pnpm run test:nested`。

## 组合与授权

- 默认“全部可用视图”跟随动态目录。编辑或另存为后，按有序的 id、version 列表解析。移除视图不卸载宿主插件。缺失版本保留位置，版本不匹配时不会自动替换。
- task-layout.list、task-layout.save、task-layout.remove 复用工作区的组合实现，独立写入 Profile 的 native-task-layouts.json。上限为 64 个顶层组合，每个组合 1 至 12 项。叶视图和子组合均可在不同位置重复放置。文件级 revision 检测并发修改，任意组合发生变化都可能使旧草稿冲突。单 Profile 只支持单写入宿主。
- URL 片段选择保存的组合。筛选条件、选中日期、滚动位置和未提交名称保留在客户端，不持久化。重装后的日历会重新初始化本地选中日期。
- /semantic/v1/studio 在本机工作区配对基础上，可访问任务、任务状态操作、展示描述、专属布局和宿主在 studioReads 中配置的全局读取。只有交互工作台额外获得 studioRelations 授权的关联读取。预览可观察集合，但不能执行操作。模型规划连接只能发现集合及视图说明，不能订阅这些集合或调用其操作。工作区配对凭据依然可用于完整工作区，不应分享给受限访客。/semantic/v1/board 保持原有窄范围。Host 插件为受信代码。
- 测试入口为 test-studio.mjs 和 test-board.mjs。前者检查独立 Fiber、订阅数量、额外贡献、能力匹配、身份失效、撤权和重启。后者通过真实 WebSocket 验证同一浏览器配对下两个通道的目录差异。
