// The Factory tables. pg-boss and LangGraph manage their own schemas.
import { setTimeout as sleep } from "node:timers/promises";
import pg from "pg";

export interface Item {
  id: string;
  owner: string;
  request: string;
  created_at: Date;
  cancelled_at: Date | null;
  /** `pending`: a worker must act, and one job exists. `idle`: nothing to do. `failed`: the last attempt failed. */
  work: "pending" | "idle" | "failed";
  /** Why the work failed. */
  problem: string | null;
}
export interface StoredDecision {
  version: number;
  action: "approve" | "change" | "decline";
  actor: string;
  comment: string;
}

const TABLES = `
CREATE SCHEMA IF NOT EXISTS factory;
CREATE TABLE IF NOT EXISTS factory.items (
  id uuid PRIMARY KEY,
  owner text NOT NULL,
  request text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  work text NOT NULL DEFAULT 'pending' CHECK (work IN ('pending', 'idle', 'failed')),
  problem text
);
CREATE INDEX IF NOT EXISTS items_owner ON factory.items (owner, created_at DESC);
-- The key allows one decision for each version.
CREATE TABLE IF NOT EXISTS factory.decisions (
  item uuid NOT NULL REFERENCES factory.items (id),
  version integer NOT NULL,
  action text NOT NULL,
  actor text NOT NULL,
  comment text NOT NULL,
  decided_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (item, version)
);`;

/** A request must fail in the end when the database does not answer. */
const TIMEOUTS = { connectionTimeoutMillis: 10_000, statement_timeout: 30_000, query_timeout: 35_000 };

export function openDatabase(url: string) {
  const pool = new pg.Pool({ connectionString: url, max: 10, ...TIMEOUTS });
  // A transaction also reads through the first pool. With one pool, many transactions could wait for each other forever.
  const writers = new pg.Pool({ connectionString: url, max: 5, ...TIMEOUTS });
  const report = (error: Error) => console.error("database connection lost:", error.message);
  for (const p of [pool, writers]) {
    p.on("error", report);
    // The pool only watches unused connections. Without this, a loss during a query stops the process.
    p.on("connect", (client) => client.on("error", report));
  }

  const transaction = async <T>(work: (client: pg.PoolClient) => Promise<T>): Promise<T> => {
    const client = await writers.connect();
    let broken: Error | undefined;
    try {
      await client.query("BEGIN");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch((e: Error) => {
        broken = e;
      });
      throw error;
    } finally {
      client.release(broken);
    }
  };

  return {
    pool,
    transaction,
    close: async () => {
      await Promise.all([pool.end(), writers.end()]);
    },
    createTables: () => pool.query(TABLES),
    /**
     * One writer for each key, across processes. Waits while another process holds the key.
     * PostgreSQL releases the lock when the connection ends. The signal then stops the work.
     */
    async exclusive(key: string, work: (lost: AbortSignal) => Promise<void>, signal?: AbortSignal): Promise<void> {
      const client = new pg.Client({ connectionString: url, keepAlive: true, connectionTimeoutMillis: 10_000 });
      const lost = new AbortController();
      const stop = () => lost.abort(new Error("the item lock was lost"));
      client.on("error", stop);
      client.on("end", stop);
      await client.connect();
      try {
        const sql = "SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS ok";
        while (!(await client.query<{ ok: boolean }>(sql, [key])).rows[0]?.ok) {
          signal?.throwIfAborted();
          await sleep(1000);
        }
        await work(lost.signal);
      } finally {
        client.off("end", stop);
        await client.end().catch(() => {});
      }
    },
    async item(id: string): Promise<Item | undefined> {
      return (await pool.query<Item>("SELECT * FROM factory.items WHERE id = $1", [id])).rows[0];
    },
    async decision(item: string, version: number): Promise<StoredDecision | undefined> {
      const sql = "SELECT version, action, actor, comment FROM factory.decisions WHERE item = $1 AND version = $2";
      return (await pool.query<StoredDecision>(sql, [item, version])).rows[0];
    },
  };
}
export type Database = ReturnType<typeof openDatabase>;
