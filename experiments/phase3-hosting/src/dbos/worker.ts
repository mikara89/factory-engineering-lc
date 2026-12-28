import { DBOS, DBOSWorkflowConflictError } from "@dbos-inc/dbos-sdk";
import { openEngine } from "../shared/engine.js";
import type { Approval } from "../shared/rules.js";
import type { Pending } from "../shared/workflow.js";

const [executorID = "worker"] = process.argv.slice(2);
const url = process.env.FACTORY_URL ?? "";
const engine = await openEngine(url);

const RETRY = { retriesAllowed: true, maxAttempts: 3, intervalSeconds: 1, backoffRate: 1 };
const DAY = 24 * 60 * 60;

/** LangGraph runs inside a step. The step can repeat, so advance() must be safe to repeat. */
async function deliver(item: string): Promise<void> {
  const once = (approval?: Approval) =>
    DBOS.runStep(async () => {
      const result: { pending?: Pending | undefined } = {};
      const signal = DBOS.stepStatus?.cancelSignal;
      const done = await engine.exclusive(item, async () => { result.pending = await engine.advance(item, approval, signal); });
      return { done, ...result };
    }, { ...RETRY, name: "advance" });
  /** DBOS can run one workflow on two workers when a frozen worker wakes up. The lock keeps one writer. */
  const step = async (approval?: Approval) => {
    let result = await once(approval);
    while (!result.done) {
      await DBOS.sleep(5000);
      result = await once(approval);
    }
    return result.pending;
  };
  try {
    let pending = await step();
    while (pending) {
      const approval = await DBOS.recv<Approval>("approval", DAY);
      if (approval) pending = await step(approval);
    }
  } catch (error) {
    // Another worker took over this item. That is not a failure of the item.
    if (error instanceof DBOSWorkflowConflictError) throw error;
    await engine.pool.query("UPDATE items SET error = $2 WHERE id = $1 AND NOT cancelled", [item, String(error)]);
    throw error;
  }
}
DBOS.registerWorkflow(deliver, { name: "deliver" });
DBOS.setConfig({ name: "factory", systemDatabaseUrl: url, executorID, applicationVersion: "1", logLevel: "error" });
await DBOS.launch();
await DBOS.registerQueue("items", { workerConcurrency: 4 });

/** Without the paid Conductor nobody detects a lost worker, so the workers watch each other. */
async function heartbeat(): Promise<void> {
  await engine.pool.query("INSERT INTO workers (id) VALUES ($1) ON CONFLICT (id) DO UPDATE SET seen = now()", [executorID]);
  const { rows } = await engine.pool.query("DELETE FROM workers WHERE seen < now() - interval '10 seconds' RETURNING id");
  if (rows.length > 0) await DBOS.recoverWorkflows(rows.map((row) => row.id as string));
}
await heartbeat();
setInterval(() => void heartbeat().catch(console.error), 2000);
console.log("ready");
