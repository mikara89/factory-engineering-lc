# Phase 1 — Issue [#8](https://github.com/mikara89/factory-engineering-lc/issues/8): isolated coding execution and trustworthy evidence

[Docs index](../../docs/README.md) › Experiments

**On this page:** [Goal](#goal) · [Reproduce](#reproduce) · [Design](#design) · [Results](#results) · [Options](#options) · [What Podman provides and what Factory must own](#what-podman-provides-and-what-factory-must-own) · [Not proven](#not-proven) · [Recommendation for issue #9](#recommendation-for-issue-9)

## Goal

Find the smallest safe way to delegate coding and verification. This is an experiment. The coder is a script, the repository is disposable, and the credential is fake. There are no model calls or paid services.

## Reproduce

Requires Node.js 24, Git and a running Podman engine. Pull the image once:

```text
podman pull docker.io/library/node:24-slim
npm ci --ignore-scripts --no-audit --no-fund
npm run typecheck
npm run build
npm test
npm run evidence
```

`FACTORY_SANDBOX_IMAGE` selects another image. The experiment never pulls an image itself.

## Design

```text
Factory process                     coding container          verification container
repository files  -- stdin -->      scripted coder
changed files     <- stdout --
scope check, Git diff
candidate + input values  -- stdin -------------------->     runs the candidate
actual values             <- stdout --------------------
compare with expected values, publication gate
```

- Each job gets a new container. It has no network, no mounts, no capabilities, a read-only root filesystem, a normal user, and limits for memory, processes and time.
- Coder output is untrusted data. A change outside `src/*.js` rejects the candidate. Git in the Factory process produces the diff.
- Expected values never enter a container that runs candidate code.
- The gate reads the container settings that Podman reports, not the settings that Factory requested.

Code: [src/rules.ts](src/rules.ts) (rules only), [src/sandbox.ts](src/sandbox.ts) (Podman), [src/attempt.ts](src/attempt.ts) (one attempt).

## Results

Windows x64, Podman 6.0.2 client and 6.0.0-rc1 rootless engine in WSL 2, Node.js 24.24.0 in the container, 28 December 2026. 23 of 23 tests passed. An attempt takes about 6 seconds when three run at once.

| Criterion | Proven behavior |
| --- | --- |
| Harmless change | A scripted coder corrects a rounding defect. The attempt gives a diff and complete evidence. |
| No access outside the attempt | A probe finds no fake credential, network interface, engine socket or writable system path. |
| Verification inputs protected | The coding container never receives them. A changed test, Git hook or package file rejects the candidate. |
| Linked evidence | The attempt, base commit, diff, container and image identity and results are recorded together. Mixed attempts or diffs are blocked. |
| Failed test blocks publication | One failed case of four blocks publication. See [evidence/blocked.json](evidence/blocked.json). |
| Cleanup | Containers are removed after success, timeout and memory exhaustion. Recovery removes only the containers of one attempt. |

Two control tests show that the checks are meaningful:

1. The same probe finds the credential, network and writable paths in a deliberately weakened container.
2. **A test in the same process as the candidate can be forged.** A candidate that calls `process.exit(0)` makes `node --test` report success. Exit code 0 is not evidence by itself.

## Options

| Option | Isolation | Cost and maintenance | Assessment |
| --- | --- | --- | --- |
| Podman, one container per job | Separate filesystem, network and process space. Shares the Linux kernel of the Podman machine. | No fee. Factory owns about 100 lines of engine code. | Recommended for local use |
| Node.js permission model | The documentation states that it does not protect against malicious code. | No fee | Not a security boundary |
| Managed sandbox (LangSmith, Daytona, E2B, Modal and others) | Provided by the vendor. Not tested. | Usage cost. Code leaves the machine. Needs a cleanup policy. | Consider when several users need it |
| Deep Agents sandbox tools | Depends on the selected sandbox provider. | An added dependency | A connection to a sandbox, not isolation by itself |
| Separate virtual machine per job | Stronger than a container. Not tested. | More setup and slower start | Consider for hostile code |

Sources, checked 28 December 2026: [Node.js permissions](https://nodejs.org/api/permissions.html), [podman run](https://docs.podman.io/en/latest/markdown/podman-run.1.html), [Deep Agents sandboxes](https://docs.langchain.com/oss/javascript/deepagents/sandboxes).

## What Podman provides and what Factory must own

| Podman provides | Factory must own |
| --- | --- |
| Separation, limits, timeout and removal | The complete list of restrictions. The Podman defaults are weaker. |
| Report of the settings that were used | Refusal of evidence from a container with weaker settings |
| Container and image identity | Link between attempt, diff and results |
| | Scope rules, protected verification inputs and the publication gate |

## Not proven

- **Real coding agent.** It needs a model connection, but the container has no network. A controlled gateway must hold the credential and allow only the model service. This is the largest open item before Delivery.
- **Ordinary test suites.** Comparing values outside the container fits this small function. Most project tests run in the same process as the candidate and can be forged. QA and review of the diff remain necessary.
- **Dependencies.** Installing packages needs a network or a prepared image.
- **Container escape.** The Podman machine mounts the Windows `C:` drive at `/mnt/c`. An escape from the container could reach Windows files. Disable that mount, or use a separate machine, before running untrusted code.
- **Image trust.** The tag `node:24-slim` can change. Evidence records the image identity, but the gate does not require a specific image.
- **Native Linux and other engines.** Only Podman on Windows is tested.
- **Project types.** Only a JavaScript repository with one file is tested.

## Recommendation for issue [#9](https://github.com/mikara89/factory-engineering-lc/issues/9)

Use Podman with one disposable container per job for local Delivery. Design the model gateway and close the `/mnt/c` mount before a real coding agent runs. Discovery does not run code and does not depend on these items.
