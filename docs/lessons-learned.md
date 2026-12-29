# Lessons from the first Factory

[Docs index](README.md)

The first Factory was a .NET application. It worked, but each change became expensive. These lessons should stop us from repeating that.

## What went wrong

| Problem | What we do now |
| --- | --- |
| **Many features before real use.** About half of the code was optional, paused or supporting. | Use one small slice on real work before we add the next ([engineering instructions](../AGENTS.md#development)). |
| **One rule in many places.** A small change of a rule needed many files, and a forgotten copy became a bug. | Write each business rule once, in the `domain/` folder of its feature ([0004](decisions/0004-ports-and-adapters.md)). |
| **One fact saved several times.** The copies did not always agree. | Each fact has one owner. Other places read it. |
| **A separate system for each agent task.** Each one had its own table, states and restart rules. | Before we add a second task, decide what both can share. |
| **Our own budget system.** It reached into many parts and had bugs. | Show the cost, but do not build budget enforcement ([product direction](product-direction.md#safety-and-authority)). |
| **Limits for complex code came late.** Hundreds of functions were already too complex. | Biome checks the limits from the start ([TypeScript style](typescript-style.md#checked-by-biome)). |
| **Too much hope in frameworks.** They replaced little of our own code. | Measure with a small [experiment](README.md#experiments) before we adopt one. |

The reviews of the first Factory did not show that .NET or its layers were the main problem. A new language alone does not prevent these mistakes.

## What worked, and we keep

- A person approves one exact version.
- Checks are independent of the agent that did the work.
- Agents work in isolation.
- Missing evidence blocks readiness.
