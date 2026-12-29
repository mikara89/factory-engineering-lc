# Phase 1 — Issue [#7](https://github.com/mikara89/factory-engineering-lc/issues/7): durable workflow and approval boundaries

[Docs index](../../docs/README.md) › Experiments

**On this page:** [Goal](#goal) · [Reproduce](#reproduce) · [Workflow](#workflow) · [Results](#results) · [What LangGraph provides and what Factory must own](#what-langgraph-provides-and-what-factory-must-own) · [Persistence options](#persistence-options) · [Not proven](#not-proven) · [Recommendation for issue #9](#recommendation-for-issue-9)

## Goal

Test whether LangGraph can hold the Factory engineering boundaries without custom workflow infrastructure. This is an experiment, not a production workflow engine. All workers are deterministic test doubles. There are no live model calls, credentials or paid services, and external tracing is disabled.

## Reproduce

From this directory, with Node.js 24 and npm:

```text
npm ci --ignore-scripts --no-audit --no-fund
npm rebuild better-sqlite3
npm run typecheck
npm run build
npm test
npm run evidence
```

`npm rebuild better-sqlite3` runs the install script of that one package. It downloads a prebuilt native binary, or compiles one.

Versions are the same as in the [stack spike](../phase1-runtime/README.md), plus `@langchain/langgraph-checkpoint-sqlite` 1.1.1 and `better-sqlite3` 12.11.1.

## Workflow

```text
Discovery:  request -> requirements -> [implementation approval] -> not implemented
                                              |
Delivery:                                     +-> coding
Evidence:   test run -> QA -> Judge -> evidence gate -> [publication approval] -> publish
                                            |                  |
                                            +-> blocked        +-> not published
```

- [src/rules.ts](src/rules.ts): business rules. It does not import LangChain or LangGraph.
- [src/workflow.ts](src/workflow.ts): the graph and the operations on one attempt.
- [src/doubles.ts](src/doubles.ts): test doubles and the simulated remote.

## Results

Local Windows x64, Node.js 24.11.0, 28 December 2026. Typecheck, build and 26 of 26 tests passed. They also passed in a separate directory after a clean online install. `npm audit` reported 0 vulnerabilities.

| Criterion | Proven behavior | Test |
| --- | --- | --- |
| Discovery, Delivery, Evidence | The workflow completes. The owner can decide not to implement, and then no coding runs. | `restart` |
| Restart at an approval | Each step runs in a new process. Saved state resumes, completed workers do not run again, and there is one publication. | `restart` |
| Crash during publication | One publication after recovery, for a crash before or after the remote accepts it. | `recovery` |
| Unauthorized approval | Wrong actor, wrong kind, wrong subject and malformed input are rejected and recorded. The attempt stays paused. | `boundaries` |
| Missing evidence | Missing or failed tests, QA or Judge verdict block publication. The publish step also refuses if the graph route is bypassed. | `evidence`, `boundaries` |
| Independence | QA receives the requirements, diff and test run, not the coder's claims. The Judge receives evidence only and has no tools bound. A tool call from the Judge counts as a missing verdict. | `boundaries`, `evidence` |

Four safeguards were removed one at a time to check the tests: the guard in the publish step, the authority check, the evidence gate and the tool-free Judge. The tests fail in each case.

[evidence/](evidence/) contains the inputs, event history and result of two attempts. The data is synthetic.

## What LangGraph provides and what Factory must own

| LangGraph provides | Factory must own |
| --- | --- |
| Pause at an approval and resume in another process | Who may approve, what exactly is approved, and rejection of anything else |
| Saved state after each step | Reconciliation of external effects |
| Step history | Evidence rules and the decision that evidence is complete |
| Routing | A second check at the point of effect |

Two results matter most:

1. **LangGraph does not make external effects happen once.** A step that was interrupted by a crash runs again. The control test omits the lookup in the remote and publishes twice.
2. **LangGraph does not serialize two submissions of the same approval.** Both can reach the remote. The test `known gap` demonstrates this. Factory needs a single writer for each attempt, or a remote that enforces uniqueness.

## Persistence options

| Option | Facts | Assessment |
| --- | --- | --- |
| `MemorySaver` | Included with LangGraph. State is lost when the process ends. | Cannot meet the restart criterion |
| `SqliteSaver` | One local file, no server. The documentation describes it as ideal for experimentation and local workflows. Needs a native module. | Used here. Candidate for a single-user first slice |
| `PostgresSaver` | The documentation describes it as ideal for production. Needs a database server. | Candidate when several users or processes need access. Not tested |
| MongoDB, Redis | The documentation describes them as ideal for production. Need a server. | No reason to prefer them now |
| Custom persistence | Factory would own the format, recovery and migration. | Not justified |

Source: [LangGraph checkpointers](https://docs.langchain.com/oss/javascript/langgraph/checkpointers), checked 28 December 2026. The experiment uses `sync` durability. The documentation states that a process crash can still lose recent checkpoints in this mode.

## Not proven

- **Identity.** The actor name in an approval is trusted. Real authentication is required.
- **Tamper resistance.** Anyone who can write to the checkpoint database can forge approvals and evidence.
- **Process isolation.** Workers share one process and are separated by their inputs only. Issue [#8](https://github.com/mikara89/factory-engineering-lc/issues/8) covers isolated execution.
- **Real models.** Test doubles prove the boundaries, not the quality of QA or Judge decisions.
- **Real remote.** The remote is a local file. Lookup delay and partial failure of a repository host are not tested.
- **Other crash points.** Only crashes in the publish step are tested, not power loss or database corruption.
- **Upgrades.** Resuming an attempt after a change to the workflow or library version is not tested.
- **Linux.** The tests also pass in a `node:24-slim` container (Node.js 24.24.0). Native Linux and CI are not tested.

## Recommendation for issue [#9](https://github.com/mikara89/factory-engineering-lc/issues/9)

LangGraph with `SqliteSaver` is sufficient for approval, restart and recovery in the first slice. Keep authority, evidence and publication rules in Factory code. Resolve the single writer and approver identity before any real publication.

**Owner decision, 28 December 2026:** use SQLite for workflow state in the first single-user slice. Consider Postgres when several users or processes need access. Issue [#9](https://github.com/mikara89/factory-engineering-lc/issues/9) records the complete stack decision, which is still open.
