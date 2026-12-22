# Cordis Desktop

[English](README.md) | 中文

这是使用 Native Shell 0.10.1、TSX 和 AppKit 构建的实验性 macOS 客户端。它有独立的窗口和连接。[Native 宿主](../native/README.zh.md)管理 Cordis 根、Agent 会话、模型配置和插件生命周期。客户端通过 [Semantic v1](../native/semantic/README.zh.md) 收发 JSON，不嵌入 Web UI，也不启动额外宿主。

## 运行

请用已完成依赖构建的 Fork Git 检出，将 nsh 0.10.1 加入 PATH，或使用本机已有的 mise 安装。在仓库根目录的两个终端分别运行 `pnpm native` 和 `pnpm native:nsh`。客户端也可通过 `pnpm run build:nsh` 打包，产物为 `apps/nsh/dist/Cordis Desktop.app`，使用本机临时签名，未经 Apple 公证。运行 `pnpm run test:nsh` 检查编译和无界面交互，运行 `pnpm run test:nsh:macos` 检查离屏 AppKit 控件，以及使用本地模拟模型的临时宿主。

在更多 → 设置 → 连接中修改本机端口。首次启动优先选择已有 Studio 凭据的 5198，否则尝试 5180。使用新版宿主时，在设置 → 模型中添加自定义提供商，沿用宿主提供的地址。宿主从 MAGPIE_API_KEY 读取密钥，不要把密钥写入输入框或网址。客户端只保存显示偏好和端口，未发送草稿仅保存在进程内存中。

首次连接可配置但暂无模型的宿主时，选择“添加模型”进入模型设置，或选择“稍后设置”。关闭引导的选择保存在本机偏好中。侧栏可以新建会话分组、选择分组视图、归档或筛选会话。分组、归档标记和每个分组的新会话草稿仅保留在当前窗口内，切换宿主端口时重置。新分组不会授予文件权限。

## 下载与更新

[Cordis Desktop 构建](../../.github/workflows/nsh-macos.yml)面向 macOS 14 及以上的 Apple Silicon Mac。优先下载 [Releases](https://github.com/ptrdlr14/dsh-native/releases) 中的 DMG，也可以从成功的 [CI 构建](https://github.com/ptrdlr14/dsh-native/actions/workflows/nsh-macos.yml)下载并解压 `Cordis-Desktop-DMG`。打开磁盘映像，把 Cordis Desktop 拖到“应用程序”。镜像只包含 NSH 客户端，使用临时签名，未经 Apple 公证。系统可能拦截下载的应用。只使用自己信任的构建。仍需单独启动 DSH Native 宿主。

在仓库根目录使用已登录的 GitHub CLI。运行 `pnpm run update:nsh --ci --check` 可从 `ptrdlr14/dsh-native` 下载最近一次成功的开发构建，验证 SHA-256、签名、版本和架构后删除临时文件。摘要与包来自同一下载渠道，不能独立证明发布者身份。关闭 Cordis Desktop 后，运行 `pnpm run update:nsh --ci` 安装到 `~/Applications/Cordis Desktop.app`。运行 `pnpm run update:nsh` 获取最新公开的稳定版。更新器在同一目录的隐藏文件夹中保留旧应用并打印路径。应用不会自动检查更新。

### 签名界面更新

首次需要安装支持 OTA 的 DMG。在“设置 → 软件更新”中选择“检查更新”，客户端才会向 GitHub Releases 请求 `ptrdlr14/dsh-native` 的签名清单。兼容的新构建可以更新 TSX 和导入的资源。下载后保存在应用数据目录的 `updates/` 中，NSH 验证签名后于下次启动时启用。重启前请处理未发送的草稿并等待当前操作完成。新包首次试运行中断时会恢复到先前可用的代码。DSH 宿主保持运行。升级运行时、原生权限或信任配置仍需新版 DMG。仅生成 CI 产物或草稿不会开启线上更新。

## 构建与发版

运行 `pnpm run release:nsh` 在 `apps/nsh/dist/release/` 生成主要下载文件 DMG、命令行更新器使用的带版本 ZIP 及 SHA-256 校验文件。可追加版本与正整数构建号，例如 `pnpm run release:nsh 0.1.1 2`。脚本只暂存构建所需文件，在临时目录运行类型检查、组件测试和离屏 AppKit 测试，解压验证后再交付。

向 `native-dev` 推送客户端或相关打包文件会生成保留 14 天的 Actions 产物。要发版，在 GitHub Actions 中选择 Cordis Desktop for macOS 并从 `native-dev` 手动运行。默认 `build` 只构建，`draft` 创建草稿，`publish` 上传完成后公开发布。后两项需输入未使用的三段版本号，例如 `0.1.1`，对应标签为 `nsh-v0.1.1`。已有草稿请从 Releases 页面核对并发布，不要重复创建。

### 向草稿添加签名包

同时交付 DMG 和 OTA 时选择 `draft`。维护者检出草稿对应的提交，在干净工作树中执行 `pnpm run ota:nsh VERSION BUILD --attach-draft`，版本和构建号取自草稿里的 ZIP。该命令在本机签名并验证，只上传 `.nshpkg`、`latest.json` 和 `latest.json.sig`。省略 `--attach-draft` 时只写本地文件。核对产物后再发布草稿。直接选择 `publish` 仅发布完整客户端。GitHub 使用最新公开稳定版，发布缺少 OTA 文件的新版本会中断更新源。界面包与安装包共用递增的构建号。

签名工具从 `DSH_NSH_SIGNING_DIR` 或默认目录 `~/.local/share/dsh-native/nsh-signing` 读取 `root.pub`、`release.secret`、`release.cert`、`update.pub` 和 `update.secret`。根私钥应离线保管。根密钥为当前应用 ID 认证发布密钥，证书需在到期前续签。更新密钥为清单签名。独立分发者需在 `nsh.json` 中配置自己的密钥和仓库。在 Apple Silicon Mac 上运行 `pnpm run test:nsh:ota`，使用临时签名和本机回环服务验证更新、拒绝和恢复。参见 [NSH OTA](https://nsh.dev/docs/ota-updates)。

## 机械臂模拟

运行 `pnpm run robot:lab` 启动独立的 [LeRobot.js 模拟插件](../native/examples/dsh-plugin-lerobot/README.zh.md) 和 NSH 工作台。侧栏入口仅在宿主发布模拟能力并授权后显示。在聊天框键入 `/` 并选择「机械臂实验室」，或粘贴 `/robot`。如果没有模拟器，客户端会显示启动命令。`/compose` 的组合规划需在配对的语义工作区中发起。

在实验室的布局菜单中可复制当前布局、切换或删除副本。每个副本分别保存面板显隐和展示器选择。实验室将这些偏好保存在应用数据目录的 `cordis-lab.json`，与普通桌面设置、Web 布局分开，不保存临时引用。切换到“组合面板”后，可添加、移动、复制或移除面板和嵌套分组。每次插入都会复制整个分组。仪表工作台最多六层，每层最多十二个直接子项，总计最多 96 个位置。

## 展示扩展

[立体展示器](../nsh-extensions/lerobot/RobotLab.tsx)单独构建。只有实验室启动器默认加载它。运行 `pnpm run robot:lab --plain --dual` 可用内置组合面板操作两台模拟器。业务契约可以指定推荐展示器。用户的明确选择优先。安装其他兼容展示器只会增加候选项。

[1.0 接口](src/extension-api.ts)提供界面组件和注册函数。扩展仅导入接口类型。宿主为当前位置提供业务资源和操作。扩展与应用共享权限，只使用可信的代码和签名根。

在仓库根目录执行 `pnpm run build:nsh:extension apps/nsh-extensions/lerobot KEY CERT ROOT OUTPUT 1`，依次将 KEY、CERT、ROOT、OUTPUT 替换为 NSH 签名密钥路径、签名证书路径、受信根公钥路径和新的输出目录。命令在本机生成已签名的扩展和内含该扩展的 macOS 应用，应用使用本机临时签名，不上传文件。普通桌面构建不携带扩展信任根。参见 [NSH 签名指南](https://nsh.dev/docs/extensions/)。

安装 Cargo 和 NSH 0.10.1 后，运行 `pnpm run test:nsh:extensions` 验证签名、安装、升级、激活失败回退、拒绝旧版本及宿主不匹配的包。测试在 NSH 离屏引擎中加载正式包。AppKit 测试通过源码加载同一个展示器。

## 访问范围与限制

新版宿主在 `~/.cache/cordis-ui-native/nsh/` 生成权限为 0600 的专用凭据。它可操作已管理会话、模型设置和会话目标，读取插件信息、任务和运行轨迹。它不能切换其他界面的当前会话、安装插件、审批提案或写入布局。宿主配置变更会影响其他客户端。仅适用于可信本机 Profile 和插件。

仅在兼容旧版 5198 演示时，执行 `node apps/nsh/legacy.mjs` 可将已有 desktop 凭据硬链接到专用目录，无需复制密钥。旧版 desktop 权限不支持模型配置、插件目录和目标操作。停用该演示时移除兼容链接。不要链接 workspace 凭据。

斜杠菜单提供客户端快捷操作，@ 插入会话标题。文件访问、终端、定时执行、任意 Agent 预设和完整插件市场尚未实现。参见[设计与动效](DESIGN.md)。assets 下的 SVG 来自 Fork 已有的 Web 参考资源，包含一份深色字标变体。遵循[许可证](assets/LICENSE)和上游[品牌指引](../../BRAND_GUIDELINES.zh.md)。本应用为独立客户端。
