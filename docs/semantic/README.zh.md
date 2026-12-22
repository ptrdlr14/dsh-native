# DSH Semantic 全面架构审查

[English](README.md) | 中文

**给 Fork 的建议。** 保留 Cordis 作为唯一的插件生命周期所有者，保留按授权生成的绑定模型和独立客户端实验。先统一保存判断与提交边界，再移动模块。当前 Native 入口、WebSocket 路由和任务词汇暂不提升为 DSH 默认架构。

[四张架构图](architecture/architecture.html) · [实际架构](architecture/current.zh.md) · [依赖闭包](architecture/dependencies.zh.md) · [候选设计](architecture/proposed.zh.md) · [复测证据](evidence/README.zh.md)

下文的 F1 至 F10 记录初始审计基线。当前实现已有单根 Profile、独立客户端、具名组合端口和连接级语义会话。参见[运行与恢复](../../apps/native/README.zh.md)、[协议与授权](../../apps/native/semantic/README.zh.md)及[插件接入](../../packages/interaction/semantic-actions/README.zh.md)。在 Fork 根目录运行 `pnpm run test:stability` 检查随机撤回、重绑定、订阅释放与无环图求值。这些有限实验不能证明任意扩展的合流性。

[后续审查：三种组合的收敛边界与反例](audit/09-composition-convergence.zh.md) · [首轮迁移与验证](migration/unified.zh.md)

## 按决策紧迫性排列的问题

A 阻断正式共享框架接入，B 在扩大使用前处理，C 限制现阶段能承诺的能力。此次审查没有修改产品实现。

| 编号 | 优先级 | 发现及首项检查 |
|---|---|---|
| F6 | A | [退役回执不能证明没有写入](audit/06-safety-and-lifecycle.zh.md)。与提供者共同界定提交和取消。 |
| F3 | A | [手工保存接受了客户端忽略的联动](audit/03-semantic-model.zh.md)。与 Agent 规划共用校验。 |
| F8 | A | [缺少相邻仓库导致导入失败](audit/07-module-ownership.zh.md)。先验收独立构建。 |
| F1 | A | [默认展示激活依附 Web 装配](audit/01-upstream-architecture.zh.md)。正式 Profile 还须处理临时诊断根。 |
| F2 | B | [清单发现与可调用服务存在差异](audit/04-reuse-and-duplication.zh.md)。用一读一流对照 Gateway。 |
| F5 | B | [项目选择只收窄已下发的数据](audit/05-runtime-boundaries.zh.md)。资源权限必须留在宿主。 |
| F7 | B | [64 次重复订阅产生 2,080 次读取](audit/06-safety-and-lifecycle.zh.md)。日常负载需另测。 |
| F4 | B | [编辑器与 Agent 仍要求任务语义](audit/03-semantic-model.zh.md)。先验证第二领域。 |
| F10 | B | [瞬时读取错误后数据源恢复，看板仍不可用](audit/06-safety-and-lifecycle.zh.md)。验收无需刷新页面的只读恢复。 |
| F9 | C | [独立读取成立](audit/08-developer-experience.zh.md)，未知类型的完整呈现未验证。 |

## 如何使用本审查

[Cordis 与 Tavern 对照](audit/02-cordis-tavern.zh.md)区分观测与证明。[54 个文件的归属表](migration/module-map.zh.md)讨论职责，未固定包名。结合[兼容约束](migration/compatibility.zh.md)和[迁移关卡](migration/roadmap.zh.md)安排可回退改动。[设计访谈](decisions/open-questions.zh.md)已选定响应式激活和逐位置设置，下一题讨论排版改动的同步范围。

## 验证状态

九组 Native 回归、构建和 lint 通过。审查前后，仓库文档快速检查均为 20 项通过、2 项失败。既有 apps/native/README.md 和 apps/native/semantic/README.md 缺少双语配对，前者第 19 行还引用了提交哈希。新增的 17 对审查文档通过定向配对检查。审查材料没有修改原文档或运行中的实例。
