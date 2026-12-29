# Product direction

[Docs index](README.md)

**On this page:** [Purpose](#purpose) · [Initial scope](#initial-scope) · [Engineering loops](#engineering-loops) · [Safety and authority](#safety-and-authority) · [Measures of success](#measures-of-success) · [Architecture direction](#architecture-direction)

## Purpose

Factory establishes and enforces the engineering process necessary to produce software ready to ship.

Its core value is determining what work and checks are necessary, and whether trustworthy evidence supports a readiness decision. Coding can be delegated to other tools.

## Initial scope

Start with one engineering owner and a small working system. Build a new implementation rather than a port of the .NET Factory. Reuse existing components where they meet the requirements.

## Engineering loops

| Loop | Core stage | Result |
| --- | --- | --- |
| Discovery | Intake | Approved requirements and acceptance criteria, or a reasoned decision not to implement |
| Delivery | Execution and Evidence | Verified candidate, or a blocked or uncertain result with evidence |

Select activities according to scope, uncertainty and risk. Discovery can finish without implementation. An approved investigation does not authorize implementation or publication. Changed requirements need a new approval.

## Safety and authority

- Keep coding and verification independent. QA and the tool-free Judge have distinct responsibilities.
- Use isolated execution, scoped permissions, protected credentials, recoverable state and traceable evidence.
- Missing required evidence remains visible and blocks readiness.
- Humans approve implementation and publication within their authority. Agents cannot approve their own work or increase permissions.
- A verified candidate can be published as a draft pull request with approval. This is not release readiness.
- Existing CI/CD and accountable people retain merge, release and deployment authority.
- Keep cost visibility and spending approval. Custom budget enforcement is out of initial scope.

## Measures of success

Correct readiness decisions, trustworthy evidence, safety and quality come first.

Measure custom implementation, testing and maintenance effort, cost, elapsed time and human effort separately. Validate results on realistic tasks across project types.

## Architecture direction

Prefer a modular monolith, deterministic business rules and incremental integrations. Keep work item intake independent of repository hosting.

TypeScript 7 is the target. Node.js, LangChain and LangGraph are preferred. Validate the technology in Phase 1. Evaluate Deep Agents, LangSmith, existing open-source components and managed services where justified.

Do not build general-purpose agent or workflow infrastructure unless a specific gap requires it.
