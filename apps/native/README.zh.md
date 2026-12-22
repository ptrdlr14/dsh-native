# DSH Native 工作区

[English](README.md) | 中文

[自动读取面板](examples/shipping/README.zh.md) · 首次运行 `pnpm run semantic:shipping`，然后运行 `pnpm run semantic:lab`，在 Studio 和 NSH 中使用普通 Typert 读取方法。

[独立插件](kits/README.zh.md) · 用 `pnpm run native:kit` 创建、检查、安装和管理受信本地包。

[服务操作](semantic/README.zh.md#service-actions) · 使用新 Profile。运行 `pnpm run test:actions` 验证 Typert 发现与撤回。

[Agent 生成工作台](semantic/COMPOSER.md) · 在语义工作区新建会话并使用 `/compose`，预览并批准保存。回归入口为 `pnpm run test:composer`。

[项目和任务选择联动](semantic/STUDIO.md#同级组件的选择联动) · 打开 `/semantic/studio/`，运行 `pnpm run test:selection`。

[递归组合与项目上下文](semantic/STUDIO.md#递归组合与项目上下文) · 同一份组合可多次复制和独立绑定，运行 `pnpm run test:nested` 验证。

[任务组合工作台](semantic/STUDIO.md) · 访问 `/semantic/studio/`，自由组合截止日历、完成概览和状态看板。运行 `pnpm run test:studio` 验证独立装卸与恢复。

[跨来源任务看板与契约](semantic/TASKS.md) · 打开 `/semantic/board/`。在相同端口下用 `pnpm semantic example load projects` 和 `pnpm semantic example load checks` 独立装载两个演示来源。运行 `pnpm run test:board` 复测隔离、撤回和双向写回。

[通用记录集合与动态插件验收](semantic/RECORDS.md) · 已配对的语义客户端打开后，在 Fork 终端执行 `pnpm semantic example load` 即可按契约生成界面。使用非默认端口时请设置 NATIVE_PORT。

**独立语义工作区**　打开 `/semantic/workspace/`，按页面上的短时配对提示授权本机浏览器。它与原版 Native UI 共享 Agent，但独立管理窗口选择、草稿和视图。参见 [协议与部署](semantic/README.zh.md)。可通过 `pnpm run test:workspace` 运行本地模型夹具、两会话并发、配置写入和重启验证。

[语义交互协议及独立客户端](semantic/README.zh.md) · 宿主启动后访问 /semantic/ 查看只读进度，运行 `pnpm run test:semantic` 验证跨连接隔离、命令替换和撤回。

本地分支 `native-ui` 用于个人开发。官方 `pnpm start:web` 和 `dsh web` 入口保留。用 `pnpm native` 单独启动 Native 宿主。默认监听 http://localhost:5180/，检查器见 /inspector.html。

## Native 语义会话

主页面通过[宿主内的消费者](semantic/surface.mjs)接入独立工作区共用的语义运行时。宿主先装配业务服务及其语义贡献，随后为共享的 Native 组件树打开一个受限 Peer。浏览器仍通过 /cordis 接收 MountBatch 更新，语义引用保留在宿主内。

打开 /inspector.html#semantic 可检查当前订阅、去重的操作名称和成功次数。模型配置、会话创建与切换、历史翻页、按轮取消、任务数据、目标操作和已加载插件目录均通过语义目录接入。独立工作区的业务变更通过观察同步，窗口内的选择不会改变共享界面的当前会话。仅订阅当前会话的消息、轨迹与任务。更换提供者后，原有操作需要重新绑定。

运行 `pnpm run test:workspace` 验证 WebSocket 和 Native 双向同步，运行 `pnpm run test:native` 验证模型权限撤销与提供者替换。插件市场、Native 外壳布局、展示偏好和浏览器行为仍由应用实现。连接到 /cordis 的各窗口共享同一展示状态和身份，需要独立选择时使用已配对工作区。

## 对话中的只读表单

运行 `pnpm run semantic:chat-design` 可以在聊天里提出需求、查看字段规则、确认试算并继续修改。每个参与设计的方法需要 `--design-read` 和同名 `--semantic-read` 授权。保存只在用户点击后发生。可选的 `--keep` 保留实验 Profile。见[对话设计示例](research/natural/README.zh.md)。

在已构建的 Fork 根目录运行 `pnpm run semantic:chat`。演示使用临时 Profile 和本机 Magpie 网关的 selfhost/qwen，需要宿主环境中的 MAGPIE_API_KEY。使用 `pnpm run semantic:chat --fixture` 可以改用本机固定回复，无需模型凭据。两种方式都安装[配送联算示例](research/natural/README.zh.md)并调用四个只读业务插件。示例使用测试商品和本地费率。关闭宿主时删除临时 Profile。

打开终端打印的主页，或运行 `pnpm run native:nsh` 并在“更多 → 设置 → 连接”填写同一端口。向 Agent 发送“请给我一个能调整商品、配送方式和保价的配送联算交互表单，让我自己试算运费。”。Agent 可以选择直接回答。若出现表单，选择 A、加急、否，点击“查询”，预览应显示 3 公斤、2000 分、1 天。调整参数后可再次查询，不会再次请求模型。

常规 Native 宿主只有同时通过 `--semantic-read` 和 `--chat-read` 明确开放的同一读取方法才会进入聊天候选。两个参数分别传入完整的 `包名#命名空间/方法`。开放前要确认输入和结果可以保存在会话中。首版支持最多六个必填的枚举、布尔或数值输入和最多八个顶层标量结果。宿主将表单标题、输入说明与临时编号提供给 Agent。DSH 每轮最多接收一张操作卡片。模型的提议不会执行读取，点击后仍按原连接的授权和提供者绑定检查。

当前回复中的表单仅对发起方可操作。Native Web 窗口共用一条展示连接。切换会话、发起下一轮或最后一个共享窗口断开后，旧卡片只保留最近一次成功查询的参数和结果。未查询的卡片只保留标题与未查询状态。快照没有操作凭据或实时订阅。持久化 Profile 重新打开历史时不会重放请求。运行 `pnpm run test:semantic-chat` 验证授权与恢复，运行 `pnpm run test:semantic-chat:macos` 验证离屏 AppKit 交互。

点击当前卡片的“添加到工作台”可以保存一份独立布局。Web 将其保存到当前 Profile 的 Studio，打开时按已有流程配对。NSH 在客户端本地保存副本。只复制稳定的表单标识与位置，不带入本次选项、报价、临时引用或权限。Web 演示使用的临时 Profile 仅保留到宿主退出。有关核对、加载和替换方案的步骤，见[组合实验](research/natural/README.zh.md)。

在 Native Web 输入框中键入 `/` 打开指令菜单。在开头或空格后键入 `@` 可筛选侧栏列出的会话标题，使用方向键和回车插入标题，按 Escape 关闭列表。该操作只插入标题文本，不附带消息或文件。搜索会话时，聊天草稿与搜索框内容保持独立。

## Web 界面对照

浏览器打开 /parity.html。选择新会话、账号菜单、通用设置、模型、插件、自动化任务或窄屏，可以拖动分隔线或查看放大的差异。对照图来自同尺寸的官方 Web 0.2.1-rc.5 和本工作树空白 Profile。仅用于验收，实际应用通过 Native 组件树绘制。图标和字标来自官方 Web，浏览器标签标题保留 Cordis Native。

桌面左下角「更多 → 设置 → 模型 → 添加模型提供商」进入自定义模型 API。默认应用保留本机模型，验收截图使用未配置的实例。插件和自动化任务页目前只展示可用范围。实验插件开关仅示意未启用状态。添加插件进入本地目录，自动化新建进入对话。尚无完整的账号登录、文件访问、终端、自动执行、所有权限模式与模型协议。首页和设置已覆盖浅色及深色外观对照。

## 开发

使用项目锁定的 pnpm 和 Node ^24.22.3 或 >=26.13.1。UI 内核、适配器、Web 资源和 Swift 源码均位于本仓库。请在 Git 检出目录根部构建，上游构建脚本会读取 Git 元数据。

```sh
pnpm --version
pnpm install --frozen-lockfile
pnpm run build:artifacts
pnpm native
pnpm native --build
pnpm run typecheck:native
pnpm run test:native-profile
pnpm run test:flow
pnpm run test:recovery
pnpm run test:stability
pnpm run test:native
pnpm run test:native --live
```

首次启动在「设置 → 模型 · Models → 添加自定义提供商 · Add a custom provider」填写提供商 ID、OpenAI Chat Completions 的 Base URL 和模型 ID。当前部署使用 magpie、http://127.0.0.1:3425/v1 和 selfhost/qwen。保存后由上游 ConfigEditor 和 SettingsForms 写入 llm-pi-ai，Agent 首次发送时绑定路由。选择其他提供商影响新会话。每条自定义路由目前只添加一个模型。

密钥从宿主 MAGPIE_API_KEY 读取。仅接受运维指定的 MAGPIE_TARGET 加 /v1，默认是上述回环地址。表单和配置中不填写明文密钥。保存校验本机模型目录，实际生成才能确认网关可用。--live 会发起模型请求并使用独立临时配置。

## 本地恢复与只读客户端

启用 `DSH_NATIVE_PERSIST=1` 后，宿主使用 Profile 中的 sessions 目录保存 DSH 事件，使用 native-threads.json 记录会话身份和路由。日志可能包含私人消息和工具结果。请保护整个目录。启用相同选项重启可恢复会话。恢复过程取消未完成的队列输入，不会自动重新提交。关闭选项不会删除现有日志。

在配对工作区使用 `/semantic/workspace/?drafts=tab` 可在当前标签页刷新后恢复已有会话的输入。Swift 使用 `--keep-drafts` 时按端口和会话在本机应用支持目录保存私有明文草稿。新会话尚未取得身份时只保存在内存中。

在宿主浏览器打开 `/semantic/mobile/`，单独配对只读任务。运行 `cargo run --locked --manifest-path apps/native/tui/Cargo.toml` 启动独立终端。设置 NATIVE_PORT 选择端口。Tab 切换来源，方向键选择任务，q 退出。运行 `pnpm run test:reader` 复测两个客户端的只读权限。

## 具名 Profile 与 macOS

运行 `NATIVE_PORT=5198 pnpm native --profile studio`。默认名称为 native。DSH_NATIVE_HOME 指定独立目录，DSH_NATIVE_PROFILE 指定默认名称。重复传入 `--patch <path>` 可按顺序叠加受信本地配置。宿主持有文件锁直到退出，同一个 Profile 只允许一个 Native 写入者。

宿主运行后，在第二个终端执行以下命令。示例为验收 Profile 保存两份组合，首次创建一次即可。重启后重新加载 projects 示例。

```sh
NATIVE_PORT=5198 pnpm semantic example load projects
NATIVE_PORT=5198 node apps/native/examples/linked-layout.mjs
pnpm run native:macos
pnpm run test:macos-demand
open "apps/native/.state/macos/Cordis Studio.app" --args --port 5198
```

Cordis Studio 使用 SwiftUI、AppKit 和 URLSession，要求 macOS 14 或更新版本。构建脚本为当前机器架构生成本地签名的应用。客户端仅使用该端口的本机 desktop 凭据，默认仅在内存中保留草稿。支持新建会话、选择模型、历史翻页、停止生成和查看任务组合。任务视图为只读，编辑和其他展示方式由 Web 工作台提供。可选测试参数 `--verify --ask` 要求已加载示例，并会发起真实模型请求。

## 边界

- 使用 loadProfile、readProfilePatches 和 boot 装配 Native 内置插件。诊断日志沿用同一个根的日志服务，启动失败后也会清理。官方 Web 入口保持独立。
- profile.mjs 从 base 和 web-app 的补丁选取 19 个模块，另加插件市场和 semantic-actions。原 Profile 中的权限、网络和执行类服务未全量启用。新 Profile 的工具白名单启用 todo_write、layout_catalog 和 layout_propose。后两项仅在工作台组合轮次提供能力。上游工作区、文件操作、自动执行和完整授权不在本轮范围内。
- 首次生成 apps/native/.state/profiles/native，后续重新载入。可指定独立的 DSH_NATIVE_HOME，不要指向用户正式配置。Profile 保存模型条目和本地示例插件，默认在内存中保留 Agent 和消息。默认选中恢复列表中的第一条路由。不要并发写同一 Profile。
- 单一应用内共用一个 Context、Registry 和 Fiber 树。test.mjs 核对根和同一 UiKernel 注册记录、表单输入、拒绝其他端点、密钥隔离、销毁后恢复和可选真实推理。Native 为独立的本地开发入口，尚未发布 CLI 子命令。
- 图标取自上游 apps/web/public/favicon*.svg 和 apps/desktop/resources/icon-macos.png，浏览器标签保留 Cordis Native 名称用于区分版本。参见上游 BRAND_GUIDELINES.zh.md。 web/assets/dsh 中的界面 SVG 来自本机 Web 0.2.1-rc.5 构建，MIT 声明见 src/plugins/dsh/LICENSE。
