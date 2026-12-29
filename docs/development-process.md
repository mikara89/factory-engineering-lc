# Development process

[Docs index](README.md)

How we build Factory: five steps for one small slice of work. Low-risk work skips some of them. The [engineering instructions](../AGENTS.md) apply at every level.

![Pick, decide, build, check and learn. What we learn from real use decides what we pick next.](diagrams/development-process.drawio.svg)

## The steps

1. **Pick.** Choose one small slice that a [real task](roadmap.md#what-is-a-real-task) needs now, or a bug or security problem. Finish it before you start the next one. Write an issue with the problem and the acceptance criteria.
2. **Decide.** Something is unknown? Run a short [experiment](README.md#experiments). The choice is hard to reverse? Write a [decision record](README.md#decisions). Otherwise, skip this step.
3. **Build.** Make the smallest change that works from start to end, with its tests and docs.
4. **Check.** Run the [automatic checks](guides/development.md#check-a-change), and use the result yourself. Another person or a separate AI session reviews the change. Put the evidence in the pull request. The owner then decides about the merge, also for their own changes.
5. **Learn.** When a real task uses the result, write in the issue what helped, what did not, and how much time people needed. A fix that no real task uses skips this step.

## Choose the level

Start at the top, and use the first level that fits. The subject decides, not the size: a one-line change to a permission check is risky.

| Level | Examples | Steps |
| --- | --- | --- |
| **Risky** | Security, permissions, saved data, spending, or anything hard to undo | All, with a decision record that the owner accepts before Build |
| **Normal** | New or changed behavior | All. Skip Decide when nothing is unclear. |
| **Small** | Typo, docs correction, simple bug | Build and Check. The pull request replaces the issue, and states the problem and the acceptance criteria. |

Not sure? Use the higher level. Change the level when you learn more during the work.

## Change this process

Add a step only after a real problem shows that we need it. Remove a step that does not help.
