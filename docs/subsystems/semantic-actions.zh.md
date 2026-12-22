# 语义操作

[English](semantic-actions.md) | 中文

应用按带包名的方法 ID 选择读取操作。直接读取可使用由宿主绑定的单个资源标识。[宿主服务](../../packages/interaction/semantic-actions/README.zh.md)根据 Typert、活跃接收者和当前调用者的权限生成可用操作。展示插件可在业务服务加载前后补充说明。

## RemoteTarget

对单个查找参数，宿主提供匿名主体、稳定身份令牌、目标资源和同步有效性检查。每次替换都使用新的身份。派发时目标仍须有效且已获授权。客户端只收到其余具名输入字段。若客户端提交查找字段，宿主会在调用 Gateway 前拒绝请求。

## ActionOffer

操作对应一个 Peer、严格的输入输出 Schema 投影和当前激活代次。current 和 invoke 留在宿主。只传输数据描述和连接内的不透明引用。贡献撤回、替换或授权改变时，宿主应淘汰旧引用。Gateway 在分发时检查真实参数。

origin 字段区分自动生成、作者声明和插件增强。应按当前可见操作的能力标识匹配。找不到提供者或存在多个匹配时，不能静默选择。

## ResourceOffer

可用资源将读取操作与同一 Peer 下的快照流关联。首个值直接来自流，后续快照完整替换集合。每行须有唯一的非空字符串主键。流不可用时保留原来的一元操作。

ResourceRelation 指定选中行的取值字段、目标方法 ID 和对应输入。该方式仅适用于当前可见且其余参数均为可选的目标。客户端解析连接内的目标引用并显式发起调用。契约匹配不构成授权。

## ActionPanel

对当前获准的操作调用 panels 可得到集合描述。传入本地化标题后还会生成表单。通过 views 子路径将集合展开为列表和选中记录视图。操作对象由宿主持有。客户端只接收获准的元数据和临时引用。

## 语义会话

宿主可以在已经认证的 Peer 上打开语义会话。会话借用现有 Cordis 作用域，无需新建根或传输通道。Native 与无界面示例共用 semantic-actions 包的 runtime 入口。

```js
import { openSemanticSession } from '@deepseek-ai/dsh-semantic-actions/runtime'

const session = openSemanticSession(peer, { published, notify })
const baseline = await session.request({ op: 'observe', ref: 'catalog' })
```

宿主指定公开的方法 ID，通知只发送给当前调用者。目录变化时发送完整的新列表。使用当前 ref 调用 describe 可获得获准的关系和操作目标。运行时监听 RemoteAccess 的失效通知并立即撤回旧引用。即使同一轮内重新授权，也须重新发现引用。

同一集合仅在当前会话和绑定内共享一条 Gateway 流，每个订阅者从序号 0 的完整快照开始。同步投影在失效后每个活跃绑定仅读取一次。读取失败会终止原有订阅，后续失效通知触发读取成功时，目录发布新引用。客户端应观察目录并释放旧游标。关闭一份语义会话不影响同一 Peer 上的其他会话。

## Profile 布局

- CompositionSpace 选择平面组合文件 composition 或递归组合文件 task-layout。
- CompositionSnapshot 包含文件版本和独立的布局副本。
- CompositionResolver 在调用者当前获准的视图目录中查找稳定 ID 和版本。
- CompositionResult 返回新版本和可选的布局 ID，拒绝时返回原因。

[组合服务](../../packages/interaction/semantic-compositions/README.zh.md)保存稳定的视图身份。受信宿主提供当前 Peer 的解析函数，并在撤权时取消操作。存储层校验结构时允许视图提供者暂时缺失，保存时拒绝已知不兼容的联动。提供者恢复后需重新检查联动。缺失的视图不能授予读取权限。

构建宿主后运行 `pnpm semantic:headless`。两个独立的 Loader 进程先后使用临时 Profile。第一个保存视图组合，第二个恢复同一 ID。两个进程都观察预设注册和撤回，并验证撤权后旧操作失效。

## ActionHints

标题和字段名称改变呈现。选择提示指定来源方法、数组字段、行标签、取值字段和目标输入。消费方须检查当前契约并由用户选择。提示本身不能执行方法。集合名称为空表示结果根部的数组。

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.zh.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

<a id="ctxsemanticactions--semanticactions"></a>

### `ctx.semanticActions` — `SemanticActions`

A live view over Typert. No endpoint table or independent operation handlers.

```ts cordis-catalog
/**
 * Add a reversible presentation to a generated method ID. Last registration
 * wins. Removing it reveals the preceding hints or the generated metadata.
 * @param id - package-qualified Typert method ID.
 * @param hints - data only. This cannot publish an endpoint or change its schema.
 * @returns caller-owned disposer.
 */
annotate(id: string, hints: ActionHints): () => Promise<void>

/**
 * Observe catalog dependencies. Re-read with the current grant on every change.
 * @param listener - synchronous notification for the owning composition.
 * @returns caller-owned disposer.
 */
subscribe(listener: () => void): () => Promise<void>

/**
 * Derive declarative panels from one authorized read without executing it.
 * Keep the original offer for observation and invocation. An omitted form
 * title opts out of adding a separate read form.
 * @param offer - a current offer issued for the consuming Peer.
 * @param formTitle - localized label for an explicitly offered form.
 * @returns collection and form descriptions without executable references.
 */
panels(offer: ActionOffer, formTitle?: string): ActionPanel[]

/**
 * Select direct JSON unary methods with lossless input and output projections.
 * @param peer - actual caller with a grant on the target resource.
 * @param published - exact generated method IDs chosen by trusted host policy.
 * @param target - optional live resource for a single Host-bound lookup.
 * @returns live offers with only client-supplied fields in their input schema.
 */
list(peer: PeerScope, published: ReadonlySet<string>, target?: RemoteTarget): ActionOffer[]
```

Source: [`packages/interaction/semantic-actions/src/index.ts`](../../packages/interaction/semantic-actions/src/index.ts)

<a id="ctxsemanticcompositions--semanticcompositions"></a>

### `ctx.semanticCompositions` — `SemanticCompositions`

One store for a trusted Host's flat and recursive definitions.

```ts cordis-catalog
/**
 * Read a detached snapshot. A missing provider never deletes its definitions.
 * @param space - profile collection.
 * @returns the current file revision and layouts.
 */
list(space: CompositionSpace): CompositionSnapshot

/**
 * Subscribe before reading the baseline. Read again on invalidation.
 * @param listener - receives the changed collection after publication.
 * @returns a disposer owned by the calling Fiber.
 */
subscribe(listener: (space: CompositionSpace) => void): () => Promise<void>

/**
 * Create or replace a definition under an optimistic file revision.
 * @param space - target collection.
 * @param input - strict declaration with revision and optional existing ID.
 * @param resolve - synchronous lookup in the caller's current catalog.
 * @param signal - caller authorization and operation lifetime.
 * @returns the new ID and revision or a refusal with no write.
 */
async save(space: CompositionSpace, input: unknown, resolve: CompositionResolver, signal: AbortSignal): Promise<CompositionResult>

/**
 * Delete an unreferenced definition.
 * @param space - target collection.
 * @param input - existing ID and current revision.
 * @param signal - caller authorization and operation lifetime.
 * @returns the new revision or a refusal.
 */
async remove(space: CompositionSpace, input: unknown, signal: AbortSignal): Promise<CompositionResult>
```

Source: [`packages/interaction/semantic-compositions/src/index.ts`](../../packages/interaction/semantic-compositions/src/index.ts)
<!-- END GENERATED cordis-surface -->
