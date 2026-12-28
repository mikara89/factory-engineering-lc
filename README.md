# Factory LangChain

Factory is an AI-assisted software engineering system. It establishes and enforces a repeatable engineering process and collects trustworthy evidence for readiness decisions.

This is a new implementation with TypeScript 7 as the target and the LangChain ecosystem as the preferred foundation. We will validate the stack before committing to it.

## Current status

Phase 2: Discovery. The first slice is a command-line app that takes a request to approved requirements, or to a decision not to implement. By default it uses a placeholder instead of a real model, so its proposals contain no real analysis. See the [experiments](experiments/) for the Phase 1 results.

## Use the Discovery app

Requires Node.js 24 and npm.

```text
npm ci --ignore-scripts --no-audit --no-fund
npm rebuild better-sqlite3
npm run build
npm test

node dist/cli.js start "Invoice totals are rounded incorrectly"
node dist/cli.js change <id> --version 1 --comment "Use half-up rounding"
node dist/cli.js approve <id> --version 2
node dist/cli.js export <id> --out requirements.md
```

Run `node dist/cli.js` for all commands. Data is stored in `.factory/` in the current directory. Set `FACTORY_DATA` to use another directory.

### Use DeepSeek

DeepSeek is off by default. To use it, save the API key in a file outside the repository. The file must hold only the key. Then set two variables in PowerShell:

```powershell
$env:FACTORY_ANALYST = "deepseek"
$env:FACTORY_DEEPSEEK_KEY_FILE = "<path to the key file>"
```

- Use test requests only. The request, the previous proposal and the comments are sent to DeepSeek. Its data handling is not yet approved for private or client data.
- Each `start` and `change`, and each retry with `continue`, calls the model and costs money. The app shows token use but does not limit spending. DeepSeek uses a prepaid balance, so the balance is the limit.
- The setting applies to one terminal. In another terminal, a `change` uses the placeholder. Each version shows its analyst.

### Develop

```text
npm run check       check format and lint rules
npm run format      apply format and safe fixes
npm run typecheck
npm run build && npm test
```

GitHub runs the same checks for each pull request, on Linux and Windows.

The app trusts the actor name and the local data files. Use it for one person on one computer. It does not run code or publish anything.

## Direction

- Discovery: understand the need and approve requirements, or decide not to build.
- Delivery: implement approved changes, verify independently and obtain human approval.
- Reuse existing solutions before developing custom infrastructure.

## Project tracking

- [Product direction](docs/product-direction.md)
- [Engineering instructions](AGENTS.md)
- [Roadmap](docs/roadmap.md)
- [Decisions](docs/decisions/)
- [GitHub milestones](https://github.com/mikara89/factory-engineering-lc/milestones)

The repository is public. License selection is pending. Do not publish credentials, private project content or internal evidence.
