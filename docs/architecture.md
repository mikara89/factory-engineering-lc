# Architecture

[Docs index](README.md)

**On this page:** [Context](#context) · [Containers](#containers) · [Components of the API](#components-of-the-api) · [Components of the worker](#components-of-the-worker) · [Where data is saved](#where-data-is-saved) · [What keeps it safe](#what-keeps-it-safe) · [Planned](#planned)

How Factory works today, from the outside to the inside. The diagrams use the [C4 model](https://c4model.com/). Each one zooms into the one before.

## Context

Who uses Factory, and what does it need from outside?

![A user sends requests to Factory and decides about its proposals. Factory can use Microsoft Entra ID to check who the user is, and DeepSeek to propose requirements.](diagrams/c4-context.drawio.svg)

Both external systems are optional. Without them, Factory uses a test sign-in and a placeholder with no real analysis. DeepSeek is approved for [test requests only](decisions/0002-discovery-model.md).

## Containers

A container is a program or a database that runs on its own.

![Users reach Factory through the API or the command-line app. The API saves work in PostgreSQL, and workers do it in the background. The command-line app keeps its data in SQLite files.](diagrams/c4-containers.drawio.svg)

- **The API and the worker never call each other.** They share only the database, so waiting work survives a restart.
- They are one program with two roles. They can run together or as separate processes ([0003](decisions/0003-production-host.md)).
- The command-line app does not use the API or its data.

## Components of the API

The API answers quickly. It only saves what a person wants, and the worker does the rest.

![A request goes from the HTTP routes to the item service. Sign-in says who the user is, the domain rules say what is allowed, and the item store saves the change with its job.](diagrams/c4-components-api.drawio.svg)

| Component | Code |
| --- | --- |
| HTTP routes | [apps/api/src/http](../apps/api/src/http/) |
| Sign-in | [adapters/sign-in](../packages/factory/src/adapters/sign-in/) |
| Item service | [item-service.ts](../packages/factory/src/discovery/application/item-service.ts) |
| Domain rules | [discovery/domain](../packages/factory/src/discovery/domain/) |
| Item store | [postgres-item-store.ts](../packages/factory/src/adapters/storage/postgres/postgres-item-store.ts) |
| Discovery progress | [discovery-progress.ts](../packages/factory/src/discovery/workflow/discovery-progress.ts) |

## Components of the worker

The worker continues an item until a person must decide, then it stops.

![The queue starts the item worker. It locks the item and runs the workflow. The workflow asks the analyst agent for a proposal, checks it with the domain rules and saves the progress.](diagrams/c4-components-worker.drawio.svg)

| Component | Code |
| --- | --- |
| Job queue | [discovery-queue.ts](../packages/factory/src/adapters/queue/pg-boss/discovery-queue.ts) |
| Item worker | [item-worker.ts](../packages/factory/src/discovery/application/item-worker.ts) |
| Item store and lock | [storage/postgres](../packages/factory/src/adapters/storage/postgres/) |
| Discovery workflow | [workflow.ts](../packages/factory/src/discovery/workflow/workflow.ts) |
| Analyst agent | [analyst-agent.ts](../packages/factory/src/discovery/agents/analyst-agent.ts) |
| DeepSeek model | [deepseek-model.ts](../packages/factory/src/adapters/ai/deepseek/deepseek-model.ts) |

With the placeholder, one simple component replaces the analyst agent and the DeepSeek model.

The rules between these parts are in [0004 — Ports and adapters](decisions/0004-ports-and-adapters.md).

## Where data is saved

| Data | Place | Managed by |
| --- | --- | --- |
| Items and decisions | PostgreSQL, schema `factory` | Factory |
| Versions and history of an item | PostgreSQL, schema `langgraph` | LangGraph |
| Jobs | PostgreSQL | `pg-boss` |
| Everything of the command-line app | SQLite files in `.factory/` | LangGraph and Factory |

A backup must contain the complete database, because the parts belong together.

## What keeps it safe

| Risk | Protection |
| --- | --- |
| Someone decides under a wrong name | The API takes the person from the sign-in, never from the request |
| Someone opens the item of another user | The item store loads only items of the signed-in user |
| The AI approves its own proposal | The agent can only propose. A person decides about one exact version. |
| Two workers change one item | A lock for each item |
| A decision is saved, but its work is lost | Both are saved in one transaction |
| A worker stops in the middle | Another worker takes the job and continues from the saved progress |

## Planned

These parts do not exist yet, so they are not in the diagrams.

| Part | Read |
| --- | --- |
| Web interface with browser sign-in | [0006](decisions/0006-monorepo-direction.md), [0008](decisions/0008-browser-sign-in.md) |
| Delivery and evidence | [Roadmap](roadmap.md) |
| Repository, CI and work item systems | [0004](decisions/0004-ports-and-adapters.md) |
