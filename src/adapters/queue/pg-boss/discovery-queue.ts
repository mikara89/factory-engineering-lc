import type pg from "pg";
import { type JobWithMetadata, PgBoss } from "pg-boss";

const QUEUE = "discovery";
const FINAL_FAILURES = "discovery-failed";
const YEAR_SECONDS = 365 * 24 * 60 * 60;
/** Longer than the longest model call: 60 seconds and one repeat. */
const STOP_TIMEOUT_MS = 130_000;
export const MAX_ATTEMPTS = 3;

interface Work {
  item: string;
}
export interface WorkHandler {
  work(itemId: string, stop: AbortSignal): Promise<void>;
  /** After the last attempt. Also called when every worker that took the job was killed. */
  giveUp(itemId: string): Promise<void>;
}

/** Background work on items. The queue repeats failed work and gives the work of a dead worker to another one. */
export class DiscoveryQueue {
  readonly #boss: PgBoss;

  constructor(url: string) {
    this.#boss = new PgBoss({ connectionString: url, superviseIntervalSeconds: 5, monitorIntervalSeconds: 5 });
    this.#boss.on("error", (error) => console.error("queue:", error.message));
  }

  async start(): Promise<void> {
    await this.#boss.start();
    await this.#boss.createQueue(FINAL_FAILURES);
    await this.#boss.createQueue(QUEUE, {
      policy: "singleton", // one active job for each item
      retryLimit: MAX_ATTEMPTS - 1,
      retryDelay: 2,
      heartbeatSeconds: 10, // a worker without a heartbeat loses its job
      expireInSeconds: 900,
      retentionSeconds: YEAR_SECONDS, // keep waiting jobs when no worker runs for a long time
      deadLetter: FINAL_FAILURES,
    });
  }

  /** Joins the transaction of the client, so a change and its work are saved together. */
  async add(itemId: string, client: pg.PoolClient): Promise<void> {
    const executeSql = (text: string, values?: unknown[]) => client.query(text, values);
    await this.#boss.send(QUEUE, { item: itemId } satisfies Work, { singletonKey: itemId, db: { executeSql } });
  }

  async process(handler: WorkHandler): Promise<void> {
    const options = { includeMetadata: true, localConcurrency: 4, pollingIntervalSeconds: 0.5 } as const;
    await this.#boss.work(QUEUE, options, async ([job]: JobWithMetadata<Work>[]) => {
      if (job) {
        await handler.work(job.data.item, job.signal);
      }
    });
    await this.#boss.work(FINAL_FAILURES, async ([job]: { data: Work }[]) => {
      if (job) {
        await handler.giveUp(job.data.item);
      }
    });
  }

  /** Takes no new work and lets the running work finish. */
  async stop(): Promise<void> {
    await this.#boss.stop({ graceful: true, timeout: STOP_TIMEOUT_MS });
  }
}
