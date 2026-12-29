// A service process with a scripted analyst, for tests only. The request text selects the behavior.
import { appendFileSync, readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import type { Analyst } from "factory/discovery/ports/analyst.js";
import { runService } from "./run.js";

const log = process.env.FACTORY_TEST_LOG ?? "";
const analyst: Analyst = {
  name: "test double",
  async propose({ request, comments }) {
    const lines = readFileSync(log, "utf8").split("\n");
    const earlier = lines.filter((line) => line.endsWith(` ${request}`)).length;
    appendFileSync(log, `${process.pid} ${request}\n`);
    const amount = (name: string) => Number(new RegExp(`${name}=(\\d+)`).exec(request)?.[1] ?? 0);
    // Blocks the whole process, so the worker looks dead and later wakes up.
    if (amount("freeze") && earlier === 0) {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, amount("freeze"));
    }
    await sleep(amount("slow"));
    if (earlier < amount("fail")) {
      throw new Error("analyst unavailable");
    }
    const summary = `Run ${earlier + 1}${comments.length > 0 ? `: ${comments.join(", ")}` : ""}`;
    return { output: { recommendation: "implement", summary, criteria: ["Done"], openQuestions: [] } };
  },
};
// Windows cannot send SIGTERM to a process, so the test asks for it with a message.
process.once("message", () => {
  process.disconnect();
  process.emit("SIGTERM");
});
await runService(process.argv[2] ?? "all", async () => analyst);
