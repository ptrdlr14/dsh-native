# 09 · What the three composition paths can share

English | [中文](09-composition-convergence.zh.md)

**Converge at compilation.** Compile business reads, interactive layouts and selection-driven forms into a common port graph. Keep the existing Cordis root responsible for plugins, validate actions on the calling connection and keep placements and selections local to each client. Retain existing document formats until behavior matches. This review proposes a direction. Runtime paths remain unchanged.

## Correctness findings

| Priority | Reproduced observation | Impact and recommendation |
|---|---|---|
| High | Adding 2534 g of packaging to a 0.466 kg item yields 3.0000000000000004 kg. The sample charges 23 yuan. Integer grams give 20 yuan. | [Numeric conversion](../../../apps/native/semantic/numeric.mjs) interacts with the [tariff’s ceiling](../../../apps/native/examples/shipping/src/index.ts). For pricing, specify precision, rounding point and unit in the domain. Sum integer grams before applying this tariff. |
| High | With the same valid references, net and packaging changed together from 2.75 kg and 250 g to 3.5 kg and 500 g between reads. The plan returned 3.25 kg, which never existed as a single version. | [Read plans](../../../apps/native/semantic/read-plan.mjs) guard bindings and access. They lack a consistent cut of business data. Use a shared revision or a single domain quote when consistency matters. Identify independent reads otherwise. |
| High | The bare hybrid layout parses, but the regular host refuses to save it with link. With shipping removed the shell saves. Restoration leaves a port conflict and no conversion rule. | The [hybrid compiler](../../../apps/native/research/hybrid/plan.mjs) and [session](../../../apps/native/research/hybrid/session.mjs) temporarily add a record input. The [layout store](../../../packages/interaction/semantic-compositions/src/layout.ts) has no field mapping declaration. Require a lossless format before enabling regular saves. |
| Medium | Holding replies during 17 rapid selections yielded 17 requests. Only the correct final 20 yuan was displayed. An uncooperative test request did not settle on cancellation until released. | Bound concurrency and queues for coalescible reads. Distinguish ending a wait, rejecting stale results and actually stopping the provider. |
| Medium | A test evaluator mutated a shared record. Reversing edge order changed a sibling’s observation between 1 and 2. A thrown exception interrupted an independent branch. | [Propagation](../../../packages/interaction/semantic-actions/src/ports.ts) freezes the argument container shallowly. Define immutable values and failure scope. Test exception isolation. |

These isolated tests varied sample responses in a temporary host for the pricing and revision cases. The installed business packages were unchanged. See the [experiment](../../../apps/native/research/convergence/README.md) and [observations](../../../apps/native/research/convergence/observed.json).

## Reuse and responsibilities

| Layer | Reuse | Decision |
|---|---|---|
| Declarations | [Named ports and views](../../../packages/interaction/semantic-actions/src/views.ts), [compositions and copies](../../../packages/interaction/semantic-compositions/src/copies.ts) | Share definition identities, placement paths, inputs, outputs, field sources, context and diagnostics. Layout containment, data dependencies and plugin lifetime have distinct orders. |
| Compilation | compileFlow, demandFor, propagate and numericFlow | Represent conversion and projection as pure nodes. Start asynchronous reads only when their inputs are ready. Completion starts a new pure evaluation. |
| Invocation | [Session runtime](../../../packages/interaction/semantic-actions/src/runtime.ts), Typert Gateway, RemoteAccess and ResourceFeed | Retain per-peer discovery, access, observation and retirement. References, grants, current results and abort signals are transient. Keep reads separate from [write workflows](../../../apps/native/semantic/workflow.mjs). |
| Design | [Workspace tools](../../../apps/native/semantic/composer.mjs), [chat design](../../../apps/native/semantic/chat-design.mjs) and research catalogs | Share filtered descriptions, aliases and validation. Separate proposal, trial, save and write approval. Preserve audience boundaries. |
| Presentation | [Studio](../../../apps/native/semantic/studio-model.mjs) and [NSH](../../../apps/nsh/src/store.ts) | Keep independent layouts, renderers and local selection. Share interpretable declarations and test vectors. Historical cards stay read-only. |

## Reviewing DeepSeek Harness against the Tavern paper

Section 3.3.2 requires an observational equivalence. Compare output, selection, authority, call counts and residue after withdrawal. Replacement bindings can have fresh references. Old references must stay invalid. Theorems 61 through 64 in section 4.4 constrain restoration, dependency order and resolution consistency. Applying these conditions to a binding’s lifetime still requires a separate consistency policy for repeated business reads. Section 7.4 distinguishes component reactivity from value propagation.

Progress in theorem 66 assumes acyclic precedence, bounded iterations and a finite name set. Confluence in theorem 73 also requires independence, total provision, failure-free quiescence and the same orchestration. Finite permutations cover only deterministic examples. Under section 6.1, withdrawing a subscription releases resources. Requests already sent, messages, device actions and durable writes need their own commit or compensation rules.

Implementation findings refer to upstream DeepSeek Harness and this fork. The bundled Cordis [Fiber](../../../vendor/cordis/src/fiber.ts) records committed bindings on activation and waits for dependents to release them on unload. Cleanup within one generator runs sequentially in reverse order. Separately registered asynchronous cleanups can overlap. Explicitly sequence cleanups that depend on one another.

[PluginManager](../../../packages/boot/plugin-manager/src/index.ts) handles installation and activation. [HMR](../../../packages/boot/hmr/src/index.ts) handles reload and rollback. The fork’s [Semantic session](../../../packages/interaction/semantic-actions/src/runtime.ts) checks current bindings and permissions before and after invocation. The business interface must still establish whether separate reads share a data revision.

## Decision order

1. Include the pricing and mixed-revision cases in domain acceptance tests. Restrict automatic use where the required consistency is unavailable.
2. Adapt existing layouts, read plans and hybrid samples for comparison only. Compare graph results, blocking reasons and intended arguments without issuing any duplicate request.
3. Verify replay, revocation and restart before piloting shared read scheduling and durable mixed definitions. Keep existing write paths, product approval and model access separate.
