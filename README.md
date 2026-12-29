# Factory LangChain

[Docs index](docs/README.md)

**On this page:** [Current status](#current-status) · [Use the Discovery app](#use-the-discovery-app) · [Use the Discovery service](#use-the-discovery-service) · [Develop](#develop) · [Direction](#direction) · [Project tracking](#project-tracking)

Factory is an AI-assisted software engineering system. It establishes and enforces a repeatable engineering process and collects trustworthy evidence for readiness decisions.

This is a new implementation with TypeScript 7 as the target and the LangChain ecosystem as the preferred foundation. We will validate the stack before committing to it.

## Current status

Phase 3: Delivery, first service slice. Discovery takes a request to approved requirements, or to a decision not to implement. One person can use it as a command-line app. Several users can use it through an API on one computer. By default Factory uses a placeholder instead of a real model, so its proposals contain no real analysis. See the [experiments](experiments/) for the Phase 1 results.

## Use the Discovery app

Requires Node.js 24 and npm.

```text
npm ci --ignore-scripts --no-audit --no-fund
npm rebuild better-sqlite3
npm run build
npm test

node apps/cli/dist/main.js start "Invoice totals are rounded incorrectly"
node apps/cli/dist/main.js change <id> "Use half-up rounding" --version 1
node apps/cli/dist/main.js approve <id> --version 2
node apps/cli/dist/main.js export <id> --out requirements.md
```

Run `node apps/cli/dist/main.js` for all commands. Data is stored in `.factory/` in the current directory. Set `FACTORY_DATA` to use another directory.

### Use DeepSeek

DeepSeek is off by default. To use it, save the API key in a file outside the repository. The file must hold only the key. Then set two variables in PowerShell:

```powershell
$env:FACTORY_ANALYST = "deepseek"
$env:FACTORY_DEEPSEEK_KEY_FILE = "<path to the key file>"
```

- Use test requests only. The request, the previous proposal and the comments are sent to DeepSeek. Its data handling is not yet approved for private or client data.
- Each `start` and `change`, and each retry with `continue`, calls the model and costs money. The app shows token use but does not limit spending. DeepSeek uses a prepaid balance, so the balance is the limit.
- The setting applies to one terminal. In another terminal, a `change` uses the placeholder. Each version shows its analyst.

## Use the Discovery service

The service stores everything in PostgreSQL. By default, sign-in is for tests, and the service accepts connections from the same computer only. Use test requests only.

Start PostgreSQL 17, for example with Podman. Then set the variables in PowerShell and start the service. Each user needs a token with at least 16 characters:

```powershell
podman run -d --name factory-pg -p 127.0.0.1:5432:5432 -e POSTGRES_PASSWORD=<password> docker.io/library/postgres:17-alpine
$env:FACTORY_DATABASE_URL = "postgres://postgres:<password>@127.0.0.1:5432/postgres"
$env:FACTORY_TEST_USERS = "ana:<token>,ben:<token>"
node apps/api/dist/main.js
```

`node apps/api/dist/main.js api` and `node apps/api/dist/main.js worker` run the two parts as separate processes. Start more workers when needed. `FACTORY_PORT` changes the port from 3000. To use HTTPS, set `FACTORY_TLS_CERT_FILE` and `FACTORY_TLS_KEY_FILE` to files in PEM format. Only the worker needs the model settings.

To stop a process, send SIGTERM or press Ctrl+C. It takes no new work and lets a running analysis finish. This can take 130 seconds, so give a container at least that time before it is killed. Each process can open about 30 database connections.

| Request | Result |
| --- | --- |
| `POST /items` with `request` | Creates an item. The analysis runs in the background. |
| `GET /items`, `GET /items/<id>` | Newest 50 items, or one item with its versions and history |
| `POST /items/<id>/decisions` with `action`, `version`, `comment` | `approve`, `change` or `decline` one version |
| `POST /items/<id>/cancel` | Cancels an item that has no final decision |
| `POST /items/<id>/retry` | Tries failed work again. Refused while Factory works on the item. |
| `GET /items/<id>/requirements` | Approved requirements as Markdown |
| `GET /health` | Checks the database. Needs no sign-in. |

Each request needs the header `Authorization: Bearer <token>`. Each `POST` needs the content type `application/json`, and `{}` as content when there is nothing to send. Otherwise the answer is 415. The user of the token is recorded as the person who decided. A user can reach only their own items. The answer is 401 without a valid token, and 403 when the account or application has no access to Factory.

A failed analysis is tried at most three times. With DeepSeek, each try can cost money.

To save everything, make a backup of the complete database with `pg_dump`. A restored backup continues waiting and unfinished items.

### Sign in with Microsoft Entra ID

Tested with a real tenant, on one computer. See [decision 0007](docs/decisions/0007-sign-in-and-permissions.md).

1. In Entra ID, register an application for the Factory API, for one tenant. Keep this registration: a new one gives each user a new ID, and they lose access to their items.
2. In its manifest, set `requestedAccessTokenVersion` (under `api`) to `2`.
3. Add the scope `access_as_user`, and the app role `factory.user` for users and groups. Assign the role to the people who may use Factory.
4. Register each application that calls the API, and give it the scope. Let it also request `profile`, so that the token contains the name of the user.

Then start the service with these variables instead of `FACTORY_TEST_USERS`:

| Variable | Value |
| --- | --- |
| `FACTORY_SIGN_IN` | `entra` |
| `FACTORY_ENTRA_TENANT_ID` | ID of the tenant |
| `FACTORY_ENTRA_API_ID` | Client ID of the Factory API |
| `FACTORY_ENTRA_CLIENT_IDS` | Client IDs of the applications that may call the API, separated by commas |
| `FACTORY_HOST` | Optional. Address on which the API accepts connections. The default is `127.0.0.1`. |

The service uses HTTP by default. Before you use it on a network, put a proxy with TLS in front of it. The service reads its own certificate only at start, so it does not notice a renewed one.

### Start everything with Aspire

Optional, for local development. Aspire starts PostgreSQL, the API and two workers, and creates the password and the test tokens. It always uses the placeholder. Requires Node.js 24 and Podman 5 or later, and downloads about 600 MB. See [decision 0005](docs/decisions/0005-aspire-for-local-development.md).

```powershell
npm run build
cd aspire
$env:ASPIRE_CONTAINER_RUNTIME = "podman"
$env:ASPIRE_CLI_TELEMETRY_OPTOUT = "true"   # Aspire sends usage data by default
npm ci --ignore-scripts
npm run restore
npm start
```

The API has the address `https://factory.dev.localhost:7443`. Browsers find this name without a change to the computer. PowerShell and Node.js may not find it. Use `https://localhost:7443` there. Node.js also needs the option `--use-system-ca` to trust the certificate. Only one copy can run at a time, because the port is fixed.

Aspire creates the certificate for this computer. When it has expired, run `npx aspire certs trust`.

The terminal shows the address of the dashboard. Read a token with `npx aspire secret get Parameters:ana-token`. `npm run check` starts everything, tests it and stops it. Items stay in the Podman volume `factory-aspire`.

## Develop

| Folder | Content |
| --- | --- |
| `packages/factory` | The rules, workflows, agents and adapters. Start with [Discovery](packages/factory/src/discovery/README.md). |
| `apps/api` | HTTP API and workers |
| `apps/cli` | Command-line app |
| `aspire` | Optional local start of everything |

The folders `packages` and `apps` are npm workspaces. Run all commands in the main folder. [Decision 0006](docs/decisions/0006-monorepo-direction.md) explains the structure.

```text
npm run check       check format and lint rules
npm run format      apply format and safe fixes
npm run typecheck
npm run build && npm test
```

The service tests need PostgreSQL. Without these variables they are skipped:

```powershell
$env:FACTORY_TEST_DATABASE_URL = "postgres://postgres:<password>@127.0.0.1:5432"
$env:FACTORY_TEST_DATABASE_TOOLS = "podman exec -i factory-pg"
```

GitHub runs the same checks for each pull request, on Linux and Windows. The service tests run on Linux.

The command-line app trusts the actor name and the local data files. Use it for one person on one computer. Factory does not run code or publish anything yet.

## Direction

- Discovery: understand the need and approve requirements, or decide not to build.
- Delivery: implement approved changes, verify independently and obtain human approval.
- Reuse existing solutions before developing custom infrastructure.

## Project tracking

- [Docs index](docs/README.md): all pages
- [Architecture](docs/architecture.md)
- [Product direction](docs/product-direction.md)
- [Engineering instructions](AGENTS.md)
- [Documentation style](docs/documentation-style.md)
- [Roadmap](docs/roadmap.md)
- [Decisions](docs/decisions/)
- [GitHub milestones](https://github.com/mikara89/factory-engineering-lc/milestones)

The repository is public. License selection is pending. Do not publish credentials, private project content or internal evidence.
