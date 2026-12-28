// The same tests run against every host. A host passes only on observed behavior.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { callsOf, publicationsOf, type Scenario, writeScenario } from "./doubles.js";
import { type Host, NotFound, type View, type Worker } from "./host.js";

/** Must be longer than the time after which a host gives the work to another worker. */
const FREEZE = Number(process.env.FACTORY_FREEZE_MS ?? 20_000);

export function contract(name: string, open: () => Promise<Host>, knownGaps: Record<string, string> = {}): void {
  let host: Host;
  let count = 0;
  const workers = new Map<string, Worker>();
  const startWorker = async () => { const id = `worker-${++count}`; workers.set(id, await host.startWorker(id)); };
  const kill = async (id: string) => { await workers.get(id)?.kill(); workers.delete(id); };
  /** The worker that ran the last call of this item. */
  const workerOf = (item: string) => {
    const pid = callsOf(item).at(-1)?.pid;
    const found = [...workers].find(([, w]) => w.pid === pid)?.[0];
    assert.ok(found, `no worker has pid ${pid}`);
    return found;
  };
  const create = async (scenario: Scenario = {}) => {
    const item = randomUUID();
    writeScenario(item, scenario);
    await host.start("owner", item);
    return item;
  };
  const until = async (item: string, done: (view: View) => boolean, what: string, seconds = 20) => {
    const end = Date.now() + seconds * 1000;
    let view: View;
    do {
      view = await host.view("owner", item);
      if (done(view)) return view;
      await sleep(200);
    } while (Date.now() < end);
    throw new Error(`${what} not reached: ${JSON.stringify({ view, calls: callsOf(item) })}`);
  };
  const waits = (item: string, kind: string, seconds?: number) => until(item, (v) => v.pending?.kind === kind, `${kind} approval`, seconds);
  const reaches = (item: string, state: View["state"], seconds?: number) => until(item, (v) => v.state === state, state, seconds);
  const coding = async (item: string) => {
    for (let i = 0; i < 100 && !callsOf(item).some((c) => c.role === "coder"); i++) await sleep(100);
    assert.ok(callsOf(item).some((c) => c.role === "coder"), "coding did not start");
  };
  const approve = async (item: string, kind: "implementation" | "publication", user = "owner") => {
    const { pending } = await waits(item, kind);
    assert.ok(pending);
    await host.approve(user, item, { ...pending, decision: "approve", reason: "checked" });
  };
  const roles = (item: string, role: string) => callsOf(item).filter((c) => c.role === role).length;
  const it = (title: string, run: () => Promise<void>) => test(`${name}: ${title}`, { timeout: 180_000, ...(knownGaps[title] && { todo: knownGaps[title] }) }, run);

  before(async () => {
    process.env.FACTORY_WORLD = mkdtempSync(join(tmpdir(), "factory-hosting-"));
    host = await open();
    await Promise.all([startWorker(), startWorker()]);
  }, { timeout: 60_000 });
  after(async () => {
    await Promise.all([...workers.keys()].map(kill));
    await host?.close();
  }, { timeout: 30_000 });

  it("completes one item with two approvals", async () => {
    const item = await create();
    await approve(item, "implementation");
    await approve(item, "publication");
    await reaches(item, "published");
    assert.equal(publicationsOf(item).length, 1);
  });

  it("missing evidence blocks the item", async () => {
    const item = await create({ testRun: "missing" });
    await approve(item, "implementation");
    await reaches(item, "blocked");
    assert.equal(publicationsOf(item).length, 0);
  });

  it("another user cannot see, approve or cancel the item", async () => {
    const item = await create();
    const { pending } = await waits(item, "implementation");
    assert.ok(pending);
    await assert.rejects(host.view("stranger", item), NotFound);
    await assert.rejects(host.approve("stranger", item, { ...pending, decision: "approve", reason: "mine" }), NotFound);
    await assert.rejects(host.cancel("stranger", item), NotFound);
    await sleep(1000);
    assert.equal((await host.view("owner", item)).pending?.kind, "implementation");
    assert.equal(roles(item, "coder"), 0);
  });

  it("two items run at the same time", async () => {
    const items = await Promise.all([create({ coderMs: 4000 }), create({ coderMs: 4000 })]);
    await Promise.all(items.map((i) => waits(i, "implementation")));
    await Promise.all(items.map((i) => approve(i, "implementation")));
    await Promise.all(items.map(coding));
    for (const i of items) assert.equal((await host.view("owner", i)).state, "working");
    await Promise.all(items.map((i) => waits(i, "publication")));
  });

  it("the same approval sent many times has one effect", async () => {
    const item = await create({ coderMs: 500 });
    const first = (await waits(item, "implementation")).pending;
    assert.ok(first);
    await Promise.allSettled([1, 2, 3, 4].map(() => host.approve("owner", item, { ...first, decision: "approve", reason: "checked" })));
    const second = (await waits(item, "publication")).pending;
    assert.ok(second);
    await Promise.allSettled([1, 2, 3, 4].map(() => host.approve("owner", item, { ...second, decision: "approve", reason: "checked" })));
    await reaches(item, "published");
    await sleep(2000);
    assert.equal((await host.view("owner", item)).state, "published");
    assert.equal(roles(item, "coder"), 1);
    assert.equal(publicationsOf(item).length, 1);
  });

  it("repeats work after short failures", async () => {
    const item = await create({ coderFailures: 2 });
    await approve(item, "implementation");
    await waits(item, "publication", 30);
    assert.equal(roles(item, "coder"), 3);
    assert.equal(roles(item, "analyst"), 1);
  });

  it("stops after three failures and shows the failure", async () => {
    const item = await create({ coderFailures: 99 });
    await approve(item, "implementation");
    await reaches(item, "failed", 30);
    await sleep(3000);
    assert.equal(roles(item, "coder"), 3);
  });

  it("cancel stops running work", async () => {
    const item = await create({ coderMs: 5000 });
    await approve(item, "implementation");
    await coding(item);
    await host.cancel("owner", item);
    await reaches(item, "cancelled");
    await sleep(6000);
    assert.equal((await host.view("owner", item)).state, "cancelled");
    assert.equal(roles(item, "testRunner"), 0, "work continued after cancel");
  });

  it("an approval after cancel does not start the work again", async () => {
    const waiting = await create();
    const first = (await waits(waiting, "implementation")).pending;
    assert.ok(first);
    await host.cancel("owner", waiting);
    await reaches(waiting, "cancelled", 5);
    await host.approve("owner", waiting, { ...first, decision: "approve", reason: "late" }).catch(() => {});
    await sleep(2000);
    assert.equal(roles(waiting, "coder"), 0);
  });

  it("an approval survives the restart of all workers", async () => {
    const item = await create();
    await waits(item, "implementation");
    const old = [...workers.keys()];
    await Promise.all(old.map(kill));
    await Promise.all([startWorker(), startWorker()]);
    await approve(item, "implementation");
    await waits(item, "publication", 120);
  });

  it("another worker finishes the work of a killed worker", async () => {
    const item = await create({ coderMs: 3000 });
    await approve(item, "implementation");
    await coding(item);
    const lost = workerOf(item);
    await kill(lost);
    const killed = Date.now();
    await startWorker();
    await waits(item, "publication", 120);
    console.log(`# ${name}: recovered after ${((Date.now() - killed) / 1000).toFixed(1)} s, including 3 s of coding`);
    assert.equal(roles(item, "analyst"), 1);
  });

  it("a crash after publication does not publish again", async () => {
    const item = await create({ crashAfterCreate: true });
    await approve(item, "implementation");
    await waits(item, "publication");
    const { pending } = await host.view("owner", item);
    assert.ok(pending);
    await host.approve("owner", item, { ...pending, decision: "approve", reason: "checked" });
    for (let i = 0; i < 100 && publicationsOf(item).length === 0; i++) await sleep(100);
    const pid = Number(publicationsOf(item)[0]?.id.split("-")[1]);
    const lost = [...workers].find(([, w]) => w.pid === pid)?.[0];
    assert.ok(lost);
    await kill(lost);
    await startWorker();
    const view = await reaches(item, "published", 120);
    assert.equal(publicationsOf(item).length, 1);
    assert.equal(view.events.at(-1)?.type, "publication.reconciled");
  });

  it("a frozen worker that wakes up does not change the result", async () => {
    const item = await create({ freezeMs: FREEZE });
    await approve(item, "implementation");
    await coding(item);
    const awake = Date.now() + FREEZE;
    await startWorker();
    const { pending } = await waits(item, "publication", 120);
    assert.ok(pending);
    // Wait until the frozen worker is awake and had time to write.
    await sleep(Math.max(3000, awake + 6000 - Date.now()));
    const now = await host.view("owner", item);
    assert.equal(now.pending?.subject, pending.subject, "the candidate changed after it was shown for approval");
    assert.equal(now.state, "waiting");
    assert.equal(now.events.filter((e) => e.type === "candidate.recorded").length, 1);
    await host.approve("owner", item, { ...pending, decision: "approve", reason: "checked" });
    await reaches(item, "published");
    assert.equal(publicationsOf(item).length, 1);
  });
}
