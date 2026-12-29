# Phase 3 — Aspire trial

[Docs index](../README.md) › Research

**On this page:** [Recommendation](#recommendation) · [Tested](#tested) · [Findings](#findings) · [Cost](#cost) · [Not tested](#not-tested) · [Open decisions](#open-decisions)

- Question: can Aspire describe the Factory service once, for local development and for deployment?
- Date: 29 December 2026
- Status: complete for local development and Docker Compose. Decision: [0005](../decisions/0005-aspire-for-local-development.md)
- Code: the local part is now in [aspire/](../../aspire/). The Compose part is only in the Git history, in the commit "Test Aspire for local development and generated Compose files".

## Recommendation

**Use Aspire for local development. Do not select it for deployment yet.**

- Locally it replaces the manual database, passwords, test tokens and three terminals with one command.
- For one server, a handwritten Compose file is probably simpler. The generated file was not safe to use until we corrected it.
- The benefit of one model for several targets is not proven. It needs the Azure test.
- Real sign-in blocks any remote deployment, with or without Aspire.

## Tested

Aspire 17.0.2, Podman 6.0.2 and Node.js 24.11 on Windows 11. Placeholder analyst, no model calls and no cloud services.

| Behavior | Local | Generated Compose |
| --- | --- | --- |
| API, two workers and PostgreSQL start, and an item is analysed | Pass | Pass |
| A waiting item survives a restart of everything, and can be approved | Pass | Pass |
| A request without sign-in is refused, and another user cannot see the item | Pass | Not tested |
| The other worker continues after one is killed | Pass | Not tested |
| Passwords and tokens are not in the generated files | Not applicable | Pass, by reading the files |

The Factory service needed no change for Aspire.

## Findings

1. **The generated Compose file was wrong at first.** The `api` and `worker` arguments were missing, without a warning. It also had no restart policy and no stop time. The AppHost now sets these.
2. **No database health check in Compose.** The TypeScript API has no setting for it. Services start before the database is ready and depend on the restart policy.
3. **Aspire asks telemetry libraries to record model requests.** It sets `OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT` to `true`. Factory has no such library now. The AppHost sets it to `false`, because requests can be private.
4. **Aspire does not restart a killed local process.** It stays in the state `Finished`.
5. **No replicas for Node.js apps in the TypeScript API.** The AppHost adds each worker in a loop.
6. **The API cannot be reached from outside its container.** This is intended while sign-in is for tests only.
7. **Local secrets are stored as plain text** in the user profile, outside the repository.

## Cost

| Item | Amount |
| --- | --- |
| AppHost with Compose settings | 67 lines. The generated Compose file has 76 lines. |
| Local tool files | About 625 MB in `~/.aspire`, and 280 MB in `node_modules` |
| TypeScript | The template uses 5.9. The adopted version uses 7.1.2, and passes the same local check. |
| Known vulnerabilities (`npm audit`) | 0 |
| Releases | From 13.5 to 17.0 between August and November 2026. Expect regular updates. |

## Not tested

- Proxmox and Linux
- Azure Container Apps and Kubernetes, including the generation of their files
- Backup, restore and rollback under Aspire
- A handwritten Compose file for comparison
- Cloud costs

## Open decisions

- Continue with Azure? Generating files costs nothing. A deployment needs spending approval.
- Which identity provider? This comes before any remote access.
