# Docs index

Every documentation page of Factory. New here? Read them in this order:

1. [Main README](../README.md): what Factory is, and how to try it
2. [Product direction](product-direction.md): why we build it
3. [Architecture](architecture.md): how the parts work together
4. [Discovery](../packages/factory/src/discovery/README.md): the first feature, and where its code is

## Guides

| Page | I want to |
| --- | --- |
| [Command-line app](guides/command-line-app.md) | Use Discovery alone, on one computer |
| [DeepSeek](guides/deepseek.md) | Use a real AI model |
| [Service](guides/service.md) | Run the API for several users |
| [Microsoft Entra ID](guides/entra-id.md) | Sign in with company accounts |
| [Aspire](guides/aspire.md) | Start everything with one command |
| [Development](guides/development.md) | Change the code |

## Product

| Page | Answers |
| --- | --- |
| [Product direction](product-direction.md) | What does Factory do, and what not? |
| [Lessons learned](lessons-learned.md) | What went wrong in the first Factory, and what do we do now? |
| [Roadmap](roadmap.md) | Which phases exist, and when is each one complete? |

## Architecture

| Page | Answers |
| --- | --- |
| [Architecture](architecture.md) | Which parts does Factory have, and how do they work together? |

## How we work

| Page | Answers |
| --- | --- |
| [Engineering instructions](../AGENTS.md) | Which rules do people and AI agents follow? |
| [TypeScript style](typescript-style.md) | How do we write code? |
| [Documentation style](documentation-style.md) | How do we write docs? |

## Features

| Page | Answers |
| --- | --- |
| [Discovery](../packages/factory/src/discovery/README.md) | How does a request become approved requirements? |

## Decisions

| Page | Subject |
| --- | --- |
| [0001](decisions/0001-minimum-stack.md) | Technology stack and first Discovery slice |
| [0002](decisions/0002-discovery-model.md) | AI model for Discovery |
| [0003](decisions/0003-production-host.md) | Production host: Node.js service and PostgreSQL |
| [0004](decisions/0004-ports-and-adapters.md) | Ports and adapters for external systems |
| [0005](decisions/0005-aspire-for-local-development.md) | Aspire for local development |
| [0006](decisions/0006-monorepo-direction.md) | One repository for all applications |
| [0007](decisions/0007-sign-in-and-permissions.md) | Sign-in and permissions |
| [0008](decisions/0008-browser-sign-in.md) | OAuth2 Proxy for browser sign-in |
| [0009](decisions/0009-coding-agent.md) | Coding agent and its container |

## Research

| Page | Subject |
| --- | --- |
| [Hosting options](research/hosting-options.md) | Ways to run Factory in production |
| [Aspire trial](research/aspire-trial.md) | Aspire for local development |
| [BFF options](research/bff-options.md) | Browser sign-in |
| [First real task](research/first-real-task.md) | Discovery with a real request and a real model |

## Experiments

| Page | Question |
| --- | --- |
| [Runtime](../experiments/phase1-runtime/README.md) | Do TypeScript 7 and LangChain work together? |
| [Workflow](../experiments/phase1-workflow/README.md) | Does work continue after a crash, and wait for approval? |
| [Isolation](../experiments/phase1-isolation/README.md) | Can coding run in isolation and give evidence we can trust? |
| [Hosting](../experiments/phase3-hosting/README.md) | Which host passes our tests? |
| [Agent Server](../experiments/phase3-agent-server/README.md) | How does the LangGraph Agent Server protect access? |
| [BFF](../experiments/phase3-bff/README.md) | Which browser sign-in passes our tests? |
| [Coding agent](../experiments/phase3-coding-agent/README.md) | Can a coding agent work in a container without network or credentials? |
