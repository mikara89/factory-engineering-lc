# BFF trial

Code and evidence for [issue #38](https://github.com/mikara89/factory-engineering-lc/issues/38). Results and recommendation: [docs/research/bff-options.md](../../docs/research/bff-options.md).

| Path | Content |
| --- | --- |
| `oauth2-proxy/` | Candidate 1: the configuration of OAuth2 Proxy |
| `express/server.mjs`, `express/session-store.mjs` | Candidate 2: Express with `express-openid-connect` and our own session store |
| `express/plain.mjs` | Only for comparison: the library as its documentation shows it |
| `provider.mjs` | A local identity provider in the form of Entra ID. It signs users in without a password. |
| `recorder.mjs` | Stands between the BFF and Factory, and records what reaches the API |
| `trial.mjs`, `browser.mjs` | The shared checks, and attacks from other pages in a real browser |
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
