# 0006 — One repository for the Factory applications

[Docs index](../README.md) › Decisions

**On this page:** [Problem](#problem) · [Decision](#decision) · [Target structure](#target-structure) · [When to act](#when-to-act) · [Reasons](#reasons) · [Alternatives](#alternatives) · [Limits and risks](#limits-and-risks) · [Open decisions](#open-decisions) · [Sources](#sources)

- Status: **accepted** by the owner on 29 December 2026 as a direction. Workspaces were introduced the same day, earlier than first planned. `web`, `bff` and `contracts` do not exist yet.
- Builds on [0003](0003-production-host.md) and [0004](0004-ports-and-adapters.md)

## Problem

Factory will have a web interface, a BFF (the server part of the web interface, which handles browser sign-in), an API with workers, and a command-line app. They share code and API schemas. We need to know where these parts go before the first of them is built.

## Decision

1. Keep all Factory applications in this repository.
2. Use **npm workspaces**. They were first planned for the change that adds the web application. The owner moved them forward, so that new work starts in the final structure.
3. Do not use Turborepo or Nx now. Turborepo is the preferred next step when builds become slow.
4. This does not split Factory into microservices. It stays one modular backend with one PostgreSQL database.

## Target structure

```text
apps/
  web/          User interface
  bff/          Browser sign-in and sessions: the configuration of OAuth2 Proxy (0008)
  api/          Factory API and workers: one program with two roles, as today
  cli/          Command-line application
packages/
  factory/      Discovery, access, adapters and setup, later delivery and evidence
  contracts/    Schemas of the HTTP API, used by the API and its clients
aspire/         Local development. Not a workspace.
experiments/    Not workspaces. Each keeps its own versions as evidence.
docs/
```

- Create each folder with its first real code.
- The rules of [0004](0004-ports-and-adapters.md) stay the same inside `packages/factory`. `packages/factory` never imports from `apps/`, and an application never imports another one. Biome checks both.
- The applications import single files of the package, for example `factory/discovery/domain/item.js`. There is no index file that exports everything.
- `web` and `bff` import `contracts`, never `factory`. They reach Factory only through the API, so its permission checks cannot be avoided.
- `contracts` contains only what goes over HTTP. It has no rules and does not import `factory`.
- `aspire/` stays outside, because it is optional and large. A normal installation must not download it.

## When to act

| Event | Action |
| --- | --- |
| Now, with one API and one command-line app | npm workspaces, moved in a separate change without new behavior |
| Work on the web application starts | Add `apps/web`, `packages/contracts` and, if needed, `apps/bff` |
| CI regularly takes more than about five minutes, and much of it is for unchanged packages | Measure, then try Turborepo |
| Rules between many packages can no longer be checked with Biome | Evaluate Nx |

## Reasons

- One change can update the API, its schema and its users together, with one review and one CI result.
- npm workspaces need no new tool. They give one lock file and local links between packages.
- The present code already has the needed separation. The move changes only paths and imports, and it is easiest while no other change is open.

## Alternatives

| Alternative | Reason not selected |
| --- | --- |
| Separate repositories | A change of the API needs several pull requests and published package versions |
| Workspaces only with the web application | The first plan. The move would then compete with new work on the same files. |
| Turborepo now | It adds build caching and task order. The complete CI run takes about two minutes. |
| Nx | More configuration than Factory needs |

## Limits and risks

| Risk | Action |
| --- | --- |
| npm runs workspace scripts in the listed order, not in the order of dependencies, and has no build cache | TypeScript project references (`tsc -b`) build in the order of dependencies and skip unchanged packages. |
| The move conflicts with open work on `src/` | Move when no other pull request is open. Update other branches afterwards. |
| A build cache can hide a missing test run | Before Turborepo, decide which verification must always run. Evidence for readiness must name the exact commit. |

## Open decisions

- Framework for the web application

## Sources

- [npm workspaces](https://docs.npmjs.com/cli/v11/using-npm/workspaces)
- [Turborepo caching](https://turborepo.dev/docs/crafting-your-repository/caching)
