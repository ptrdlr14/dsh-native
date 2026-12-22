# 自然语言发现跨插件联动

[English](README.md) | 中文

## 在对话中设计表单

在已构建的 Fork 根目录任选一种启动方式。默认通过本机 Magpie 网关的 selfhost/qwen 设计，需在宿主环境配置 MAGPIE_API_KEY。`--fixture` 使用固定的两轮示例回复，业务查询仍由四个已安装的插件执行。两种方式均可加 `--keep`，分别使用 `apps/native/.state/design-chat/live` 和 `apps/native/.state/design-chat/fixture`。未选保留时停止宿主会清理临时 Profile。

```sh
pnpm run semantic:chat-design
pnpm run semantic:chat-design --fixture
pnpm run semantic:chat-design --keep
```

打开终端打印的主页，或在 NSH 的“更多 → 设置 → 连接”填写同一端口。首次启动没有预置的组合。发送“请帮我做一个配送联算工具。每次寄一件商品和全部包装。让我依次选商品编号、配送方式、是否保价，只显示包裹总重和配送预览服务的文字结果。”

1. 查看卡片列出的来源和结果。展开“查看计算规则”核对字段和单位换算。预览阶段没有发起业务查询。可以点击“放弃方案”，也可以继续说明需要修改的地方。
2. 选择商品 A、加急、否，点击“确认试算”。本地示例费率下应显示 2000 分、1 天。成功试算后可点击“添加到工作台”。
3. 继续发送“隐藏重量，把配送方式移到最前，只保留配送预览一行，其他计算规则不变。”。检查新的完整方案并再次试算。第二次保存创建独立副本，原布局保持不变。
4. 回看历史只展示上次成功的参数和结果。Web Studio 需要本机配对，NSH 在本地保存布局。启用保留模式并用同一模式重新启动，可恢复已保存的定义和会话。

普通 Native 宿主使用 `--design-read` 选择可以参与设计的只读方法，每项同时需要相同的 `--semantic-read`。宿主只提供当前连接获准的说明、标量类型、枚举和临时字段编号。模型可以选择其中的子集。不得开放敏感参数、结果或有副作用的方法。模型可能只回复文字，也可能提出语义错误的公式。请核对实际规则。格式错误、未知字段、缺失输入和循环会阻止试算。

[设计模块](../../semantic/chat-design.mjs)复用 DSH 操作卡片和[组合执行器](../../semantic/read-plan.mjs)。保存时，Profile 内的 `native-read-plans` 目录按内容和客户端类别保留只读定义，最多 128 份。此处不保存调用凭据或查询结果。删除布局不会清理定义文件。重启时重新检查方法授权和字段说明，未恢复的依赖不能执行。NSH 的布局仍在本地，保存的计划不会自动成为 Web 工作台。运行 `pnpm run test:chat-design` 检查权限与重启，运行 `pnpm run test:chat-design:macos` 检查离屏操作。

## 从独立安装的插件发现联动

在已构建的 Fork 根目录运行下列命令。默认演示加载[已核对的示例提案](evidence/read-plan.json)，不调用模型。临时 Profile 启动后，打开终端打印的 Studio 地址，按终端提示将配对码替换到命令中。在本仓库的 NSH 客户端中，也可以通过“更多 → 设置 → 连接”连接同一端口。用 Ctrl+C 停止宿主。

```sh
pnpm run semantic:linked
```

选择“配送联算”，指定商品、配送方式和是否保价，点击“执行读取”。加急且不保价时，商品 A 的 2.75 公斤净重加 250 克包装得到 3 公斤，预览显示 2000 分、1 天。商品 B 的 3.5 公斤净重加 500 克包装得到 4 公斤，预览显示 2300 分、1 天。这些是测试商品与本地示例费率。

## 用自然语言生成只读组合

```sh
pnpm run semantic:design --out plan.json
pnpm run semantic:chat --proposal plan.json --confirm DIGEST --fixture
pnpm run semantic:linked --proposal plan.json --confirm DIGEST
```

第一条命令从四个独立示例包的已授权目录中提取说明、标量类型和枚举，交给本机配置的 selfhost/qwen。可通过 `--goal` 换成自己的目标。核对生成文件中的用户输入、字段来源、倍率、结果和显示顺序，确认用途正确后，用打印的摘要替换 DIGEST。两个启动命令任选其一。聊天演示的 `--fixture` 只模拟回答，可去掉它让真实 Agent 选择表单。提案中没有可执行脚本。摘要只标识核对过的内容，不能证明发布者或授予调用权限。

[默认方案](evidence/read-plan.json)按商品编号、配送方式和保价收集选择。商品与包装两个插件共用同一个商品编号。所选结果是包裹总重和配送预览。[另一份方案](evidence/arrival-plan.json)将配送方式放在最前，显示预览和运输天数。两个方案均由模型给出。第一次生成默认方案时，模型在数字后多写了引号。实验拒绝格式错误的返回，并允许一次重新生成。结构校验无法判断每条业务规则是否正确。

[宿主](installed.mjs)只安装[商品](bundles/merchandise/src/index.ts)、[包装](bundles/wrapping/src/index.ts)、[运费](../../examples/shipping/src/index.ts)和[预览](bundles/deliveryPreview/src/index.ts)四个业务包。Typert 从 JSDoc 生成说明。[组合执行器](../../semantic/read-plan.mjs)依据获准的当前方法检查描述和类型，编译数值依赖并按需调用。执行仍使用原连接的每步授权。缺少任一依赖时组合撤下，重新激活后旧引用失效。Web Studio、NSH 和对话使用相同的自动表单。早期的手写入口保留作对照，不参与装配。

普通 Native 宿主可以通过 `--read-plan FILE --confirm-plan DIGEST` 加载本地方案。每个依赖仍须列为 `--semantic-read`。要将表单作为对话候选，还需用 `--chat-read` 指定设计命令打印的组合标识。重启时加载同一份定义，保存的布局就能重新绑定。更改定义会改变标识，既有位置不会自动切换到新规则。

## 复现早期的数字字段匹配

以下命令只让模型提出数字连线。旧提案的表单输入和结果使用该实验预设。两次排列产生的旧记录见[第一次](evidence/installed.json)和[第二次](evidence/installed-second.json)。

```sh
pnpm run semantic:match --installed --out proposal.json
pnpm run semantic:match --show proposal.json
pnpm run semantic:match --replay proposal.json --confirm DIGEST --value '{"sku":"A","speed":"加急","insured":false}'
pnpm run semantic:linked --proposal proposal.json --confirm DIGEST
```


以下检查覆盖两端授权下的 16 组参数、撤权、重新启用、旧引用和 macOS 离屏交互。第二条命令需要已安装 NSH 0.10.1。

```sh
pnpm run test:semantic-linked
bash apps/nsh/tool.sh linked
```

## 试用

在已构建的 Native Fork 根目录运行。实时推理使用本机 Magpie 网关的 selfhost/qwen 和宿主环境变量 MAGPIE_API_KEY。每个试验使用独立的临时 Profile，通过 DSH 的 llm.stream 发起独立请求。请提供可分享的业务说明，避免在说明中填写密钥、私人信息或真实业务数据。输出文件名须未被占用。

```sh
pnpm run semantic:match "商品重量，单位为 kg。" --out short.json
pnpm run semantic:match "每件商品的净重，单位为千克，不含包装。" --box "寄这一件商品用到的全部包装总重，单位为克。" --out quote.json
pnpm run semantic:match --catalog apps/native/research/natural/independent.json --out links.json
```

[自定义目录](independent.json)中每个数值输入输出可写成一句话，也可用 `{"type":"number","semantic":"字段的业务含义"}`。这是实验输入格式。模型只看到分组名称、任务、数字类型、描述和重排后的编号，不接收本地字段名、数据值或调用引用。目录由用户挑选，本轮没有把任意已安装插件自动交给模型。

## 核对与回放

第一次调用只提议连线或追问。第二次调用按公式核对用途、业务范围和单位。缺少输入、复核失败或返回不完整时不能运行。如第一步缺少信息，请修改说明重新提议。第二步对已有公式提出疑问时，只有在你已确认公式正确的情况下才逐条补充解释。下方 R3 是一个示例。换成当前结果中的问题编号和你核实后的事实。没有疑问时直接用原文件和摘要回放。

```sh
pnpm run semantic:match --show quote.json
pnpm run semantic:match --resolve quote.json --confirm DIGEST --answer "R3=本例费率已含所有费用" --out reviewed.json
pnpm run semantic:match --replay reviewed.json --confirm NEW_DIGEST --value 2.75 --packaging 250
```

将 DIGEST 和 NEW_DIGEST 换成各次核对后显示的摘要。摘要用于确认所见内容，没有发布者或操作者认证能力。人工解释会产生新文件，旧摘要不能确认新文件。样本值只在回放时提供。例子固定为加急、不保价。试算只读，不生成真实订单。

以下命令无需模型密钥。运行前先检查示例提案。预录仪表盘样例应选择实测转速 960，忽略目标值 2000，将 65% 转成 0.65。

```sh
pnpm run test:semantic-match
pnpm run semantic:match --show apps/native/research/natural/evidence/catalog.json
pnpm run semantic:match --replay apps/native/research/natural/evidence/catalog.json --confirm 5051c2a8a6119b5704bd708d4acebc27377e3b40cfde8ac1b7b85c7ec3c19d98 --value '{"fieldA":960,"fieldB":2000,"fieldC":65,"fieldD":29}'
```

## 试验方法

[基础批次](evidence/live.jsonl)包含 11 个合成场景，各使用两种字段与分组排列。运费输入和结果说明取自隔离安装的[普通 Typert 插件](../../examples/shipping/src/index.ts)。商品、草稿和设备说明采用实验数据，未连接设备。[补充批次](evidence/clear.jsonl)是看到首批结果后做的探索性追试。六个场景各用原来的两种编号，明确“预计天数”仅为承运商运输时间。在简写场景额外说明重量包含全部包装。提示和数字类型不变。模型不会看到[人工参考答案](score.mjs)。每个输入的来源及系数都正确，或在预期信息不足时选择追问，整组才算符合。没有给问题措辞打分。

共 34 个计划试验，4 个因提供方报错重试一次后仍无结果。基础批次 19 个有效返回中 11 个整组符合，补充批次 11 个有效返回全部符合。前后均成功返回的 8 对中，整组符合从 3 对变为 8 对。去掉参考答案改变的简写场景，另 7 对从 3 对变为 7 对。最初的 8 次多余追问都涉及“预计天数”。这也提示人工答案依赖对示例费率的认识，不能把谨慎追问一概视为模型错误。该对照是小样本探索，不能推出总体准确率。

“商品重量，单位为 kg”两次都被误接为包裹总重。[同一模型的独立复核](evidence/review.json)评估了六条选出的重量公式，拦住两条简写，放行另四条。额外命令行试验中，复核也可能对同一测点过度追问。复核不构成授权。测试包含描述夹带指令、冲突来源、缺失单位和不支持的弧度换算。不能据此证明抵御所有提示干扰。

## 执行边界

[编译器](rules.mjs)只接受可信目录中的编号、有限十进制倍率和最多三项加法，再交给现有 compileFlow 和 propagate。它拒绝循环、额外指令、未解决问题和描述变化。运营环境还需绑定真实授权主体、资源版本、业务范围、时效与提交守卫。双端演示仅开放只读表单。业务写入、跨进程审批和任意公式执行都未开放。

回归测试移除模型密钥。由人工答案模拟筛选，选出 11 份全部连线正确且无未决问题的物流方案。每份使用两种重量、两种配送方式和两种保价选择，与真实运费插件直接调用比对，88 次一致。这衡量本地回放正确性。测试还检查未澄清提案拒绝、内容摘要变化和独立领域数据。没有发生真实业务写入。
