// Starts the service for tests, as separate processes with a new database. Only the analyst is a test double.
import assert from "node:assert/strict";
import { type ChildProcess, execFile, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import type { ItemView } from "factory/discovery/application/item-service.js";
import pg from "pg";

const DATABASE_SERVER = process.env.FACTORY_TEST_DATABASE_URL;
/** For example `docker exec -i <container>`. The backup tools must have the version of the database. */
const TOOLS = process.env.FACTORY_TEST_DATABASE_TOOLS;
if (process.env.CI && process.platform === "linux") {
  assert.ok(DATABASE_SERVER && TOOLS, "the database tests must run in CI");
}
/** Reasons to skip tests. */
export const noDatabase = DATABASE_SERVER ? false : "set FACTORY_TEST_DATABASE_URL to run the service tests";
export const noTools = TOOLS ? false : "set FACTORY_TEST_DATABASE_TOOLS";

const TOKENS = { ana: randomBytes(16).toString("hex"), ben: randomBytes(16).toString("hex") };
type User = keyof typeof TOKENS;
interface Answer {
  readonly status: number;
  // biome-ignore lint/suspicious/noExplicitAny: a test checks the content itself
  readonly body: any;
}

async function connect(database: string): Promise<pg.Client> {
  const client = new pg.Client({ connectionString: `${DATABASE_SERVER}/${database}` });
  await client.connect();
  return client;
}

export async function runSql(sql: string, database = "postgres"): Promise<pg.QueryResult> {
  const client = await connect(database);
  return client.query(sql).finally(() => client.end());
}

export function runDatabaseTool(words: string[], input?: Buffer): Promise<Buffer> {
  const [command = "", ...args] = (TOOLS ?? "").split(" ");
  const options = { encoding: "buffer", maxBuffer: 64 * 1024 * 1024 } as const;
  return new Promise((resolve, reject) => {
    const child = execFile(command, [...args, ...words], options, (error, stdout, stderr) =>
      error ? reject(new Error(`${error.message}\n${stderr}`)) : resolve(stdout),
    );
    child.stdin?.end(input);
  });
}

/** One process of the service. */
class TestProcess {
  address = "";
  output = "";
  readonly #child: ChildProcess;
  readonly #closed: Promise<void>;

  constructor(role: string, env: NodeJS.ProcessEnv) {
    const file = fileURLToPath(new URL("./service-double.js", import.meta.url));
    this.#child = spawn(process.execPath, [file, role], {
      env: { ...process.env, ...env },
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe", "ipc"],
    });
    this.#closed = new Promise((resolve) => this.#child.once("close", () => resolve()));
  }

  get pid(): number | undefined {
    return this.#child.pid;
  }

  get hasStopped(): boolean {
    return this.#child.exitCode !== null || this.#child.signalCode !== null;
  }

  async isReady(): Promise<this> {
    const ready = new Promise<void>((resolve) => {
      const read = (data: Buffer): void => {
        this.output += data;
        const line = /ready \w+ ?(\S*)/.exec(this.output);
        if (line) {
          this.address = line[1] ?? "";
          resolve();
        }
      };
      this.#child.stdout?.on("data", read);
      this.#child.stderr?.on("data", read);
    });
    const stopped = this.#closed.then(() => {
      throw new Error(`stopped before it was ready:\n${this.output}`);
    });
    await Promise.race([ready, stopped]);
    return this;
  }

  async kill(): Promise<void> {
    this.#child.kill("SIGKILL");
    await this.#closed;
  }

  /** An orderly stop, as with SIGTERM. */
  async stop(): Promise<void> {
    this.#child.send("stop");
    await this.#closed;
  }
}

export class TestService {
  database = "";
  readonly #databases: string[] = [];
  readonly #folder = mkdtempSync(join(tmpdir(), "factory-service-"));
  readonly #log = join(this.#folder, "calls.log");
  #api: TestProcess | undefined;
  #workers: TestProcess[] = [];

  async start(): Promise<void> {
    writeFileSync(this.#log, "");
    await this.useNewDatabase();
    // All processes start together on the empty database.
    await Promise.all([this.startApi("api"), this.startWorker(), this.startWorker()]);
  }

  async remove(): Promise<void> {
    await this.killAll();
    for (const name of this.#databases) {
      await runSql(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    }
    rmSync(this.#folder, { recursive: true, force: true });
  }

  async useNewDatabase(): Promise<void> {
    this.database = `factory_${randomUUID().replaceAll("-", "")}`;
    this.#databases.push(this.database);
    await runSql(`CREATE DATABASE ${this.database}`);
  }

  async startApi(role: "api" | "all"): Promise<void> {
    this.#api = await this.#startProcess(role);
  }

  async startWorker(): Promise<void> {
    this.#workers.push(await this.#startProcess("worker"));
  }

  async killAll(): Promise<void> {
    const processes = [this.#api, ...this.#workers];
    this.#api = undefined;
    this.#workers = [];
    await Promise.all(processes.map((one) => one?.kill()));
  }

  /** Everything that the workers printed. */
  workerOutput(): string {
    return this.#workers.map((one) => one.output).join("\n");
  }

  stoppedProcesses(): number {
    return [this.#api, ...this.#workers].filter((one) => one?.hasStopped).length;
  }

  /** The worker of the first analysis. The service continues without it. */
  workerOf(request: string): TestProcess {
    const pid = this.calls(request)[0];
    const worker = this.#workers.find((one) => one.pid === pid);
    assert.ok(worker, "no worker did this analysis");
    this.#workers = this.#workers.filter((one) => one !== worker);
    return worker;
  }

  /** The process ids of all calls of the analyst for this request. */
  calls(request: string): number[] {
    const lines = readFileSync(this.#log, "utf8").split("\n");
    return lines.filter((line) => line.endsWith(` ${request}`)).map((line) => Number(line.split(" ")[0]));
  }

  async analysing(request: string): Promise<void> {
    for (let i = 0; i < 100 && this.calls(request).length === 0; i++) {
      await sleep(100);
    }
    assert.ok(this.calls(request).length > 0, "the analysis did not start");
  }

  /** Example of a route: `GET /items`. */
  async call(user: User | undefined, route: string, content?: object): Promise<Answer> {
    const [method = "", path = ""] = route.split(" ");
    const body = content ?? (method === "POST" ? {} : undefined);
    const response = await fetch(`${this.#api?.address}${path}`, {
      method,
      headers: {
        ...(user && { authorization: `Bearer ${TOKENS[user]}` }),
        ...(body && { "content-type": "application/json" }),
      },
      ...(body && { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    const isJson = response.headers.get("content-type")?.includes("json");
    return { status: response.status, body: isJson ? JSON.parse(text) : text };
  }

  /** The text is unique, so the calls of the analyst can be counted. The double reads the behavior from it. */
  async create(behavior = ""): Promise<{ id: string; request: string }> {
    const request = `${randomUUID()} ${behavior}`.trim();
    const { status, body } = await this.call("ana", "POST /items", { request });
    assert.equal(status, 202);
    return { id: body.id, request };
  }

  async view(id: string): Promise<ItemView> {
    return (await this.call("ana", `GET /items/${id}`)).body;
  }

  decide(id: string, decision: { action: string; version: number; comment?: string }): Promise<Answer> {
    return this.call("ana", `POST /items/${id}/decisions`, decision);
  }

  async reaches(id: string, status: ItemView["status"], seconds = 20): Promise<ItemView> {
    const end = Date.now() + seconds * 1000;
    let last = await this.view(id);
    while (last.status !== status) {
      assert.ok(Date.now() < end, `not reached: ${status}, but ${JSON.stringify(last)}`);
      await sleep(200);
      last = await this.view(id);
    }
    return last;
  }

  /** Holds the row of an item until both requests wait for it, so that they always compete. */
  async whileItemIsLocked<T>(id: string, start: () => [Promise<T>, Promise<T>]): Promise<[T, T]> {
    const [holder, observer] = await Promise.all([connect(this.database), connect(this.database)]);
    const waiting = "SELECT 1 FROM pg_stat_activity WHERE datname = $1 AND wait_event_type = 'Lock'";
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM factory.items WHERE id = $1 FOR UPDATE", [id]);
      const answers = Promise.all(start());
      for (let i = 0; (await observer.query(waiting, [this.database])).rowCount !== 2; i++) {
        assert.ok(i < 100, "the two requests did not compete");
        await sleep(50);
      }
      await holder.query("COMMIT");
      return await answers;
    } finally {
      await Promise.all([holder.end(), observer.end()]);
    }
  }

  async #startProcess(role: string): Promise<TestProcess> {
    const started = new TestProcess(role, {
      FACTORY_DATABASE_URL: `${DATABASE_SERVER}/${this.database}`,
      FACTORY_TEST_USERS: `ana:${TOKENS.ana},ben:${TOKENS.ben}`,
      FACTORY_TEST_LOG: this.#log,
      FACTORY_PORT: "0",
    });
    return started.isReady();
  }
}
