# 0002 — DeepSeek as the first Discovery model

[Docs index](../README.md) › Decisions

**On this page:** [Decision](#decision) · [Evidence](#evidence) · [Observations](#observations) · [Update: separate proposal forms, 28 December 2026](#update-separate-proposal-forms-28-december-2026) · [Data handling](#data-handling) · [Not verified](#not-verified) · [Alternatives](#alternatives) · [Sources](#sources)

- Status: **accepted** by the owner on 28 December 2026 for test requests only
- Builds on [0001](0001-minimum-stack.md)

## Decision

- Use `deepseek-flash` through `@langchain/deepseek` 1.1.32 for the Discovery analyst.
- Keep the placeholder as the default. The user selects DeepSeek for one terminal.
- Send test requests only. Private and client data are not allowed.
- One call has at most 4,000 output tokens, JSON output, no tools and thinking disabled.
- The prepaid balance at DeepSeek is the spending limit. Factory shows token use and does not enforce a budget.

## Evidence

Three invented requests, one call each, on 28 December 2026:

| Request | Recommendation | Input tokens | Output tokens |
| --- | --- | --- | --- |
| Clear: correct the rounding of invoice totals | implement | 183 | 434 |
| Vague: make the app faster and nicer | do-not-implement | 146 | 346 |
| Covered by an existing product: build an email client | do-not-implement | 170 | 419 |

- All three outputs were valid. Each command took about 5 seconds.
- The estimated total cost is below 0.01 USD at list prices. The actual charge was not checked.
- The API key was not found in the project files, the saved data or the command output.

Three calls show that the integration works. They do not measure quality.

## Observations

- The proposal for the clear request asked useful questions, for example about negative amounts.
- It also added scope that the request did not state, for example negative amounts and tax. The person who approves must check this.
- For "do-not-implement", the acceptance criteria describe conditions for a better request, not for software. The required field does not fit this case well.

## Update: separate proposal forms, 28 December 2026

The observations above led to two changes:

- A proposal not to implement now names missing information and alternatives, not acceptance criteria. It cannot be approved, because it has no requirements. The user can decline it, or use `change` to explain why it is needed.
- The instructions limit criteria to what the request states. Other matters become open questions. Lists have at most five short items.

Four more calls with invented requests gave valid proposals:

| Request | Result | Output tokens before | Output tokens now |
| --- | --- | --- | --- |
| Invoice rounding | implement. Negative amounts are now an open question, not a criterion. | 434 | 190 |
| Faster and nicer | do-not-implement, with four missing items | 346 | 155 |
| Email client | do-not-implement, with three alternatives | 419 | 196 |
| `change` with a measurable target for the vague request | implement, version 2 | Not measured | 255 |

The `change` call used an attempt that was saved in the earlier format. Remaining weakness: the model still adds small requirements, for example a recorded measurement method.

## Data handling

- Third-party reviews state that DeepSeek stores data in China. They disagree about the use of API input for training.
- The Open Platform terms that we checked do not address training on input, storage location or retention.
- Approval for private data needs a review of the DeepSeek privacy policy, or another provider.

## Not verified

- Quality over many requests, repeated `change` steps, and other languages
- Behavior during a DeepSeek outage. Tests with a local server cover refused calls and unusable output.

## Alternatives

| Alternative | Reason not selected now |
| --- | --- |
| `deepseek-v4-pro` | About three to four times the price. Consider it if quality is not sufficient. |
| Local model with Ollama | Keeps data on the computer. Not tested. Candidate for private data. |
| Other hosted providers | The owner selected DeepSeek. The rules do not depend on the provider. |

## Sources

[Prices](https://api-docs.deepseek.com/quick_start/pricing), [JSON output](https://api-docs.deepseek.com/guides/json_mode), [thinking mode](https://api-docs.deepseek.com/guides/thinking_mode), [Open Platform terms](https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html). Checked 28 December 2026.
