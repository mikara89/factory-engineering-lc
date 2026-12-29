# Factory LangChain

[Docs index](docs/README.md)

**On this page:** [What works today](#what-works-today) · [Try it](#try-it) · [Guides](#guides) · [Learn more](#learn-more)

Factory helps people build software with AI, and keeps people in control. It follows a fixed engineering process and collects evidence that shows if a change is ready.

![A person sends a request. The analyst agent proposes a version. The person approves it, declines it, or asks for a change, which gives a new version.](docs/diagrams/discovery-steps.drawio.svg)

## What works today

| Part | Status |
| --- | --- |
| **Discovery:** from a request to approved requirements, or a decision not to build | Works as a command-line app for one person, and as an API for several users on one computer |
| **Delivery:** from requirements to a verified change | In progress. Factory does not run code or publish anything yet. |

By default, a placeholder replaces the AI model. Its proposals contain no real analysis.

## Try it

You need Node.js 24 and npm.

```text
npm ci --ignore-scripts --no-audit --no-fund
npm rebuild better-sqlite3
npm run build
node apps/cli/dist/main.js start "Invoice totals are rounded incorrectly"
```

Factory shows a proposal and its ID. Approve it, and save the requirements:

```text
node apps/cli/dist/main.js approve <id> --version 1
node apps/cli/dist/main.js export <id> --out requirements.md
```

## Guides

| I want to | Read |
| --- | --- |
| Use the command-line app | [Command-line app](docs/guides/command-line-app.md) |
| Use a real AI model | [DeepSeek](docs/guides/deepseek.md) |
| Run the API for several users | [Service](docs/guides/service.md) |
| Sign in with company accounts | [Microsoft Entra ID](docs/guides/entra-id.md) |
| Start everything with one command | [Aspire](docs/guides/aspire.md) |
| Change the code | [Development](docs/guides/development.md) |

## Learn more

- [Architecture](docs/architecture.md): how the parts work together
- [Product direction](docs/product-direction.md): why we build it
- [Roadmap](docs/roadmap.md) and [milestones](https://github.com/mikara89/factory-engineering-lc/milestones): what comes next
- [Docs index](docs/README.md): all pages

The repository is public, but it has no license yet. Do not publish credentials, private project content or internal evidence here.
