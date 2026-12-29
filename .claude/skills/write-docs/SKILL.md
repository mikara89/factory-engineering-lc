---
name: write-docs
description: Write, update or review the documentation of this repository, including its links and navigation. For diagrams, it uses the skill draw-diagram. Use when the user asks for a doc, README, decision record, or research report. Also use before finishing any change to behavior, commands, settings, API, folders or decisions, to find and update the pages that the change makes wrong.
---

# Write docs

The rules are in [docs/documentation-style.md](../../../docs/documentation-style.md). Read them first. This page only says how to apply them.

## Steps

1. **Find the pages.** For a code change, read `git diff main` and the table "Keep pages correct". Search all Markdown files for the changed names, commands, settings and paths. If nothing needs an update, say so and stop.
2. **Check the facts.** Read the code, or run the command. Do not describe behavior from memory.
3. **Choose the form.** Decide what becomes a diagram or a table before writing text.
4. **Write**, then cut. Remove each sentence that the reader would not miss.
5. **Add the navigation:** the header, the contents line, and a new page in [docs/README.md](../../../docs/README.md).
6. **Check the links** of the pages you changed:

   ```text
   node .claude/skills/write-docs/check-links.mjs <page.md> [<page.md> ...]
   ```

   Some websites, such as npmjs.com, answer 403 to scripts. Check those links in another way, or say that they are not checked.

7. **Read the page once as a new person.** Is the main point in the first lines? Can they act on it?

Change only what the task needs. When an old page breaks the rules in other places, report it instead of rewriting it.

## Links

Get the address from the source. Never guess a number or a SHA.

```text
gh issue view 38 --json title,url
gh pr view 46 --json title,url
git log -1 --format="[\`%h\`](https://github.com/mikara89/factory-engineering-lc/commit/%H)" --abbrev=7 <commit>
```

A commit link works only after the commit is pushed.

## Diagrams

Use the skill [draw-diagram](../draw-diagram/SKILL.md). When a change makes a diagram wrong, update the diagram in the same pull request.
