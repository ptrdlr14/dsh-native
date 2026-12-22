# 当前系统

[English](current.md) | 中文

[交互图](architecture.html)对照四种视图。[源码快照](../evidence/modules.json)另行索引。下文相对路径均从 apps/native 开始。

1. main.mjs 导入 Profile 和呈现插件，进入主函数判断前已由 bridge.mjs 加载外部 TypeScript。相邻入口创建根，安装业务服务和 Native UI。
2. semantic/index.mjs 在同一 Context 安装 RemoteAccess、命令、语义注册表、领域贡献、布局存储、审批及 Agent 组合器。此部分为命令式装配，独立于 YAML 清单。
3. main.mjs:87–102 通过开发服务器挂载 HTTP 升级处理、展示插件和固定示例。构建静态页面不会启动这项服务。
4. 旧 Native UI 直接读取领域服务并发出挂载指令。语义客户端解析描述并自行呈现。两路共享业务根，投影不一致时仍可能显示不同状态。

## 数据和授权

示例存储和布局可跨重启保留，活跃 Agent 线程和浏览器选择不会恢复。Profile 配置、组合写入者、应用配对、连接引用归属不同。显示名称和数组位置都不能当持久身份。详见[边界审查](../audit/05-runtime-boundaries.zh.md)。
