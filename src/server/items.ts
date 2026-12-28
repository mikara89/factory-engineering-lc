// What a signed-in user can do with an item. The user always comes from the sign-in, not from the request.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import type { Attempt } from "../discovery/attempt.js";
import { checkDecision, type Decision } from "../discovery/rules.js";
import type { Item } from "./database.js";
import type { Engine } from "./engine.js";

export class NotFound extends Error {}
export class Conflict extends Error {}

export type ItemStatus = Exclude<Attempt["status"], "interrupted"> | "working" | "failed" | "cancelled";
export interface ItemView extends Omit<Attempt, "status"> {
  status: ItemStatus;
  createdAt: Date;
  cancelledAt?: Date;
  problem?: string;
}

function statusOf(item: Item, attempt: Attempt | undefined): ItemStatus {
  if (item.cancelled_at) return "cancelled";
  if (item.work === "pending") return "working";
  if (!attempt || attempt.status === "interrupted") return "failed";
  if (item.work === "failed" && attempt.status !== "analysis-failed") return "failed";
  return attempt.status;
}

export function openItems(engine: Engine) {
  const { db } = engine;
  const view = async (item: Item): Promise<ItemView> => {
    const attempt = (await engine.read(item.id))?.attempt;
    const status = statusOf(item, attempt);
    return {
      id: item.id,
      status,
      request: item.request,
      createdAt: item.created_at,
      ...(item.cancelled_at && { cancelledAt: item.cancelled_at }),
      ...(status === "failed" && item.problem && { problem: item.problem }),
      versions: attempt?.versions ?? [],
      events: attempt?.events ?? [],
    };
  };
  /** Another user's item looks the same as an item that does not exist. */
  const own = async (client: pg.Pool | pg.PoolClient, user: string, id: string, lock = ""): Promise<Item> => {
    const sql = `SELECT * FROM factory.items WHERE id = $1 AND owner = $2 ${lock}`;
    const { rows } = await client.query<Item>(sql, [id, user]);
    if (!rows[0]) throw new NotFound("item not found");
    return rows[0];
  };
  // The database accepts several spellings of an id. The saved work does not, so only the saved id is used.
  /** The row lock puts decisions, cancel and retry of one item in order. */
  const change = async (user: string, id: string, work: (client: pg.PoolClient, item: Item) => Promise<void>) => {
    await db.transaction(async (client) => work(client, await own(client, user, id, "FOR UPDATE")));
    return view(await own(db.pool, user, id));
  };

  /** One job for each item: call this only under the row lock, and never for pending work. */
  const request = async (client: pg.PoolClient, item: Item) => {
    await client.query("UPDATE factory.items SET work = 'pending', problem = NULL WHERE id = $1", [item.id]);
    await engine.enqueue(client, { item: item.id });
  };

  return {
    async create(user: string, text: string): Promise<ItemView> {
      const id = randomUUID();
      await db.transaction(async (client) => {
        await client.query("INSERT INTO factory.items (id, owner, request) VALUES ($1, $2, $3)", [id, user, text]);
        await engine.enqueue(client, { item: id });
      });
      return view(await own(db.pool, user, id));
    },
    /** The newest 50. */
    async list(user: string): Promise<Pick<ItemView, "id" | "status" | "request" | "createdAt">[]> {
      const sql = "SELECT * FROM factory.items WHERE owner = $1 ORDER BY created_at DESC LIMIT 50";
      const { rows } = await db.pool.query<Item>(sql, [user]);
      const views = await Promise.all(rows.map(view));
      return views.map(({ id, status, request, createdAt }) => ({ id, status, request, createdAt }));
    },
    view: async (user: string, id: string) => view(await own(db.pool, user, id)),

    decide: (user: string, id: string, input: Omit<Decision, "actor">) =>
      change(user, id, async (client, item) => {
        if (item.cancelled_at) throw new Conflict("the item is cancelled");
        if (item.work === "pending") throw new Conflict("Factory works on the item. Try again later");
        const current = await engine.read(item.id);
        const version = current?.attempt.versions.at(-1);
        if (current?.pause?.kind !== "decision" || !version)
          throw new Conflict("the item does not wait for a decision");
        const check = checkDecision({ ...input, actor: user }, version);
        if (!check.ok) throw new Conflict(check.why);
        const { action, actor, comment } = check.decision;
        const { rowCount } = await client.query(
          "INSERT INTO factory.decisions (item, version, action, actor, comment) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING",
          [item.id, version.version, action, actor, comment],
        );
        if (rowCount === 0) throw new Conflict(`version ${version.version} already has a decision`);
        await request(client, item);
      }),

    cancel: (user: string, id: string) =>
      change(user, id, async (client, item) => {
        if (item.cancelled_at) return;
        const attempt = (await engine.read(item.id))?.attempt;
        const decided = await db.decision(item.id, attempt?.versions.length ?? 0);
        if (
          attempt?.status === "approved" ||
          attempt?.status === "declined" ||
          (decided && decided.action !== "change")
        )
          throw new Conflict("the item already has a final decision");
        await client.query("UPDATE factory.items SET cancelled_at = now() WHERE id = $1", [item.id]);
      }),

    retry: (user: string, id: string) =>
      change(user, id, async (client, item) => {
        const { status } = await view(item);
        if (status !== "failed" && status !== "analysis-failed") throw new Conflict(`nothing to retry: ${status}`);
        await request(client, item);
      }),
  };
}
export type Items = ReturnType<typeof openItems>;
