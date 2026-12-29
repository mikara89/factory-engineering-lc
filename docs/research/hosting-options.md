# Hosting options for Factory — research step

[Docs index](../README.md) › Research

**On this page:** [Summary](#summary) · [Facts](#facts) · [Points that matter for Factory](#points-that-matter-for-factory) · [Assumptions, not tested](#assumptions-not-tested) · [Proposed experiment](#proposed-experiment) · [Acceptance criteria of #13](#acceptance-criteria-of-13) · [Sources](#sources)

- Issue: [#13](https://github.com/mikara89/factory-engineering-lc/issues/13)
- Status: research only. **No option was run.** The experiments (REQ-02 to REQ-06) are not started.
- Checked: 28 December 2026

## Summary

| Option | Recommendation now | Main reason |
| --- | --- | --- |
| Current app: Node.js, LangGraph library, SQLite | **Keep** for one user | No server needed. Pause, restart and single writer are already tested. |
| Simple Node.js service with PostgreSQL | **Experiment** as the baseline | Few dependencies. Factory must own the queue, retries and cancellation. |
| DBOS Transact | **Experiment** | Mature, MIT license, durable queues and retries. Adds a second durable system next to LangGraph. |
| Skein.js | **Defer** adoption. Small experiment only. | Good functional fit, but pre-alpha and maintained by one person. |
| LangSmith Agent Server | Reference only | Production use needs a license. |

A host is not needed for local use by one person. It is needed when several users or processes work at the same time, or when long Delivery work must continue without the command-line app.

## Facts

| Topic | Skein.js | DBOS Transact |
| --- | --- | --- |
| Version | 1.0.0-beta.3, 21 November 2026 | 5.9.0, 18 December 2026 |
| Stated maturity | "Pre-alpha, but end-to-end" | No such warning found |
| Repository created | July 2026 | July 2023 |
| Contributors | 389 of 391 commits from one person | At least five with more than 100 commits each |
| npm downloads, last week | 270 (`skein-js`), 4,629 (`@skein-js/core`) | 1,065,866 |
| License | Apache-2.0 | MIT. The Conductor add-on is proprietary. |
| Security policy file | Not found in the repository root | Not checked |
| Published advisories | None | None |
| Node.js | 22.14, 24 or 26 | 20 or later |
| Required services | SQLite for one process. PostgreSQL, and Redis for several instances. | PostgreSQL |
| LangGraph.js | Hosts LangGraph graphs directly | No official integration found |

Zero advisories does not show that a project is secure.

### Behavior in the documentation

| Need | Skein.js | DBOS Transact |
| --- | --- | --- |
| Approval pause | LangGraph interrupts | `recv` waits for a message with a timeout |
| Restart after a crash | SQLite: the run is marked as failed and not repeated. Redis: stalled work can be delivered again. | A restarted process continues from the last completed step |
| Automatic retries | A failed run is not retried | Not confirmed in the pages that we read |
| Cancellation | Works across instances with PostgreSQL | Takes effect at the start of the next step |
| One run for each item | Rejects a second run by default | Workflow ID, deduplication ID and a limit for each partition |
| API and streaming | Agent Protocol, LangGraph SDK clients and Studio | Durable streams. Factory must build the API. |
| Access control | Custom authentication and owner filters. **Without configuration, the server has no authentication.** | Factory must build it |

## Points that matter for Factory

1. **No option replaces the Factory rules.** Authority, exact approval, evidence and publication checks stay in Factory code.
2. **Skein.js: a new run can discard a waiting approval.** The documentation states that a plain start on a paused thread does this. The caller must send `if_thread_status` to prevent it.
3. **Skein.js: version conflict.** Its SQLite package asks for `langgraph-checkpoint-sqlite` 1.0.x. Factory uses 1.1.1.
4. **DBOS: two sources of truth.** DBOS and LangGraph both save progress. Either DBOS runs one LangGraph call as a step, or DBOS replaces LangGraph for the workflow. The experiment must show which is simpler.
5. **DBOS: Conductor is not free for clients.** Production use needs a paid license key. The library works without it, but then a process recovers only its own work when it starts. Recovery of a lost process by another process is then a Factory responsibility.
6. **Repeated steps remain possible.** Publication must still look for an existing result first, as experiment [#7](https://github.com/mikara89/factory-engineering-lc/issues/7) showed.

## Assumptions, not tested

- DBOS can run a LangGraph call as a step in TypeScript.
- A simple Node.js service needs a queue table, a lease, retries and cancellation. A PostgreSQL queue library could replace part of this.
- The Kubernetes path is realistic for all options. Both projects have a Kubernetes guide. We did not test or review them in detail.

## Proposed experiment

Use the workflow, rules and expected results from experiment [#7](https://github.com/mikara89/factory-engineering-lc/issues/7). Run PostgreSQL in Podman. No paid services.

| Step | Options | Tests |
| --- | --- | --- |
| 1 | Simple Node.js service and DBOS | Pause and restart, unauthorized approval, killed worker, limited retries, cancellation, two items at once, one writer for each item, no duplicate publication |
| 2 | Skein.js | The same approval and restart tests, access by another user, Studio connection, and the discarded approval in point 2 |
| 3 | All | Lines of code, tests, configuration, dependencies and services for equal behavior |

**Stop rule:** stop work on an option when it fails a safety test and has no documented solution.

## Acceptance criteria of [#13](https://github.com/mikara89/factory-engineering-lc/issues/13)

| Criterion | Status |
| --- | --- |
| REQ-01 Versions, licenses, maturity, dependencies | Mostly complete. Open: DBOS security policy, licenses of indirect dependencies |
| REQ-02 to REQ-04 Demonstrated behavior | Not started. Documentation only |
| REQ-05 Local setup and Kubernetes path | Not started |
| REQ-06 Measured effort | Not started |
| REQ-07 Recommendation | Preliminary. Needs the experiments |

## Sources

- Skein.js: [website](https://skein.js.org/), and [source and documentation](https://github.com/skein-js/skein-js) at commit [`593032a`](https://github.com/skein-js/skein-js/commit/593032aaf6086e0c1f620f8680151e2a1864157f)
- DBOS: [source](https://github.com/dbos-inc/dbos-transact-ts), [workflows](https://docs.dbos.dev/typescript/tutorials/workflow-tutorial), [queues](https://docs.dbos.dev/typescript/tutorials/queue-tutorial), [messages](https://docs.dbos.dev/typescript/tutorials/workflow-communication), [recovery](https://docs.dbos.dev/production/workflow-recovery), [Conductor license](https://www.dbos.dev/conductor-license)
- Agent Server: [command line](https://docs.langchain.com/langsmith/cli)
