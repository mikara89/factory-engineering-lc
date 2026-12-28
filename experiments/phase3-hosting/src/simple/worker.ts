import { type JobWithMetadata, PgBoss } from "pg-boss";
import { openEngine } from "../shared/engine.js";
import type { Approval } from "../shared/rules.js";
import { BOSS, QUEUE } from "./queue.js";

const url = process.env.FACTORY_URL ?? "";
const engine = await openEngine(url);
const boss = new PgBoss({ connectionString: url, ...BOSS });
boss.on("error", console.error);
await boss.start();

await boss.work(
  QUEUE,
  { localConcurrency: 4, includeMetadata: true, pollingIntervalSeconds: 0.5 },
  async ([job]: JobWithMetadata<{ item: string; approval?: Approval }>[]) => {
    if (!job) return;
    const { item, approval } = job.data;
    const cancelled = async () => (await engine.pool.query("SELECT cancelled FROM items WHERE id = $1", [item])).rows[0]?.cancelled as boolean;
    if (await cancelled()) return;
    const stop = new AbortController();
    const timer = setInterval(() => void cancelled().then((c) => c && stop.abort(), () => {}), 300);
    try {
      const done = await engine.exclusive(item, async () => { await engine.advance(item, approval, AbortSignal.any([stop.signal, job.signal])); });
      // A frozen worker can still hold the item. Waiting for it is not a failed attempt.
      if (!done) await boss.send(QUEUE, job.data, { singletonKey: item, startAfter: 5 });
    } catch (error) {
      if (stop.signal.aborted) return;
      if (job.retryCount >= job.retryLimit) await engine.pool.query("UPDATE items SET error = $2 WHERE id = $1", [item, String(error)]);
      throw error;
    } finally {
      clearInterval(timer);
    }
  },
);
console.log("ready");
