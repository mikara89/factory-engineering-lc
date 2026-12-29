# Documentation style

Goal: a person who is new to the project understands a page after one reading.

**People read these pages, not only AI agents.** Write for the person first.

## Write less

- Start with the answer: what this is, and why the reader needs it.
- Use short sentences and common words. Explain a special term once, or do not use it.
- One page has one subject. Say each fact in one place and link to it.
- Delete text that does not help the reader to do or decide something.

## Show it

| To explain | Use |
| --- | --- |
| Steps, a structure, or who talks to whom | A draw.io diagram |
| Options, settings or responsibilities | A table |
| Actions in a fixed order | A numbered list |
| How to use something | A short example that works |
| A reason | One or two sentences |

Put the picture first and the details after it. Do not repeat the picture in text.

## Diagrams

- Make diagrams with [draw.io](https://www.drawio.com/). Do not use Mermaid or text drawings. A plain folder list is fine.
- Save each one as `docs/diagrams/<name>.drawio.svg`. GitHub shows this file, and draw.io can edit the same file.
- One diagram answers one question. Use at most about 10 boxes, with the same words as the text and the code.
- Label an arrow when its meaning is not clear. Do not use color as the only sign of a difference.
- Write alternative text that states the main message. Some readers listen to the page.

## Links

Every reference is a link that works. Never write only a number or a name.

| Reference | Write |
| --- | --- |
| Issue | `[#38](https://github.com/mikara89/factory-engineering-lc/issues/38)` |
| Pull request | `[#46](https://github.com/mikara89/factory-engineering-lc/pull/46)` |
| Commit | ``[`cbee6f4`](https://github.com/mikara89/factory-engineering-lc/commit/<full SHA>)``: 7 characters in the text, the full SHA in the address |
| Page or file in this repository | A relative link, for example `[Roadmap](roadmap.md)` |
| Other website | A link to the exact page, with a name that says what it is |

## Keep pages correct

Update the docs in the same pull request as the change.

| Change | Update |
| --- | --- |
| Command, setting, API or requirement | [README](../README.md) |
| Steps or folders of a feature | The `README.md` of the feature, and its diagram |
| Important decision | A new record in [decisions](decisions/). When it replaces an old one, link both. |
| Scope or phase | [Product direction](product-direction.md) or [Roadmap](roadmap.md) |
| Engineering rule | [AGENTS.md](../AGENTS.md) or the style page |

If no page needs a change, say so in the pull request. Remove text that is no longer true.
