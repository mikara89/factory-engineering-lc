# 0010 — A small dev environment in Azure

[Docs index](../README.md) › Decisions

**On this page:** [Problem](#problem) · [Decision](#decision) · [Rules](#rules) · [Reasons](#reasons) · [Alternatives](#alternatives) · [Accepted limits](#accepted-limits) · [Work before the first deployment](#work-before-the-first-deployment) · [Not verified](#not-verified)

- Status: **accepted** by the owner on 29 December 2026. The spending is not approved yet.
- Builds on [0003](0003-production-host.md) and [0007](0007-sign-in-and-permissions.md)

## Problem

Factory runs only on developer computers. We want to find deployment problems from the beginning, not at the end.

## Decision

Deploy Discovery to one dev environment in Azure. It does not select the production environment.

| Part | Choice | Estimate per month |
| --- | --- | --- |
| Host | One App Service app on Linux, plan B3: 4 vCPU, 7 GB | 49 USD |
| Containers | The API as the main container, and three workers as [sidecars](https://learn.microsoft.com/en-us/azure/app-service/overview-sidecar). All use one image. | Included |
| Database | Azure Database for PostgreSQL Flexible Server, version 17, size B1ms with 32 GiB | 16 USD |
| Image | GitHub Container Registry, public, without secrets | 0 USD expected |
| **Total** | | **About 65 USD** |

The database price comes from [a third-party page](https://czlytech.com/en/news/azure-postgresql-flexible-server-cost-2026.html) for East US. Check the prices of the selected region before spending approval.

**Accepting this record does not approve the spending.** The owner approves it separately, before any Azure resource exists.

## Rules

1. Test requests and the placeholder analyst only. A real model needs its own approval of data and cost.
2. Sign-in is Entra ID. Factory already refuses test sign-in on a network.
3. Never run a coding agent here. [Sidecars share a network and environment](https://learn.microsoft.com/en-us/azure/app-service/overview-sidecar), and [0009](0009-coding-agent.md) needs separate Podman containers.
4. All resources are described in files in this repository. Passwords and keys are not.
5. All processes together use at most 25 database connections.

### Database connections

B1ms allows [35 user connections](https://learn.microsoft.com/en-us/azure/postgresql/flexible-server/concepts-limits). With the current code, four processes can open about 110. New settings must reduce this for dev:

| Connections | API | Each worker |
| --- | --- | --- |
| Shared pool | 3 | 2 |
| Transactions | 2 | 1 |
| Queue | 1 | 2 |
| Item lock | 1, only at start | 1 |
| **Total** | **7** | **6** |

One API and three workers then use at most 25. Ten stay free for an administrator and for problems. Each worker does one job at a time instead of four.

## Reasons

- One app is enough for the present service, and the platform handles HTTPS.
- Three workers let us test recovery in a real environment. The load does not need them.
- The container image can also run on another host.

## Alternatives

| Alternative | Reason not selected |
| --- | --- |
| PostgreSQL size B2s | Allows 414 connections, but costs about 37 USD more each month. Choose it if the smaller pools cause problems. |
| One worker | Simpler, but does not show that another worker takes over |
| Azure Container Apps | Can restart and scale workers separately. Not compared in detail. Reconsider it when the shared restart is a problem. |
| Wait for the first real task | Follows the [roadmap](../roadmap.md#now) without an exception, but finds deployment problems later |

## Accepted limits

- The API and the workers start, stop and scale together.
- A deployment stops the app first. Old and new containers together could need 50 connections, so dev is not available for a short time.
- `/health` checks the API and the database, but not the workers.
- There is no web interface. People use the API.

## Work before the first deployment

1. Settings for the connection pools and for the jobs of a worker, with a test that counts the connections
2. A shorter shutdown. A worker can need 130 seconds, and App Service waits [at most 120](https://learn.microsoft.com/en-us/azure/app-service/reference-app-settings). Its default is 5, so we must also set it.
3. A container image
4. Bicep files for the Azure resources
5. A GitHub Actions job that deploys `main` without a saved Azure password
6. Entra ID registrations for dev

## Not verified

Nothing has been deployed. Check these points with the first deployment:

- A crashed worker starts again.
- A worker finishes its job when the app stops.
- The item lock, the queue and an encrypted database connection work with B1ms.
- Four processes and the small pools are stable for several days.
