---
name: draw-diagram
description: Create or change a draw.io diagram for the documentation of this repository, with icons for the services and people in it. Use for any architecture, C4, flow, sequence of steps or structure diagram, when the user asks for a picture of how something works, and when a change makes an existing diagram in docs/diagrams wrong.
---

# Draw a diagram

The result is one file, `docs/diagrams/<name>.drawio.svg`. GitHub shows it, and draw.io can edit it.

## Rules

- One diagram answers one question. Use at most about 10 boxes.
- Every service, person and store has an **icon**. Use the logo of the product when there is one, otherwise a neutral icon. A decision needs none.
- An icon never replaces the name. Always write the name below it.
- Use the same words as the text and the code. Check each box and arrow in the code before you draw it.
- Show only what exists. Mark something planned with "[Planned]".
- Label an arrow with a verb, such as "saves" or "asks".

## Steps

1. Describe the diagram in a JSON file in a temporary folder. Start from [example.json](example.json).

   | Field of a box | Values |
   | --- | --- |
   | `icon` | A file name in [icons](icons/), or `entra` |
   | `color` | C4: `person`, `system`, `container`, `component`, `external`. Other diagrams: `blue`, `orange`, `green`, `grey` |
   | `shape` | `box` (default), `database`, `decision` |
   | `title`, `kind`, `text` | Name, type such as `[Node.js, Fastify]`, and one or two short lines |
   | `x`, `y`, `width`, `height` | Default size: 220 × 150. Leave 70 or more between boxes, so that labels fit. |

   `groups` draws a dashed border with a `title`. An arrow has `from`, `to` and `text`. `out` and `in` select the place on the box, `via` adds corners, and `textAt` moves the label (-1 is the start, 1 is the end).

2. Build and export it. On Windows, draw.io is usually `C:\Program Files\draw.io\draw.io.exe`.

   ```text
   node .claude/skills/draw-diagram/build-diagram.mjs <name>.json <name>.drawio
   draw.io -x -f svg -e -b 10 --theme light --embed-svg-fonts false --embed-svg-images -o docs/diagrams/<name>.drawio.svg <name>.drawio
   draw.io -x -f png -o check.png docs/diagrams/<name>.drawio.svg
   ```

   For several diagrams, give draw.io a folder instead of a file. One run is faster than many.

3. **Look at the PNG.** Fix text outside its box, crossed arrows, hidden labels and missing icons.
4. Add it to the page. The alternative text states the main message: `![<main message>](diagrams/<name>.drawio.svg)`

Commit only the SVG, not the temporary files.

## C4 diagrams

| Level | Shows |
| --- | --- |
| Context | Factory, its users and external systems |
| Container | The programs and databases of Factory |
| Component | The parts inside one container. Draw it only when it helps. |

The code is the fourth level. Do not draw it.

## Change a diagram

A person may have edited it in draw.io, so start from the SVG and keep their changes:

```text
draw.io -x -f xml -u -o <name>.drawio docs/diagrams/<name>.drawio.svg
```

Edit that file, then export and check it as above. When most of it changes, describe it again from the start.

## draw.io is missing

Ask the user to install it: `winget install JGraph.Draw`. Do not use Mermaid or a text drawing instead.
