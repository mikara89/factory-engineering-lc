// Runs the real service as separate processes with PostgreSQL. Only the analyst is a test double.
import assert from "node:assert/strict";
import { type ChildProcess, execFile, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";
import type { ItemView } from "./items.js";

const SERVER = process.env.FACTORY_TEST_DATABASE_URL;
/** For example `docker exec -i <container>`. The backup tools must have the version of the database. */
const TOOLS = process.env.FACTORY_TEST_DATABASE_TOOLS;
if (process.env.CI && process.platform === "linux") assert.ok(SERVER && TOOLS, "the database tests must run in CI");
const skip = SERVER ? false : "set FACTORY_TEST_DATABASE_URL to run the server tests";

const folder = mkdtempSync(join(tmpdir(), "factory-server-"));
const log = join(folder, "calls.log");
writeFileSync(log, "");
const calls = (request: string) =>
  readFileSync(log, "utf8")
    .split("\n")
    .filter((line) => line.endsWith(` ${request}`))
    .map((line) => Number(line.split(" ")[0]));
const TOKENS = { ana: randomBytes(16).toString("hex"), ben: randomBytes(16).toString("hex") };
type User = keyof typeof TOKENS;

interface Running {
  child: ChildProcess;
  address: string;
  kill(): Promise<void>;
  /** An orderly stop, as with SIGTERM. */
  stop(): Promise<void>;
}
const running = new Set<Running>();
async function run(role: string, database: string): Promise<Running> {
  const child = spawn(process.execPath, [fileURLToPath(new URL("./double.js", import.meta.url)), role], {
    env: {
      ...process.env,
      FACTORY_DATABASE_URL: `${SERVER}/${database}`,
      FACTORY_TEST_USERS: `ana:${TOKENS.ana},ben:${TOKENS.ben}`,
      FACTORY_TEST_LOG: log,
      FACTORY_PORT: "0",
    },
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  const closed = new Promise<void>((resolve) => child.once("close", () => resolve()));
  let output = "";
  const address = await new Promise<string>((resolve, reject) => {
    const read = (data: Buffer) => {
      output += data;
      const ready = /ready \w+ ?(\S*)/.exec(output);
      if (ready) resolve(ready[1] ?? "");
    };
    child.stdout?.on("data", read);
    child.stderr?.on("data", read);
    closed.then(
      () => reject(new Error(`stopped before it was ready:\n${output}`)),
      () => {},
    );
  });
  const process_: Running = {
    child,
    address,
    async kill() {
      running.delete(process_);
      child.kill("SIGKILL");
      await closed;
    },
    async stop() {
      running.delete(process_);
      child.send("stop");
      await closed;
    },
  };
  running.add(process_);
  return process_;
}

async function admin(sql: string, name = "postgres"): Promise<void> {
  const client = new pg.Client({ connectionString: `${SERVER}/${name}` });
  await client.connect();
  await client.query(sql).finally(() => client.end());
}

/** Holds the row of an item until both requests wait for it, so that they always compete. */
async function whileItemIsLocked<T>(
  database: string,
  id: string,
  start: () => [Promise<T>, Promise<T>],
): Promise<[T, T]> {
  const holder = new pg.Client({ connectionString: `${SERVER}/${database}` });
  const observer = new pg.Client({ connectionString: `${SERVER}/${database}` });
  await Promise.all([holder.connect(), observer.connect()]);
  try {
    await holder.query("BEGIN");
    await holder.query("SELECT 1 FROM factory.items WHERE id = $1 FOR UPDATE", [id]);
    const answers = Promise.all(start());
    const waiting = "SELECT 1 FROM pg_stat_activity WHERE datname = $1 AND wait_event_type = 'Lock'";
    for (let i = 0; (await observer.query(waiting, [database])).rowCount !== 2; i++) {
      assert.ok(i < 100, "the two requests did not compete");
      await sleep(50);
    }
    await holder.query("COMMIT");
    return await answers;
  } finally {
    await Promise.all([holder.end(), observer.end()]);
  }
}

/** One API and its users. `address` can change when the API is restarted. */
function client(address: () => string) {
  const call = async (user: User | undefined, method: string, path: string, body?: object) => {
    const response = await fetch(`${address()}${path}`, {
      method,
      headers: {
        ...(user && { authorization: `Bearer ${TOKENS[user]}` }),
        ...(body && { "content-type": "application/json" }),
      },
      ...(body && { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    const json = response.headers.get("content-type")?.includes("json");
    return { status: response.status, body: json ? JSON.parse(text) : text };
  };
  const view = async (id: string): Promise<ItemView> => (await call("ana", "GET", `/items/${id}`)).body;
  const until = async (id: string, done: (v: ItemView) => boolean, seconds = 20): Promise<ItemView> => {
    const end = Date.now() + seconds * 1000;
    let last = await view(id);
    while (!done(last)) {
      if (Date.now() > end) throw new Error(`not reached: ${JSON.stringify(last)}`);
      await sleep(200);
      last = await view(id);
    }
    return last;
  };
  return {
    call,
    view,
    reaches: (id: string, status: ItemView["status"], seconds?: number) =>
      until(id, (v) => v.status === status, seconds),
    /** The text is unique, so the calls of the analyst can be counted. */
    async create(behavior = "") {
      const request = `${randomUUID()} ${behavior}`.trim();
      const { status, body } = await call("ana", "POST", "/items", { request });
      assert.equal(status, 202);
      return { id: body.id as string, request };
    },
    decide: (id: string, action: string, version: number, comment = "", user: User = "ana") =>
      call(user, "POST", `/items/${id}/decisions`, { action, version, comment }),
  };
}

const analysing = async (request: string) => {
  for (let i = 0; i < 100 && calls(request).length === 0; i++) await sleep(100);
  assert.ok(calls(request).length > 0, "the analysis did not start");
};

describe("server", { skip }, () => {
  const database = `factory_${process.pid}_${Date.now()}`;
  const databases = [database];
  let api: Running;
  const workers = new Map<number, Running>();
  const c = client(() => api.address);
  const startWorker = async () => {
    const worker = await run("worker", database);
    workers.set(worker.child.pid ?? 0, worker);
  };

  before(
    async () => {
      await admin(`CREATE DATABASE ${database}`);
      // All processes start together on the empty database.
      await Promise.all([
        run("api", database).then((a) => {
          api = a;
        }),
        startWorker(),
        startWorker(),
      ]);
    },
    { timeout: 60_000 },
  );
  after(
    async () => {
      await Promise.all([...running].map((r) => r.kill()));
      for (const name of databases) await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      rmSync(folder, { recursive: true, force: true });
    },
    { timeout: 60_000 },
  );

  test("a user takes a request to approved requirements", async () => {
    const { id, request } = await c.create();
    await c.reaches(id, "waiting-for-decision");
    assert.equal((await c.decide(id, "change", 1)).status, 409, "a change needs a comment");
    assert.equal((await c.decide(id, "change", 1, "Name the format")).status, 202);
    const second = await c.reaches(id, "waiting-for-decision");
    assert.equal(second.versions.length, 2);
    assert.equal(second.versions[1]?.proposal.summary, "Run 2: Name the format");
    assert.equal((await c.decide(id, "approve", 1)).status, 409, "an old version cannot be approved");
    assert.equal((await c.call("ana", "GET", `/items/${id}/requirements`)).status, 409);
    assert.equal((await c.decide(id, "approve", 2)).status, 202);
    const approved = await c.reaches(id, "approved");
    assert.deepEqual(
      approved.events.map((e) => `${e.type} ${e.actor}`),
      ["requested ana", "proposed analyst", "change ana", "proposed analyst", "approve ana"],
    );
    const document = await c.call("ana", "GET", `/items/${id}/requirements`);
    assert.match(document.body, /Approved by: ana/);
    const list = await c.call("ana", "GET", "/items");
    assert.ok(list.body.some((i: ItemView) => i.id === id && i.status === "approved" && i.request === request));
  });

  test("a user can decline", async () => {
    const { id } = await c.create();
    await c.reaches(id, "waiting-for-decision");
    assert.equal((await c.decide(id, "decline", 1, "Not needed")).status, 202);
    await c.reaches(id, "declined");
  });

  test("a request without sign-in is refused, and another user cannot reach the item", async () => {
    const { id } = await c.create();
    const before = await c.reaches(id, "waiting-for-decision");
    const requests: [string, string, object?][] = [
      ["GET", `/items/${id}`],
      ["GET", `/items/${id}/requirements`],
      ["POST", `/items/${id}/decisions`, { action: "approve", version: 1 }],
      ["POST", `/items/${id}/cancel`],
      ["POST", `/items/${id}/retry`],
    ];
    for (const [method, path, body] of requests) {
      assert.equal((await c.call(undefined, method, path, body)).status, 401, `${method} ${path}`);
      const other = await c.call("ben", method, path, body);
      assert.deepEqual(other, { status: 404, body: { error: "item not found" } }, `${method} ${path}`);
    }
    assert.equal((await c.call(undefined, "GET", "/items")).status, 401);
    assert.equal((await c.call(undefined, "POST", "/items", { request: "x" })).status, 401);
    assert.deepEqual((await c.call("ben", "GET", "/items")).body, []);
    await sleep(1000);
    assert.deepEqual(await c.view(id), before);
  });

  test("a name in the request is refused", async () => {
    const { id } = await c.create();
    await c.reaches(id, "waiting-for-decision");
    const forged = await c.call("ana", "POST", `/items/${id}/decisions`, {
      action: "approve",
      version: 1,
      actor: "ben",
    });
    assert.equal(forged.status, 400);
    assert.equal((await c.call("ana", "POST", "/items", { request: "x", owner: "ben" })).status, 400);
    assert.equal((await c.view(id)).status, "waiting-for-decision");
  });

  test("many decisions at the same time give one recorded decision", async () => {
    const { id } = await c.create();
    await c.reaches(id, "waiting-for-decision");
    const answers = await Promise.all(
      Array.from({ length: 30 }, (_, i) => c.decide(id, i % 2 ? "approve" : "decline", 1, `Decision ${i}`)),
    );
    assert.equal(answers.filter((a) => a.status === 202).length, 1);
    assert.equal(answers.filter((a) => a.status === 409).length, 29);
    const winner = answers.findIndex((a) => a.status === 202);
    const final = await c.reaches(id, winner % 2 ? "approved" : "declined");
    const decisions = final.events.filter((e) => ["approve", "decline"].includes(e.type));
    assert.deepEqual(
      decisions.map((e) => e.detail),
      [`Decision ${winner}`],
    );
  });

  test("a cancelled item stays cancelled", async () => {
    const waiting = await c.create();
    await c.reaches(waiting.id, "waiting-for-decision");
    const busy = await c.create("slow=3000");
    await analysing(busy.request);
    for (const { id } of [waiting, busy]) {
      assert.equal((await c.call("ana", "POST", `/items/${id}/cancel`)).body.status, "cancelled");
      assert.equal((await c.decide(id, "approve", 1)).status, 409);
      assert.equal((await c.call("ana", "POST", `/items/${id}/retry`)).status, 409);
    }
    await sleep(4000);
    const stopped = await c.view(busy.id);
    assert.equal(stopped.status, "cancelled");
    assert.equal(stopped.versions.length, 0, "the analysis was saved after cancel");
  });

  test("a decided item cannot be cancelled", async () => {
    const { id } = await c.create();
    await c.reaches(id, "waiting-for-decision");
    await c.decide(id, "approve", 1);
    assert.equal((await c.call("ana", "POST", `/items/${id}/cancel`)).status, 409);
    await c.reaches(id, "approved");
  });

  test("a failed analysis is repeated at most three times, then the user can retry", async () => {
    const short = await c.create("fail=2");
    await c.reaches(short.id, "waiting-for-decision", 40);
    assert.equal(calls(short.request).length, 3);

    const long = await c.create("fail=3");
    for (let i = 0; i < 200 && calls(long.request).length < 3; i++) await sleep(100);
    await sleep(6000);
    assert.equal(calls(long.request).length, 3);
    assert.equal((await c.view(long.id)).status, "analysis-failed");
    assert.equal((await c.call("ana", "POST", `/items/${long.id}/retry`)).status, 202);
    await c.reaches(long.id, "waiting-for-decision");
    assert.equal(calls(long.request).length, 4);
  });

  test("the spelling of an item id does not change the rules", async () => {
    const { id, request } = await c.create();
    await c.reaches(id, "waiting-for-decision");
    const upper = id.toUpperCase();
    assert.equal((await c.call("ana", "POST", `/items/${upper}/retry`)).status, 409);
    assert.equal((await c.decide(upper, "approve", 1)).status, 202);
    await c.reaches(id, "approved");
    assert.equal((await c.call("ana", "POST", `/items/${upper}/cancel`)).status, 409);
    assert.equal((await c.call("ana", "GET", `/items/${upper}`)).body.id, id);
    assert.equal(calls(request).length, 1);
    assert.equal((await c.call("ana", "GET", `/items/urn:uuid:${id}`)).status, 400);
  });

  test("text that the database cannot save is refused", async () => {
    assert.equal((await c.call("ana", "POST", "/items", { request: "a\u0000b" })).status, 400);
    const { id } = await c.create();
    await c.reaches(id, "waiting-for-decision");
    assert.equal((await c.decide(id, "decline", 1, "a\u0000b")).status, 400);
  });

  test("many retries at the same time start the work once", { timeout: 60_000 }, async () => {
    const { id, request } = await c.create("fail=3");
    const seen = new Set<string>();
    for (let i = 0; i < 300 && calls(request).length < 3; i++) {
      const { status } = await c.view(id);
      if (calls(request).length < 3) seen.add(status);
      await sleep(100);
    }
    assert.deepEqual([...seen], ["working"], "the failure was shown while attempts were left");
    await c.reaches(id, "analysis-failed");
    const answers = await Promise.all(Array.from({ length: 10 }, () => c.call("ana", "POST", `/items/${id}/retry`)));
    assert.equal(answers.filter((a) => a.status === 202).length, 1);
    await c.reaches(id, "waiting-for-decision");
    await sleep(3000);
    assert.equal(calls(request).length, 4);
  });

  test("only one of cancel and approve succeeds", { timeout: 60_000 }, async () => {
    for (let round = 0; round < 3; round++) {
      const { id } = await c.create();
      await c.reaches(id, "waiting-for-decision");
      const [cancelled, approved] = await whileItemIsLocked(database, id, () => [
        c.call("ana", "POST", `/items/${id}/cancel`),
        c.decide(id, "approve", 1),
      ]);
      assert.deepEqual([cancelled.status, approved.status].sort(), cancelled.status === 200 ? [200, 409] : [202, 409]);
      await c.reaches(id, cancelled.status === 200 ? "cancelled" : "approved");
    }
  });

  test("the service continues after the loss of all database connections", { timeout: 60_000 }, async () => {
    const { id, request } = await c.create("slow=2000");
    const waiting = await c.create();
    await c.reaches(waiting.id, "waiting-for-decision");
    await analysing(request);
    const decisions = Promise.allSettled(Array.from({ length: 10 }, () => c.decide(waiting.id, "approve", 1)));
    for (let i = 0; i < 20; i++) {
      await admin(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${database}'`);
      await sleep(20);
    }
    await decisions;
    for (const { child } of running) assert.equal(child.exitCode, null, "a process stopped");
    await c.reaches(id, "waiting-for-decision", 40);
    if ((await c.view(waiting.id)).status === "waiting-for-decision") await c.decide(waiting.id, "approve", 1);
    await c.reaches(waiting.id, "approved");
  });

  test("an orderly stop finishes the running analysis", { timeout: 60_000 }, async () => {
    const { id, request } = await c.create("slow=12000");
    await analysing(request);
    const pid = calls(request)[0] ?? 0;
    const worker = workers.get(pid);
    workers.delete(pid);
    await worker?.stop();
    await c.reaches(id, "waiting-for-decision", 5);
    assert.equal(calls(request).length, 1);
    await startWorker();
  });

  test("a technical failure is shown after three attempts, then the user can retry", { timeout: 60_000 }, async () => {
    // The database refuses to save the progress of items with this mark.
    await admin(
      `CREATE FUNCTION refuse() RETURNS trigger AS $$ BEGIN
         IF (SELECT request LIKE '%refuse' FROM factory.items WHERE id::text = NEW.thread_id) THEN RAISE 'disk is full'; END IF;
         RETURN NEW;
       END $$ LANGUAGE plpgsql;
       CREATE TRIGGER refuse BEFORE INSERT ON langgraph.checkpoints FOR EACH ROW EXECUTE FUNCTION refuse();`,
      database,
    );
    const { id } = await c.create("refuse");
    const failed = await c.reaches(id, "failed", 40);
    assert.match(failed.problem ?? "", /3 attempts/);
    await admin("DROP TRIGGER refuse ON langgraph.checkpoints", database);
    assert.equal((await c.call("ana", "POST", `/items/${id}/retry`)).body.status, "working");
    await c.reaches(id, "waiting-for-decision");
  });

  test("another worker finishes the work of a killed worker", { timeout: 90_000 }, async () => {
    const { id, request } = await c.create("slow=2000");
    await analysing(request);
    const pid = calls(request)[0] ?? 0;
    await workers.get(pid)?.kill();
    workers.delete(pid);
    const done = await c.reaches(id, "waiting-for-decision", 60);
    assert.equal(done.versions.length, 1);
    assert.notEqual(calls(request)[1], pid);
    await startWorker();
  });

  test("a frozen worker that wakes up does not change the proposal", { timeout: 120_000 }, async () => {
    const { id, request } = await c.create("freeze=25000");
    await analysing(request);
    const awake = Date.now() + 25_000;
    const shown = await c.reaches(id, "waiting-for-decision", 70);
    await sleep(Math.max(3000, awake + 6000 - Date.now()));
    assert.deepEqual(await c.view(id), shown);
  });

  test("waiting items survive a restart of the service", { timeout: 60_000 }, async () => {
    const { id } = await c.create();
    const shown = await c.reaches(id, "waiting-for-decision");
    await Promise.all([...running].map((r) => r.kill()));
    workers.clear();
    // One process can do both parts.
    api = await run("all", database);
    assert.deepEqual(await c.view(id), shown);
    await c.decide(id, "approve", 1);
    await c.reaches(id, "approved");
  });

  test("a restored backup continues waiting and unfinished items", {
    timeout: 90_000,
    skip: TOOLS ? false : "set FACTORY_TEST_DATABASE_TOOLS",
  }, async () => {
    const waiting = await c.create();
    const shown = await c.reaches(waiting.id, "waiting-for-decision");
    // No worker runs when this decision is saved, so the backup contains work that is not done yet.
    await api.kill();
    api = await run("api", database);
    const decided = await c.create();
    assert.equal((await c.decide(waiting.id, "change", 1, "After the backup")).status, 202);

    const [command = "", ...args] = (TOOLS ?? "").split(" ");
    const tool = (words: string[], input?: Buffer) =>
      new Promise<Buffer>((resolve, reject) => {
        const child = execFile(
          command,
          [...args, ...words],
          { encoding: "buffer", maxBuffer: 64 * 1024 * 1024 },
          (error, stdout, stderr) => (error ? reject(new Error(`${error.message}\n${stderr}`)) : resolve(stdout)),
        );
        child.stdin?.end(input);
      });
    const backup = await tool(["pg_dump", "-U", "postgres", "-Fc", database]);
    await api.kill();
    const restored = `${database}_restored`;
    databases.push(restored);
    await admin(`CREATE DATABASE ${restored}`);
    await tool(["pg_restore", "-U", "postgres", "--exit-on-error", "-d", restored], backup);

    api = await run("all", restored);
    const second = await c.reaches(waiting.id, "waiting-for-decision");
    assert.equal(second.versions.length, 2);
    assert.deepEqual(second.versions[0], shown.versions[0]);
    await c.reaches(decided.id, "waiting-for-decision");
  });
});
