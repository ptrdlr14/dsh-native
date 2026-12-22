---
description: "按调用者将选定的 Typert 读取操作投影为表单，并通过可撤回的展示提示复用已有业务方法。"
kind: "package-reference"
---

# @deepseek-ai/dsh-semantic-actions

[English](README.md) | 中文

## 概述

宿主插件从 Typert 生成的契约推导输入表单和结果描述。应用选择要开放的全局读取操作，服务检查接收者和调用者，Gateway 复核具体请求。独立插件可以添加标签，建议将选中的结果填入另一个操作。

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

与 typert、remoteAccess 和 typertGateway 共同挂载。消费插件声明注入 semanticActions。调用 ctx.semanticActions.list(peer, published)，传入真实调用者和宿主选定的生成方法 ID 集合。订阅变更，并在授权策略改变时重新计算。独立插件可通过 ctx.semanticActions.annotate(id, hints) 补充可选标签。

如需连接级目录，从 `@deepseek-ai/dsh-semantic-actions/runtime` 导入 openSemanticSession，传入已经认证的 Peer、公开读取方法 ID 集合和通知函数。通过 request 发现目录、按 ref 查看描述、订阅或取消订阅资源、调用获准的操作。本地策略或数据变化后调用 invalidate。关闭语义会话会释放游标，Peer 的生命周期由宿主管理。

runtime 入口的 serviceContract、commandContract 和 toolContract 描述选定数据、固定名称的命令和已注册工具。宿主决定是否发布，并将执行交给原作用域的命令或工具注册表。对含一个查找参数的直接 Typert 读取，宿主提供当前目标的匿名主体、身份令牌、资源和有效性检查。宿主绑定该参数，客户端不能传入或覆盖它。

受保护的写入通过 permit 检查原请求。先完成异步准备，再在启动不可逆写入的位置调用一次 operation.commit。进入提交后若失败，返回 outcome-unknown，重试前先核对状态。可选的 attempt 键在会话内只能使用一次，包括受理后被拒绝的请求。用满 1024 个键后，会话拒绝新的带键请求。键不跨重连保留。运行时无法回滚绕过守卫的写入。

用 demandFor 选择可见位置和所需的公开输出。对无界面的纯计算标记 derived。调用 propagate 时传入当前上下文解析器和领域校验器。基础类型和限定来源的资源引用在输入和输出两端校验。严格模式拒绝未提供校验器的未知类型，兼容模式允许未知领域类型传递 JSON 数据。

第三方 Cordis 插件声明注入 semanticActions，通过 publishSemantic 注册。宿主在 openSemanticSession 的 extensions 集合中明确加入同一声明对象。visible 可进一步收窄访问。返回的函数通知快照变更。卸载插件会自动撤回贡献。客户端可用 diagnoseViews 显示缺少的展示器、能力和输入。

```ts
import { publishSemantic, type SemanticExtension } from '@deepseek-ai/dsh-semantic-actions/runtime'

export const counter: SemanticExtension = {
  id: 'plugin.counter', version: 1, protocol: 1, title: 'Counter',
  contract: { implements: ['counter.v1'] },
  visible: peer => peer.principal.kind === 'owner',
  read: () => ({ count: 0 }),
}
export const inject = ['semanticActions']
export function apply(ctx: import('@deepseek-ai/cordis').Context) {
  publishSemantic(ctx, counter)
}
```

调用 `publishSemantic` 返回的函数时，传入 `'snapshot'` 可仅刷新该发布项的已订阅快照。同一轮中的多次更新可合并。可见性、绑定或权限改变时仍需调用无参数的失效函数。快照不保证逐条交付采样事件。

已获授权的 Typert 读取方法可以生成 form.v1 视图，携带标量控件、参数说明与结果结构。执行目标只在当前连接内有效。发现表单不会发起业务调用。参见[普通运费服务](../../../apps/native/examples/shipping/README.zh.md)。

已发布的命令若具有目标资源、受保护的写入及封闭的标量参数结构，宿主会生成基础表单字段。客户端仍需核对读取和执行权限。复杂结构需要专门声明。提供者必须在执行时验证每个参数。

使用 `ControlLease` 将独占写入限制在持有绑定的连接内，直至到期或撤权。使用 `SampleSeries` 合并采样通知并限制内存占用。读取方可用 missed 计数识别已覆盖的数据。该序列不提供可靠事件存储。

运行时入口还导出 `SemanticBundleFactory`、`SemanticBundleAPI` 和 `SemanticBundle` 类型，供[独立插件](../../../apps/native/kits/README.zh.md)标注业务工厂、宿主提供的工具和分端声明。授权由宿主按声明对象的身份裁剪。

运行时入口导出 `OperationSlot`。每个资源可持有一个实例，将启动操作的绑定信号传给 `start`。其他调用者可读取进度，取消时由提供者检查 `owns`。授权撤回会终止当前操作。状态只保存在内存中。

<a id="understand-the-implementation"></a>
## 了解实现

Typert 持有方法身份与编解码器。服务以 generated、authored 或 overlay 标识展示来源。最后一份有效的补充说明可以覆盖作者的标题和单个字段标签。提供选择建议时整体替换该建议。省略的标签和建议回退到作者声明。撤回时恢复前一份说明或作者默认值。能力标识只来自方法描述符。不能持久化活绑定或把发现结果当作授权。

操作可附带实时集合。宿主须分别发布并授权无参数读取及配套观察流，检查服务、生成身份、取消支持和输出类型。消费方应在撤回时停流，并在执行关联操作前复核目标。

独立入口 `@deepseek-ai/dsh-semantic-actions/views` 没有运行时导入。将获准目录传给 viewEntries，再对匹配的描述调用 expandViews。实时集合可展开为列表与独立摆放的选中记录面板。两者 ID 不同，共享活订阅。持久化时用 part 丢弃临时引用。编辑器和规划器通过 accepts 和 validateLinks 校验同级联动。

<a id="further-exploration"></a>
## 进一步探索

类型和 Cordis 接口见[语义操作](../../../docs/subsystems/semantic-actions.zh.md)。

<a id="model-experience"></a>
## 模型体验

无。此包不注册模型工具或系统提示。

#### KV Cache 影响

没有直接影响。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- 仅发布明确审查过的严格 JSON 读取。支持全局方法、宿主绑定单个查找参数的直接方法和配套的无参数可取消快照流。暂不支持任意流、上下文接收者和多查找参数。授权前需检查结果与副作用。
- 每个语义会话最多接受 64 个订阅。共享快照缓存要求同步投影是纯读取，值变化时必须在下次读取前通知失效。宿主负责本地贡献的访问控制，审批前置条件只能来自宿主。

<a id="dev-note"></a>
### 开发备注

包测试覆盖激活、撤权、严格参数检查和清理。
