# Discover cross-plugin links from natural language

English | [中文](README.zh.md)

## Design a form in chat

Choose one launcher from the built fork root. The default uses selfhost/qwen on the local Magpie gateway and requires MAGPIE_API_KEY in the host environment. The `--fixture` option supplies fixed replies for a two-turn example. Four installed plugins still handle the reads. Both modes accept `--keep`, using separate homes in `apps/native/.state/design-chat/live` and `apps/native/.state/design-chat/fixture`. Without this option the host removes the temporary profile on shutdown.

```sh
pnpm run semantic:chat-design
pnpm run semantic:chat-design --fixture
pnpm run semantic:chat-design --keep
```

Open the printed home page or set the same port in NSH under More → Settings → Connection. The initial profile has no preset composition. Ask for a shipping calculator for one item with all packaging included. Request item, speed and insurance selectors in that order and only parcel weight and the delivery preview as results.

1. Check the listed sources and results. Expand 查看计算规则 to inspect fields and unit conversions. Previewing the design runs no business reads. Press 放弃方案 to discard it or describe the desired change.
2. Select A, expedited and no insurance. Press 确认试算. The sample tariff should return 2000 fen and one day. After a successful trial, press 添加到工作台 to save.
3. Ask to hide the weight, put speed first and keep only the one-line delivery preview without changing the computation. Inspect the new full proposal and try it. Saving creates a separate copy and leaves the previous layout intact.
4. History shows the last successful inputs and results. Web Studio requires local pairing. NSH stores layouts locally. Use the same retained mode on restart to recover saved definitions and conversations.

On a regular Native host, choose eligible methods with `--design-read`. Each needs a matching `--semantic-read`. Only descriptions, scalar types, choices and temporary field identifiers authorized for this client enter the design catalog. The model can select a subset. Keep sensitive parameters, results and methods with side effects out of this catalog. A model may answer in prose or suggest a semantically incorrect formula. Check the rules. Malformed proposals, unknown fields, missing inputs and cycles prevent execution.

The [designer](../../semantic/chat-design.mjs) uses DSH action cards and the existing [read executor](../../semantic/read-plan.mjs). The profile stores up to 128 definitions by content and client audience under `native-read-plans`. These files contain no invocation credentials or query results. Removing a layout does not delete its definition file. Restart rechecks grants and descriptions. Missing dependencies prevent execution. NSH layouts stay local and saving a plan there does not create a Web workspace. Use `pnpm run test:chat-design` for permissions and restart and `pnpm run test:chat-design:macos` for offscreen interaction.

## Discover links between installed packages

Run from the built fork root. The default demo loads a [reviewed sample](evidence/read-plan.json) without calling a model. Open the printed Studio URL, then substitute the pairing code in the printed command. In this fork’s NSH client, use More → Settings → Connection to select the same port. Press Ctrl+C to stop the temporary host.

```sh
pnpm run semantic:linked
```

Select 配送联算, choose an item, speed and insurance, then press 执行读取. With expedited shipping and no insurance, item A weighs 2.75 kg plus 250 g of packaging. The 3 kg parcel costs 2000 fen and takes one day. Item B weighs 3.5 kg plus 500 g of packaging. The 4 kg parcel costs 2300 fen and takes one day. All items and rates are local fixtures.

## Design a read composition in natural language

```sh
pnpm run semantic:design --out plan.json
pnpm run semantic:chat --proposal plan.json --confirm DIGEST --fixture
pnpm run semantic:linked --proposal plan.json --confirm DIGEST
```

The first command sends descriptions, scalar types and enum choices from the authorized catalog of four installed examples to selfhost/qwen. Supply a different goal with `--goal`. Check the user inputs, field sources, factors, results and display order before substituting the printed digest for DIGEST. Choose either launcher. The chat demo's `--fixture` simulates the reply only. Omit it to let the Agent select the form. The plan contains no executable script. A digest identifies the reviewed content. It cannot authenticate a publisher or grant access.

The [default plan](evidence/read-plan.json) asks for item, speed and insurance. Item and packaging share the same item choice. It displays parcel weight and delivery preview. An [alternative plan](evidence/arrival-plan.json) asks for speed first and shows the preview and number of transit days. The model proposed both. The first attempt at the default plan had a stray quote after a number. The experiment rejects malformed responses and allows one regeneration. Structural validation cannot prove business correctness.

The [host](installed.mjs) installs only the [item](bundles/merchandise/src/index.ts), [packaging](bundles/wrapping/src/index.ts), [shipping](../../examples/shipping/src/index.ts) and [preview](bundles/deliveryPreview/src/index.ts) packages. Typert extracts descriptions from JSDoc. The [executor](../../semantic/read-plan.mjs) checks current authorized method descriptions and types, compiles numeric dependencies and invokes the required reads. Each step uses the caller’s original permissions. Missing dependencies withdraw the composition and reactivation issues fresh references. Web Studio, NSH and chat share the generated form. The previous handwritten entry remains as a reference outside the assembly.

A regular Native host accepts `--read-plan FILE --confirm-plan DIGEST`. List each dependency under `--semantic-read`. To offer the form in chat, pass the composition ID printed by the design command to `--chat-read`. Load the same definition on restart to reconnect saved layouts. Changing the definition changes its ID. Existing placements do not silently switch to new rules.

## Reproduce the earlier numeric matching trial

The following commands ask for numeric links only. Legacy proposals keep the experiment's predetermined inputs and results. See the [first](evidence/installed.json) and [second](evidence/installed-second.json) permutations.

```sh
pnpm run semantic:match --installed --out proposal.json
pnpm run semantic:match --show proposal.json
pnpm run semantic:match --replay proposal.json --confirm DIGEST --value '{"sku":"A","speed":"加急","insured":false}'
pnpm run semantic:linked --proposal proposal.json --confirm DIGEST
```


These checks cover 16 input combinations across both grants, revocation, reactivation, retired references and offscreen macOS interaction. The second command requires NSH 0.10.1.

```sh
pnpm run test:semantic-linked
bash apps/nsh/tool.sh linked
```

## Try it

Run from the built Native fork root. Live inference uses selfhost/qwen on the local Magpie gateway and the host's MAGPIE_API_KEY environment variable. Each experiment uses a temporary profile and independent requests through DSH llm.stream. Supply shareable descriptions only. Keep secrets, personal information and business values out of them. Choose new output files.

```sh
pnpm run semantic:match "商品重量，单位为 kg。" --out short.json
pnpm run semantic:match "每件商品的净重，单位为千克，不含包装。" --box "寄这一件商品用到的全部包装总重，单位为克。" --out quote.json
pnpm run semantic:match --catalog apps/native/research/natural/independent.json --out links.json
```

Each numeric input or output in the [custom catalog](independent.json) accepts either prose or `{"type":"number","semantic":"meaning of the field"}`. This syntax belongs to the experiment. The model receives group titles, task, type, prose and permuted identifiers. Local keys, business values and executable references stay on the host. Users choose the catalog. The experiment does not send all installed plugins to the model.

## Review and replay

The first request proposes links or asks for information. A second request reviews meaning, boundaries and units. Missing inputs and incomplete reviews block replay. Revise descriptions for missing information. If the reviewer questions an existing formula, explain each flagged assumption only after verifying it. Replace R3 below with the actual identifier and give the verified fact. If the review has no questions, replay the original file with its own digest.

```sh
pnpm run semantic:match --show quote.json
pnpm run semantic:match --resolve quote.json --confirm DIGEST --answer "R3=本例费率已含所有费用" --out reviewed.json
pnpm run semantic:match --replay reviewed.json --confirm NEW_DIGEST --value 2.75 --packaging 250
```

Replace DIGEST and NEW_DIGEST with the values shown after each review. The digest identifies the reviewed content. It does not authenticate publishers or operators. A clarification creates a new file with a different digest. Supply sample values only when replaying. This example uses expedited shipping without insurance. No real order is created.

The following commands need no model key. Review the sample proposal first. It should use actual speed 960, ignore the target of 2000 and convert 65% to 0.65.

```sh
pnpm run test:semantic-match
pnpm run semantic:match --show apps/native/research/natural/evidence/catalog.json
pnpm run semantic:match --replay apps/native/research/natural/evidence/catalog.json --confirm 5051c2a8a6119b5704bd708d4acebc27377e3b40cfde8ac1b7b85c7ec3c19d98 --value '{"fieldA":960,"fieldB":2000,"fieldC":65,"fieldD":29}'
```

## Method

The [baseline](evidence/live.jsonl) covers eleven synthetic scenarios with two permutations of fields and groups. Shipping metadata comes from the [ordinary Typert plugin](../../examples/shipping/src/index.ts) in an isolated installation. Products, drafts and devices use fixtures. No hardware was connected. The [follow-up](evidence/clear.jsonl) is exploratory. After seeing the baseline we clarified transit time in six scenarios using the same permutations. The brief product weight case also specified inclusion of all packaging. The instructions and numeric types were unchanged. The model never sees the [reference answers](score.mjs). Every source and multiplier must match, or the model must ask when information is missing. We do not score question wording.

Four of 34 scheduled trials returned no usable response after one provider retry each. Eleven of 19 baseline responses matched completely. All 11 follow-up responses matched. Eight pairs returned both times, with complete matches improving from three to eight. Excluding the brief case whose reference answer changed gives three to seven across seven pairs. All eight extra baseline questions concerned estimated days. This illustrates how the human reference depends on knowledge of the sample tariff. A cautious question may be reasonable. These small exploratory comparisons do not establish general accuracy.

Both brief weight trials incorrectly assumed the item included packaging. A [separate review](evidence/review.json) by the same model flagged both among six selected weight formulas and accepted the other four. Additional CLI tests found that the review sometimes asked unnecessary questions about the same sensor. Review conveys no authority. Limited tests of embedded instructions, conflicting sources, missing units and unsupported radian conversion do not establish robustness to arbitrary instructions.

## Execution boundaries

The [compiler](rules.mjs) accepts known identifiers, limited decimal factors and sums of up to three terms, then uses the existing compileFlow and propagate. It rejects cycles, extra instructions, unresolved inputs and changed descriptions. Production use still needs binding to the authorized subject, resource revisions, scope, expiry and commit guards. The demo supports read-only forms. Business writes, cross-process approval and arbitrary code execution remain outside this experiment.

The regression removes model credentials. Reference answers simulate screening and select eleven fully matched freight plans without unresolved inputs. For each, two weights, two delivery choices and two insurance choices produce 88 comparisons against direct calls to the real shipping plugin. All matched. This measures replay correctness. The tests also cover unresolved reviews, changed digests and an unrelated catalog. No business writes occurred.
