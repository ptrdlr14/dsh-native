# 商品选择与运费表单的混合组合

[English](README.md) | 中文

## 体验

在已构建的 Native Fork 根目录任选一个入口。每次运行使用一个 Cordis 根、独立的临时 Profile 和两个通过 PluginManager 离线安装的示例包。[商品插件](catalog/src/index.ts)发布列表与更新流，[运费插件](../../examples/shipping/src/index.ts)提供单次只读试算。关闭实验会清理临时 Profile。切换商品不会创建订单或调用承运商。

```sh
pnpm run research:hybrid
pnpm run research:hybrid:macos
```

Web 使用终端打印的本机地址。按页面提示从仓库根目录完成配对。配对授予临时工作区的访问权限。原生实验需要 macOS 和 NSH 0.10.1。两个入口使用同一份[已核对的模型提案](evidence/one.json)，均无需模型凭据。它们是独立研究入口，未接入聊天或常规工作台的保存功能。

1. 点击商品 A，右侧显示商品资料，下方显示 3 公斤。选择“加急”和“否”，点击“试算并跟随商品”。运费为 20 元，预计 1 天。
2. 点击商品 B，重量更新为 4 公斤。原报价清空，自动读取新报价 23 元。两次查询都使用加急、不保价。
3. 将配送方式改为标准。旧报价消失，跟随暂停。点击商品 C，包装重量为零，包裹总重为 1 公斤。再次点击试算，运费为 8 元，预计 3 天。

## 研究范围

[推理脚本](infer.mjs)通过宿主 llm.stream 调用本机 selfhost/qwen。输入包括用户目标、临时编号、展示器类型、自然语言字段说明、类型和枚举。模型看不到本次商品行、原始字段名、服务名或执行引用。宿主确定候选包、三个区域和记录联动方式。模型为左、右、下三个位置选择视图，并决定如何用选中行的数值填充一个表单参数，其余参数由用户填写。

- [正常次序](evidence/one.json)和[反转编号及顺序](evidence/reverse.json)都选中列表、同源详情和运费表单。两次都用净重加包装克重乘 0.001，配送方式与保价由用户选择。
- [缺失包装重量](evidence/missing.json)只移除了发给模型的包装字段，模型要求补充该重量。这份记录不能加载执行。
- 负例将库存 8 当作 8 公斤。真实试算返回 35 元，正确运费为 20 元。类型和图结构无法识别这个错误。三次观测是针对这些样例的研究，不能推断一般准确率。

以下命令的第一步要求宿主设置 MAGPIE_API_KEY。可加 --reverse 或 --ambiguous 复现不同条件。先核对商品字段说明、目标参数、换算和手填项，再用打印的摘要替换 DIGEST。每个启动命令都会根据当前获准的接口重新编译，拒绝来源、字段、结构或摘要不匹配的方案。摘要只确认文件内容。它无法验证业务含义或证明发布者身份。

```sh
pnpm run research:hybrid:live --out proposal.json
pnpm run research:hybrid --proposal proposal.json --confirm DIGEST
pnpm run research:hybrid:macos --proposal proposal.json --confirm DIGEST
```

## 实现与边界

[编译器](plan.mjs)复用 planProposal 和同源记录端口，给当前表单位置补充一个必需的 record 输入。两个消费者均连接到同一列表位置。[会话](session.mjs)复用 Studio 的按需订阅、选择和 resolveTree，同时用 numericFlow 计算一个只读参数。Web 复用列表、详情、标量控件与结果渲染，NSH 复用 ScalarForm 和结果解析。商品实例和界面骨架由实验提供。没有持久化通用的混合连线格式。

商品集合的开放需要显式声明 semanticCollections 并分别授予列表和流。NSH 还要有对应的资源访问权。页面加载和方案发现不会请求运费。首次主动试算后，切换商品或选中行更新会立即清空旧结果，并用本次参数重算。修改手填参数、删除选中行、撤权或插件撤回时停止跟随。每次查询使用独立代次，晚到的旧结果不能覆盖当前报价。已发出的读取可能继续完成。此策略仅适用于已审查的只读方法。

```sh
pnpm run test:hybrid
pnpm run test:hybrid:macos
```

[回归](test.mjs)覆盖延迟响应、A → B → A、同一商品修改、无关行更新、删除、手填参数覆盖、跨客户端隔离、权限变化和插件热装卸。离屏 AppKit 测试使用真实的本机 Semantic 连接。
