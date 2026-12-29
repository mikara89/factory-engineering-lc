# Microsoft Entra ID

[Docs index](../README.md) › Guides

Let people sign in to the [service](service.md) with their company account. This was tested with a real tenant, on one computer ([0007](../decisions/0007-sign-in-and-permissions.md)).

## Prepare Entra ID

1. Register an application for the Factory API, for one tenant.
2. In its manifest, set `requestedAccessTokenVersion` (under `api`) to `2`.
3. Add the scope `access_as_user`, and the app role `factory.user` for users and groups.
4. Assign the role to the people who may use Factory.
5. Register each application that calls the API, and give it the scope. Let it also request `profile`, so that the token contains the name of the user.

> **Keep the registration of the API.** A new one gives each user a new ID, and they lose access to their items.

## Start the service

Set these variables instead of `FACTORY_TEST_USERS`:

| Variable | Value |
| --- | --- |
| `FACTORY_SIGN_IN` | `entra` |
| `FACTORY_ENTRA_TENANT_ID` | ID of the tenant |
| `FACTORY_ENTRA_API_ID` | Client ID of the Factory API |
| `FACTORY_ENTRA_CLIENT_IDS` | Client IDs of the applications that may call the API, separated by commas |

The service uses HTTP by default. Before you use it on a network, read [Operate](service.md#operate).
