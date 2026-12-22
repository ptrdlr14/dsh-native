# 06 · Failure modes and cost

English | [中文](06-safety-and-lifecycle.zh.md)

## F6 · Revocation does not imply rollback

The [probe](../evidence/probe.mjs) pauses a synthetic write, removes the peer’s action grant, then releases the wait. The only side effect is an in-memory counter. registry.mjs:281–303 aborts the binding and :460–470 rechecks after awaiting. Both replies are retired.

| Provider | Saw cancellation | Commits |
|---|---|---|
| Ignores signal after wait | Yes | 1 |
| Checks immediately before commit | Yes | 0 |

This establishes a contract gap, not an observed unauthorized production write. records.mjs:63–66 delegates to providers. workspace.mjs:110 calls saveProvider without a cancellation argument. model-policy.mjs:101–117 updates settings before awaiting loader and model availability. A caller can receive a failure after a configuration change. Check authority at the actual commit boundary, carry cancellation into the provider, and expose committed, not committed and unknown outcomes separately. Test before, during and after the durable operation with a fake persistence layer.

## F7 · Repeated snapshot work

For one peer observing one unchanged synthetic resource repeatedly, reads count calls to the provider after initialization has settled. These are invocation counts, not latency.

| Subscriptions | Establishing all | One discover | One unchanged invalidation |
|---|---|---|---|
| 1 | 1 | 1 | 1 |
| 8 | 36 | 8 | 8 |
| 32 | 528 | 32 | 32 |
| 64 | 2080 | 64 | 64 |

Observer.request calls sync before each operation. Each existing subscription is re-read and the new one needs a baseline. That accounts for n(n+1)/2 reads on opening. Subscription 65 returned limit. The Studio already shares one task subscription per source. This experiment does not represent a normal 64-view page. Retain synchronous revocation, cache identical reads inside one authorized evaluation, then compare fan-out under 1, 8 and 64 distinct resources and multiple observers. Never share snapshots across grants merely by ID.

## F10 · A transient read failure leaves the board unavailable

[The fault fixture](../evidence/roots.mjs) registers one read-only task source, starts the real createBoard consumer and briefly throws from the provider read. After an end frame, restoring the provider and invalidating again left the board unavailable. A new observation with the same ref succeeded. [Results](../evidence/roots.json) concern synthetic data only.

registry.mjs:361–375 and 383–396 turn the read error into subscription termination. board.mjs:116–162 attaches again on catalog or action-candidate changes. The old ref stays in the catalog. Distinguish temporary failure and retirement, retry only read observations with a bound and stop on revocation. The exit test must recover to ready without reloading the page or replacing the provider.

## Regression matrix

| Scenario | Evidence | Open condition |
|---|---|---|
| Same-name replacement | test-semantic, test-composer and the new probe | Test a suspended commit between the final validation and storage |
| Competing layout saves | test-workspace and test-nested | Only a single Profile writer is supported. Disjoint edits share one revision |
| Approval and replay | test-composer checks rejection, stale vote, timeout signal and cancellation | Confirm revocation during the decision and audit actual write result separately |
| Invalid provider read | registry.mjs:383–396 converts errors to unavailable and sync ends a stream | Distinguish transient read failure from retirement and test recovery |
| Slow peers | transport.mjs limits 32 in-flight requests and 1 MiB buffered output | No measured slow-reader recovery or durable resume guarantee |
