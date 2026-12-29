# Aspire

[Docs index](../README.md) › Guides

Start PostgreSQL, the API and two workers with one command. This is optional and only for local development ([0005](../decisions/0005-aspire-for-local-development.md)). Aspire creates the password and the test tokens, and always uses the placeholder instead of a real model.

You need Node.js 24 and Podman 5 or later. The first start downloads about 600 MB.

## Start

Install Factory first, as shown in the [main README](../../README.md#try-it). Then, in PowerShell:

```powershell
npm run build
cd aspire
$env:ASPIRE_CONTAINER_RUNTIME = "podman"
$env:ASPIRE_CLI_TELEMETRY_OPTOUT = "true"   # Aspire sends usage data by default
npm ci --ignore-scripts
npm run restore
npm start
```

The terminal shows the address of the dashboard. Run the commands below in the folder `aspire`.

| To | Use |
| --- | --- |
| Read a test token | `npx aspire secret get Parameters:ana-token` |
| Start everything, test it and stop it | `npm run check` |
| Renew an expired certificate | `npx aspire certs trust` |

## Address of the API

| From | Address |
| --- | --- |
| Browser | `https://factory.dev.localhost:7443` |
| PowerShell and Node.js, which may not find that name | `https://localhost:7443` |

Node.js also needs the option `--use-system-ca` to trust the certificate.

## Good to know

- Only one copy can run at a time, because the port is fixed.
- Items stay in the Podman volume `factory-aspire`.
