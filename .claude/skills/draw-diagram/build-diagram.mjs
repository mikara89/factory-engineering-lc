// Turns a short JSON description into a draw.io file, so that all diagrams have the same style.
// Usage: node build-diagram.mjs <description.json> <result.drawio>
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const COLORS = {
  // For C4 diagrams
  person: { fill: "#08427b", line: "#052e56", text: "#ffffff" },
  system: { fill: "#1168bd", line: "#0b4884", text: "#ffffff" },
  container: { fill: "#2e75b6", line: "#1f4e79", text: "#ffffff" },
  component: { fill: "#c5dcf5", line: "#4a7ebb", text: "#000000" },
  external: { fill: "#666666", line: "#444444", text: "#ffffff" },
  // For other diagrams
  blue: { fill: "#dae8fc", line: "#6c8ebf", text: "#000000" },
  orange: { fill: "#ffe6cc", line: "#d79b00", text: "#000000" },
  green: { fill: "#d5e8d4", line: "#82b366", text: "#000000" },
  grey: { fill: "#f5f5f5", line: "#666666", text: "#000000" },
};
const SHAPES = {
  box: "rounded=1;arcSize=8;",
  database: "shape=cylinder3;boundedLbl=1;size=12;",
  decision: "rhombus;",
};
const ICON_SIZE = 28;
/** Icons that draw.io contains. Their paths are longer to write than a name. */
const BUILT_IN = { entra: "img/lib/azure2/other/Entra_Identity.svg" };

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "\n": "&#10;" };
const escape = (text) => text.replace(/[&<>"\n]/g, (character) => ESCAPES[character]);

function iconImage(name, color) {
  if (BUILT_IN[name]) {
    return BUILT_IN[name];
  }
  const file = new URL(`icons/${name}.svg`, import.meta.url);
  if (!existsSync(file)) {
    throw new Error(`unknown icon: ${name}. See the folder icons`);
  }
  const svg = readFileSync(file, "utf8");
  // Outline icons use currentColor. Logos have no color, so the complete image gets one.
  const colored = svg.includes("currentColor")
    ? svg.replaceAll("currentColor", color)
    : svg.replace("<svg", `<svg fill="${color}"`);
  // draw.io separates styles with ";", so the usual ";base64" is left out.
  return `data:image/svg+xml,${Buffer.from(colored).toString("base64")}`;
}

function shape({ id, text = "", style, place, parent = "1" }) {
  const { x, y, width, height } = place;
  return `<mxCell id="${id}" value="${escape(text)}" style="${style}html=0;" vertex="1" parent="${parent}">
  <mxGeometry x="${x}" y="${y}" width="${width}" height="${height}" as="geometry"/></mxCell>`;
}

/** The icon and the lines of text, from top to bottom. */
function boxContent({ icon, title, kind, text }) {
  const lines = (value) => value.split("\n").length;
  return [
    ...(icon ? [{ part: "icon", icon, height: ICON_SIZE + 4 }] : []),
    { part: "title", text: title, size: 15, bold: 1, height: lines(title) * 19 + 2 },
    ...(kind ? [{ part: "kind", text: kind, size: 11, bold: 0, height: 20 }] : []),
    ...(text ? [{ part: "text", text, size: 12, bold: 0, height: lines(text) * 15 }] : []),
  ];
}

function drawBox(box) {
  const { id, x, y, width = 220, height = 150, shape: form = "box", color = "blue" } = box;
  const { fill, line, text: textColor } = COLORS[color];
  const content = boxContent(box);
  const contentHeight = content.reduce((sum, part) => sum + part.height, 0);
  let top = (height - contentHeight) / 2 + (form === "database" ? 8 : 0);
  const cells = [
    shape({ id, style: `${SHAPES[form]}fillColor=${fill};strokeColor=${line};`, place: { x, y, width, height } }),
  ];
  for (const part of content) {
    const isIcon = part.part === "icon";
    const style = isIcon
      ? `shape=image;imageAspect=1;image=${iconImage(part.icon, textColor)};`
      : `text;align=center;verticalAlign=top;spacing=0;fontSize=${part.size};fontStyle=${part.bold};fontColor=${textColor};`;
    const place = isIcon
      ? { x: (width - ICON_SIZE) / 2, y: top, width: ICON_SIZE, height: ICON_SIZE }
      : { x: 0, y: top, width, height: part.height };
    cells.push(shape({ id: `${id}-${part.part}`, text: part.text, style, place, parent: id }));
    top += part.height;
  }
  return cells.join("\n");
}

const GROUP_STYLE =
  "dashed=1;fillColor=none;strokeColor=#444444;fontColor=#333333;verticalAlign=bottom;align=left;spacingLeft=10;spacingBottom=6;fontSize=13;fontStyle=1;";

const drawGroup = ({ title, ...place }, index) =>
  shape({ id: `group-${index}`, text: title, style: GROUP_STYLE, place });

/** `out` and `in` are places on the edge of a box: [0, 0] is top left, and [1, 1] is bottom right. */
function drawArrow({ from, to, text = "", out, in: into, via = [], textAt = 0 }, index) {
  const exit = out ? `exitX=${out[0]};exitY=${out[1]};exitPerimeter=0;` : "";
  const entry = into ? `entryX=${into[0]};entryY=${into[1]};entryPerimeter=0;` : "";
  const style = `edgeStyle=orthogonalEdgeStyle;html=0;fontSize=12;labelBackgroundColor=#ffffff;strokeColor=#333333;${exit}${entry}`;
  const points = via.map(([x, y]) => `<mxPoint x="${x}" y="${y}"/>`).join("");
  return `<mxCell id="arrow-${index}" value="${escape(text)}" style="${style}" edge="1" parent="1" source="${from}" target="${to}">
  <mxGeometry x="${textAt}" relative="1" as="geometry"><Array as="points">${points}</Array></mxGeometry></mxCell>`;
}

function checkArrows({ boxes, arrows = [] }) {
  const ids = new Set(boxes.map((box) => box.id));
  const unknown = arrows.flatMap(({ from, to }) => [from, to]).filter((id) => !ids.has(id));
  if (unknown.length > 0) {
    throw new Error(`an arrow uses an unknown box: ${unknown.join(", ")}`);
  }
}

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error("Usage: node build-diagram.mjs <description.json> <result.drawio>");
  process.exit(2);
}
const diagram = JSON.parse(readFileSync(input, "utf8"));
checkArrows(diagram);
const { name, groups = [], boxes, arrows = [] } = diagram;
const cells = [...groups.map(drawGroup), ...boxes.map(drawBox), ...arrows.map(drawArrow)].join("\n");
writeFileSync(
  output,
  `<mxfile><diagram id="${name}" name="${name}"><mxGraphModel page="0" background="#ffffff"><root>
<mxCell id="0"/><mxCell id="1" parent="0"/>
${cells}
</root></mxGraphModel></diagram></mxfile>
`,
);
