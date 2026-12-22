# Composition design interviews

English | [中文](open-questions.zh.md)

## Primary clients and extension lifecycle

The native NSH app and Web are the two primary interfaces for this project. Prioritize both in feature design, technology choices and interaction testing. Both share DSH Semantic business contracts and control their own presentation. Other clients can still integrate independently.

Installing, updating or disabling an NSH presentation extension may take effect on the next NSH client launch. The DSH Host, business plugins, Agent sessions and connected Web clients should continue running throughout. Views from loaded extensions can still mount and unmount as business capabilities appear and disappear.

## Shared UI declarations and optional platform implementations

Plugin authors can provide a single platform-independent UI declaration that NSH and Web interpret separately. They can also supply a custom renderer for either client independently. Both clients should be able to use the shared declaration within their capabilities when no custom renderer is available. Custom renderers honor the same resource bindings, operation permissions and required dependencies.

For example, a robot arm plugin can declare joint names, current values, adjustment ranges and actions. Both clients can use these to provide basic controls. NSH can add a native 3D view while Web continues to use the basic panel.

## Automatic UI generation and withdrawal of presentation contributions

Even when a business plugin provides no UI declaration, the framework should generate a basic interface from published resources, operations and types it can interpret for the current authorized user. Generation grants no additional access and executes no operations.

Business authors and third-party plugins can independently extend or replace shared UI declarations. Client extensions can supply custom renderers, and users can compose their own interfaces. When a contribution is withdrawn, recheck permissions and dependencies at affected placements and restore the previous presentation where it still applies. Fall back to the basic interface where available if no custom presentation applies. Preserve saved user compositions and unrelated placement state.

## Renderer compatibility and selection

The framework lists compatible renderers based on types, client capabilities, context and permissions. Users, composition authors or authorized Agents can select one or more renderers for the same resource. Installing a renderer adds a candidate and leaves existing choices unchanged.

When no presentation is specified, use the business author's compatible default if available. Otherwise, use a generic presentation where available. A renderer's self-declared priority or match score cannot decide the presentation on the user's behalf.

## Independent user workspaces in NSH and Web

NSH and Web share business data and actions subject to DSH authorization. Each client manages its own user workspaces, component compositions, layouts and renderer selections. Creating, editing or deleting a workspace in one client leaves the other client's workspaces unchanged. Both can independently use the plugin author's shared declaration as a starting point. The design excludes cross-client layout synchronization and merging.

For example, removing a robot chart in NSH leaves the Web layout unchanged. When a user records a pose in NSH, a Web client authorized to observe the same simulator can read that pose.

## Discovering and composing capabilities first

The current preference is to let users discover authorized capabilities through search, shortcuts or the workspace editor. Users can use a capability on its own, add it to an existing workspace or open a complete composition supplied by its author. An app center can serve as an optional entry point.

For example, after installing a robot arm plugin, a user can add a pose view to the current workspace or open the complete robot lab. Whether every application must be represented as a composition remains open.

## Round one selected C, declarative composition and reactive activation

Allow structurally valid declarations and new references to be saved while a dependency is missing. Saving grants no execution rights, installs no plugin and does not activate an unknown contract. The draft and publication workflow in B is an optional editing feature, independent of runtime activation.

Definitions capture intent. Resolution considers the current principal, scope, provider and platform capabilities. Instances activate only the parts with satisfied requirements. When a provider leaves, retire the affected bindings while retaining the declaration and unrelated instances. When a provider appears or changes, revalidate and obtain new bindings. Old refs remain invalid. Reject known type conflicts, invalid structure and cycles in required dependencies. For incompatibilities found later, preserve the declaration, explain the issue and keep the conflicting relation inactive.

This product decision draws on sections 4.2, 4.3.1 and 5.2 of the Tavern paper. The paper distinguishes insertion from activation. Persisting references whose contracts are still unknown is a project extension. The current [validation mismatch](../audit/03-semantic-model.md) remains. These rules describe intended behavior.

## Round two selected C, independent settings for each placement

The calendar author supplies defaults and declares the minimum conditions for operation. A user can add a requirement at one placement while preserving other placements and other users’ settings.

For example, the left calendar always shows all authorized events. The right calendar requires a selected project. Losing the project scope must never expand the right calendar to all events. Placement settings cannot widen permissions or remove mandatory conditions.

This is a design goal. The current selection.mjs still decides behavior by input type and lacks general per-placement settings.

## Round three selected B, independent copies

Adding a composition to a workspace creates an independent copy of its structure, including nested compositions, placement settings and internal links. Edits to the original or another copy do not propagate. For now, offer only copies. Revisit linked updates if a concrete need arises.

For example, adding a chart to the original robot lab leaves the research and teaching workspaces unchanged. Both copies can still observe the same authorized arm. Copying a layout neither duplicates the device nor grants access to it.

Native Studio now copies nested structures on save. See the [upgrade guide](../../upgrade-guide/v0.3.0-rc.4/native-layout-copies/guide.md) for migration and rollback. NSH can copy renderer choices, panel visibility and nested instrument groups locally. Each placement can draw from a different authorized resource. Named port wiring remains a Web Studio editor feature.

## The Agent chooses when to offer an interactive card

In the first version, the Agent decides whether to offer a card based on the user's intent and selects a component or composition from currently authorized capabilities. Follow the DSH action card rule of at most one accepted card per turn. The Agent can answer a shipping cost question with the price alone. When the user wants to compare delivery options, the Agent can offer a shipping calculator composition in one card.

Plugins provide business capabilities and can suggest a presentation. They cannot independently insert cards into answers. Ordinary plugins need no chat-specific code. NSH and Web each decide how to render the card. When no specialized renderer is available, the client can generate a basic interface from authorized methods it understands.

Displaying a card grants no permissions. When users adjust parameters and request a new quote on the current card, the client can invoke authorized operations through Semantic without another model request. The host checks the current connection's permissions at invocation. Existing approval requirements still apply to writes.

The [initial Native implementation](../../../apps/native/README.md) connects DSH action cards and authorized read forms to Web and NSH chat. The shipping example loads a reviewed read composition directly. The current card can be saved to Web Studio or the NSH local workspace. Arbitrary complex compositions and cards that write data remain unverified.

## Interactive cards in conversation history

The first version uses historical snapshots. Users can interact with a card in the current conversation. When displaying history, NSH and Web show only the content saved at the time. For example, yesterday’s expedited shipping quote stays at 20 yuan even if the rate changes today.

Opening a historical message must not call business plugins, subscribe to live data or reactivate controls. Snapshots contain only display data permitted in the session and exclude invocation references and credentials. The first version has no switch to a live view.

## Later decisions and prerequisites

| Question | Evidence needed | Current default for experiments |
|---|---|---|
| Which official launch path can keep one root? | Count root constructions including diagnostic setup and failure cleanup | Preserve strict count. Keep the experimental launcher isolated |
| Replace the private protocol? | Side-by-side read, stream, revoke and reconnect traces | No cutover |
| Can two paired devices approve the same Agent’s plan? | Test initiating device loss, delegate visibility and audit attribution | Document current full-workspace behavior |
| Can an Agent watch live selection? | Explicit purpose, subject, revocation and retention behavior | One user-triggered snapshot only |
