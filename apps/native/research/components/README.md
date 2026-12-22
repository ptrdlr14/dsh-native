# Agent composition of independent views

English | [中文](README.zh.md)

## Try the study

Choose one command from a built Native fork root. Each launch has a temporary profile, one Cordis root and sample project data. Shutdown removes the profile.

```sh
pnpm run research:components
pnpm run research:components:macos
pnpm run research:components --agent
```

The first command starts the read-only Web study. Open the printed URL and pair from the repository as instructed. The second runs a separate NSH study window with NSH 0.10.1 on macOS. Both use four layouts previously proposed by the model and data from live Semantic services. The native study reuses Studio discovery, task subscriptions, selection and link evaluation with experimental native renderers for project, board, detail and statistics. It does not add these panels to NSH chat or its saved workspaces.

The third command uses selfhost/qwen through the local Magpie gateway and requires MAGPIE_API_KEY on the host. Pair the printed workspace URL and start a new session. This workspace can operate on the temporary profile. Preview uses a separate read-only connection. Saving requires approval.

> /compose Create a project workspace with a project picker at left, a status board in the center, details at right and a delivery meter below. The board and meter follow the project. Details follow the selected task.

## Interaction cases

| Proposal | Expected observation |
|---|---|
| [Project links](project.json) | All projects have 3/6 complete. The three project selections yield 2/3, 1/2 and 0/1 respectively. |
| [Required selection](required.json) | Both consumers wait for a project and wait again after clearing it. |
| [Task details](delivery.json) | An independent [delivery meter](../../examples/meter.mjs) replaces the generic statistics view. Changing projects clears the task details. |
| [Independent filters](split.json) | The same picker appears twice. The left controls the board and the right controls the meter. |

The [regression](test.mjs) deliberately connects the meter to the left picker. That graph passes structural validation but reports 2/3 when the right project has 1/2 complete. Approval summaries need distinct placement labels. Removing a picker with an active selection must suspend its consumers until reselection, even across a same-name replacement. A fresh layout follows its required flags.

The first [rejected proposal](rejected.json) exposed an unnecessary port with a Chinese alias outside the accepted syntax. Another run of the same prompt generated required links. Whether selection is required matters to users. The tool now describes public name constraints and warns against combining follow shorthand and links for a single input.

## Identical view titles

The [study](twins.mjs) presents two views titled 任务视图 with identical dependencies and inputs. One shows completion and one lists tasks by status. We reversed registration order and requested each purpose in both orders, four trials per condition. ViewSpec.description accepts a shareable static purpose of up to 240 characters for planning. The catalog excludes task bodies and executable references.

- In the [selection-only trial](choice.mjs), the model could respond with ask. It requested clarification in all four cases without descriptions and picked correctly in all four with descriptions. See the [answers](choices.json).
- In AgentLoop, both [without descriptions](without-description.json) and [with descriptions](with-description.json), two of four trials placed the requested view on the right. This measure only scores that placement. The first described batch did not retain full arguments for the two proposals without a right placement, so their cause is unknown.
- A [separate repeat](follow-up.json) retained the arguments. All four final plans had the intended links. Two first attempts specified both context and links on the same input and needed correction after rejection. We do not pool early request failures or the separate conditions into an accuracy estimate.

In the [final repeat](after-guidance.json) with revised tool instructions, all four selected and connected the intended right panel. Three passed on the first attempt. One also tried to use the project picker as a task publisher before correcting the rejected link. Both repeats retain the rejected attempts. The data cannot establish a stable improvement in success rate.

## Reproduce

```sh
pnpm run test:components
pnpm run test:components:macos
pnpm run research:components:live --baseline --out layout.json
```

The first two tests need no model key. The final command asks the Agent, rejects saving and writes the proposed layout to a new file. Use --prompt to change the request and --guide to load the independent delivery meter. --baseline uses the current tool instructions alone. Otherwise an extra research hint is supplied. Model results vary.
