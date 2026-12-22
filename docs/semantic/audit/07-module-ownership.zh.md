# 07 · 模块归属与独立交付

[English](07-module-ownership.md) | 中文

## F8 · 工作树尚不能独立交付

[清单](../evidence/modules.json)覆盖 apps/native 下 54 个未忽略文件、10,306 行，包括测试、文档与 HTML。它记录直接导入和桥接调用，不代表传递闭包。9 处调用依赖 7 个不同的相邻路径，其中一个是测试用插件导入。Vite 另将相邻 web 目录作为根。

把 CORDIS_NATIVE_ROOT 指向不存在的临时目录后，导入 main.mjs 在启动前即因 server/dsh/adapters.ts 缺失报 ERR_MODULE_NOT_FOUND。现有本机构建不足以证明可部署。根清单脚本是已跟踪修改，54 个文件采样时均未跟踪，单看已跟踪差异会漏掉实现。

## 职责分界

先让 Profile、宿主插件和领域投影在 Fork 内自洽，再决定拆包粒度。领域存储、渲染实现与协议数据分开。先核对[依赖闭包](../architecture/dependencies.zh.md)和[文件映射](../migration/module-map.zh.md)。第二个应用不应为了注册视图而被迫导入 Vite 入口。

独立检出后验证无相邻路径和绝对导入、Cordis 模块身份唯一、设置可用、无模型会话、展示发现及正常关闭。此前保留现有实验入口作对照。
