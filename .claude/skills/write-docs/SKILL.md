---
name: write-docs
description: Write, update or review the documentation of this repository, including its draw.io diagrams and links. Use when the user asks for a doc, README, decision record, research report or diagram. Also use before finishing any change to behavior, commands, settings, API, folders or decisions, to find and update the pages that the change makes wrong.
---

# Write docs

The rules are in [docs/documentation-style.md](../../../docs/documentation-style.md). Read them first. This page only says how to apply them.

## Steps

1. **Find the pages.** For a code change, read `git diff main` and the table "Keep pages correct". Search all Markdown files for the changed names, commands, settings and paths. If nothing needs an update, say so and stop.
2. **Check the facts.** Read the code, or run the command. Do not describe behavior from memory.
3. **Choose the form.** Decide what becomes a diagram or a table before writing text.
4. **Write**, then cut. Remove each sentence that the reader would not miss.
5. **Check the links** of the pages you changed:

   ```text
   node .claude/skills/write-docs/check-links.mjs <page.md> [<page.md> ...]
   ```

   Some websites, such as npmjs.com, answer 403 to scripts. Check those links in another way, or say that they are not checked.

6. **Read the page once as a new person.** Is the main point in the first lines? Can they act on it?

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

1. Copy [diagram-template.drawio](diagram-template.drawio) to a temporary folder and change it. Keep its styles: `html=0` without `whiteSpace=wrap` gives real text that every viewer can show. Break lines with `&#10;`.
2. Export it with draw.io Desktop. On Windows the program is usually `C:\Program Files\draw.io\draw.io.exe`.

   ```text
   draw.io -x -f svg -e -b 10 --theme light --embed-svg-fonts false -o docs/diagrams/<name>.drawio.svg <name>.drawio
   ```

   `-e` keeps the diagram inside the SVG, so draw.io can edit it later. Do not commit the temporary `.drawio` file.
3. Export the SVG to PNG in the temporary folder and **look at it**. Fix text outside its box, crossed arrows and hidden labels.

   ```text
   draw.io -x -f png -o <temporary folder>/check.png docs/diagrams/<name>.drawio.svg
   ```

4. Add it to the page: `![<main message>](diagrams/<name>.drawio.svg)`

To change a diagram, first get its source: `draw.io -x -f xml -u -o <name>.drawio docs/diagrams/<name>.drawio.svg`. Then repeat steps 2 and 3.

If draw.io is not installed, ask the user to install it (`winget install JGraph.Draw`). Do not replace the diagram with Mermaid or a text drawing.
