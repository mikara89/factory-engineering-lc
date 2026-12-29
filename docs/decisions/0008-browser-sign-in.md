# 0008 — OAuth2 Proxy for browser sign-in

[Docs index](../README.md) › Decisions

**On this page:** [Problem](#problem) · [Decision](#decision) · [Rules](#rules) · [Reasons](#reasons) · [Alternatives](#alternatives) · [Accepted limits](#accepted-limits) · [Before use on a network](#before-use-on-a-network)

- Status: **accepted** by the owner on 29 December 2026, after the test with a real Entra ID tenant
- Issue: [#38](https://github.com/mikara89/factory-engineering-lc/issues/38). Evidence: [options for the BFF](../research/bff-options.md)
- Builds on [0006](0006-monorepo-direction.md) and [0007](0007-sign-in-and-permissions.md)

## Problem

The web interface needs a sign-in. Tokens must not be in the browser, and Factory must know which person approves.

## Decision

Use **OAuth2 Proxy** as the BFF, with **Valkey** for its sessions.

![The browser sends only a cookie to OAuth2 Proxy. OAuth2 Proxy sends the access token to the Factory API and keeps its sessions in Valkey.](../diagrams/browser-sign-in.drawio.svg)

- The BFF only signs people in and passes requests on. It has no business features. Factory checks every permission.
- `apps/bff` then holds configuration, not a program of our own.
- Introduce it with the web application, not before.

## Rules

1. Factory refuses each `POST` that is not `application/json`, and allows no other origin. This protects against requests from other pages, which OAuth2 Proxy does not check.
2. The session cookie does not reach Factory. Only listed routes do.
3. The refresh time is clearly shorter than the lifetime of a token, which was 69 to 81 minutes.
4. Use one fixed version. Run the BFF trial before each update, because the needed configuration is still called alpha.
5. Do not enable paths without sign-in, trusted proxy headers or the health check exception. Its critical security problems of the last 12 months concerned these options.
6. The client secret, the cookie secret and the session store are credentials. The store holds refresh tokens.

## Reasons

- 48 lines of configuration replace 193 lines of our own security code.
- It passed 23 of 26 local checks, and all 11 checks with a real Entra ID tenant. The JSON rule closes the most important gap.

## Alternatives

| Alternative | Reason not selected |
| --- | --- |
| Express with `express-openid-connect` and our own session store | Passed 26 of 26, but we would maintain session handling ourselves. Choose it if a second store besides PostgreSQL is not acceptable. |
| `express-openid-connect` as documented | Passed 15 of 26 |
| Tokens in the browser | A script in the page could read them |

## Accepted limits

- When the identity provider is down for longer than a token is valid, people must sign in again.
- When Valkey is down, people are signed out. Nothing reaches Factory.

## Before use on a network

- HTTPS with the real address, registered in Entra ID
- Sign-out at Entra ID. Today only the session of the BFF ends.
- Renewal of the client secret before it expires
- Protection and backup of the session store
- Test that a person has the same Factory ID through the web application and through other registered applications
