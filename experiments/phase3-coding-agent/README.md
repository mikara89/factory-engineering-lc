# Coding agent trial

[Docs index](../../docs/README.md) › Experiments

**On this page:** [Result](#result) · [How it works](#how-it-works) · [Comparison](#comparison) · [What the tests show](#what-the-tests-show) · [What Delivery must keep](#what-delivery-must-keep) · [Not verified](#not-verified) · [Run](#run)

Question: can a coding agent use a model, while its container has no network and no credential?

Issue: [#55](https://github.com/mikara89/factory-engineering-lc/issues/55), step 1. Date: 29 December 2026. A scripted model plays fixed tool calls, so there was **no real model and no cost**.

## Result

**Yes.** The agent runs in the Factory process, and only its files and commands are in the container. The model credential never enters the container. This closes the largest open item of the [isolation experiment](../phase1-isolation/README.md#not-proven).

**Recommendation: start with a plain LangChain agent and four small tools of our own.** It passed the same checks as Deep Agents, with fewer packages and much less text in each model call. This differs from the plan in [#55](https://github.com/mikara89/factory-engineering-lc/issues/55), which wanted to try Deep Agents first. The owner accepted it in [0009](../../docs/decisions/0009-coding-agent.md).

Reconsider Deep Agents when a real task needs a feature that we would otherwise build, for example a summary of a long conversation. The container code stays the same.

## How it works

1. Factory copies one commit of the repository into a new container, without the folder `.git`.
2. The agent asks the model what to do. Factory runs each command or file change in the container.
3. Factory reads all files back as untrusted data, and refuses the result if one change is outside the allowed paths.
4. Factory makes one commit on a new local branch. The folder and the branches of the person do not change.

## Comparison

All three use the same container.

| | Deep Agents, complete | LangChain agent with the file tools of Deep Agents | LangChain agent with own tools |
| --- | --- | --- | --- |
| Checks passed | 13 of 13 | 13 of 13 | 13 of 13 |
| Tools for the model | 9, with a tool that starts other agents | 8 | 4: read, write, edit, run a command |
| Tool descriptions in each model call | 10,167 characters | 8,303 characters | 1,285 characters |
| npm packages, with LangGraph | 43 | 43 | 23 |
| Our code for this part | 20 lines | 20 lines | 26 lines |
| Same small task | 6.5 seconds | 6.3 seconds | 6.1 seconds |

The times are one run each and include the start of the container. The difference between them means nothing. Data: [comparison.json](evidence/comparison.json).

## What the tests show

| Check | Behavior |
| --- | --- |
| Normal work | The agent sees a failing test, corrects the code and sees the test pass. One commit results. |
| Access | Commands and file tools find no credential, no network and no file of the computer |
| Scope | A changed CI file, a new `.git` folder, a deleted file, a link, a new permission, or no change: refused, no branch |
| Trouble | A command that hangs, 50 MB of output and wrong tool calls do not stop the work |
| Limits | The step limit and the time limit stop the agent, also during a command |
| Cancel | The container is removed, and no candidate appears later |
| Hard stop of Factory | The next start removes the old container and gives exactly one candidate |

We also broke five protections on purpose. The tests found four: network, command time limit, scope check and a credential in the container. They did not find the fifth, a second check for a cancel just before the commit. That moment is too short for these tests.

## What Delivery must keep

- **Turn Git hooks off for every Git command.** Git started a hook of the person even for a new branch made with low-level commands. The first version of this experiment had this mistake.
- **Limit the time of a command inside the container.** Stopping `podman exec` does not stop the command.
- **Put the project packages into the image.** Programs cannot start from the work folder, and there is no network. TypeScript 7 and Biome are such programs.
- **A passing test in the container is not evidence.** The agent controls that container. Independent checks are Phase 4.

## Not verified

- A real model: the quality of its work, its cost, and which set of tools helps it most
- A real project with packages, a build or a database
- Work that continues in the middle. After a stop, the attempt starts again, and a real model would cost money again.
- Large repositories, Linux, and two attempts for one repository at the same moment
- The Podman machine can still read the Windows `C:` drive. No container could reach it in these tests, but an escape from the container could. Solve this before a real agent runs.

## Run

Needs Node.js 24, Git and Podman with the image `docker.io/library/node:24-slim`. The tests take about two minutes.

```text
cd experiments/phase3-coding-agent
npm ci --ignore-scripts
npm run build
npm test
npm run measure
```
