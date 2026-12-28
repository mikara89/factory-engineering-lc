// Connects the Discovery workflow to PostgreSQL and the queue.
import { Command } from "@langchain/langgraph";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import type pg from "pg";
import { type JobWithMetadata, PgBoss } from "pg-boss";
import type { Analyst } from "../discovery/analyst.js";
import { readAttempt } from "../discovery/attempt.js";
import { buildDiscovery, event } from "../discovery/workflow.js";
import { openDatabase } from "./database.js";

const QUEUE = "discovery";
const FAILED = "discovery-failed";
export const ATTEMPTS = 3;
/** Longer than the longest model call: 60 seconds and one repeat. */
const STOP_TIMEOUT_MS = 130_000;
const YEAR = 365 * 24 * 60 * 60;
interface Work {
  item: string;
}

export async function openEngine(url: string, analyst: Analyst) {
  // Requests can be private. External tracing needs owner approval.
  process.env.LANGSMITH_TRACING = "false";
  process.env.LANGCHAIN_TRACING_V2 = "false";
  const db = openDatabase(url);
  const saver = new PostgresSaver(db.pool, undefined, { schema: "langgraph" });
  const graph = buildDiscovery(analyst, saver);
  const boss = new PgBoss({ connectionString: url, superviseIntervalSeconds: 5, monitorIntervalSeconds: 5 });
  boss.on("error", (error) => console.error("queue:", error.message));

  // Several processes can start at the same time on an empty database.
  await db.exclusive("factory-setup", async () => {
    await db.createTables();
    await saver.setup();
    await boss.start();
    await boss.createQueue(FAILED);
    await boss.createQueue(QUEUE, {
      policy: "singleton", // one active job for each item
      retryLimit: ATTEMPTS - 1,
      retryDelay: 2,
      heartbeatSeconds: 10, // a worker without a heartbeat loses its job
      expireInSeconds: 900,
      retentionSeconds: YEAR, // keep waiting jobs when no worker runs for a long time
      deadLetter: FAILED,
    });
  });

  const config = (item: string) => ({ configurable: { thread_id: item }, durability: "sync" as const });
  const read = async (item: string) => readAttempt(item, await graph.getState(config(item)));

  /** Continues until a person must decide. Safe to repeat. */
  const advance = async (item: string, signal: AbortSignal): Promise<void> => {
    const options = { ...config(item), signal };
    for (;;) {
      signal.throwIfAborted();
      const current = await read(item);
      if (!current) {
        const row = await db.item(item);
        if (!row) return;
        await graph.invoke({ request: row.request, events: [event("requested", row.owner)] }, options);
      } else if (current.attempt.status === "interrupted") await graph.invoke(null, options);
      else if (current.pause?.kind === "decision") {
        const decision = await db.decision(item, current.pause.version);
        if (!decision) return;
        await graph.invoke(new Command({ resume: decision }), options);
      } else if (current.pause?.kind === "analysis-failed") {
        await graph.invoke(new Command({ resume: true }), options);
      } else return;
      // The workflow reports a failed analysis as a pause. The queue must count it as a failed attempt.
      const after = await read(item);
      if (after?.pause?.kind === "analysis-failed") throw new Error(after.pause.why);
      if (after?.attempt.events.at(-1)?.type === "decision-rejected") throw new Error("a saved decision was rejected");
    }
  };

  const run = async (job: JobWithMetadata<Work>): Promise<void> => {
    const { item } = job.data;
    const isCancelled = async () => Boolean((await db.item(item))?.cancelled_at);
    if ((await isCancelled()) || (await db.item(item))?.work !== "pending") return;
    const cancelled = new AbortController();
    const timer = setInterval(() => {
      isCancelled().then(
        (yes) => yes && cancelled.abort(),
        () => {},
      );
    }, 500);
    try {
      const signal = AbortSignal.any([cancelled.signal, job.signal]);
      const work = async (lost: AbortSignal) => {
        const stop = AbortSignal.any([lost, signal]);
        await advance(item, stop);
        stop.throwIfAborted();
        await db.pool.query("UPDATE factory.items SET work = 'idle' WHERE id = $1 AND work = 'pending'", [item]);
      };
      await db.exclusive(item, work, signal);
    } catch (error) {
      if (!cancelled.signal.aborted) throw error;
    } finally {
      clearInterval(timer);
    }
  };

  return {
    db,
    read,
    /** Joins the transaction of the caller, so a change and its work are saved together. */
    async enqueue(client: pg.PoolClient, work: Work): Promise<void> {
      const executeSql = (text: string, values?: unknown[]) => client.query(text, values);
      await boss.send(QUEUE, work, { singletonKey: work.item, db: { executeSql } });
    },
    async work(): Promise<void> {
      await boss.work(
        QUEUE,
        { includeMetadata: true, localConcurrency: 4, pollingIntervalSeconds: 0.5 },
        async ([job]: JobWithMetadata<Work>[]) => {
          if (job) await run(job);
        },
      );
      // Also reached when every worker that took the job was killed.
      await boss.work(FAILED, async ([job]: { data: Work }[]) => {
        const why = `the work stopped after ${ATTEMPTS} attempts`;
        if (job)
          await db.pool.query(
            "UPDATE factory.items SET work = 'failed', problem = $2 WHERE id = $1 AND work = 'pending'",
            [job.data.item, why],
          );
      });
    },
    /** Takes no new work and lets the running work finish. */
    async close(): Promise<void> {
      await boss.stop({ graceful: true, timeout: STOP_TIMEOUT_MS });
      await db.close();
    },
  };
}
export type Engine = Awaited<ReturnType<typeof openEngine>>;
