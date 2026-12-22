# 03 · 契约边界

[English](03-semantic-model.md) | 中文

## F3 · 两条保存路径判断不一致

隔离实验把详情的任务输入连到不发布任务的统计视图。手工 task-layout.save 返回成功，resolveLinks 解析为 linked=false。同样的边在 planProposal 中因发布类型不匹配而失败。两个视图都已安装，不能用暂时缺失插件的占位逻辑解释。

从 apps/native/semantic 下的 workspace.mjs:139–201、layout-tree.mjs:3–48、composer.mjs:120–155 和 selection.mjs:24–70 追踪。图检查验证存在性、重复、环和展开预算。只有 Agent 规划器还在写前比较 accept 与 publish。当前探针直接检查保存及解析，test-composer 用另一对不兼容输入测试规划器。

建议手工与 Agent 保存都按相同的授权契约解析已知边。确定不匹配的边应拒绝且版本不变。旧定义中暂不可用的引用保留并明确标识。按[第一轮决策](../decisions/open-questions.zh.md)，新引用暂不可解析时也允许保存合法声明，激活前复核。

## 术语和身份

| 概念 | 身份与生存期 | 所有者 |
|---|---|---|
| 贡献 | 实际注册及所属 Fiber | Cordis 插件 |
| 契约与能力 | 标识和版本，如 tasks.v1 | 领域或标准库 |
| 有效资源 | 目标与定义组成，受授权及作用域裁剪 | 宿主 |
| 活绑定 | 当前连接及本次激活的 ref | 观察者 |
| 组合定义 | 布局 ID、引用、跟随关系及顺序 | Profile 存储 |
| 实例 | 祖先路径加位置 ID，叶视图按版本化键识别 | 客户端 |
| 选择与焦点 | 选中的资源与当前输入目标分开 | 客户端实例与平台 |

## F4 · 领域假设

studio-model.mjs:29–40 要求 tasks.v1，task-views.mjs 总是添加该能力，selection.mjs 区分 context 与 task，composer.mjs:64–107 只接纳任务视图并略过嵌套定义。文档树、媒体时间轴和账本仅实现 records.v1 无法进入此编辑器。records.mjs 提供标量、引用和枚举，不涵盖递归数据与任意编辑器。

公共层暂限定义、授权绑定、观察与操作。记录和任务保留为可选词汇。选择或关系规则应在两个独立领域表现一致后再提升。尚无证据需要通用 Intent 总线。
