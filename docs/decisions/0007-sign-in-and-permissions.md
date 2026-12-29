# 0007 — Sign-in and permissions

[Docs index](../README.md) › Decisions

**On this page:** [Decision](#decision) · [Rules](#rules) · [Reasons](#reasons) · [Alternatives](#alternatives) · [Risks](#risks) · [Verified with a real Entra ID tenant](#verified-with-a-real-entra-id-tenant) · [Not verified](#not-verified) · [Later](#later)

- Status: **accepted** by the owner on 29 December 2026
- Issue: [#34](https://github.com/mikara89/factory-engineering-lc/issues/34)
- Builds on [0004](0004-ports-and-adapters.md) and [0006](0006-monorepo-direction.md)

## Decision

Factory accepts access tokens and does not manage accounts. The first identity provider is Microsoft Entra ID.

| Part | Responsibility |
| --- | --- |
| Identity provider | Accounts, passwords, MFA, and general access to Factory (role `factory.user`) |
| BFF, later with the web interface | Browser sessions and token refresh. It stores no users. |
| Factory API | Token validation, permissions for items, approvals, evidence |

**Business roles and permissions stay in Factory.** The identity provider does not know items or projects. If only the BFF checked permissions, a direct call to the API would avoid them.

## Rules

1. A user is identified by issuer and subject, saved as `<issuer>|<subject>`. A name or email never decides about access.
2. The evidence shows the ID and the name of the approver, as it was at the time of the decision.
3. A token needs the role `factory.user`, the scope `access_as_user` and an allowed calling application. Otherwise the answer is 403.
4. Tokens of service accounts have no scope, so they are refused. Only people decide.
5. Only the owner can reach an item, and the owner can approve their own Discovery requirements.
6. The API accepts connections from other computers only with real sign-in.
7. When the keys of the identity provider cannot be read, nobody gets access.

Only `packages/factory/src/adapters/sign-in/entra/` knows the claims of Entra ID.

## Reasons

- An identity provider already solves passwords, MFA and disabled accounts.
- `iss` + `sub` is standard and works with each OIDC provider.
- `jose` checks the tokens. It has the MIT license and no dependencies. We do not write our own cryptography.

## Alternatives

| Alternative | Reason not selected |
| --- | --- |
| Users and passwords in Factory or the BFF | We would have to secure and support accounts |
| `tid` + `oid` as the user ID | Works only with Entra ID |
| Permissions for items in the token | They would stay valid until the token expires, and the provider would need to know our items |
| Keycloak | One more service to operate. Reconsider for a fully self-hosted installation. |
| An authorization engine | Two simple rules do not need one |

## Risks

| Risk | Action |
| --- | --- |
| In Entra ID, `sub` belongs to one app registration. A new registration gives people a new ID, and they lose access to their items. | Keep the registration of the API |
| An agent with a token of a person looks like that person | Allow only known applications. Never give user tokens to agents. |
| A removed role works until the token expires. In our test, tokens were valid for 70 to 81 minutes. | Accepted for the first version |
| The service uses HTTP without encryption | Put a proxy with TLS in front of it before use on a network |

## Verified with a real Entra ID tenant

On 29 December 2026, by hand, with two accounts and the placeholder analyst. The automated tests use a local provider that signs tokens in the same form.

- A person with the role created and approved an item. The evidence shows the name and the ID.
- The same person got the same ID after a new sign-in.
- A person without the role got 403.
- An application that is not on the list got 403.
- A request without a token, with a changed token, or with a Microsoft token for another API got 401.

## Not verified

- A token of a real service account. Only the automated tests cover it.
- TLS and access from another computer

## Later

- Roles for each project, separate approvers and shared items, in their own issue
- The BFF, with the web interface
