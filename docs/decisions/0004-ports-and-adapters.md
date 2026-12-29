# 0004 — Ports and adapters for external systems

[Docs index](../README.md) › Decisions

**On this page:** [Problem](#problem) · [Decision](#decision) · [Folders show the intent](#folders-show-the-intent) · [Workflow and agents](#workflow-and-agents) · [Ports](#ports) · [Rules](#rules) · [What does not get a port](#what-does-not-get-a-port) · [Alternatives](#alternatives) · [Cost and risk](#cost-and-risk) · [Introduction](#introduction)

- Status: **accepted** by the owner on 29 December 2026. Updated the same day: `workflow/` and `agents/` are separate folders in a feature, and the code is in `packages/` and `apps/` ([0006](0006-monorepo-direction.md)).
- Builds on [0001](0001-minimum-stack.md) and [0003](0003-production-host.md)

## Problem

Factory will work with several AI providers, repository hosts, CI systems and work item systems. The Factory rules must not change when one of them changes.

## Decision

Use ports and adapters. A **port** is a small interface in the words of Factory. An **adapter** implements it for one product.

![The application uses ports, and adapters implement them. All dependencies point to the domain rules.](../diagrams/ports-and-adapters.drawio.svg)

Dependencies point to the domain. The domain does not know that adapters exist. One start file selects the adapters and connects them.

## Folders show the intent

The first level says what Factory does. A new developer must find a feature without knowing the libraries.

```text
packages/factory/src/
  discovery/                 From a request to approved requirements
    domain/                  proposal, decision, attempt, item
    application/             start, decide, cancel and retry an item
    workflow/                the order of the steps, waiting and continuing
    agents/                  the analyst: its instructions, and reading its answer
    ports/                   analyst, language model, item store, item lock, attempt store
  access/                    Who is signed in
    ports/                   sign-in
  delivery/                  Later: from requirements to an approved change
    domain/  application/
    ports/                   code-repository, coding-sandbox
  evidence/                  Later: from results to readiness
    domain/  application/
    ports/                   ci-results
  adapters/                  One folder for each external product
    ai/deepseek/             ai/placeholder/
    code-repository/github/  Later
    ci/github-actions/       Later
    storage/postgres/        storage/sqlite/
    queue/pg-boss/           sign-in/
  setup/                     Settings that the applications share, such as the selected analyst
apps/                        How work comes in, and the start files
  api/                       HTTP API and workers
  cli/                       Command line
```

Folders marked "Later" are created with their first real code. There are no folders with the name `utils`, `helpers` or `common`.

| Part | May import |
| --- | --- |
| `domain` | Its own domain, Zod, and `node:crypto` for the checksum of a version |
| `ports` | Domain |
| `application` | Domain, ports, workflow |
| `workflow` | Domain, ports, LangGraph |
| `agents` | Domain, ports |
| `adapters` | Ports, domain types, the library of the product |
| `setup` | All of `packages/factory` |
| `apps` | The package `factory`, but no other application |

Biome checks these directions. A feature does not import another feature. When a new feature is added, add it to this rule in `biome.json`.

## Workflow and agents

- **An agent only proposes.** It cannot save, decide or continue the work, because it may import only the domain and ports. The workflow checks its answer.
- The instructions of an agent belong to the feature, not to the AI provider. An adapter such as DeepSeek only answers a question.
- There is no folder for all agents or all workflows. A change of one feature stays in one place, and each agent keeps its own instructions and permissions. An agent with tools needs its own port and a decision about its permissions.
- Each feature has a short `README.md`: its purpose, its steps and where to start reading.

## Ports

| Port | First adapter | Possible later | When |
| --- | --- | --- | --- |
| AI model (`LanguageModel` exists) | DeepSeek, placeholder | Other providers, local model | Exists |
| Code repository | GitHub | GitLab, Azure DevOps | With the first publication |
| CI results | GitHub Actions | GitLab CI, Azure Pipelines, Jenkins | With the first evidence from CI |
| Work items | To be selected | Jira, Azure Boards | With the first intake |
| Coding sandbox | Podman | Kubernetes jobs | With the first coding agent |
| Sign-in (`SignIn` exists) | Test sign-in | Company identity provider | Exists |

Repository, CI and work items are three separate ports, also when one product offers all three. A client can use Jira, GitHub and Jenkins together.

## Rules

1. **Write a port with its first real adapter, not before.** A port without an adapter is a guess.
2. A port uses Factory words. Names such as "pull request" or "workflow run" stay in the adapter.
3. A port contains only what a use case needs now.
4. Each port has one set of contract tests. Every adapter must pass it, including the test double. The [hosting experiment](../../experiments/phase3-hosting/README.md) used this method.
5. An adapter validates everything that it receives. Missing or unclear data stays missing. It never becomes a pass.
6. A result from CI names the exact commit. A result for another commit is not evidence.
7. An action that creates something takes a key, and looks for an existing result first. A repeated call does not create a second one.
8. Credentials stay in the adapter. They are never in the workflow state, the history or an error message.
9. Each adapter has only the permissions that its port needs.

## What does not get a port

LangGraph and `pg-boss`. We selected them, and we do not plan a second implementation.

PostgreSQL is also selected. The application still uses two small interfaces for it, `item-store` and `item-lock`. The command-line app has `attempt-store` for SQLite. Their reason is the direction of dependencies and simple tests, not a plan to change the database. They keep the features that we need: one change of an item at a time, and a decision and its job saved in one transaction. The queue is not visible to the application. The store adds the job.

## Alternatives

| Alternative | Reason not selected |
| --- | --- |
| Full onion architecture with four layers | The same direction of dependencies, with more layers and mapping code than Factory needs now |
| Dependency injection framework | Plain function parameters are enough. The start file connects everything. |
| No structure until the second provider | The rules would mix with GitHub details. Later separation costs more. |
| One "DevOps platform" port | Clients combine products from several vendors |

## Cost and risk

- More files and one more step to follow in the code.
- A port that is designed from one product can fit the second one badly. Expect to change it then. Contract tests make this safe.

## Introduction

1. Turn on the import rule for the present folders.
2. Put the service code in the new folders in its first pull request ([#27](https://github.com/mikara89/factory-engineering-lc/pull/27)). Move the older code in a separate change. Behavior does not change.
3. Add the repository and CI ports with the first Delivery slice.
