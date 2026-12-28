import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";
import type { Approval } from "./rules.js";
import type { Pending } from "./workflow.js";

export const DATABASE = process.env.FACTORY_DATABASE ?? "postgres://postgres:local-test-only@127.0.0.1:55432";

export interface View {
  state: "working" | "waiting" | "published" | "blocked" | "not-implemented" | "not-published" | "failed" | "cancelled";
  pending?: Pending | undefined;
  events: { type: string; detail?: string | undefined }[];
}
/** The actor is the signed-in user. A client cannot name another actor. */
export type Decision = Omit<Approval, "actor">;
export interface Worker { pid: number; kill(): Promise<void> }
export interface Host {
  startWorker(name: string): Promise<Worker>;
  start(user: string, item: string): Promise<void>;
  approve(user: string, item: string, decision: Decision): Promise<void>;
  cancel(user: string, item: string): Promise<void>;
  view(user: string, item: string): Promise<View>;
  close(): Promise<void>;
}
export class NotFound extends Error {}

export async function createDatabase(name: string): Promise<string> {
  const client = new pg.Client({ connectionString: `${DATABASE}/postgres` });
  await client.connect();
  await client.query(`CREATE DATABASE ${name}`);
  await client.end();
  return `${DATABASE}/${name}`;
}

/** Starts a separate process and waits until it prints "ready". */
export function spawnWorker(module: string, args: string[], env: Record<string, string>, ready = /ready/): Promise<Worker> {
  const file = module.startsWith("file:") ? fileURLToPath(module) : module;
  const child = spawn(process.execPath, [file, ...args], { env: { ...process.env, ...env }, windowsHide: true });
  const closed = new Promise<void>((resolve) => child.once("close", () => resolve()));
  let output = "";
  return new Promise((resolve, reject) => {
    const read = (data: Buffer) => {
      output = (output + data).slice(-8000);
      if (process.env.FACTORY_DEBUG) process.stderr.write(data);
      if (ready.test(output)) resolve({ pid: child.pid ?? 0, kill: async () => { child.kill("SIGKILL"); await closed; } });
    };
    child.stdout.on("data", read);
    child.stderr.on("data", read);
    void closed.then(() => reject(new Error(`worker stopped before it was ready:\n${output}`)));
  });
}
