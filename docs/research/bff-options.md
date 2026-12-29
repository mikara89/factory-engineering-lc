# Phase 3 — Options for the BFF

[Docs index](../README.md) › Research

**On this page:** [Recommendation](#recommendation) · [Which features belong in the BFF](#which-features-belong-in-the-bff) · [Results](#results) · [Findings](#findings) · [Test with a real Entra ID tenant](#test-with-a-real-entra-id-tenant) · [Cost](#cost) · [Remaining work](#remaining-work) · [Not tested](#not-tested)

- Question: what is the simplest secure BFF for Factory: OAuth2 Proxy, or Express with `express-openid-connect`?
- Issue: [#38](https://github.com/mikara89/factory-engineering-lc/issues/38). Code and evidence: [experiments/phase3-bff](../../experiments/phase3-bff/)
- Date: 29 December 2026
- Status: complete. OAuth2 Proxy also passed a test with a real Entra ID tenant. The decision is in [0008](../decisions/0008-browser-sign-in.md).

## Recommendation

**Use OAuth2 Proxy, with one new rule in the Factory API:** refuse each `POST` that does not have the content type `application/json`.

- With this rule, no attack from another page succeeded in a real browser.
- It needs 48 lines of configuration. The Express candidate needs 193 lines of our own security code.
- The price is one more program, one more service for sessions (Valkey or Redis), and configuration that its authors still call alpha.

**Choose Express instead** when the web interface needs a lot of its own server code, or when a second store besides PostgreSQL is not acceptable. It passed every check, but we would then maintain session handling ourselves.

## Which features belong in the BFF

The BFF does the sign-in and passes requests on. It has no business features. Ask: would the command-line app or another client need this too? Then it belongs in the Factory API.

| Feature | Place |
| --- | --- |
| Approvals, permissions, evidence, workflow | Factory API, always |
| Search, filters, numbers for a dashboard | Factory API |
| Notifications, connections to GitHub or Jira | Factory API or its workers |
| Live progress of an analysis | The Factory API sends it, the BFF passes it on |
| Several API calls for one screen | First try a better API route, then a web server |
| Pages rendered on the server | Web server |
| Display settings of a person | The browser at first |

No planned feature needs a web server today. If one does later, a web server can stand behind OAuth2 Proxy, and sign-in stays separate from page features. That server would receive the tokens of users, so it needs the same protection as the BFF. **This layout is not tested.**

## Results

Each candidate ran against the same Factory service with its unchanged Entra ID adapter.

| Check of issue [#38](https://github.com/mikara89/factory-engineering-lc/issues/38) | OAuth2 Proxy | Express with our session store |
| --- | --- | --- |
| Opaque cookie with Secure, HttpOnly, SameSite. No tokens in the browser or logs | Pass | Pass |
| Only the access token of the user reaches Factory, only on allowed routes. Credentials from the browser are ignored | Pass | Pass |
| An approval records the right person. Another user, a service account and an ID token are refused | Pass | Pass |
| Requests of another website change nothing (real browser) | Pass | Pass |
| Requests of another application on the same site change nothing (real browser) | **Fail:** an item was cancelled. Pass with the JSON rule | Pass |
| 20 parallel reads with an expired token: one refresh, the session continues | Pass | Pass |
| A refused refresh ends the session | Pass | Pass |
| The old session does not work after the logout, also with a slow request | Pass | Pass |
| Restart, and two instances | Pass | Pass |
| Two users keep their identity through a refresh | Pass | Pass |
| 401 without a session, 403 without the role, no login loop | Pass | Pass |
| A lost answer does not repeat an approval | Pass | Pass |
| Without the session store nothing reaches Factory | Pass, but the browser is signed out | Pass |
| A redirect does not take the token to another address | Pass | Pass |
| The session survives when the identity provider is down for longer than the token is valid | **Fail:** the user must sign in again | Pass |

In numbers: OAuth2 Proxy passed 23 of 26 checks and Express 26 of 26. Two of the three failures are the same gap: OAuth2 Proxy does not check where a request comes from.

## Findings

1. **OAuth2 Proxy depends on the browser against forged requests.** `SameSite=Lax` stops other websites. It does not stop another application on the same site, for example another subdomain. Such a page cancelled an item with a request without content. It could not approve, because an approval needs JSON, and the browser asks for permission before it sends JSON to another origin. [RFC 10017](https://www.rfc-editor.org/rfc/rfc10017.html), section 6.1.3.3, requires a defense and describes this gap. A [change for OAuth2 Proxy](https://github.com/oauth2-proxy/oauth2-proxy/pull/2636) is open, not merged.
2. **`express-openid-connect` alone is not enough.** We also ran it as its documentation shows it, and it passed 15 of 26. Some failures only show code that each application must add. Two are problems of the session handling:
   - It has no lock for the refresh. 20 parallel reads caused 20 refreshes, and 19 failed. The local provider accepts each refresh token once. Entra ID may behave differently.
   - It writes the complete session back after each request. A slow request brought a session back after the logout.
3. **The library treats an error of the store as "no session"** and signs the user out. Our code must stop such errors first.
4. **The access token in the `Authorization` header needs the alpha configuration** of OAuth2 Proxy. The stable settings send the ID token there, which Factory refuses correctly.
5. **OAuth2 Proxy sends its session cookie to Factory** by default. The trial configuration removes it.

## Test with a real Entra ID tenant

On 29 December 2026, with OAuth2 Proxy only, one person and the placeholder analyst. A person signed in, then [real-tenant.mjs](../../experiments/phase3-bff/real-tenant.mjs) ran 11 checks in that browser. All passed.

- Factory accepted the access token: right API, application, scope and role. It was valid for 69 minutes.
- An approval recorded the name and the ID of the person.
- A refresh gave a new token for the same person. 20 parallel requests at refresh time all succeeded, with one token.
- The session continued after a restart of the proxy. After the sign-out, a copy of the old cookie did not work.
- The cookie, and the logs of the proxy, contained no token.

This test used `http://localhost`, and refreshed after 15 seconds instead of after the real lifetime of a token.

## Cost

| | OAuth2 Proxy 7.15.6 | Express 5.3.0, `express-openid-connect` 3.4.1 |
| --- | --- | --- |
| Our code | 0 lines, and the JSON rule in Factory | 193 lines, without comments |
| Configuration | 48 lines | Environment variables |
| Dependencies | One program | 172 npm entries in production, 0 known vulnerabilities |
| Extra services | Valkey or Redis | None. Sessions are in PostgreSQL, encrypted. |
| License | MIT. Valkey: BSD | MIT |
| Releases in 12 months | 11 | 11, including one major version |
| Published security problems in 12 months | 8, of which 4 critical | None in its repository |
| Main effort for updates | The alpha configuration can change without notice, and did in 7.14.0 | Our session store depends on internal behavior of the library |

The critical problems of OAuth2 Proxy concerned options that this configuration does not use: paths without sign-in, trusted proxy headers and the health check exception. Do not enable these options.

Setup time was not measured. The candidates were built one after the other, so a comparison would not be fair.

## Remaining work

| Task | Reason |
| --- | --- |
| Keep the JSON rule of Factory | Done in [#44](https://github.com/mikara89/factory-engineering-lc/pull/44). It closes finding 1 for all routes, as long as Factory allows no other origin. |
| Set the refresh time | It must be clearly shorter than the token lifetime, which was 69 to 81 minutes in our tenant |
| Protect and back up the session store | It holds refresh tokens |
| Build the sign-out at the identity provider | Only the session of the BFF was tested |
| Fix the version, and run this trial before each update | Alpha configuration |

## Not tested

- A real network, other browsers, and an `https` address with the real tenant
- With the real tenant: a second person, a person without the role, a refused refresh, and the expiry of the client secret
- That a person gets the same Factory ID through the web application and through another registered application
- Linux and macOS
- Limits of requests, load, and monitoring
- Keycloak. The issue names it as an example. Its address format does not fit the unchanged adapter, so the trial uses the `oidc-provider` library.
- OAuth2 Proxy serving files itself. This did not work on Windows in our setup, and we did not find out why.
- Backstage, which the issue excludes
