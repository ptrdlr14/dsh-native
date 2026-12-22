# 01 · 上游启动与发现

[English](01-upstream-architecture.md) | 中文

范围以[上游快照](../evidence/upstream.json)中的本地源码版本为准。“受支持”按[应用启动契约](../../architecture.zh.md#application-launch)判定，脚本能跑通只是运行证据。

## F1 · 两条启动路径

CLI 选择 Profile，叠加 Bundle 和 Profile 补丁，再通过 Loader 挂载。packages/boot/app-boot/src/index.ts:1353–1418 的 boot 创建业务 Context 和临时诊断 Context，并释放后者。packages/client/web/src/boot.ts:84 在浏览器另建 Context。这些 Context 都不是 Native 宿主的子 Fiber。

[隔离启动实验](../evidence/roots.json)在空配置下计到两个根。返回前只有第二个根触发清理标记，准备阶段故意失败则两者均触发。createNative 计到一个根，停止时触发清理。计数在导入后开始，只统计本进程解析到的 Cordis 构造器，未统计独立浏览器进程。

Fork 的脚本经 apps/native/main.mjs:15–30 调用相邻仓库的 createHarnessApp。profile.mjs 从两个 Bundle 选取 16 项，另加市场，仅初始化时写补丁。Loader 解析 cordis: 别名并等待收敛。installSemantic 随后直接挂载一组插件。任务展示贡献和通道由 Vite 路径另挂。[探针](../evidence/probe.mjs)在同一根上先看到 0 个展示定义，装配后看到 5 个。只调用 createNative 的无界面消费者拿不到默认视图。

应用入口检查通过。scripts/verify-application-entrypoints.ts:55–63、148–164 固定了特定脚本并检查 demo 命名，不能据此断言 native 已经走 CLI。正式接入前应针对具名 Profile 从启动起累计根创建次数，包含临时根。直接换用 boot 会违反严格单根约束。

## F2 · 目录能证明什么

扫描 438 个两级包清单，55 个导出 Typert Host，60 个命名空间共 338 个端点，其中 289 个一元、49 个流式。仅 223 个具备双侧严格 Schema 投影。上游选入的 Remote 门面有 171 项。生成描述、公开 API、接收服务已激活和当前获准调用须分别计数。

初始 Native Profile 有 RemoteAccess，未装 Typert 和 Gateway。加默认 Typert Loader 发现 0 项，显式指定 Plugin Manager 包得到 15 项。Goal、LLM、Plugin Manager、Market 四类接收服务的名称能对上 29 条描述，但并未公开。Session Controller 注册了 20 条描述，接收服务仍缺失。加入 Gateway 和 Typert 后还缺 agentDefaultModel、attachments、fileUploads、sessionQuery、workspaceRegistry。

先选有真实包身份的只读能力，验收描述出现、所有者读取、访客拒绝、撤权、卸载与重装。无须等待完整 Session Controller。
