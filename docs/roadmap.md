# Roadmap

[Docs index](README.md)

**On this page:** [Now](#now) · [Phases](#phases) · [What is a real task](#what-is-a-real-task) · [Phase 0 work](#phase-0-work) · [Phase 1 entry](#phase-1-entry)

Track progress using [GitHub milestones](https://github.com/mikara89/factory-engineering-lc/milestones).

## Now

We use each part on real work before we build the next one. The [lessons from the first Factory](lessons-learned.md) explain why.

| Order | Work |
| --- | --- |
| 1 | Take one real task through Discovery, and correct what does not help |
| 2 | Build the smallest Delivery slice for that same task |
| 3 | Add the independent checks that the task needs |

**Paused until one real task has passed Discovery and Delivery:**

- New work on sign-in, roles and the browser sign-in ([0007](decisions/0007-sign-in-and-permissions.md), [0008](decisions/0008-browser-sign-in.md))
- New work on hosting and other runtimes, such as [#28](https://github.com/mikara89/factory-engineering-lc/issues/28)

**One exception:** the small dev environment in [0010](decisions/0010-dev-environment.md), when the owner accepts it.

What exists stays. Bugs and security problems are not paused.

## Phases

Close a phase only when its completion condition is supported by evidence and accepted by the owner. Define detailed issues when each phase is refined. No dates are committed.

| Phase | Completion condition |
| --- | --- |
| [0 — Project foundation](https://github.com/mikara89/factory-engineering-lc/milestone/1) | The public repository contains the agreed product direction, engineering instructions, roadmap and tracked work. The owner decides licensing. |
| [1 — Technology validation](https://github.com/mikara89/factory-engineering-lc/milestone/2) | A reproducible experiment validates the minimum TypeScript and LangChain stack, isolation, recovery and verification boundaries. |
| [2 — Discovery](https://github.com/mikara89/factory-engineering-lc/milestone/3) | A work item can reach approved requirements or a reasoned decision not to implement. **One real task has done this.** |
| [3 — Delivery](https://github.com/mikara89/factory-engineering-lc/milestone/4) | An approved change can be implemented in isolation with recoverable state and Git evidence. **One real task has done this.** |
| [4 — Independent verification](https://github.com/mikara89/factory-engineering-lc/milestone/5) | Independent QA, a tool-free Judge and human approval produce trustworthy evidence or block publication. **One real task has done this.** |
| [5 — User experience](https://github.com/mikara89/factory-engineering-lc/milestone/6) | A user can navigate and manage Intake, Execution and Evidence through one interface. |
| [6 — Operational readiness](https://github.com/mikara89/factory-engineering-lc/milestone/7) | A small team can operate Factory with access controls, credential protection, observability, cost visibility and recovery. |
| [7 — Real project validation](https://github.com/mikara89/factory-engineering-lc/milestone/8) | Real tasks across project types demonstrate process correctness, evidence quality and measured engineering effort. |

Phase 7 tests more tasks and more types of projects. It is not the first use of Factory on real work.

## What is a real task

- Someone needs the result, and it was not invented to test Factory.
- It is small, and its result can be checked.
- It contains only data that we may send to the selected AI model. DeepSeek is approved for [test requests only](decisions/0002-discovery-model.md), so the owner must first approve its use for the task and the cost.
- We record what helped, what did not, and how much time people needed.

## Phase 0 work

- [#1 — Product direction and engineering instructions](https://github.com/mikara89/factory-engineering-lc/issues/1)
- [#2 — Roadmap and progress tracking](https://github.com/mikara89/factory-engineering-lc/issues/2)
- [#3 — License and public contribution rules](https://github.com/mikara89/factory-engineering-lc/issues/3)

## Phase 1 entry

Begin after foundation review. Test technology compatibility, reusable agent execution, workflow state, recovery, isolation and verification boundaries. Document what the selected stack can replace, what remains custom and the reasons for the choice.

Do not defer required safeguards until Phase 6. Implement the necessary safety boundaries when the relevant capability first runs.

Decisions: [0001 — Minimum technology stack and first Discovery slice](decisions/0001-minimum-stack.md).
