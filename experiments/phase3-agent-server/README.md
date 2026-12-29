# Agent Server trial

[Docs index](../../docs/README.md) › Experiments

**On this page:** [Result](#result) · [What the strict setup needs](#what-the-strict-setup-needs) · [Recommendation](#recommendation) · [Not verified](#not-verified) · [Notes](#notes) · [Run](#run)

Question: do the approval rules of Factory hold when the Discovery workflow runs on the LangChain Agent Server?

Date: 29 December 2026. Versions: `@langchain/langgraph-api` 1.10.3, `@langchain/langgraph-cli` 1.10.3, LangGraph 1.8.2.

## Result

**The workflow runs without changes, but its approval rules do not hold by themselves.** The server lets a client change the saved state directly. With sign-in and separate users only, 9 of 13 attempts to avoid the rules succeeded. With our own strict checks, 1 of 13 succeeded.

| Attempt | Sign-in only (`open/`) | Strict checks (`strict/`) |
| --- | --- | --- |
| Record another person as the approver | **Succeeds** | Refused |
| Write the approval directly into the saved state | **Succeeds** | Refused |
| Send the approval as an update with a run | **Succeeds** | Refused |
| Start a new item that is already approved | **Succeeds** | Refused |
| Create an item with a prepared history | **Succeeds** | Refused |
| Go back to the state before a decline and approve | **Succeeds** | Refused |
| Change the request after the approval and keep the approval | **Succeeds** | **Succeeds** |
| Use the server without sign-in, with the Studio header | **Succeeds** | Refused |
| Send the item to another address with a webhook | **Succeeds** | Refused |
| Approve an item of another user with the Studio header | Refused | Refused |
| Approve an old version | Refused | Refused |
| Read or approve an item of another user | Refused | Refused |
| Record more than one decision at the same time | Refused | Refused |

The last strict failure cannot be closed in the sign-in handler, because the handler does not see the saved state. It needs a check at the start of the workflow.

The Factory service does not have these paths. Its API offers only the allowed actions.

## What the strict setup needs

- About 45 lines that refuse everything and then allow single actions. They depend on internal field names of the server, for example `kwargs.command`.
- `disable_studio_auth: true`. The default accepts the header `x-auth-scheme: langsmith` as a Studio user, in this development server without a key.
- A new check for each server version, because a new endpoint or field can open a new path.

## Recommendation

Keep the Factory service as the only place for decisions ([0003](../../docs/decisions/0003-production-host.md)). If the cloud is needed later, let the Agent Server run only the analysis, behind the Factory API. Clients then never reach it, and Factory keeps the decisions and the evidence. This has not been tested.

## Not verified

- The licensed Agent Server and LangChain's cloud. This trial used the development server, which keeps data in memory and local files. The production server is a different program and can behave differently.
- Loss of workers, backup, load and cancel.
- The other interfaces of the server: assistants, store and the streaming protocol. The strict setup refuses the first two, except reading an assistant.

## Notes

- The package needs TypeScript 5.9.3, so it is separate from Factory.
- `npm audit` reports 3 high findings in `extract-zip`, which the command-line tool uses. No fix is available. Use this package for this trial only.
- The trial uses the placeholder analyst, invented requests and no keys. Tracing and usage data are off.

## Run

```text
npm ci && npm run build          in the main folder
cd experiments/phase3-agent-server
npm ci --ignore-scripts
npm test
```

The tests record the present results, also the attempts that succeed. A failure means that the behavior of the server changed.
