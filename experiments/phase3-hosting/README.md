# Phase 3 — Issue [#13](https://github.com/mikara89/factory-engineering-lc/issues/13): hosting experiment

[Docs index](../../docs/README.md) › Experiments

**On this page:** [Recommendation](#recommendation) · [What we tested](#what-we-tested) · [Findings](#findings) · [Effort](#effort) · [Not tested](#not-tested) · [Acceptance criteria of #13](#acceptance-criteria-of-13) · [Open decisions](#open-decisions) · [Reproduce](#reproduce)

- Issue: [#13](https://github.com/mikara89/factory-engineering-lc/issues/13)
- Question: which host can run Factory for several users, with long work, in production?
- Date: 28 December 2026
- Status: experiment complete. **The hosting decision is open and needs the owner.**

## Recommendation

**Use a simple Node.js service with PostgreSQL, `pg-boss` and the LangGraph PostgreSQL checkpointer.**

| Option | Tests passed | Result |
| --- | --- | --- |
| Simple service | 13 of 13 | **Recommended.** Least code of our own and one database. No beta software. |
| DBOS Transact 5.9.0 | 13 of 13, after we added two parts | Good second choice. It adds a second store of progress next to LangGraph. |
| Skein.js 1.0.0-beta.3 | 12 of 13 | **Stop.** One safety test has no documented solution. The documented access rule does not protect approvals. |

Reconsider DBOS if Factory needs long workflows outside LangGraph. Reconsider Skein.js after a stable release.

## What we tested

All options ran the **unchanged** workflow and rules from [experiment #7](../phase1-workflow/README.md). A test checks that the copies are equal. Each worker was a separate process, with PostgreSQL 17 in Podman. All AI roles were test doubles. There were no model calls and no paid services.

| Test | Simple | DBOS | Skein.js |
| --- | --- | --- | --- |
| Complete item with two approvals | Pass | Pass | Pass |
| Missing evidence blocks the item | Pass | Pass | Pass |
| Another user cannot see, approve or cancel | Pass | Pass | Pass, with our rule |
| Two items at the same time | Pass | Pass | Pass |
| The same approval sent four times has one effect | Pass | Pass | Pass |
| Work repeats after short failures | Pass | Pass | Pass, with a LangGraph retry rule |
| Work stops after three failures | Pass | Pass | Pass, with a LangGraph retry rule |
| Cancel stops running work | Pass | Pass | Pass |
| An approval after cancel does not restart work | Pass | Pass | **Fail** |
| An approval survives a restart of all workers | Pass | Pass | Pass |
| Another worker finishes the work of a killed worker | Pass, 15 s | Pass, 13 to 14 s | Pass, 62 s |
| A crash after publication does not publish again | Pass | Pass | Pass |
| A frozen worker that wakes up does not change the result | Pass | Pass, with our lock | Pass, also with a 70 s freeze |

Recovery times include 3 seconds of simulated coding. They depend on settings: we chose 10 seconds without a heartbeat for the simple service and DBOS. Skein.js uses the defaults of its Redis queue, and we found no setting for them in its command line.

## Findings

### Simple service

- `pg-boss` supplies the queue, limited retries, heartbeats and one active job for each item.
- A PostgreSQL lock for each item is still necessary. A frozen worker loses its job but can wake up and write. When we removed the lock, the candidate changed after it was shown for approval.
- `pg-boss` 12.43.0 contains the fixes for its two published advisories, one of them high (fixed in 12.40.1 and 12.41.0). Keep it current.
- One person made most of the commits. The package is ten years old, has the MIT license and about 7 million downloads each week.

### DBOS

- **Two writers.** DBOS protects its own records, but not the LangGraph records. Before we added our lock, a frozen worker woke up and replaced the candidate **after it was shown for approval**.
- **Lost workers.** The free library does not detect them. The old administration server is removed. We wrote a heartbeat of about 8 lines. The paid Conductor does this.
- **First start.** Two workers that start together on an empty database failed in 3 of 3 attempts. Create the schema first with `dbos schema`.

### Skein.js

- **The documented access rule does not protect approvals.** It only checks who owns the thread. A signed-in user without approval authority could:
  - send an approval in the name of another person,
  - jump directly to coding,
  - write workflow state,
  - start again and discard a waiting approval.

  The first two made coding run. Our stricter rule in [src/skein/auth.ts](src/skein/auth.ts) refused every attack that we tried.
- **No cancelled state for an item.** Only a run can be cancelled. A waiting item cannot be cancelled, and an approval after a cancel started coding again.
- **The build does not work with TypeScript 7.** It needed a separate package with TypeScript 5.9. With npm 11.6.1 we also had to add `picomatch` ourselves.
- Version beta.3 needs Redis for several workers. The newer documentation describes a PostgreSQL queue, but this version refuses it.
- `npm audit` reports 9 high findings, all from one `zod` version that Skein.js depends on.

### For all options

- **The server must set the name of the approver** from the signed-in user. The workflow trusts the name that it receives.
- **Recovery repeats the interrupted step.** With a real coding agent, this means paying for that step again.
- **Cancel stops the workflow, not the worker call.** The role interface from experiment [#7](https://github.com/mikara89/factory-engineering-lc/issues/7) has no cancel signal. Real agents need one.

## Effort

| | Simple | DBOS | Skein.js |
| --- | --- | --- | --- |
| Lines of host code | 131 | 162 | 120 |
| Installed packages for the host library | 24 | 22 | 337, with its own package and LangGraph |
| Services | PostgreSQL | PostgreSQL | PostgreSQL and Redis |
| Parts we had to add | Item lock, item table | Item lock, item table, heartbeat, schema step | Access rule, retry rule. Still missing: item cancel |

The simple service and DBOS share 69 lines, counted in both. These numbers cover the experiment only. Skein.js includes an HTTP API, streaming and access checks. The other two need an API and sign-in, which are **not** in their numbers.

## Not tested

- Kubernetes. Skein.js has a guide with a manifest, and DBOS has a guide. For the simple service, we expect a normal Deployment with PostgreSQL.
- Backup and restore. All workflow state is in PostgreSQL. For Skein.js, Redis also holds waiting jobs.
- Loss of the database or network, upgrades while work is waiting, load, and a real identity provider.
- Skein.js with Studio.
- Real coding agents in isolated containers.

## Acceptance criteria of [#13](https://github.com/mikara89/factory-engineering-lc/issues/13)

| Criterion | Status |
| --- | --- |
| REQ-01 Versions, licenses, maturity, dependencies | Mostly complete. Licenses of indirect dependencies are not checked |
| REQ-02 to REQ-04 Demonstrated behavior | Complete for the tests above |
| REQ-05 Local setup and Kubernetes path | Local setup shown. Kubernetes from documentation only |
| REQ-06 Measured effort | Complete, with the limits above |
| REQ-07 Recommendation | Complete. The owner decides |

## Open decisions

1. Accept the simple service as the production host?
2. When to build it. The current command-line app is enough for one user.

## Reproduce

Needs Node.js 24 and Podman. The password is only for this local container.

```text
podman run -d --name factory-hosting-pg -p 127.0.0.1:55432:5432 -e POSTGRES_PASSWORD=local-test-only docker.io/library/postgres:17-alpine
podman run -d --name factory-hosting-redis -p 127.0.0.1:56379:6379 docker.io/library/redis:8-alpine
npm ci --ignore-scripts
npm run build
npm run test:simple
npm run test:dbos
```

For Skein.js, also run `npm install --ignore-scripts` in `skein-artifact`, then:

```text
npm run build:skein
npm run test:skein
npm run test:skein-access
```

For the long freeze, set `FACTORY_FREEZE_MS=70000`.
