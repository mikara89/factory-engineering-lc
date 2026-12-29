# Development

[Docs index](../README.md) › Guides

How to find your way in the code and check a change. Read the [engineering instructions](../../AGENTS.md) and the [TypeScript style](../typescript-style.md) before your first change.

## Folders

| Folder | Content |
| --- | --- |
| [packages/factory](../../packages/factory/) | The rules, workflows, agents and adapters. Start with [Discovery](../../packages/factory/src/discovery/README.md). |
| [apps/api](../../apps/api/) | HTTP API and workers |
| [apps/cli](../../apps/cli/) | Command-line app |
| [aspire](../../aspire/) | Optional [local start of everything](aspire.md) |
| [experiments](../../experiments/) | Trials and their evidence. Not part of the product. |

`packages` and `apps` contain npm workspaces ([0006](../decisions/0006-monorepo-direction.md)). Run all commands in the main folder.

## Check a change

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

The [service guide](service.md#start) shows how to start the container `factory-pg`.

GitHub runs the lint, build and tests for each pull request, on Linux and Windows. The service tests run only on Linux.
