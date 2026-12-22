---
description: "在 Profile 中保存带版本的布局定义，并在校验和替换成功后通知消费者。"
kind: "package-reference"
---

# @deepseek-ai/dsh-semantic-compositions

[English](README.md) | 中文

## 概述

这个宿主服务管理同一 Profile 的平面与递归布局。布局保存稳定引用、位置 ID、可选的上下文键和同级联动。两个调用者可根据各自获准的目录解析同一份定义。

## 目录

- [使用此包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用此包

在提供 profileContext 的 Loader 树中挂载此包。消费插件注入 semanticCompositions，先订阅再用 list 读取基线。调用 save 时传入版本、实时解析函数和受调用者授权约束的信号。编辑时带上布局 ID。删除时调用 remove，传入当前版本和 ID。

<a id="understand-the-implementation"></a>
## 了解实现

composition 集合存放平面工作区布局。task-layout 集合还接受嵌套组合和资源面板。两者沿用原有文件名，各自维护版本。输入结构和图校验通过 layout 子路径导出。

服务在文件锁内重读版本并检查每个根，拒绝悬空布局引用、环和已知不兼容的联动。暂时缺失的视图提供者可稍后恢复。每次尝试重命名之前再次检查实时联动。监听者收到通知时可以读取已提交的版本。

每个 Profile 的每个集合最多保存 64 个顶层组合。每份定义最多包含 12 个直接条目。每个根最多展开 6 层、96 个条目，重复位置分别计数。

插入已有组合时，服务为每个位置递归创建副本并设置 `owner`。顶层列表只显示没有这个字段的定义。副本沿用内部位置名称，以便保留连线。修改或删除原件不影响副本。从父组合中移除位置时，服务回收该分支。旧文件在内存中展开，首次成功修改后写入新结构。见[升级指南](../../../docs/upgrade-guide/v0.3.0-rc.4/native-layout-copies/guide.zh.md)。

递归组合可以公开具名输入和输出。端点由直接子项和端口名组成。每个直接位置使用独立的实例 UUID，包括重复放置的叶视图。未指定 UUID 的旧叶视图沿用 ID、@ 和版本。联动与跟随引用使用相同的位置地址。上下文按维度、来源、版本和标识收窄继承数据。缺失、不支持或冲突的上下文会阻塞对应分支。默认维度为 project。联动从输出连接到输入，必需联动仅为当前位置追加条件。semantic-actions 的 views 入口提供 compileFlow 和 propagate。编译阶段展开重复实例，检查名称、环和重复写入，并向上游传递需求。求值阶段按依赖顺序将可用的值传到下游。文件只保存声明。

<a id="further-exploration"></a>
## 进一步探索

获准视图的发现方式与 Cordis 接口见[语义操作](../../../docs/subsystems/semantic-actions.zh.md)。

<a id="model-experience"></a>
## 模型体验

无。此包不注册模型工具或系统提示。

#### KV Cache 影响

没有直接影响。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- 宿主负责调用者认证和 Profile 访问控制。通知仅覆盖当前服务实例，不监控外部文件编辑。重命名开始后的取消无法撤销已经成功的替换。

<a id="dev-note"></a>
### 开发备注

构建宿主产物后，在工作区根目录运行 `pnpm semantic:headless`。示例创建临时 Profile，再由第二个进程恢复已保存的布局。包测试还覆盖并发写入、取消和订阅清理。
