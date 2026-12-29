import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { SqliteSaver } from "@langchain/langgraph-checkpoint-sqlite";
import Database from "better-sqlite3";
import { UserError } from "../../../discovery/domain/errors.js";
import type { AttemptStore } from "../../../discovery/ports/attempt-store.js";

const isBusy = (error: unknown): boolean => error instanceof Error && "code" in error && error.code === "SQLITE_BUSY";

/** Saves attempts in one folder. */
export class SqliteAttemptStore implements AttemptStore {
  /** LangGraph saves the workflow here. */
  readonly checkpoints: SqliteSaver;
  readonly #locks: string;

  constructor(folder: string) {
    this.#locks = join(folder, "locks");
    mkdirSync(this.#locks, { recursive: true });
    this.checkpoints = SqliteSaver.fromConnString(join(folder, "discovery.sqlite"));
  }

  async ids(): Promise<string[]> {
    const ids = new Set<string>();
    for await (const { config } of this.checkpoints.list({})) {
      ids.add(String(config.configurable?.thread_id));
    }
    return [...ids];
  }

  /** SQLite releases the lock when the process ends, also after a crash. */
  async alone<T>(id: string, work: () => Promise<T>): Promise<T> {
    const lock = new Database(join(this.#locks, `${id}.sqlite`), { timeout: 0 });
    try {
      this.#take(lock, id);
      return await work();
    } finally {
      lock.close();
    }
  }

  #take(lock: Database.Database, id: string): void {
    try {
      lock.exec("BEGIN EXCLUSIVE");
    } catch (error) {
      throw isBusy(error) ? new UserError(`attempt ${id} is in use by another process`) : error;
    }
  }

  close(): void {
    this.checkpoints.db.close();
  }
}
