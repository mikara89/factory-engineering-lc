// Finds broken links, and issues or commits without a link, in the given Markdown files.
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const TIMEOUT_MS = 10_000;

const CODE_BLOCK = /^[ \t]*```[\s\S]*?^[ \t]*```/gm;
const LINK = /\[[^\]]*\]\([^)]*\)/g;
const INLINE_CODE = /(`+)(?!`)(.*?[^`])\1(?!`)/g;

function linkTargets(markdown) {
  return [...markdown.matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1]);
}

function findMissingLinks(markdown) {
  const text = markdown
    .replace(LINK, "")
    .replace(/https?:\/\/\S+/g, "")
    // Code can contain "#1" or numbers. A commit is often written as code, so it stays.
    .replace(INLINE_CODE, (_, _ticks, code) => (/^[0-9a-f]{7,40}$/.test(code) ? code : ""));
  const issues = text.match(/(?<![\w&/])#\d+\b/g) ?? [];
  // A SHA has a digit and a letter. This leaves out normal words and numbers.
  const commits = text.match(/\b(?=[a-f]*\d)(?=\d*[a-f])[0-9a-f]{7,40}\b/g) ?? [];
  return [...issues, ...commits].map((reference) => `no link: ${reference}`);
}

/** The name that GitHub gives to a heading. */
function anchorOf(heading) {
  const text = heading.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").trim().toLowerCase();
  return text.replace(/[^\p{L}\p{N}_\- ]/gu, "").replaceAll(" ", "-");
}

function hasHeading(page, anchor) {
  const markdown = readFileSync(page, "utf8").replace(CODE_BLOCK, "");
  return [...markdown.matchAll(/^#+ (.+)$/gm)].some((match) => anchorOf(match[1]) === anchor);
}

function checkFile(page, target) {
  const [path, anchor] = decodeURIComponent(target).split("#");
  const file = path === "" ? page : resolve(dirname(page), path);
  const works = existsSync(file) && (!anchor || !file.endsWith(".md") || hasHeading(file, anchor));
  return works ? [] : [`broken link: ${target}`];
}

async function checkWebsite(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    await response.body?.cancel();
    return response.ok ? [] : [`website answered ${response.status}: ${url}`];
  } catch (error) {
    return [`website not reached (${error.name}): ${url}`];
  }
}

async function checkPage(page) {
  const markdown = readFileSync(page, "utf8").replace(CODE_BLOCK, "");
  // An example of a link, written as code, is not a link.
  const withoutExamples = markdown.replace(INLINE_CODE, (all, _ticks, code) => (code.includes("](") ? "" : all));
  const targets = [...new Set(linkTargets(withoutExamples))].filter((target) => !target.startsWith("mailto:"));
  const results = await Promise.all(
    targets.map((target) => (/^https?:/.test(target) ? checkWebsite(target) : checkFile(page, target))),
  );
  return [...findMissingLinks(markdown), ...results.flat()].map((problem) => `${page}: ${problem}`);
}

const pages = process.argv.slice(2);
if (pages.length === 0) {
  console.error("Usage: node check-links.mjs <page.md> [<page.md> ...]");
  process.exit(2);
}
const problems = (await Promise.all(pages.map(checkPage))).flat();
console.log(problems.length === 0 ? "All links work." : problems.join("\n"));
process.exitCode = problems.length === 0 ? 0 : 1;
