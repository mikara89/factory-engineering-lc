# Stack direction (draft for issue #9)

Status: draft. Issue #9 records the final decision.

## Owner direction, 28 December 2026

- Use the local LangGraph Agent Server for development. Do not buy a license now.
- Consider Aspire to start the local parts together.

## Facts

- `langgraph dev` needs no Docker, database or license. It keeps state in a local directory. It is for development and testing.
- `langgraph up` runs in Docker and uses PostgreSQL. The documentation requires a license key for production use, and a LangSmith API key for local testing.
- The standalone Agent Server needs PostgreSQL and Redis. It contacts LangChain to verify the license, unless it runs in air-gapped mode.
- In the Studio trial, the development server ran the Phase 1 workflow, including approval pauses. It used its own storage.
- Aspire supports an application host in TypeScript, Node.js applications, PostgreSQL and Redis. Its 13.2 announcement accepts Podman.

## Effects

- **SQLite.** The owner selected SQLite for the first slice. The Agent Server replaces it with its own storage. Both choices cannot apply to the same process.
- **Production.** Agent Server in production depends on a license or a managed service. Keep Factory rules and the workflow independent of the server, so that the LangGraph library can run without it.
- **Security.** The development server does not check who sends an approval. Keep it on the local machine.
- **Isolation.** The Agent Server does not isolate coding. Delivery still needs a sandbox (issue #8).

## Recommendation

1. Develop and debug with `langgraph dev` and Studio.
2. Keep SQLite with the LangGraph library for the Factory command-line app. The same workflow code runs in both, as the experiments show.
3. Add PostgreSQL and Redis only for a test that needs `langgraph up`.
4. Add Aspire when Factory has at least two services to start together, for example a user interface and a server. One process does not need it.

## Open decisions

- Confirm that SQLite remains the store for the command-line app.
- Production hosting: licensed Agent Server, LangSmith Cloud, or the LangGraph library in a Factory process.
- Model provider and spending approval.

## Sources

[LangGraph CLI](https://docs.langchain.com/langsmith/cli), [standalone server](https://docs.langchain.com/langsmith/deploy-standalone-server), [Aspire TypeScript application host](https://devblogs.microsoft.com/aspire/aspire-typescript-apphost/), [Aspire for existing applications](https://aspire.dev/get-started/add-aspire-existing-app/). Checked 28 December 2026.
