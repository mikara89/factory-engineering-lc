# Discovery

Discovery turns a request into approved requirements, or into a decision not to build.

## Steps

1. A person sends a request.
2. The analyst agent proposes requirements. Each proposal is a new version.
3. The work waits. A person approves, declines or asks for a change of exactly one version.
4. After a change request, the analyst proposes the next version.

**An agent only proposes.** The workflow checks its answer. The rules in `domain/` and a person decide.

## Where to find it

| Question                                             | Folder         | Start reading                        |
| ---------------------------------------------------- | -------------- | ------------------------------------ |
| What is allowed?                                     | `domain/`      | `item.ts`, `decision.ts`             |
| What can a user do?                                  | `application/` | `item-service.ts`                    |
| Who does the work in the background?                 | `application/` | `item-worker.ts`                     |
| Which step comes next, and where does the work wait? | `workflow/`    | `workflow.ts`                        |
| What do we ask the AI?                               | `agents/`      | `analyst-agent.ts`                   |
| What does Discovery need from outside?               | `ports/`       | `language-model.ts`, `item-store.ts` |

The products behind the ports are in [../adapters](../adapters/). The applications in `apps/` connect everything.

## Good to know

- **Item and attempt:** both are one request and its work. The service stores an _item_ in PostgreSQL. The command-line app and the workflow use the name _attempt_. We plan to use one word.
- The names of the steps in `workflow.ts` are part of the saved data. Do not change them.
