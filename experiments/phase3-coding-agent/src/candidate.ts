// Turns the untrusted files of a container into one local commit. Git hooks do not run, and the working folder is not used.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CollectedFile } from "./container.js";

export class Refused extends Error {}

const AUTHOR = {
  GIT_AUTHOR_NAME: "Factory", GIT_AUTHOR_EMAIL: "factory@example.invalid",
  GIT_COMMITTER_NAME: "Factory", GIT_COMMITTER_EMAIL: "factory@example.invalid",
};
// Low-level commands also run hooks, for example `reference-transaction` for a new branch.
const NO_HOOKS = ["-c", "core.hooksPath=/dev/null"];
const git = (repository: string, args: string[], input?: Buffer | string, env = {}): Buffer =>
  execFileSync("git", ["-C", repository, ...NO_HOOKS, ...args], { input, env: { ...process.env, ...env }, maxBuffer: 50_000_000, stdio: ["pipe", "pipe", "pipe"] });
const text = (value: Buffer): string => value.toString("utf8").trim();

export const archiveOf = (repository: string, commit: string): Buffer => git(repository, ["archive", "--format=tar", commit]);

interface Entry {
  readonly mode: string;
  readonly blob: string;
}
function entriesOf(repository: string, commit: string): Map<string, Entry> {
  const lines = git(repository, ["ls-tree", "-r", "-z", commit]).toString("utf8").split("\0").filter(Boolean);
  return new Map(lines.map((line) => {
    const [facts = "", path = ""] = line.split("\t");
    const [mode = "", , blob = ""] = facts.split(" ");
    return [path, { mode, blob }];
  }));
}

export interface Change {
  readonly path: string;
  /** Undefined when the file was deleted. */
  readonly entry?: Entry;
}

/** One change outside the allowed paths refuses the complete result. */
export function changesOf(repository: string, base: string, files: readonly CollectedFile[], allowed: RegExp): Change[] {
  const before = entriesOf(repository, base);
  const changes: Change[] = [];
  const seen = new Set<string>();
  for (const { base64, kind, path } of files) {
    seen.add(path);
    if (kind === "other") throw new Refused(`not a normal file: ${path}`);
    const mode = kind === "executable" ? "100755" : "100644";
    const blob = text(git(repository, ["hash-object", "--stdin"], Buffer.from(base64, "base64")));
    const old = before.get(path);
    if (old?.blob === blob && old.mode === mode) continue;
    if (!allowed.test(path)) throw new Refused(`outside the allowed paths: ${path}`);
    if (mode !== (old?.mode ?? "100644")) throw new Refused(`changed permissions: ${path}`);
    git(repository, ["hash-object", "-w", "--stdin"], Buffer.from(base64, "base64"));
    changes.push({ path, entry: { mode, blob } });
  }
  for (const path of before.keys()) {
    if (seen.has(path)) continue;
    if (!allowed.test(path)) throw new Refused(`deleted outside the allowed paths: ${path}`);
    changes.push({ path });
  }
  if (changes.length === 0) throw new Refused("no change");
  return changes;
}

/** Creates the branch only when it does not exist, so an attempt cannot have two candidates. */
export function commitChanges(repository: string, base: string, branch: string, changes: readonly Change[], message: string): string {
  const folder = mkdtempSync(join(tmpdir(), "factory-index-"));
  const env = { ...AUTHOR, GIT_INDEX_FILE: join(folder, "index") };
  try {
    git(repository, ["read-tree", base], undefined, env);
    const lines = changes.map(({ entry, path }) => `${entry?.mode ?? "0"} ${entry?.blob ?? "0".repeat(40)}\t${path}\0`);
    git(repository, ["update-index", "-z", "--index-info"], lines.join(""), env);
    const tree = text(git(repository, ["write-tree"], undefined, env));
    const commit = text(git(repository, ["commit-tree", tree, "-p", base, "-F", "-"], message, env));
    git(repository, ["update-ref", `refs/heads/${branch}`, commit, "0".repeat(40)]);
    return commit;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
export function branchCommit(repository: string, branch: string): string | undefined {
  try {
    return text(git(repository, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`]));
  } catch {
    return undefined;
  }
}
