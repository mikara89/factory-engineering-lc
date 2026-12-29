# BFF trial

[Docs index](../../docs/README.md) › Experiments

Code and evidence for [issue #38](https://github.com/mikara89/factory-engineering-lc/issues/38). Results and recommendation: [docs/research/bff-options.md](../../docs/research/bff-options.md).

| Path | Content |
| --- | --- |
| `oauth2-proxy/` | Candidate 1: the configuration of OAuth2 Proxy |
| `express/server.mjs`, `express/session-store.mjs` | Candidate 2: Express with `express-openid-connect` and our own session store |
| `express/plain.mjs` | Only for comparison: the library as its documentation shows it |
| `provider.mjs` | A local identity provider in the form of Entra ID. It signs users in without a password. |
| `recorder.mjs` | Stands between the BFF and Factory, and records what reaches the API |
| `trial.mjs`, `browser.mjs` | The shared checks, and attacks from other pages in a real browser |
| `real-tenant.mjs` | OAuth2 Proxy with a real Entra ID tenant. A person signs in. |
| `evidence/` | Results of the runs on 29 December 2026 |

Factory runs with its real Entra ID adapter, without changes. All users, keys and secrets are created for one run.

## Run

Needs Node.js 24, Podman, `openssl`, and Microsoft Edge for `browser.mjs`. Uses the ports 4500, 4600, 4602, 4690 to 4722, 55441 and 56379. Run one command at a time.

```text
npm ci && npm run build          in the main folder
cd experiments/phase3-bff
npm ci --ignore-scripts
node trial.mjs express
node trial.mjs express-plain
node browser.mjs express
```

For OAuth2 Proxy, download version 7.15.6 from its [releases](https://github.com/oauth2-proxy/oauth2-proxy/releases/tag/v7.15.6), compare the SHA-256 value, and set `OAUTH2_PROXY` to the path of the program:

```text
node trial.mjs oauth2-proxy
node browser.mjs oauth2-proxy
```

`REQUIRE_JSON=1` adds the proposed rule for Factory. `BROWSER` sets the path of another Chromium browser.

## Run with a real Entra ID tenant

Needs the registration of the Factory API from the [main README](../../README.md#sign-in-with-microsoft-entra-id), and a second one for the web application:

1. Register an application for one tenant, with the platform "Web" and the redirect address `http://localhost:4180/oauth2/callback`.
2. Give it the delegated permission `access_as_user` of the Factory API.
3. Create a client secret with a short life. Save only its value in a file outside the repository.

Set `TENANT_ID`, `API_ID`, `WEB_CLIENT_ID`, `WEB_SECRET_FILE` and `OAUTH2_PROXY`. Then run `node real-tenant.mjs --dry-run`, which stops at the sign-in page. Without the option, a person signs in within 15 minutes, and the checks follow. It uses the ports 4180, 4610, 4612, 55443 and 56380. The results have no names, IDs or tokens.
