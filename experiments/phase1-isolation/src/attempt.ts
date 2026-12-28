import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { acceptCandidate, digest, type CaseResult, type Evidence, type Files } from "./rules.js";
import { runIsolated } from "./sandbox.js";

/** The disposable test repository. The defect truncates instead of rounding. */
export const REPOSITORY: Files = {
  "package.json": '{ "type": "module" }\n',
  "src/money.js": "export const round = (x) => Math.trunc(x * 100) / 100;\n",
};
/** Independent verification inputs. They stay in the Factory process. Containers get only the input values. */
export const CASES = [
  { input: 1.005, expected: 1.01 }, { input: 2.344, expected: 2.34 }, { input: 2.349, expected: 2.35 }, { input: 0, expected: 0 },
];

// Writes the files, runs the coder script, and returns every regular file as data.
const codingProgram = `
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
const { files, coder } = JSON.parse(readFileSync(0, "utf8"));
for (const [p, text] of Object.entries(files)) { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); }
writeFileSync("/tmp/coder.mjs", coder);
const run = spawnSync("node", ["/tmp/coder.mjs"], { encoding: "utf8" });
const out = {};
for (const e of readdirSync("/work", { recursive: true, withFileTypes: true }))
  if (e.isFile()) { const p = join(e.parentPath, e.name); out[relative("/work", p)] = readFileSync(p, "utf8"); }
console.log(JSON.stringify({ files: out, log: run.stdout }));
process.exitCode = run.status ?? 1;
`;
// Returns only what the candidate computed. It does not know what is correct.
const verificationProgram = `
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
const { files, inputs } = JSON.parse(readFileSync(0, "utf8"));
for (const [p, text] of Object.entries(files)) { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); }
const { round } = await import("/work/src/money.js");
console.log(JSON.stringify(inputs.map((x) => round(x))));
`;

const parse = (text: string): unknown => { try { return JSON.parse(text); } catch { return undefined; } };

/** Applies accepted files to a new local repository. Git gives the diff, not the coder. */
function gitDiff(files: Files): { baseCommit: string; diff: string } {
  const dir = mkdtempSync(join(tmpdir(), "factory-repo-"));
  const git = (...args: string[]) => execFileSync("git", [
    "-c", "user.name=factory", "-c", "user.email=factory@example.invalid", "-c", "core.hooksPath=/dev/null",
    "-c", "core.autocrlf=false", "-c", "commit.gpgsign=false", ...args,
  ], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z" } });
  const write = (all: Files) => {
    for (const [p, text] of Object.entries(all)) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), text); }
  };
  try {
    git("init", "--quiet", "--initial-branch=main");
    write(REPOSITORY);
    git("add", "--all"); git("commit", "--quiet", "--message", "Base");
    for (const p of Object.keys(REPOSITORY)) if (!Object.hasOwn(files, p)) rmSync(join(dir, p));
    write(files);
    git("add", "--all");
    return { baseCommit: git("rev-parse", "HEAD").trim(), diff: git("diff", "--cached", "--no-ext-diff", "--no-textconv", "HEAD") };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export type Result = { rejected: string; log?: string } | { evidence: Evidence; log: string };

export async function runAttempt(attempt: string, coder: string): Promise<Result> {
  const coded = await runIsolated({ attempt, role: "coding", program: codingProgram, input: { files: REPOSITORY, coder } });
  if (coded.execution.exitCode !== 0) return { rejected: "coding did not finish" };
  const output = parse(coded.stdout) as { files?: unknown; log?: unknown } | undefined;
  const log = String(output?.log ?? "");
  const candidate = acceptCandidate(REPOSITORY, output?.files);
  if (!candidate.ok) return { rejected: candidate.why, log };
  const { baseCommit, diff } = gitDiff(candidate.files);

  const inputs = CASES.map((c) => c.input);
  const checked = await runIsolated({ attempt, role: "verification", program: verificationProgram, input: { files: candidate.files, inputs } });
  const actual = parse(checked.stdout);
  const values: unknown[] = Array.isArray(actual) && actual.length === CASES.length ? actual : [];
  const cases: CaseResult[] = CASES.map((c, i) => ({ ...c, actual: values[i] ?? null, pass: values[i] === c.expected }));
  return {
    log,
    evidence: {
      attempt, baseCommit, coding: coded.execution, diff, verification: checked.execution,
      verifiedDiff: digest(diff), verificationInputs: digest(CASES), cases,
    },
  };
}
export const runCoder = (attempt: string, coder: string, options: { timeoutSeconds?: number; unsafeNetwork?: string; unsafeArgs?: string[] } = {}) =>
  runIsolated({ attempt, role: "coding", program: codingProgram, input: { files: REPOSITORY, coder }, ...options });
