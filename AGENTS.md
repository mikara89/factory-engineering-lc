# Factory LangChain — Engineering instructions

## Purpose

Build a verifiable AI-assisted software engineering system.

Factory establishes the engineering process and collects evidence for readiness decisions. Reuse existing solutions before writing custom infrastructure.

## Development

- Follow the [development process](docs/development-process.md). Choose the level that fits the risk of the change.
- Target TypeScript 7 and Node.js. Validate compatibility before selecting versions.
- Prefer LangChain and LangGraph. Use Deep Agents, LangSmith and managed services only when they remove a justified maintenance responsibility.
- Verify current capabilities against official documentation.
- Start with a modular monolith. Avoid speculative scaling, abstractions and infrastructure.
- Use a slice on real work before adding the next feature. See the [lessons from the first Factory](docs/lessons-learned.md).
- Write each business rule and each fact in one place. Other places call or read it.
- Keep business rules independent of AI providers. Use deterministic logic where possible.
- Clarify needs and constraints. Separate requirements from implementation choices. Define verifiable acceptance criteria.
- Make small changes. Use experiments to resolve uncertainty. Test our integrations and rules, not the frameworks themselves.
- Follow the [TypeScript style](docs/typescript-style.md). Write for a reader who is new to the code.
- Follow the [documentation style](docs/documentation-style.md). Docs are for people: short, simple and visual, with links that work.
- Update the docs in the same pull request as the change that affects them.
- Record important decisions, alternatives, reasons and evidence.

## Engineering boundaries

- Support Discovery and Delivery over Intake, Execution and Evidence.
- Keep implementation and verification independent. Keep QA and the Judge separate. The Judge has no tools.
- Prefer general-purpose agents with specialized roles. Add agents only when justified.
- Isolate execution. Protect credentials. Scope permissions. Preserve evidence and support recovery.
- Agents cannot approve their own work or increase their permissions.
- Missing required evidence blocks readiness. A successful agent response is not proof.
- Scale verification to the scope and risk of the change.
- Humans approve consequential actions. Investigation approval does not authorize implementation or publication.
- Keep cost visibility and require spending approval. Do not implement custom budget enforcement initially.
- Existing CI/CD retains authority over merge, release and deployment.
- Start with one integration per capability. Keep work item intake independent of repository hosting. Add providers and project types when justified.

## Contribution and public repository rules

- Use a branch and a pull request for changes. Record the acceptance criteria and verification evidence. Record an issue too, except for [small changes](docs/development-process.md#choose-the-level).
- Do not publish secrets, private repository contents, confidential project data or internal evidence.
- Do not add a license or authorize new spending without owner approval.
- Do not claim completion when verification is missing.

Use simple technical English. State facts, assumptions, recommendations and open decisions separately.
