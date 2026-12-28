import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { Command } from "@langchain/langgraph";
import { SqliteSaver } from "@langchain/langgraph-checkpoint-sqlite";
import Database from "better-sqlite3";
import { ATTEMPT_ID as ID } from "../arguments.js";
import type { Analyst } from "./analyst.js";
import { UserError } from "./errors.js";
import type { Decision } from "./rules.js";
import { buildDiscovery, event, type Pause, type State } from "./workflow.js";

export type Status = "interrupted" | "waiting-for-decision" | "analysis-failed" | "approved" | "declined";
export interface Attempt extends Pick<State, "request" | "versions" | "events"> {
  id: string;
  status: Status;
}

export function openDiscovery(dir: string, analyst: Analyst) {
  // Requests can be private. External tracing needs owner approval.
  process.env.LANGSMITH_TRACING = "false";
  process.env.LANGCHAIN_TRACING_V2 = "false";
  mkdirSync(join(dir, "locks"), { recursive: true });
  const saver = SqliteSaver.fromConnString(join(dir, "discovery.sqlite"));
  const graph = buildDiscovery(analyst, saver);
  const config = (id: string) => ({ configurable: { thread_id: id }, durability: "sync" as const });

  const read = async (id: string) => {
    if (!ID.test(id)) throw new UserError(`invalid attempt id: ${id}`);
    const snapshot = await graph.getState(config(id));
    if (!snapshot.createdAt) throw new UserError(`attempt not found: ${id}`);
    const values = snapshot.values as Partial<State>;
    const pause = snapshot.tasks.flatMap((t) => t.interrupts).at(0)?.value as Pause | undefined;
    const status: Status =
      values.outcome ??
      (pause === undefined ? "interrupted" : pause.kind === "decision" ? "waiting-for-decision" : "analysis-failed");
    const attempt: Attempt = {
      id,
      status,
      request: values.request ?? "",
      versions: values.versions ?? [],
      events: values.events ?? [],
    };
    return { attempt, pause };
  };

  /**
   * One writer for each attempt, across processes. LangGraph does not serialize two resumes.
   * SQLite releases the lock when the process ends, also after a crash.
   */
  const exclusive = async <T>(id: string, work: () => Promise<T>): Promise<T> => {
    if (!ID.test(id)) throw new UserError(`invalid attempt id: ${id}`);
    const lock = new Database(join(dir, "locks", `${id}.sqlite`), { timeout: 0 });
    try {
      try {
        lock.exec("BEGIN EXCLUSIVE");
      } catch (error) {
        if ((error as { code?: string }).code === "SQLITE_BUSY")
          throw new UserError(`attempt ${id} is in use by another process`);
        throw error;
      }
      return await work();
    } finally {
      lock.close();
    }
  };

  return {
    async start(request: string, actor: string): Promise<Attempt> {
      if (request.trim() === "") throw new UserError("the request is empty");
      const id = randomBytes(4).toString("hex");
      return exclusive(id, async () => {
        if ((await graph.getState(config(id))).createdAt) throw new Error(`attempt id collision: ${id}`);
        await graph.invoke({ request: request.trim(), events: [event("requested", actor)] }, config(id));
        return (await read(id)).attempt;
      });
    },
    /** A rejected decision is recorded, and then reported as an error. */
    async decide(id: string, decision: Decision): Promise<Attempt> {
      await read(id);
      return exclusive(id, async () => {
        const before = await read(id);
        if (before.pause?.kind !== "decision")
          throw new UserError(`attempt ${id} does not wait for a decision: ${before.attempt.status}`);
        await graph.invoke(new Command({ resume: decision }), config(id));
        const { attempt } = await read(id);
        const last = attempt.events.at(-1);
        if (last?.type === "decision-rejected") throw new UserError(`decision rejected: ${last.detail}`);
        return attempt;
      });
    },
    /** Continues interrupted work, or tries a failed analysis again. Does nothing when a person must decide. */
    async resume(id: string): Promise<Attempt> {
      await read(id);
      return exclusive(id, async () => {
        const { attempt, pause } = await read(id);
        if (attempt.status === "interrupted") await graph.invoke(null, config(id));
        else if (pause?.kind === "analysis-failed") await graph.invoke(new Command({ resume: true }), config(id));
        return (await read(id)).attempt;
      });
    },
    show: async (id: string): Promise<Attempt> => (await read(id)).attempt,
    /** Newest first. */
    async list(): Promise<Attempt[]> {
      const ids = new Set<string>();
      for await (const { config: c } of saver.list({})) ids.add(String(c.configurable?.thread_id));
      const attempts = await Promise.all([...ids].map(async (id) => (await read(id)).attempt));
      const time = (a: Attempt) => a.events.at(0)?.at ?? "";
      return attempts.sort((a, b) => time(b).localeCompare(time(a)));
    },
    close: () => {
      saver.db.close();
    },
  };
}
