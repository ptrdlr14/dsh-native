# First composition migration

English | [中文](unified.zh.md)

The [review](../audit/09-composition-convergence.md) retains the original observations. This pass follows a product list, a selected record and a shipping quote through declaration and recovery. Each DSH instance keeps one Cordis root. Clients own placements. Selecting a product only changes values.

## Calculate shipping from a list

Run the following command from the built fork root. It installs two sample bundles in a temporary profile, saves a reviewed example and prints the Studio URL. Exiting removes the temporary data.

```sh
pnpm run research:hybrid --studio
```

Select A, expedited shipping and no insurance, then run the read. The net weight of 2.75 kg plus 250 g of packaging gives 3 kg and a quote of 20 yuan. Selecting B gives 4 kg and 23 yuan. Editing a manual option pauses following. In the layout editor, select the source, up to three numeric fields, factors and a trigger. Apply the conversion before saving. Removing a conversion replaces the form placement.

Connect NSH to the same sample port. Open the shipping form and select the option to fill a parameter from a list. Select the product list and parcel weight. Add the net weight with factor 1 and the packaging weight with factor 0.001. The default trigger is manual. Select follow after first read and apply. Settings belong to the local placement. Copies omit selections, results, grants and connection references. Build via `apps/nsh/tool.sh` to stage the shared calculation module for QuickJS.

## Contracts and runtime boundaries

- U0 through U2 add decimal sums, demand analysis, frozen input copies and branch failure isolation to [Semantic Actions](../../../packages/interaction/semantic-actions/src/ports.ts). The sample tariff accepts whole grams above zero up to 100 kg. Each domain sets its own precision. Existing `read-plan.v1` identities stay unchanged. Optional `read-plan.v2` pairs each method with a distinct entry in `positions`, prefixes paths with the position and names inputs and results via `as`. Only v2 content IDs sort object keys. Confirmation still checks the original serialization.
- U3 permits two outstanding reads and one latest pending selection per form placement. A timeout or withdrawal ends the wait. Underlying work retains its slot until settlement. A host can supply synchronous `readRevision(methods)` returning a monotonic business revision covering all methods. A change invalidates the result. Without a common revision, reads may span different states. The hook provides no transaction.
- U4 persists a form placement's `binding` and required record edge. It records the source, target, terms, manual inputs, trigger and contract signature. Complete rules can wait for providers and are checked again on recovery. See the [upgrade guide](../../upgrade-guide/v0.3.0-rc.4/native-layout-copies/guide.md).
- U5 shares field aliases between `layout_catalog` and chat design. The host projects method fields to designers only with matching `--semantic-read` and `--design-read` grants. Collections also require `--semantic-collection` and access to the observation method. Proposals specify `conversions` and `links`. Approval shows formulas and triggers. Numeric types and descriptions alone cannot distinguish stock from weight reliably. Review the business meaning.
- U6 supports list-backed forms in recursive Studio placements and nested local NSH groups. NSH has local selections and a field editor. A general cross-level port editor remains open. Chat design still uses scalar reads and historical snapshots. Arbitrary recursive workspaces cannot be embedded in chat. Automatic following is limited to explicitly authorized reads.

## U7 verification

Run `pnpm run test:convergence`, `pnpm run test:hybrid`, `pnpm run test:stability` and `pnpm run test:generated:macos` from the repository root. The last command needs macOS and NSH 0.10.1. The [driver](../../../apps/native/research/convergence/audit.mjs) checks 48 permutations, 384 fixed replays and 1,536 method inputs. The controlled burst issued three reads for 17 selections. Tests cover offline saves, incomplete rule rejection, provider recovery and two independent copies after restart. These finite samples do not establish consistency under arbitrary asynchronous schedules.
