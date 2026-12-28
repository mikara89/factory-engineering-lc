import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { Client } from "@langchain/langgraph-sdk";
import { createDatabase, type Host, NotFound, spawnWorker, type View } from "../shared/host.js";
import type { Pending } from "../shared/workflow.js";

const CLI = fileURLToPath(new URL("../../skein-artifact/node_modules/skein-js/dist/index.js", import.meta.url));

/** Each test run uses its own Redis database number, so old jobs do not mix. */
const REDIS = `redis://127.0.0.1:56379/${process.pid % 16}`;

export interface SkeinHost extends Host { client(user: string): Client; address(): string }

export async function skeinHost(database: string, firstPort: number, auth: "strict" | "documented" = "strict"): Promise<SkeinHost> {
  const url = await createDatabase(database);
  let last = firstPort;
  const live: number[] = [];
  const address = () => `http://127.0.0.1:${live[0]}`;
  const client = (user: string) =>
    new Client({ apiUrl: address(), apiKey: null, defaultHeaders: { authorization: `Bearer test-token-${user}` }, callerOptions: { maxRetries: 0 } });
  /** A load balancer does this in production: a frozen instance must not receive requests. */
  const healthy = async () => {
    for (const port of [...live]) {
      if (await fetch(`http://127.0.0.1:${port}/ok`, { signal: AbortSignal.timeout(1000) }).then((r) => r.ok, () => false)) return;
      live.push(...live.splice(live.indexOf(port), 1));
    }
  };
  const call = async <T>(work: () => Promise<T>): Promise<T> => {
    await healthy();
    try {
      return await work();
    } catch (error) {
      if ((error as { status?: number }).status === 404) throw new NotFound(String(error));
      throw error;
    }
  };
  // Skein.js returns the oldest run first.
  const latest = async (user: string, item: string) => (await call(() => client(user).runs.list(item, { limit: 100 }))).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  return {
    client, address,
    async startWorker() {
      const port = ++last;
      const worker = await spawnWorker(CLI, ["start", "-c", `skein-artifact/${auth}/.skein/build/langgraph.json`, "--store", "postgres", "--queue", "redis", "--host", "127.0.0.1", "--port", String(port)],
        { POSTGRES_URI: url, NODE_ENV: "production", REDIS_URI: REDIS }, /https?:\/\//);
      for (let i = 0; i < 150; i++) {
        if (await fetch(`http://127.0.0.1:${port}/ok`).then((r) => r.ok, () => false)) break;
        await sleep(200);
      }
      live.push(port);
      return { pid: worker.pid, kill: async () => { live.splice(live.indexOf(port), 1); await worker.kill(); } };
    },
    async start(user, item) {
      await call(() => client(user).threads.create({ threadId: item }));
      // The SDK cannot send if_thread_status. Without it a second start discards a waiting approval.
      const response = await fetch(`${address()}/threads/${item}/runs`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer test-token-${user}` },
        body: JSON.stringify({ assistant_id: "factory", input: { request: item }, durability: "sync", if_thread_status: ["idle"] }),
      });
      if (!response.ok) throw new Error(`start failed: ${response.status}`);
    },
    async approve(user, item, decision) {
      await call(() => client(user).runs.create(item, "factory", { input: null, command: { resume: { ...decision, actor: user } }, durability: "sync" }));
    },
    async cancel(user, item) {
      const run = await latest(user, item);
      if (run) await call(() => client(user).runs.cancel(item, run.run_id));
    },
    async view(user, item) {
      const state = await call(() => client(user).threads.getState<{ outcome?: View["state"]; events?: View["events"] }>(item));
      const pending = state.tasks.flatMap((t) => t.interrupts).at(0)?.value as Pending | undefined;
      const status = (await latest(user, item))?.status as string | undefined;
      const fallback = status === "cancelled" ? "cancelled" : status === "error" || status === "timeout" ? "failed" : pending ? "waiting" : "working";
      return { state: state.values?.outcome ?? fallback, pending, events: state.values?.events ?? [] };
    },
    async close() {},
  };
}
