import type pg from "pg";
import { type Decision, decisionSchema } from "../../../discovery/domain/decision.js";
import type { Item, WorkState } from "../../../discovery/domain/item.js";
import type { ItemChange, NewItem, UserItems, WorkItems } from "../../../discovery/ports/item-store.js";
import type { PostgresConnections } from "./postgres-connections.js";

/** Adds a job inside the transaction of the client. */
export interface WorkQueue {
  add(itemId: string, client: pg.PoolClient): Promise<void>;
}

interface ItemRow {
  id: string;
  owner: string;
  owner_name: string | null;
  request: string;
  created_at: Date;
  cancelled_at: Date | null;
  work: WorkState;
  problem: string | null;
  decision: unknown;
}

const SELECT_ITEM = `
  SELECT items.*, (
    SELECT json_strip_nulls(json_build_object(
      'actor', actor, 'actorName', actor_name, 'action', action, 'version', version, 'comment', comment))
    FROM factory.decisions WHERE item = items.id ORDER BY version DESC LIMIT 1
  ) AS decision
  FROM factory.items`;

const toItem = (row: ItemRow): Item => ({
  id: row.id,
  owner: row.owner,
  request: row.request,
  createdAt: row.created_at,
  work: row.work,
  ...(row.owner_name !== null && { ownerName: row.owner_name }),
  ...(row.cancelled_at && { cancelledAt: row.cancelled_at }),
  ...(row.problem && { problem: row.problem }),
  ...(row.decision !== null && { decision: decisionSchema.parse(row.decision) }),
});

export class PostgresItemStore implements UserItems, WorkItems {
  readonly #connections: PostgresConnections;
  readonly #queue: WorkQueue;

  constructor(connections: PostgresConnections, queue: WorkQueue) {
    this.#connections = connections;
    this.#queue = queue;
  }

  async create({ id, owner, ownerName, request }: NewItem): Promise<Item> {
    return this.#connections.transaction(async (client) => {
      const sql = "INSERT INTO factory.items (id, owner, owner_name, request) VALUES ($1, $2, $3, $4)";
      await client.query(sql, [id, owner, ownerName, request]);
      await this.#queue.add(id, client);
      const { rows } = await client.query<ItemRow>(`${SELECT_ITEM} WHERE id = $1`, [id]);
      const item = rows.map(toItem)[0];
      if (!item) {
        throw new Error("the new item was not saved");
      }
      return item;
    });
  }

  async find(owner: string, id: string): Promise<Item | undefined> {
    const sql = `${SELECT_ITEM} WHERE id = $1 AND owner = $2`;
    return (await this.#connections.shared.query<ItemRow>(sql, [id, owner])).rows.map(toItem)[0];
  }

  async list(owner: string): Promise<Item[]> {
    const sql = `${SELECT_ITEM} WHERE owner = $1 ORDER BY created_at DESC LIMIT 50`;
    return (await this.#connections.shared.query<ItemRow>(sql, [owner])).rows.map(toItem);
  }

  async change(owner: string, id: string, decide: (item: Item) => Promise<ItemChange>): Promise<Item | undefined> {
    await this.#connections.transaction(async (client) => {
      // The row lock puts all changes of one item in order.
      await client.query("SELECT 1 FROM factory.items WHERE id = $1 AND owner = $2 FOR UPDATE", [id, owner]);
      const { rows } = await client.query<ItemRow>(`${SELECT_ITEM} WHERE id = $1 AND owner = $2`, [id, owner]);
      const item = rows.map(toItem)[0];
      if (item) {
        // The database accepts several spellings of an id. The saved work does not, so only the saved id is used.
        await this.#save(client, item.id, await decide(item));
      }
    });
    return this.find(owner, id);
  }

  async load(id: string): Promise<Item | undefined> {
    return (await this.#connections.shared.query<ItemRow>(`${SELECT_ITEM} WHERE id = $1`, [id])).rows.map(toItem)[0];
  }

  async finishWork(id: string): Promise<void> {
    const sql = "UPDATE factory.items SET work = 'idle' WHERE id = $1 AND work = 'pending'";
    await this.#connections.shared.query(sql, [id]);
  }

  async failWork(id: string, problem: string): Promise<void> {
    const sql = "UPDATE factory.items SET work = 'failed', problem = $2 WHERE id = $1 AND work = 'pending'";
    await this.#connections.shared.query(sql, [id, problem]);
  }

  async #save(client: pg.PoolClient, id: string, change: ItemChange): Promise<void> {
    if (change.kind === "cancel") {
      await client.query("UPDATE factory.items SET cancelled_at = now() WHERE id = $1", [id]);
    }
    if (change.kind === "work") {
      if (change.decision) {
        await this.#saveDecision(client, id, change.decision);
      }
      await client.query("UPDATE factory.items SET work = 'pending', problem = NULL WHERE id = $1", [id]);
      await this.#queue.add(id, client);
    }
  }

  async #saveDecision(client: pg.PoolClient, id: string, decision: Decision): Promise<void> {
    const { version, action, actor, actorName, comment } = decision;
    const sql = `
      INSERT INTO factory.decisions (item, version, action, actor, actor_name, comment)
      VALUES ($1, $2, $3, $4, $5, $6)`;
    await client.query(sql, [id, version, action, actor, actorName, comment]);
  }
}
