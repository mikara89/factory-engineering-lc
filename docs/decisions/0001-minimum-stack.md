# 0001 — Minimum technology stack and first Discovery slice

[Docs index](../README.md) › Decisions

**On this page:** [Decision](#decision) · [Reasons](#reasons) · [Reused and custom responsibilities](#reused-and-custom-responsibilities) · [Cost and vendor dependency](#cost-and-vendor-dependency) · [Alternatives](#alternatives) · [Confirmed and unknown](#confirmed-and-unknown) · [Safety gaps](#safety-gaps) · [First Discovery slice](#first-discovery-slice)

- Status: **accepted** by the owner on 28 December 2026, including the scope of the first Discovery slice
- Issue: [#9](https://github.com/mikara89/factory-engineering-lc/issues/9)
- Evidence: [stack spike](../../experiments/phase1-runtime/README.md) ([#5](https://github.com/mikara89/factory-engineering-lc/issues/5)), [workflow](../../experiments/phase1-workflow/README.md) ([#7](https://github.com/mikara89/factory-engineering-lc/issues/7)), [isolation](../../experiments/phase1-isolation/README.md) ([#8](https://github.com/mikara89/factory-engineering-lc/issues/8)), and the option research in [#6](https://github.com/mikara89/factory-engineering-lc/issues/6)

## Decision

| Concern | Selected | When |
| --- | --- | --- |
| Language and runtime | TypeScript 7, Node.js 24 LTS, npm with a lockfile | Now |
| Application | One modular command-line app | Now |
| Workflow | LangGraph library | Now |
| Agents | LangChain model interface with Zod validation of every output | Now |
| Storage | SQLite through `SqliteSaver` | Now |
| Model | LangChain fake model first. The owner selects a provider and spending limit before the first real call. | Now, then provider decision |
| Development and debugging | `langgraph dev` and Studio, on the local machine, with tracing off | Optional tool |
| Observability | Event history in the saved state. Record token use for each real model call. | Now |
| Integrations | None. The user enters a request as text. | Later |
| Coding isolation | Podman, one container per job | Phase 3 |
| Local orchestration | Aspire | When two services must start together |
| PostgreSQL, Redis, `langgraph up` | Not selected | When several users or processes need access |
| Deep Agents, LangSmith Cloud, Managed Agents | Not selected | When one removes a proven maintenance responsibility |
| Production hosting | A Node.js service with PostgreSQL, see [0003](0003-production-host.md) | Before use by more than one person |

SQLite and the Agent Server do not compete. The app uses the LangGraph library with SQLite. The Agent Server uses its own storage and only runs the same workflow for debugging.

## Reasons

- The selected parts passed restart, approval and recovery tests. The Phase 1 dependencies of the app reported no known vulnerabilities.
- One process and one file need no server, license or subscription.
- Factory rules do not import LangChain or LangGraph. The framework can change without a change to the rules.

## Reused and custom responsibilities

| Responsibility | Reused | Custom | Size in the experiments |
| --- | --- | --- | --- |
| Pause, resume, saved state | LangGraph, `SqliteSaver` | Graph definition and attempt operations | 178 lines |
| Authority, approval and evidence rules | None found that fits | Factory rules | 98 lines ([#7](https://github.com/mikara89/factory-engineering-lc/issues/7)), 86 lines ([#8](https://github.com/mikara89/factory-engineering-lc/issues/8)) |
| Model access and test models | LangChain | Role prompts and schemas | Not measured with a real model |
| Isolation | Podman | Restrictions, cleanup and identity | 78 lines |

The experiments are small, so these figures show proportion, not a forecast. Testing effort is similar to or larger than implementation effort. Maintenance effort is not measured. The main maintenance risks are LangGraph version changes and the native SQLite module.

## Cost and vendor dependency

- The first slice has no fees with the fake model. Real model use has a cost and needs approval.
- Factory shows token use. It does not enforce budgets.
- LangGraph and LangChain are libraries. Saved state uses the LangGraph format, so a change of framework needs a migration of open attempts.
- Agent Server in production needs a license or a managed service. This decision does not depend on it.

## Alternatives

| Alternative | Reason not selected |
| --- | --- |
| Agent Server as the application host | Depends on a license or a managed service in production. The development server does not check who sends an approval. |
| Custom workflow and storage | LangGraph already provides pause, resume and history |
| PostgreSQL now | Adds a server with no benefit for one user |
| Studio as the user interface | A debugging tool. The user can type any actor name and enter evidence by hand. |
| Deep Agents now | Discovery needs one structured model call, not planning or file tools |

## Confirmed and unknown

**Confirmed by tests with doubles:** restart at an approval, recovery after a crash during publication, rejected approvals, blocked publication without evidence, a tool-free Judge, isolated scripted coding, and Windows and Linux container execution of the workflow tests.

**Unknown:** quality of real model output, a real coding agent, a real repository host, resume after a version change, power loss, native Linux and CI.

## Safety gaps

| Gap | Blocks Discovery? | Resolve before |
| --- | --- | --- |
| Two simultaneous decisions on one attempt are both processed | Yes. Included in the first slice. | First slice |
| The actor name is not authenticated | No. One person on one computer. | A second user or any publication |
| A person with write access to the database can forge approvals | No. Same reason. | A second user or any publication |
| A coding container has no route to a model | No. No coding. | Phase 3 |
| The Podman machine can read the Windows `C:` drive | No. No coding. | Phase 3 |
| Test results from the candidate's own process can be forged | No. No coding. | Phase 4 |

## First Discovery slice

A person can take a request to approved requirements, or to a reasoned decision not to implement, in a command-line app.

Acceptance criteria:

1. A user can start an attempt from a text request, and list and show attempts.
2. The analyst proposes a summary, acceptance criteria, open questions and a recommendation to implement or not. Invalid output is reported and never becomes a proposal.
3. The user can approve, ask for changes with a comment, or decline with a reason.
4. Each change produces a new version. An approval applies to one exact version. An earlier approval or an approval of an old version is rejected.
5. The user can stop the app at any point and continue later without a repeated completed step.
6. When two decisions arrive at the same time, one is recorded and the other is rejected.
7. The complete history is available: request, versions, comments, decisions, actor and time.
8. Approved requirements can be exported as a file. The app performs no coding and no publication.
9. All tests use the fake model. A real provider can be added without a change to the rules.

Out of scope: web interface, work item integrations, coding, publication, several users and real model calls.
