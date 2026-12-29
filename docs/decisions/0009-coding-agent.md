# 0009 — A small coding agent outside its container

[Docs index](../README.md) › Decisions

**On this page:** [Problem](#problem) · [Decision](#decision) · [Rules](#rules) · [Reasons](#reasons) · [Alternatives](#alternatives) · [Before a real agent runs](#before-a-real-agent-runs)

- Status: **accepted** by the owner on 29 December 2026
- Issue: [#55](https://github.com/mikara89/factory-engineering-lc/issues/55). Evidence: [coding agent trial](../../experiments/phase3-coding-agent/README.md)
- Builds on [0001](0001-minimum-stack.md) and [0004](0004-ports-and-adapters.md)

## Problem

A coding agent needs an AI model. Its container must have no network and no credential, because the agent runs commands that we cannot trust.

## Decision

- The agent runs in the Factory process. Only its files and commands are in a Podman container, one for each attempt.
- The agent is a **plain LangChain agent with four own tools:** read a file, write a file, edit a file, run a command.
- Factory checks the result and makes one local commit. The agent has no access to Git of the person.

This does not select a model and does not approve spending.

## Rules

1. The container has no network, no credential and no folder of the computer. Factory reads these settings from Podman before the agent starts.
2. Everything from the container is untrusted data. One change outside the allowed paths refuses the complete result.
3. Factory turns Git hooks off for every Git command.
4. The time limit of a command works inside the container. Stopping Podman from outside does not stop the command.
5. The image contains the packages of the project. Nothing is downloaded during the work.
6. A test that passes in this container is not evidence. Independent checks follow in Phase 4.

## Reasons

- The model credential never enters the container, so we need no gateway for it.
- All three agents in the trial passed the same 13 checks. This one needs 23 npm packages instead of 43, and sends about one eighth of the tool text with each model call.

## Alternatives

| Alternative | Reason not selected |
| --- | --- |
| Deep Agents | No advantage in the trial. Reconsider it when a real task needs a feature that we would otherwise build, for example a summary of a long conversation. |
| LangChain agent with the file tools of Deep Agents | The same packages as Deep Agents, and long tool descriptions |
| A finished coding tool in the container | Needs a network connection and a gateway for the credential |

The trial used a scripted model. A real model can work better with other tools. The container stays the same, so a change is small.

## Before a real agent runs

- The Podman machine can read the Windows `C:` drive. Close this access, or use a separate machine.
- The owner selects the model, and approves the data and the cost.
