# 从普通 DSH 插件生成读取面板

[English](README.md) | 中文

## 运行

先完成 [Native 宿主](../../README.zh.md) 的构建，再从 Fork 根目录运行以下命令。首次准备时，官方 Typert 生成器编译[普通业务服务](src/index.ts)，PluginManager 离线安装包并启用 Loader 条目。在空的 reads-demo Profile 中，准备命令还会保存两个独立的试算位置。

```sh
pnpm run semantic:shipping
NATIVE_PORT=5213 pnpm run semantic:lab
```

打开 `http://localhost:5213/semantic/studio/`，按页面提示配对并选择“配送方案对比”。在 NSH 客户端中连接 5213，打开“运费试算”。输入 3 公斤、加急、不保价，执行读取后应显示 20 元、1 天及四项费用。切换为标准配送、保价，应显示 16 元、3 天。示例使用本地费率，没有请求承运商。

在“全部可用视图”或 NSH 侧栏选择 `llm/listConfigurableProviders`，可通过同一机制读取 DSH 自带的模型提供商目录。界面不会发起模型请求。读取结果只在当前展示位置保留。修改输入后重新执行。

## 接入与授权

宿主通过可重复参数 `--semantic-read '包名#命名空间/方法'` 明确选择全局读取方法。普通插件导出生成的 `./typert`，不需要编写展示器或声明 Semantic 资源。宿主复用 Typert Loader、RemoteAccess 和 Gateway。可选的作者提示与第三方增强仍然适用。

此选项向已配对的交互 Studio 和 NSH 连接授予调用权限。类型信息无法证明一个方法没有副作用。仅选择经过审查、允许该角色读取全部返回字段的方法。不要用此参数公开写入、凭据或私有配置。该参数不会把方法加入 Agent 工具、预览、任务板、普通配对工作区或只读移动客户端。

当前支持具有严格 JSON 输入与输出契约的直接单次调用。自动表单适用于封闭对象中的字符串、数字、整数、布尔值和枚举，不会猜测复杂参数。未获授权或依赖撤回后，旧引用不再可用。授权策略由本机启动参数决定，布局中不保存参数值、结果或连接引用。

## 验证

运行 `pnpm run test:generated` 检查生成、装卸、读取校验、授权裁剪、在途撤回和冷启动。macOS 上运行 `pnpm run test:generated:macos` 检查原生 AppKit 控件、面板复制和内置目录。普通业务代码只有 [src/index.ts](src/index.ts)。[build.mjs](build.mjs) 与 [prepare.mjs](prepare.mjs) 是开发和演示工具，不会打进业务包。
