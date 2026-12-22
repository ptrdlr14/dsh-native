# Native 全文件归属表

[English](module-map.md) | 中文

表格覆盖[采样清单](../evidence/modules.json)全部 54 个路径。App 为应用入口，Host 为受信应用插件，Client 为可替换消费或呈现实现，Domain 为领域适配，Shared 为共享值契约。Test、Docs、Example 为测试、文档和示例职责。角色不预设包名。

| apps/native 下路径 | 归属 | 职责 | 迁移建议 |
|---|---|---|---|
| `.gitignore` | App | 排除本地数据 | 保留忽略规则 |
| `README.md` | App | 入口指南 | 拆分用户与宿主说明 |
| `bridge.mjs` | Host | 跨仓库导入桥 | 独立构建后移除 |
| `examples/checks.mjs` | Example | 独立自查清单 | 保留为双态夹具 |
| `examples/meter.mjs` | Example | 后加载展示贡献 | 验证能力复用 |
| `examples/project-store.mjs` | Example | 业务持久化 | 保持无 UI 依赖 |
| `examples/projects.mjs` | Example | 领域适配 | 发行时与运行时分开 |
| `main.mjs` | App | 启动与 HTTP | 展示安装移入宿主装配 |
| `models.mjs` | Client | 模型编辑器 | 仅共享宿主策略 |
| `plugins.mjs` | Client | 插件页 | 呈现留在客户端 |
| `profile.mjs` | Host | Profile 清单 | 对照官方 Bundle 分层 |
| `semantic-client.mjs` | Client | Node CLI 与通信 | 管理入口与客户端库拆开 |
| `workbench.mjs` | Client | 旧 UI 外壳 | 保留作兼容对照 |
| `semantic/COMPOSER.md` | Docs | Agent 指南 | 随规划适配器维护 |
| `semantic/README.md` | Docs | 协议概述 | 按能力版本维护 |
| `semantic/RECORDS.md` | Docs | 记录词汇 | 补公共测试向量 |
| `semantic/STUDIO.md` | Docs | 工作台指南 | 桌面建议与语义分离 |
| `semantic/TASKS.md` | Docs | 任务词汇 | 随领域契约维护 |
| `semantic/board.html` | Client | 浏览器看板 | 共享连接适配器 |
| `semantic/board.mjs` | Client | 任务订阅 | 保留来源身份校验 |
| `semantic/calendar.mjs` | Client | 日历渲染 | 明确本地日期策略 |
| `semantic/composer.mjs` | Host | Agent 规划与审批 | 分开目录、校验、审批 |
| `semantic/contributions.mjs` | Domain | 会话、Todo 和进度 | 随对应领域发布 |
| `semantic/detail.mjs` | Client | 任务详情 | 保留显式草稿操作 |
| `semantic/elements.mjs` | Client | DOM 工具与显示名称 | DOM 留在本地 |
| `semantic/example-control.mjs` | Example | 受信示例激活 | 移出正式装配 |
| `semantic/index.mjs` | Host | 语义装配 | 用 Profile 条目替代固定列表 |
| `semantic/kanban.mjs` | Client | 看板渲染 | 区分选择和移动 |
| `semantic/layout-tree.mjs` | Shared | 引用图与收窄 | 分离宿主校验和客户端投影 |
| `semantic/model-policy.mjs` | Host | 网关与配置策略 | 审查提交后的结果语义 |
| `semantic/navigator.mjs` | Client | 项目选择 | 选择留在本地 |
| `semantic/observer.html` | Client | 只读浏览器 | 保留最小互操作夹具 |
| `semantic/pairing.mjs` | Host | 本机配对 | 与资源授权分离 |
| `semantic/records.mjs` | Domain | 记录契约与操作投影 | 独立发布 Schema |
| `semantic/registry.mjs` | Host | 定义与观察者绑定 | 拆开策略、查询与流生命周期 |
| `semantic/selection.mjs` | Client | 同级联动解析 | 与宿主共享类型规则 |
| `semantic/statistics.mjs` | Client | 统计渲染 | 明确计数口径 |
| `semantic/studio-model.mjs` | Client | 布局和任务流模型 | 从图中分离任务假设 |
| `semantic/studio.html` | Client | 页面和样式 | 平台资源留在本地 |
| `semantic/studio.mjs` | Client | DOM 生命周期与预览 | 拆开渲染器查找与编辑 |
| `semantic/task-list.mjs` | Domain | 任务版本投影 | 状态转换保留在提供者 |
| `semantic/task-views.mjs` | Domain | 视图声明和激活 | 拆开定义与演示控制 |
| `semantic/transport.mjs` | Host | 连接、角色、限额与管理 | 验证 Gateway 等价性 |
| `semantic/workspace.html` | Client | 对话、设置与记录 | 业务页面与通信客户端分离 |
| `semantic/workspace.mjs` | Host | 会话、模型与布局端点 | 按领域和提交归属拆分 |
| `test-board.mjs` | Test | 配对通道边界 | 保留线上协议测试 |
| `test-composer.mjs` | Test | 审批生命周期 | 保留审计配对断言 |
| `test-nested.mjs` | Test | 布局图与重启 | 保留迁移夹具 |
| `test-records.mjs` | Test | 通用领域编辑 | 保留第二领域探针 |
| `test-selection.mjs` | Test | 选择隔离 | 保留逆序案例 |
| `test-semantic.mjs` | Test | 授权和作用域生命周期 | 双适配器对照 |
| `test-studio.mjs` | Test | 视图撤回 | 保留无界面路径 |
| `test-workspace.mjs` | Test | 线程、配置与组合 | 拆开协议和存储测试 |
| `test.mjs` | Test | Native 启动 | 从独立检出执行 |
