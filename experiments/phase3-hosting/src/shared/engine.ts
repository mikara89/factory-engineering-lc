// Used by the simple service and DBOS. Both run the graph themselves.
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { Command } from "@langchain/langgraph";
import pg from "pg";
import { ports } from "./doubles.js";
import { NotFound, type View } from "./host.js";
import type { Approval } from "./rules.js";
import { buildWorkflow, type Pending } from "./workflow.js";

export async function openEngine(url: string) {
  process.env.LANGSMITH_TRACING = "false";
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  pool.on("error", () => {});
  const saver = new PostgresSaver(pool);
  const graph = buildWorkflow(ports(), saver);
  const configOf = (item: string) => ({ configurable: { thread_id: item }, durability: "sync" as const });

  const read = async (item: string) => {
    const snapshot = await graph.getState(configOf(item));
    const pending = snapshot.tasks.flatMap((t) => t.interrupts).at(0)?.value as Pending | undefined;
    return { exists: snapshot.createdAt !== undefined, next: snapshot.next, pending, values: snapshot.values as Partial<View> & { outcome?: View["state"] } };
  };
  return {
    pool,
    async setup() {
      await saver.setup();
      await pool.query("CREATE TABLE IF NOT EXISTS items (id text PRIMARY KEY, owner text NOT NULL, cancelled boolean NOT NULL DEFAULT false, error text)");
    },
    /** Safe to repeat: an approval that was already used is ignored, and unfinished work continues. */
    async advance(item: string, approval?: Approval, signal?: AbortSignal): Promise<Pending | undefined> {
      const config = { ...configOf(item), ...(signal && { signal }) };
      const { exists, next, pending } = await read(item);
      if (!exists) await graph.invoke({ request: item }, config);
      else if (pending) {
        if (approval?.subject === pending.subject) await graph.invoke(new Command({ resume: approval }), config);
      } else if (next.length > 0) await graph.invoke(null, config);
      return (await read(item)).pending;
    },
    /** One writer for each item. PostgreSQL releases the lock when the connection ends, also after a crash. */
    async exclusive(item: string, work: () => Promise<void>): Promise<boolean> {
      const client = new pg.Client({ connectionString: url });
      client.on("error", () => {});
      await client.connect();
      try {
        const { rows } = await client.query("SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS ok", [item]);
        if (!rows[0]?.ok) return false;
        await work();
        return true;
      } finally {
        await client.end();
      }
    },
    async add(user: string, item: string) {
      await pool.query("INSERT INTO items (id, owner) VALUES ($1, $2)", [item, user]);
    },
    async own(user: string, item: string) {
      const { rows } = await pool.query("SELECT cancelled, error FROM items WHERE id = $1 AND owner = $2", [item, user]);
      if (rows.length === 0) throw new NotFound(item);
      return rows[0] as { cancelled: boolean; error: string | null };
    },
    async view(user: string, item: string): Promise<View> {
      const { cancelled, error } = await this.own(user, item);
      const { values, pending } = await read(item);
      const state = values.outcome ?? (cancelled ? "cancelled" : error ? "failed" : pending ? "waiting" : "working");
      return { state, pending, events: values.events ?? [] };
    },
    close: () => pool.end(),
  };
}
