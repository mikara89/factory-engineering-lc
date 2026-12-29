# Phase 1 — Issue [#5](https://github.com/mikara89/factory-engineering-lc/issues/5): TypeScript and LangChain stack spike

[Docs index](../../docs/README.md) › Experiments

**On this page:** [Goal](#goal) · [Versions tested](#versions-tested) · [Reproduce](#reproduce) · [Evidence](#evidence) · [Decision and limits](#decision-and-limits)

## Goal

Verify that TypeScript 7, Node.js, LangChain, LangGraph and schema validation work together in a minimal application. This is an experiment, not a production architecture decision.

## Versions tested

| Component | Exact version |
| --- | --- |
| Node.js | 24.11.0 |
| npm | 11.6.1 |
| TypeScript | 7.1.2 |
| LangChain | 1.6.14 |
| @langchain/core | 1.5.7 |
| @langchain/langgraph | 1.8.2 |
| Zod | 4.6.7 |
| @types/node | 24.12.4 |

Use a currently patched Node.js 24 LTS release for development. The local experiment used the exact Node version above; a currently patched release and Linux CI remain to be tested.

Microsoft released TypeScript 7.1 on 17 December 2026. Current LangChain install documentation specifies Node.js 22+. The npm package metadata for the pinned LangChain and core versions declares Node >=20 and LangGraph declares >=18. Follow the stricter current documentation. The dependencies declare compatible peer ranges; the actual combination passed compilation and runtime tests.

Sources checked 28 December 2026:

- [Microsoft TypeScript 7.1 announcement](https://devblogs.microsoft.com/typescript/announcing-typescript-7-1/)
- [TypeScript npm versions](https://www.npmjs.com/package/typescript?activeTab=versions)
- [Node.js release schedule](https://nodejs.org/en/about/previous-releases)
- [LangChain TypeScript install requirements](https://docs.langchain.com/oss/javascript/langchain/install)
- [LangGraph TypeScript quickstart](https://docs.langchain.com/oss/javascript/langgraph/quickstart)
- [LangChain 1.6.14 npm package](https://www.npmjs.com/package/langchain/v/1.6.14)
- [LangChain Core 1.5.7 npm package](https://www.npmjs.com/package/@langchain/core/v/1.5.7)
- [LangGraph 1.8.2 npm package](https://www.npmjs.com/package/@langchain/langgraph/v/1.8.2)

## Reproduce

From this directory with Node.js and npm installed, use the checked-in lockfile:

```text
npm ci --ignore-scripts --no-audit --no-fund
npm run typecheck
npm run build
npm test
```

The test explicitly disables LangSmith and legacy LangChain tracing. It uses the library's fake model; no provider API key, external model call, or paid service is needed. The LangChain agent runs inside one LangGraph node. Zod validates the model output; the negative test checks invalid output is rejected.

## Evidence

Local Windows x64, 28 December 2026:

| Operation | Result |
| --- | --- |
| npm registry network probe | Blocked (EACCES) |
| Offline install from isolated cache | Passed (47 packages) |
| Clean-directory replay with npm ci --offline and the lockfile | Passed (47 packages) |
| Strict typecheck (including dependency declaration checks) | Passed |
| Build | Passed |
| Valid fake structured interaction | Passed |
| Invalid structured interaction | Passed |

Existing npm registry manifests and package tarballs were copied read-only into an isolated temporary cache for the offline experiment. No network-dependent registry installation or security audit was performed. The lockfile contains registry URLs and integrity values, not temporary local paths. The temporary cache, generated files, installed dependencies and cache preparation helper are not part of the experiment deliverable.

## Decision and limits

The exact tested stack is compatible for this small deterministic workflow. TypeScript 7 does not need a fallback. A clean online install, Linux CI, dependency security review, live model integration (if approved) and later persistence/isolation/safety experiments have not been proved. The final technology decision remains with issue [#9](https://github.com/mikara89/factory-engineering-lc/issues/9) after the other Phase 1 experiments.
