# 依赖闭包

[English](dependencies.md) | 中文

[导入清单](../evidence/modules.json)记录 bridge.mjs 的 9 处直接调用，指向 7 个不同的相邻文件。Vite 根目录另算一项。第二列路径相对 cordis-survey/cordis-ui-native。

| Fork 调用方 | 相邻依赖 | 边界验收 |
|---|---|---|
| main.mjs:16 | server/dsh/entry.ts | 不挂 UI 内核时独立装配插件 |
| main.mjs:30 | server/host.ts | 移除 Vite 之前明确 HTTP 所有权与停机行为 |
| main.mjs:53 | web/ | 不依赖相邻资源的本地构建 |
| profile.mjs:14 | server/dsh/adapters.ts | 提供者重新出现时复核版本 |
| profile.mjs:15 | server/dsh/local-package.ts | 单独隔离受信包安装演示 |
| profile.mjs:16 | server/dsh/session.ts | 保留线程归属、取消和历史过滤 |
| models.mjs、plugins.mjs、workbench.mjs | src/sdk.ts | 仅参考呈现器需要组件 SDK |
| test.mjs | src/plugin.ts | 保留与 Fork Cordis 的身份检查 |

entry.ts 还导入检查器、Native 入口、后端、Todo 停靠区、适配器、面板、示例库、设置、工作区和市场。只拷贝七个文件仍会缺失传递依赖及包元数据。计算导入和资源读取须另列，除了 TypeScript 解析还要在运行时验证安装包身份。
