import { setTimeout as sleep } from "node:timers/promises";
import pg from "pg";
import type { ItemLock } from "../../../discovery/ports/item-lock.js";

const RETRY_MS = 1000;
/** A broken network can lose the connection without a message. Then the database frees the lock. */
const CHECK_MS = 5000;

/** PostgreSQL releases the lock when the connection ends, also after a crash. */
export class PostgresItemLock implements ItemLock {
  readonly #url: string;

  constructor(url: string) {
    this.#url = url;
  }

  async hold(id: string, signal: AbortSignal, work: (held: AbortSignal) => Promise<void>): Promise<void> {
    const client = new pg.Client({
      connectionString: this.#url,
      connectionTimeoutMillis: 10_000,
      query_timeout: CHECK_MS,
    });
    const lost = new AbortController();
    const stopWork = (): void => lost.abort(new Error("the item lock was lost"));
    client.on("error", stopWork);
    client.on("end", stopWork);
    await client.connect();
    const check = setInterval(() => client.query("SELECT 1").catch(stopWork), CHECK_MS);
    try {
      while (!(await this.#tryLock(client, id))) {
        signal.throwIfAborted();
        await sleep(RETRY_MS);
      }
      await work(AbortSignal.any([lost.signal, signal]));
    } finally {
      clearInterval(check);
      client.off("end", stopWork);
      await client.end().catch(() => {
        // The connection is already closed, so the lock is free.
      });
    }
  }

  async #tryLock(client: pg.Client, id: string): Promise<boolean> {
    const sql = "SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS locked";
    const { rows } = await client.query<{ locked: boolean }>(sql, [id]);
    return rows[0]?.locked === true;
  }
}
