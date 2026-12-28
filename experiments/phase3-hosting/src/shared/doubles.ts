// Deterministic doubles for several processes. The item id travels through the request, summary and diff.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { Authority } from "./rules.js";
import type { Ports } from "./workflow.js";

export interface Scenario {
  coderMs?: number;
  /** The first coder call blocks its whole process, so the worker looks dead and later wakes up. */
  freezeMs?: number;
  /** The coder fails this many times before it succeeds. */
  coderFailures?: number;
  testRun?: "missing";
  /** Kill the worker once, after the remote accepted the publication. */
  crashAfterCreate?: boolean;
}
export const authority: Authority = { owner: ["implementation", "publication"] };
const world = () => process.env.FACTORY_WORLD ?? ".world";
const lines = <T>(name: string): T[] => {
  const file = join(world(), name);
  return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as T) : [];
};
export function writeScenario(item: string, scenario: Scenario): void {
  mkdirSync(world(), { recursive: true });
  writeFileSync(join(world(), `${item}.json`), JSON.stringify(scenario));
}
const scenarioOf = (item: string) => JSON.parse(readFileSync(join(world(), `${item}.json`), "utf8")) as Scenario;
export const callsOf = (item: string) => lines<{ role: string; pid: number }>(`${item}.calls`);
export const publicationsOf = (item: string) => lines<{ key: string; id: string }>(`${item}.remote`);
const add = (name: string, value: unknown) => appendFileSync(join(world(), name), `${JSON.stringify(value)}\n`);

export function ports(): Ports {
  const called = (item: string, role: string) => add(`${item}.calls`, { role, pid: process.pid });
  const itemOf = (diff: string) => (diff.split("\n")[0] ?? "").slice(2);
  return {
    authority,
    workers: {
      async analyst({ request }) {
        called(request, "analyst");
        return { recommendation: "implement", summary: request, criteria: ["done"] };
      },
      async coder({ requirements: { summary: item } }) {
        const scenario = scenarioOf(item);
        const earlier = callsOf(item).filter((c) => c.role === "coder").length;
        called(item, "coder");
        if (scenario.freezeMs && earlier === 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, scenario.freezeMs);
        await sleep(scenario.coderMs ?? 0);
        if (earlier < (scenario.coderFailures ?? 0)) throw new Error("coder unavailable");
        // A real coder gives another result each time. This makes a second writer visible.
        return { diff: `+ ${item}\n+ run ${earlier + 1}` };
      },
      async testRunner({ candidate, subject }) {
        const item = itemOf(candidate.diff);
        called(item, "testRunner");
        return scenarioOf(item).testRun === "missing" ? undefined : { subject, exitCode: 0 };
      },
      async qa({ requirements }) {
        called(requirements.summary, "qa");
        return { outcome: "pass", checkedCriteria: requirements.criteria };
      },
      async judge({ requirements }) {
        called(requirements.summary, "judge");
        return { verdict: "ready", reason: "evidence" };
      },
    },
    remote: {
      // The key is unique for a candidate, so it is searched in all files that the item can own.
      find: async (key) => lines<{ key: string; id: string }>("remote.all").find((p) => p.key === key)?.id,
      async create(key, diff) {
        const item = itemOf(diff);
        const id = `draft-${process.pid}-${Date.now()}`;
        add("remote.all", { key, id });
        add(`${item}.remote`, { key, id });
        if (scenarioOf(item).crashAfterCreate) {
          writeScenario(item, {});
          process.kill(process.pid, "SIGKILL");
        }
        return id;
      },
    },
  };
}
