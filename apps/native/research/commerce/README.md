# Cross-plugin composition study

English | [中文](README.zh.md)

## Reproduction and scope

Use a built [Native fork](../../README.md) and run the command below from the repository root. The experiment uses a temporary profile and one Cordis root. It needs the Typert artifacts and a working offline pnpm environment. It prints JSON. PluginManager and HMR handle installation, withdrawal and restoration.

```sh
node --expose-internals --import tsx/esm apps/native/research/commerce/run.mjs
```

The [product fixture](products.mjs) publishes a revisioned in-memory collection. The [shipping plugin](../../examples/shipping/src/index.ts) remains an ordinary Typert service installed from an npm archive. The [order fixture](orders.mjs) writes only to an in-memory array. Only shipping is an independently packaged business plugin. The experiment contacts no carriers, payment systems, real order services or models. It leaves normal startup unchanged.

## Findings

1. [Field matching](../../semantic/actions.mjs) offers candidates by primitive type. Revision, grams, unit price and stock all match weight. Passing a stock of 8 as kilograms returns 35 yuan. Converting 3000 grams to 3 kilograms yields 20 yuan for expedited shipping without insurance. Passing 3000 directly fails. Candidates alone cannot determine wiring.
2. An integrator supplies [explicit contracts](composition.mjs) for meaning, unit and source. Existing compileFlow, propagate and strict validation reject three incorrect numeric edges. Pure nodes convert grams to kilograms and freight yuan to fen. These example tariffs use whole yuan. Sub-fen fractions fail. The draft validator checks product lines and separate pickup and courier branches. Complex form generation remains untested.
3. A pure graph accepts a stale result of the correct monetary type. The [test coordinator](run.mjs) invalidates a generation on selection, option or selected-product revision changes and checks the live binding. Switching from A to B and back to A still discards the first response. Unrelated record changes leave the generation intact. The test holds returned values to simulate late delivery.
4. Propagation ends at a draft. The test simulates explicit approval bound to the caller, exact draft and dependencies. It rechecks the product revision at commit. Changing the product or replacing the tariff provider invalidates approval. Concurrent submissions using one attempt in one session write once. Withdrawal after commit reports outcome-unknown. Reconcile before retrying. The test has no durable approval, distributed transaction or cross-restart deduplication.
5. All 120 declaration orders of a fixed five-node graph produce the same draft. This finite test does not establish general confluence or client equivalence.

## Inventory

[survey.mjs](survey.mjs) reads built typert.host.js files under packages. It selects unary descriptors with strict input and output JSON schemas and no scope or lookup. These include methods with side effects. The inventory neither invokes them nor establishes that they are safe to publish.

This build yielded 55 manifests and 339 descriptors. Of 289 unary methods, 186 had both schemas and 143 passed the global filter. Current scalarFields accepted 63, including 35 with no inputs. Successive structural estimates add 51 for closed objects, 7 for arrays and 7 for oneOf with a common required string discriminator. Another 15 remain unclassified. These estimates allow depth six and 16 fields per object. They do not establish working UI coverage.

Across different packages, possibleLinks produced 6397 array-row to scalar-input candidates for 79 target fields. Every matched target had multiple candidates. This corpus-wide comparison cannot estimate the error rate of a real authorized session.

## Smallest useful iteration

Expose named ports on authorized forms first. Authors or independent contributors may supply meaning. Users explicitly connect fields and choose conversions for conflicting units. Preserve manual input when no mapping exists. Separate input changes, asynchronous reads and approved writes. Invalidate old drafts when prices change and keep the first read user-triggered. Verify charges against trusted data at the destination.

Web Studio and NSH should keep separate copies and bindings. Test product switches, revocation, delayed results and draft approvals on each client. Agents should receive only authorized temporary descriptions. Wiring must not convey order authority or access to business data. Here the restricted planning peer could discover none of the three targets. No client UI or Agent planning was implemented in this study.
