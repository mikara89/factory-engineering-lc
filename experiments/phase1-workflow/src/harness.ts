import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { calls, type Scenario } from "./doubles.js";
import type { Work } from "./rules.js";
import type { Pending } from "./workflow.js";

export interface Status {
  pid: number;
  next: string[];
  pending?: Pending;
  values: Work & { outcome?: string; publication?: string; events: { type: string; detail?: string }[] };
}
const cli = fileURLToPath(new URL("./cli.js", import.meta.url));

export function run(dir: string, scenario: Scenario, command: string, approval?: unknown) {
  const args = [cli, dir, JSON.stringify(scenario), command, ...(approval === undefined ? [] : [JSON.stringify(approval)])];
  const { status, stdout, stderr } = spawnSync(process.execPath, args, { encoding: "utf8", timeout: 60_000 });
  return { code: status, stderr, state: status === 0 ? (JSON.parse(stdout) as Status) : undefined };
}

export function ok(result: ReturnType<typeof run>): Status {
  if (!result.state) throw new Error(`process failed with ${result.code}: ${result.stderr}`);
  return result.state;
}

export const approve = (pending: Pending | undefined, over: Record<string, unknown> = {}) => {
  if (!pending) throw new Error("no approval is pending");
  return { ...pending, actor: "owner", decision: "approve", reason: "Reviewed", ...over };
};

/** A new temporary world directory. It is removed when the process exits. */
export function world(): string {
  const dir = mkdtempSync(join(tmpdir(), "factory-workflow-"));
  process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
export const roles = (dir: string) => calls(dir).map((c) => c.role);
export const types = (s: Status) => s.values.events.map((e) => e.type);
export const allRoles = ["analyst", "coder", "testRunner", "qa", "judge"];

/** Runs to the publication approval, one process per step. */
export function toPublication(dir: string, scenario: Scenario = {}): Status {
  const started = ok(run(dir, scenario, "start"));
  return ok(run(dir, scenario, "submit", approve(started.pending)));
}
