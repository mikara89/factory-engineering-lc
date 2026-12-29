# 0003 — Production host

[Docs index](../README.md) › Decisions

**On this page:** [Decision](#decision) · [Rules for the service](#rules-for-the-service) · [Reasons](#reasons) · [Alternatives](#alternatives) · [Risks](#risks) · [Not verified](#not-verified) · [Open decisions](#open-decisions) · [First service slice](#first-service-slice)

- Status: **accepted** by the owner on 29 December 2026, including the scope of the first service slice
- Issue: [#13](https://github.com/mikara89/factory-engineering-lc/issues/13)
- Evidence: [hosting experiment](../../experiments/phase3-hosting/README.md), [research](../research/hosting-options.md)
- Closes the open hosting decision in [0001](0001-minimum-stack.md)

## Decision

Factory runs in production as one Node.js service that we own, with one PostgreSQL database.

| Concern | Selected | Evidence |
| --- | --- | --- |
| Web API | Fastify | Small check only: compiles with TypeScript 7.1.2, refuses a request without sign-in, and rejects incomplete input |
| Factory tables | Plain SQL with `pg` | Used in the experiment, with one table |
| Queue, retries and heartbeats | `pg-boss` | 13 of 13 tests |
| Workflow progress | LangGraph with `PostgresSaver` | 13 of 13 tests |
| One writer for each item | PostgreSQL advisory lock | Without it, a test failed |

`pg-boss` and LangGraph create and manage their own tables. Factory code does not write to these tables directly.

The API and the workers use the same code. They can run as separate processes when needed.

The command-line app with SQLite stays the tool for one user until the service replaces it.

## Rules for the service

1. The server sets the approver from the signed-in user. A name in the request is never used.
2. A user can only reach the items that they are allowed to see.
3. Each item has one writer at a time. Waiting for the lock is not a failed attempt.
4. Retries are limited. A final failure is visible to the user.
5. A cancelled item stays cancelled. A later approval has no effect.
6. Publication looks for an existing result before it creates one.
7. The Factory rules do not import Fastify, `pg` or `pg-boss`.

## Reasons

- It passed all tests with the least code of our own and one database.
- It has no paid parts and no beta software.
- Fastify covers the present need: about five actions, input checks and a place to verify sign-in.

## Alternatives

| Alternative | Reason not selected | Reconsider when |
| --- | --- | --- |
| DBOS Transact | Adds a second store of progress. Needs our lock and our detection of lost workers. | Long workflows outside LangGraph |
| Skein.js | Beta. An approval after a cancel restarts work. The documented access rule does not protect approvals. | Stable release with a cancelled state |
| LangSmith Agent Server | Production use needs a license | The license removes a proven maintenance responsibility |
| NestJS | Structure for large APIs that we do not need now. Developers report that its build tool does not work with TypeScript 7. We did not test this. | The API grows large, or the team prefers it |
| MikroORM | Most tables belong to `pg-boss` and LangGraph | Not expected. Consider Kysely first when Factory has about ten tables. |

## Risks

| Risk | Action |
| --- | --- |
| `pg-boss` depends mostly on one maintainer and had security fixes in December 2026 | Keep it current. Keep it behind one Factory module. |
| Recovery repeats the interrupted step, which can repeat a paid model call | Show repeated calls in the token record |
| Cancel stops the workflow, but not a running worker call | Add a cancel signal to the role interface before real coding agents |
| Fastify removes unknown fields from the input without an error by default | Decide in the first slice if such a request must be refused |

## Not verified

Kubernetes, backup and restore, loss of the database, upgrades while work is waiting, load, and a real identity provider. These need evidence before use with client data.

## Open decisions

- Identity provider for sign-in
- Where the service runs in production, and who operates the database. A dev environment is proposed in [0010](0010-dev-environment.md).
- Model provider for private data. DeepSeek is approved for test requests only ([0002](0002-discovery-model.md)).

## First service slice

Several users can use the existing Discovery workflow through an API, on one computer, with test sign-in and test requests.

1. A signed-in user can create, list and view items, and approve, decline or ask for changes.
2. A request without sign-in is refused. Another user cannot see or change the item.
3. A name in the request does not change the recorded approver.
4. Waiting items survive a restart of the service.
5. Another worker finishes the work of a killed worker.
6. Two decisions at the same time give one recorded decision.
7. A cancelled item cannot be approved.
8. A backup can be restored, and waiting items continue.
9. The Discovery rules and their tests do not change.
10. The tests run in GitHub Actions with PostgreSQL.

Out of scope: web interface, real sign-in, coding, publication, Kubernetes and private data.
