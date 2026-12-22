# DSH Semantic architecture review

English | [中文](README.zh.md)

**Decision proposed for the Fork.** Keep Cordis as the only plugin owner. Preserve the authorized binding model and the independent client experiment. Fix agreement at save and commit boundaries before moving modules. Do not promote the current Native entrypoint, WebSocket route or task vocabulary to the default DSH architecture yet.

[Four architecture diagrams](architecture/architecture.html) · [Observed system](architecture/current.md) · [Dependency closure](architecture/dependencies.md) · [Candidate design](architecture/proposed.md) · [Evidence](evidence/README.md)

Findings F1 through F10 below describe the original audit baseline. The current implementation includes single-root profiles, independent clients, named composition ports and connection-local semantic sessions. See [startup and recovery](../../apps/native/README.md), [protocol and access](../../apps/native/semantic/README.md) and [plugin integration](../../packages/interaction/semantic-actions/README.md). Run `pnpm run test:stability` from the Fork root to exercise randomized withdrawal, rebinding, subscription release and acyclic graph evaluation. Finite experiments cannot prove confluence for arbitrary extensions.

[Follow-up review of composition convergence and counterexamples](audit/09-composition-convergence.md) · [First migration and verification](migration/unified.md)

## Findings by decision urgency

Priority A blocks adoption as a shared framework. B must be resolved before a wider rollout. C limits what can be claimed today. No production changes were made in this review.

| ID | Priority | Finding and first check |
|---|---|---|
| F6 | A | [A retired result cannot certify that no write occurred](audit/06-safety-and-lifecycle.md). Define commit and cancellation behavior with each writer. |
| F3 | A | [Manual save accepted a link the consumer discarded](audit/03-semantic-model.md). Align validation with Agent planning. |
| F8 | A | [A missing sibling prevents import](audit/07-module-ownership.md). Check a clean standalone build before packaging. |
| F1 | A | [Web assembly owns default view activation](audit/01-upstream-architecture.md). A named profile also has to address temporary root construction. |
| F2 | B | [Manifest discovery and live dispatch differ](audit/04-reuse-and-duplication.md). Test Gateway on one read and stream. |
| F5 | B | [A project selector narrows data already received](audit/05-runtime-boundaries.md). Keep resource policy in the host. |
| F7 | B | [Opening 64 repeated subscriptions produced 2,080 reads](audit/06-safety-and-lifecycle.md). Measure normal loads separately. |
| F4 | B | [The editor and Agent still require tasks](audit/03-semantic-model.md). Try a second domain before generalizing. |
| F10 | B | [The provider recovers but the board remains unavailable](audit/06-safety-and-lifecycle.md). Test recovery without a refresh. |
| F9 | C | [Independent reading works](audit/08-developer-experience.md). Rendering unknown types remains unverified. |

## Interpretation and next decisions

[The Cordis and Tavern comparison](audit/02-cordis-tavern.md) separates observed behavior from proof. The [54-file map](migration/module-map.md) assigns responsibilities, not final package names. Use [compatibility obligations](migration/compatibility.md) and [migration gates](migration/roadmap.md) to plan reversible changes. The [design interview](decisions/open-questions.md) selected reactive activation and per-placement settings. The next question concerns how layout changes propagate.

## Validation status

The nine Native suites, build and lint passed. Before and after the audit, the quick repository documentation check had 20 passes and two failures. Existing apps/native/README.md and apps/native/semantic/README.md lack bilingual pairs. The former also cites a commit hash at line 19. The 17 new audit pairs pass scoped verification. This review left the original documentation and running instances untouched.
