# 04 · 复用决策

[English](04-reuse-and-duplication.md) | 中文

下表是迁移建议。未注明的上游路径相对 packages。[上游探针](../evidence/upstream.json)区分描述注册、接收服务可用和授权结果。

| 当前职责 | 建议及上游依据 | 必须保留的行为 |
|---|---|---|
| 所有权与覆盖 | 复用 Cordis Fiber 和 core/scope/src/store.ts:153–208 | 真实所有者、最近作用域、回退与旧引用失效 |
| SemanticRegistry | 在 ScopedLayers 上扩展薄的授权投影 | 交互意图、不同目标与实现代次 |
| 发现 | 适配 typert/registry/src/service.ts:508–657 和 typert/loader/src/index.ts:307 起的加载路径 | 显式选择能力与版本化操作，避免批量暴露 |
| 传输 | 在 api/gateway/src/index.ts:401、748–815 上试做 Typert 门面 | 到达调用前核对绑定，解析接收服务前判权，支持取消与终止 |
| 配对与访问 | 复用 Peer 和 api/remote-access/src/index.ts:199，单独适配本机配对 | 主体、授权变更与端点投影 |
| 观察 | 适配 session/session-projection/src/index.ts:540–566 和 client/resources/src/client/resources.ts:75–203 | 业务水位与传输序列分离，最后释放时停流 |
| 操作和审批 | 复用 interaction/commands/src/index.ts:285、361 和 interaction/user-approval/src/index.ts:243–260 | 命令和审批成对审计，批准后仍可能保存失败 |
| 插槽 | 仅在需要插槽的客户端适配 client/ui-slots/src/client/index.ts:1059、1268、1406 | 独立顺序、插槽声明要求和本地回退 |
| 布局图 | 保存的引用保留为新资源，合并手工与 Agent 的图校验 | 重复子实例、缺失占位、展开预算和冲突检测 |
| 模型配置 | 适配 settings/settings、boot/config-editor，在宿主保留端点检查 | 脱敏、版本冲突与凭据留在宿主 |
| 安装 | 复用 boot/plugin-manager、boot/plugin-market 和 Loader | 分开处理发现、安装、激活及客户端兼容 |
| 自省 | 适配 extensions/cordis-host-runner 和 cordis-client-runner | 保留当前观察者的绑定轨迹，排除可执行引用 |
| Agent 规划 | 在 core/tools 和 core/agent-loop 上保留领域适配器 | 仅用已发现的编号，保留可见预览与提交复核 |
| 相邻目录桥接 | 独立构建成功后移除跨仓库路径导入 | 单一依赖图与可回退的启动切换 |

## 传输决策

试验期保留当前协议作兼容对照。在同一主体与目标下，双路比较一次读取和一条可取消观察。仅规范化不透明编号，不能忽略终止事件缺失、已撤权操作或额外字段。等价验证和独立客户端验收通过后再撤旧路。仅有 Gateway 描述无法解释命令为何可用、归属哪个视图、如何恢复缺失的布局位置。
