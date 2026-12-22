# Combining a selected product with a shipping form

English | [中文](README.zh.md)

## Try the study

Choose a command from the built Native fork root. Each run uses one Cordis root, an isolated temporary profile and two examples installed offline through PluginManager. The [product plugin](catalog/src/index.ts) publishes a collection and stream. The [shipping plugin](../../examples/shipping/src/index.ts) provides a read-only quote. Shutdown removes the temporary profile. Selecting products creates no orders and contacts no carrier.

```sh
pnpm run research:hybrid
pnpm run research:hybrid:macos
```

Open the printed local URL and follow the pairing instructions from the repository root. Pairing grants access to the temporary workspace. The native study requires macOS and NSH 0.10.1. Both launchers use the same [reviewed proposal](evidence/one.json) without model credentials. These research clients do not yet support chat or saving the layout in a regular workspace.

1. Pick A to see its details and a 3 kg parcel. Choose expedited shipping without insurance, then press 试算并跟随商品. Expect 20 yuan and one day.
2. Pick B. The parcel now weighs 4 kg. The previous result disappears and an automatic quote returns 23 yuan using the same delivery choices.
3. Change speed to standard. This clears the quote and pauses automatic reads. Select C, which has zero packaging weight and weighs 1 kg. Submit again to see 8 yuan and three days.

## Scope

The [inference script](infer.mjs) calls selfhost/qwen using the host's llm.stream. The model sees the goal, temporary identifiers, renderer types, field descriptions, types and enum choices. It receives no product rows, local field names, service names or executable references. The host selects candidate packages, three regions and record propagation. The model chooses views for left, right and bottom and derives one input from numeric fields of the selected row. Users fill the remaining inputs.

- [Original order](evidence/one.json) and [reversed identifiers and order](evidence/reverse.json) both selected the list, same-source detail and quote form. Both added net weight to packaging grams multiplied by 0.001 and left speed and insurance to the user.
- [Missing packaging](evidence/missing.json) removes the packaging field only from the model's catalog. The model asked for that weight. This record cannot be executed.
- A negative control passes stock 8 as 8 kg. The actual tariff returns 35 yuan instead of 20. Structural validation alone cannot detect the error. These three observations cannot establish general accuracy.

The first command below requires MAGPIE_API_KEY on the host. Use --reverse or --ambiguous for the other conditions. Check source descriptions, target, conversion and manual inputs before substituting the printed digest for DIGEST. Launchers recompile against the current authorized methods and reject mismatched sources, fields, structures or digests. A digest identifies content. It cannot verify business meaning or authenticate the publisher.

```sh
pnpm run research:hybrid:live --out proposal.json
pnpm run research:hybrid --proposal proposal.json --confirm DIGEST
pnpm run research:hybrid:macos --proposal proposal.json --confirm DIGEST
```

## Implementation and limits

The [compiler](plan.mjs) uses planProposal and source-qualified record ports to add a required record input to the current form occurrence. Both consumers follow the same list occurrence. The [session](session.mjs) uses Studio demand, selection and resolveTree with numericFlow for one read-only parameter. Web reuses collection, detail, scalar controls and output rendering. NSH reuses ScalarForm and result parsing. The experiment supplies the products and interface shell. A general persisted layout format for mixed bindings remains open.

Collection publication requires explicit semanticCollections admission plus both list and stream grants. NSH also requires the corresponding resource grant. Discovery and initial display never quote. After user submission, selecting another product or changing the selected row clears the old result immediately and requotes with the current options. Editing manual inputs, deleting the selected row or withdrawing a grant or plugin pauses automatic reads. A per-request generation excludes stale completions. Earlier reads may still finish. This policy applies only to reviewed reads.

```sh
pnpm run test:hybrid
pnpm run test:hybrid:macos
```

[Regression tests](test.mjs) exercise delayed responses, A → B → A, record updates, unrelated changes, deletion, manual overrides, client isolation, access changes and plugin removal and replacement. The offscreen AppKit test uses a live local Semantic connection.
