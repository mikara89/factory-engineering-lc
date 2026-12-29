# Service

[Docs index](../README.md) › Guides

**On this page:** [Start](#start) · [Send a request](#send-a-request) · [API](#api) · [Settings](#settings) · [Operate](#operate)

The Discovery API and its workers, for several users. [Architecture](../architecture.md#containers) shows how they work together.

> **Use test requests only.** By default, sign-in is for tests, and the service accepts connections only from the same computer.

## Start

Install and build it first, as shown in the [main README](../../README.md#try-it). You also need PostgreSQL 17, for example with Podman. In PowerShell:

```powershell
podman run -d --name factory-pg -p 127.0.0.1:5432:5432 -e POSTGRES_PASSWORD=<password> docker.io/library/postgres:17-alpine
$env:FACTORY_DATABASE_URL = "postgres://postgres:<password>@127.0.0.1:5432/postgres"
$env:FACTORY_TEST_USERS = "ana:<token>,ben:<token>"
node apps/api/dist/main.js
```

Choose a token with at least 16 characters for each user.

## Send a request

In a second terminal:

```powershell
$ana = @{ Authorization = "Bearer <token>" }
$body = '{ "request": "Invoice totals are rounded incorrectly" }'
$item = Invoke-RestMethod http://127.0.0.1:3000/items -Method Post -Headers $ana -ContentType application/json -Body $body
Invoke-RestMethod "http://127.0.0.1:3000/items/$($item.id)" -Headers $ana
```

## API

| Request | Result |
| --- | --- |
| `POST /items` with `request` | Creates an item. The analysis runs in the background. |
| `GET /items` | The newest 50 items |
| `GET /items/<id>` | One item with its versions and history |
| `POST /items/<id>/decisions` with `action`, `version`, `comment` | `approve`, `change` or `decline` one version |
| `POST /items/<id>/cancel` | Cancels an item that has no final decision |
| `POST /items/<id>/retry` | Tries failed work again. Refused while Factory works on the item. |
| `GET /items/<id>/requirements` | Approved requirements as Markdown |
| `GET /health` | Checks the database. Needs no sign-in. |

- Every other request needs the header `Authorization: Bearer <token>`.
- Each `POST` needs the content type `application/json`. Send `{}` when there is nothing to send.
- Users reach only their own items. Factory records the user of the token as the person who decided.

| Answer | Reason |
| --- | --- |
| 401 | No valid token |
| 403 | The account or application has no access to Factory |
| 415 | A `POST` that is not JSON |

## Settings

| Variable | Value |
| --- | --- |
| `FACTORY_DATABASE_URL` | Required. Address of the PostgreSQL database |
| `FACTORY_TEST_USERS` | Users and tokens of the test sign-in |
| `FACTORY_PORT` | Port of the API. The default is 3000. |
| `FACTORY_HOST` | Address on which the API accepts connections. The default is `127.0.0.1`. Another address needs [real sign-in](entra-id.md). |
| `FACTORY_TLS_CERT_FILE`, `FACTORY_TLS_KEY_FILE` | Files in PEM format, to use HTTPS instead of HTTP |

There are also settings for [Entra ID](entra-id.md) and [DeepSeek](deepseek.md).

## Operate

- **Separate processes:** `node apps/api/dist/main.js api` starts only the API, and `node apps/api/dist/main.js worker` starts only a worker. Start more workers when needed.
- **Stop:** press Ctrl+C or send SIGTERM. The process takes no new work and lets a running analysis finish. This can take 130 seconds, so give a container at least that time.
- **Backup:** save the complete database with `pg_dump`. A restored backup continues waiting and unfinished items.
- **Connections:** each process can open about 30 database connections.
- **Network:** put a proxy with TLS in front of the service. It reads its own certificate only at start, so it does not notice a renewed one.
