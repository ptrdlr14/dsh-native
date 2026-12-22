# 09 · 三种组合可以共享哪些机制

[English](09-composition-convergence.md) | 中文

**建议在编译时收敛。** 将业务读取、交互布局、选中记录驱动的表单编译成同一种端口图。继续使用现有 Cordis 根管理插件，用当前连接验证每个动作，由各客户端持有自己的位置和选择。保留已有文件格式，在迁移前验证行为等价。这是一份审查建议，运行路径未变。

## 影响正确性的发现

| 优先级 | 可复现现象 | 影响与处理建议 |
|---|---|---|
| 高 | 净重 0.466 千克加包装 2534 克，数值转换得到 3.0000000000000004 千克。示例运费收 23 元，按整数克计算应收 20 元。 | [数值计算](../../../apps/native/semantic/numeric.mjs)与[向上取整的计费规则](../../../apps/native/examples/shipping/src/index.ts)共同触发。涉及价格时，由领域声明精度、舍入位置与单位。用整数克先求和，再交给计费边界。 |
| 高 | 同一组调用引用仍有效。净重和包装在两次读取之间一起从 2.75 千克、250 克改为 3.5 千克、500 克。组合返回从未同时存在的 3.25 千克。 | [只读计划](../../../apps/native/semantic/read-plan.mjs)检查绑定和权限，缺少跨来源的数据切点。需要一致报价时使用共同版本或业务方的单次报价接口。没有保证时明确标注分次读取。 |
| 高 | 混合工作台的布局单独通过结构解析，常规宿主保存返回 link。移除运费插件后可以保存布局外壳，恢复时有一个端口冲突，换算项未保存。 | [混合编译器](../../../apps/native/research/hybrid/plan.mjs)与[会话](../../../apps/native/research/hybrid/session.mjs)临时补入 record 输入。[布局存储](../../../packages/interaction/semantic-compositions/src/layout.ts)没有声明字段映射的地方。先补齐可往返的定义，再开放正式保存。 |
| 中 | 17 次快速选择在扣住回执时发出 17 次请求。最后只显示正确的 20 元。取消一个不响应信号的测试请求，需要等回执释放才能结束。 | 对允许合并的只读方法设定并发上限和排队策略。将停止等待、拒收旧结果和提供者实际退出分开记录。 |
| 中 | 一个测试求值器改写共享记录时，交换两条边的顺序，另一个消费者读到 1 或 2。求值器抛错会中止本轮后续独立分支。 | [传播器](../../../packages/interaction/semantic-actions/src/ports.ts)浅冻结参数表。规定端口值的不可变性和失败范围，测试异常隔离。 |

以上均为隔离试验。金额和版本反例修改的是临时宿主中样本方法的返回数据。没有修改已安装的业务包。见[复现实验](../../../apps/native/research/convergence/README.zh.md)和[观测记录](../../../apps/native/research/convergence/observed.json)。

## 共用点与分工

| 层次 | 复用 | 收敛时的取舍 |
|---|---|---|
| 声明 | [具名端口与视图](../../../packages/interaction/semantic-actions/src/views.ts)、[组合与副本](../../../packages/interaction/semantic-compositions/src/copies.ts) | 统一定义身份、位置路径、输入输出、字段来源、上下文和依赖缺失诊断。布局包含、业务数据流、插件生命周期各自有顺序。 |
| 编译 | compileFlow、demandFor、propagate 和 numericFlow | 将换算和字段投影显式表示为纯节点。异步调用以输入就绪为前提，完成后启动新的纯求值。 |
| 调用 | [连接运行时](../../../packages/interaction/semantic-actions/src/runtime.ts)、Typert Gateway、RemoteAccess、ResourceFeed | 继续按 Peer 发现、授权、订阅和退役。引用、授权、当前结果及取消信号只在运行时存在。读取与[写工作流](../../../apps/native/semantic/workflow.mjs)分别执行。 |
| 设计 | [工作台工具](../../../apps/native/semantic/composer.mjs)、[聊天设计](../../../apps/native/semantic/chat-design.mjs)和研究目录 | 复用过滤后的描述、临时编号和验证。区分提议、确认试算、保存与审批写入。不得合并不同受众的权限。 |
| 呈现 | [Studio](../../../apps/native/semantic/studio-model.mjs) 与 [NSH](../../../apps/nsh/src/store.ts) | 保留独立布局、展示器和本地选择。共享可解释的定义和测试向量。历史卡片继续只读。 |

## 用 Tavern 论文审查 DeepSeek Harness

论文第 3.3.2 节要求先确定观察等价。比较输出、选择、授权范围、调用次数和撤回后的残留。新旧绑定可以有不同的临时编号，旧编号不能重新生效。第 4.4 节定理 61 至 64 分别约束效应恢复、依赖顺序和解析一致性。把这些条件应用到运行中绑定的生命周期时，还要另行规定多次业务读取的一致性。第 7.4 节区分了组件级响应与值级传播。

定理 66 的进展依赖无环优先关系、有界迭代和有限名字。定理 73 的合流还需独立性、完整提供、无失败静止态和相同编排。有限排列回放只覆盖确定性样例。按第 6.1 节，撤回订阅可以释放资源，已经发出的请求、消息、设备动作和持久写入需要独立的提交或补偿规则。

工程判断以 DeepSeek Harness 上游和本 Fork 为依据。DSH 自带的 [Fiber](../../../vendor/cordis/src/fiber.ts) 在激活时记录已提交的绑定，卸载时等待依赖方释放。同一生成器中的清理按逆序串联，独立注册的异步清理可以重叠。需要严格先后关系的清理应明确串联。

[PluginManager](../../../packages/boot/plugin-manager/src/index.ts) 管理安装与启停，[HMR](../../../packages/boot/hmr/src/index.ts) 处理重载和回滚。Fork 的 [Semantic 会话](../../../packages/interaction/semantic-actions/src/runtime.ts) 在调用前后检查当前绑定和权限。跨方法读取是否来自同一业务版本，仍需由业务接口提供依据。

## 决策顺序

1. 将金额边界和混合版本反例纳入业务验收，先限制不能保证一致性的自动使用场景。
2. 为旧布局、读取方案和混合样例建立只读适配。先比较图的计算结果、阻塞原因和拟调用参数，禁止对照路径再发一次请求。
3. 核对回放、撤权和重启后，再试验共用的异步读取调度和混合定义持久化。旧写入路径、产品审批和模型授权均保持独立。
