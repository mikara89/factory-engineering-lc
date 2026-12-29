# 0005 — Aspire for local development

[Docs index](../README.md) › Decisions

**On this page:** [Decision](#decision) · [Reasons](#reasons) · [Alternatives](#alternatives) · [Risks](#risks) · [Reconsider when](#reconsider-when)

- Status: **accepted** by the owner on 29 December 2026, for local development only
- Evidence: [Aspire trial](../research/aspire-trial.md)
- Builds on [0003](0003-production-host.md)

## Decision

Use Aspire to start the complete Factory service on a developer computer: PostgreSQL, the API and two workers.

- The description of the parts is in [aspire/apphost.mts](../../aspire/apphost.mts), in TypeScript.
- Aspire is optional. The service, its tests and CI do not need it. Factory code in `apps/` and `packages/` does not import it.
- The API uses HTTPS at `https://factory.dev.localhost:7443`, with the development certificate of Aspire. The service reads a certificate from two files and does not know Aspire.
- Aspire is **not** selected for deployment. That decision stays open.

## Reasons

- One command replaces the manual database, passwords, test tokens and three terminals.
- The Factory service needed no change at first. HTTPS added two optional settings.
- It is a separate package. Removing it means deleting one folder.

## Alternatives

| Alternative | Reason not selected |
| --- | --- |
| Manual start, as in the README | Still possible. It needs more steps for several workers. |
| Handwritten Compose file | Needs an image build after each code change. We did not test it. |
| Our own local name, for example `local.lc.factory` | Needs a change to the `hosts` file and our own trusted certificate on each computer. `.localhost` is reserved for local use. |
| Aspire for deployment also | The generated Compose file was incomplete at first. Azure and Kubernetes are not tested. |

## Risks

| Risk | Action |
| --- | --- |
| Aspire asks telemetry libraries to record model requests | The AppHost turns this off, and `npm run check` tests it |
| Aspire sends usage data by default | Set `ASPIRE_CLI_TELEMETRY_OPTOUT` to `true` |
| Local secrets are stored as plain text in the user profile | Use test data only |
| Frequent releases | The version is fixed. Update it on purpose and run the check. |
| CI does not run the Aspire check | Run it by hand after a change in `aspire/` or in the service settings |

## Reconsider when

- The place where Factory runs is selected. Compare Aspire with a handwritten configuration for that place.
- Maintaining the AppHost costs more time than it saves.
