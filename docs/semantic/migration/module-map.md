# Ownership map for all Native files

English | [中文](module-map.zh.md)

The table covers all 54 paths in [the captured inventory](../evidence/modules.json). App means entrypoint, Host means trusted application plugin, Client means replaceable presentation or consumption, Domain means a domain-owned adapter, Shared means a value contract, and Test, Docs and Example are non-production roles. These roles do not prescribe package names.

| Path under apps/native | Role | Responsibility | Migration decision |
|---|---|---|---|
| `.gitignore` | App | Ignore local data | Retain exclusions |
| `README.md` | App | Entry guide | Split user and host instructions |
| `bridge.mjs` | Host | External import bridge | Remove after closure test |
| `examples/checks.mjs` | Example | Independent checklist | Keep as two-state fixture |
| `examples/meter.mjs` | Example | Late view contribution | Test capability reuse |
| `examples/project-store.mjs` | Example | Business persistence | Keep UI-free |
| `examples/projects.mjs` | Example | Domain adapter | Separate distribution from runtime |
| `main.mjs` | App | Activation and HTTP | Move view installation into host composition |
| `models.mjs` | Client | Model editor | Share host policy only |
| `plugins.mjs` | Client | Plugin page | Keep presentation local |
| `profile.mjs` | Host | Profile roster | Compare official bundle layers |
| `semantic-client.mjs` | Client | Node CLI and wire | Separate admin controls from client library |
| `workbench.mjs` | Client | Legacy UI shell | Retain as compatibility control |
| `semantic/COMPOSER.md` | Docs | Agent guide | Own with planning adapter |
| `semantic/README.md` | Docs | Protocol overview | Version by capability |
| `semantic/RECORDS.md` | Docs | Record vocabulary | Add public fixtures |
| `semantic/STUDIO.md` | Docs | Studio guide | Separate desktop hints from semantics |
| `semantic/TASKS.md` | Docs | Task vocabulary | Own with domain contract |
| `semantic/board.html` | Client | Browser board | Share the connection adapter |
| `semantic/board.mjs` | Client | Task subscriptions | Retain source identity checks |
| `semantic/calendar.mjs` | Client | Calendar renderer | Keep local date policy explicit |
| `semantic/composer.mjs` | Host | Agent planner and review | Split catalog, validation and approval |
| `semantic/contributions.mjs` | Domain | Session, Todo and progress | Distribute near domain owners |
| `semantic/detail.mjs` | Client | Task detail | Keep explicit draft action |
| `semantic/elements.mjs` | Client | DOM helpers and labels | Keep DOM private |
| `semantic/example-control.mjs` | Example | Trusted fixture activation | Remove from production composition |
| `semantic/index.mjs` | Host | Semantic installation | Replace fixed list with profile rows |
| `semantic/kanban.mjs` | Client | Board renderer | Preserve selection and move distinction |
| `semantic/layout-tree.mjs` | Shared | Graph and narrowing | Separate host validation from client projection |
| `semantic/model-policy.mjs` | Host | Gateway and settings policy | Audit post-commit outcomes |
| `semantic/navigator.mjs` | Client | Project picker | Keep selection local |
| `semantic/observer.html` | Client | Read-only browser | Keep minimal interoperability fixture |
| `semantic/pairing.mjs` | Host | Local pairing | Isolate from resource grants |
| `semantic/records.mjs` | Domain | Record contract and action projection | Publish schema independently of host code |
| `semantic/registry.mjs` | Host | Definitions and observer bindings | Separate policy, lookup and stream lifetime |
| `semantic/selection.mjs` | Client | Sibling link resolution | Share typed rules with host |
| `semantic/statistics.mjs` | Client | Statistics renderer | Keep counting semantics documented |
| `semantic/studio-model.mjs` | Client | Layout and task stream model | Separate task assumptions from graph |
| `semantic/studio.html` | Client | HTML and style | Keep platform assets local |
| `semantic/studio.mjs` | Client | DOM lifecycle and preview | Separate renderer lookup and editing |
| `semantic/task-list.mjs` | Domain | Versioned task projection | Keep transitions at provider |
| `semantic/task-views.mjs` | Domain | View declarations and activation | Separate definitions from demo controls |
| `semantic/transport.mjs` | Host | Socket, role, limits and admin | Pilot Gateway parity |
| `semantic/workspace.html` | Client | Chat, settings and records | Separate feature screens from wire client |
| `semantic/workspace.mjs` | Host | Session, model and layout endpoints | Split by domain and commit owner |
| `test-board.mjs` | Test | Paired channel boundaries | Retain wire tests |
| `test-composer.mjs` | Test | Approval lifecycle | Retain paired audit assertions |
| `test-nested.mjs` | Test | Layout graph and restart | Retain migration fixtures |
| `test-records.mjs` | Test | Generic domain editing | Retain second-domain probe |
| `test-selection.mjs` | Test | Selection isolation | Retain reverse order case |
| `test-semantic.mjs` | Test | Grant and scope lifecycle | Run against both adapters |
| `test-studio.mjs` | Test | View withdrawal | Retain headless case |
| `test-workspace.mjs` | Test | Threads, settings and layouts | Separate protocol and persistence tests |
| `test.mjs` | Test | Native boot | Run from a clean checkout |
