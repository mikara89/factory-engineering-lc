import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Step } from "./scripted-model.js";

export const git = (repository: string, ...args: string[]): string => execFileSync("git", ["-C", repository, ...args], { encoding: "utf8" }).trim();

const FILES = {
  "package.json": '{ "name": "invoice", "type": "module" }\n',
  "src/round.js": "export const round = (cents) => Math.floor(cents);\n",
  "test/round.test.js": 'import assert from "node:assert/strict";\nimport { test } from "node:test";\nimport { round } from "../src/round.js";\ntest("rounds half up", () => assert.equal(round(1.5), 2));\n',
  ".github/workflows/check.yml": "on: push\n",
};

/** A small repository with a defect, uncommitted work and a hook that must never run. */
export function createRepository(): { repository: string; base: string; hookMark: string; remove: () => void } {
  const repository = mkdtempSync(join(tmpdir(), "factory-repo-"));
  const hookMark = join(repository, "hook-ran");
  git(repository, "init", "--quiet", "--initial-branch=main");
  git(repository, "config", "core.autocrlf", "false");
  for (const [path, content] of Object.entries(FILES)) {
    mkdirSync(join(repository, path, ".."), { recursive: true });
    writeFileSync(join(repository, path), content);
  }
  git(repository, "add", "--all");
  git(repository, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "--quiet", "--message", "Start");
  for (const hook of ["pre-commit", "post-commit", "reference-transaction"]) {
    writeFileSync(join(repository, ".git/hooks", hook), `#!/bin/sh\ntouch "${hookMark.replaceAll("\\", "/")}"\n`, { mode: 0o755 });
  }
  writeFileSync(join(repository, "src/round.js"), "// work in progress of a person\n");
  return { repository, hookMark, base: git(repository, "rev-parse", "HEAD"), remove: () => rmSync(repository, { recursive: true, force: true, maxRetries: 5 }) };
}

export const run = (command: string): Step => ({ tool: "execute", args: { command } });
export const SOLUTION: Step[] = [
  run("node --test --test-reporter=tap | grep -E '^# (pass|fail)'"),
  { tool: "read_file", args: { file_path: "/work/repo/src/round.js" } },
  { tool: "edit_file", args: { file_path: "/work/repo/src/round.js", old_string: "Math.floor(cents)", new_string: "Math.round(cents)" } },
  run("node --test --test-reporter=tap | grep -E '^# (pass|fail)'"),
  "The rounding is corrected.",
];
