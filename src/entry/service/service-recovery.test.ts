// What happens when a process, the database or an analysis fails.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { noDatabase, noTools, runDatabaseTool, runSql, TestService } from "./service-harness.js";

describe("recovery of the service", { skip: noDatabase }, () => {
  const service = new TestService();
  before(() => service.start(), { timeout: 60_000 });
  after(() => service.remove(), { timeout: 60_000 });

  test("the service continues after the loss of all database connections", { timeout: 60_000 }, async () => {
    const { id, request } = await service.create("slow=2000");
    const waiting = await service.create();
    await service.reaches(waiting.id, "waiting-for-decision");
    await service.analysing(request);
    const decisions = Promise.allSettled(
      Array.from({ length: 10 }, () => service.decide(waiting.id, { action: "approve", version: 1 })),
    );
    for (let i = 0; i < 20; i++) {
      await runSql(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${service.database}'`);
      await sleep(20);
    }
    await decisions;
    assert.equal(service.stoppedProcesses(), 0, "a process stopped");
    await service.reaches(id, "waiting-for-decision", 40);
    if ((await service.view(waiting.id)).status === "waiting-for-decision") {
      await service.decide(waiting.id, { action: "approve", version: 1 });
    }
    await service.reaches(waiting.id, "approved");
  });

  test("an orderly stop finishes the running analysis", { timeout: 60_000 }, async () => {
    const { id, request } = await service.create("slow=12000");
    await service.analysing(request);
    await service.workerOf(request).stop();
    await service.reaches(id, "waiting-for-decision", 5);
    assert.equal(service.calls(request).length, 1);
    await service.startWorker();
  });

  test("a technical failure is shown after three attempts, then the user can retry", { timeout: 60_000 }, async () => {
    // The database refuses to save the progress of items with this mark.
    await runSql(
      `CREATE FUNCTION refuse() RETURNS trigger AS $$ BEGIN
         IF (SELECT request LIKE '%refuse' FROM factory.items WHERE id::text = NEW.thread_id) THEN RAISE 'disk is full'; END IF;
         RETURN NEW;
       END $$ LANGUAGE plpgsql;
       CREATE TRIGGER refuse BEFORE INSERT ON langgraph.checkpoints FOR EACH ROW EXECUTE FUNCTION refuse();`,
      service.database,
    );
    const { id } = await service.create("refuse");
    const failed = await service.reaches(id, "failed", 40);
    assert.match(failed.problem ?? "", /3 attempts/);
    await runSql("DROP TRIGGER refuse ON langgraph.checkpoints", service.database);
    assert.equal((await service.call("ana", `POST /items/${id}/retry`)).body.status, "working");
    await service.reaches(id, "waiting-for-decision");
  });

  test("another worker finishes the work of a killed worker", { timeout: 90_000 }, async () => {
    const { id, request } = await service.create("slow=2000");
    await service.analysing(request);
    const killed = service.workerOf(request);
    await killed.kill();
    const done = await service.reaches(id, "waiting-for-decision", 60);
    assert.equal(done.versions.length, 1);
    assert.notEqual(service.calls(request)[1], killed.pid);
    await service.startWorker();
  });

  test("a frozen worker that wakes up does not change the proposal", { timeout: 120_000 }, async () => {
    const { id, request } = await service.create("freeze=25000");
    await service.analysing(request);
    const awake = Date.now() + 25_000;
    const shown = await service.reaches(id, "waiting-for-decision", 70);
    await sleep(Math.max(3000, awake + 6000 - Date.now()));
    assert.deepEqual(await service.view(id), shown);
  });

  test("waiting items survive a restart of the service", { timeout: 60_000 }, async () => {
    const { id } = await service.create();
    const shown = await service.reaches(id, "waiting-for-decision");
    await service.killAll();
    // One process can do both parts.
    await service.startApi("all");
    assert.deepEqual(await service.view(id), shown);
    await service.decide(id, { action: "approve", version: 1 });
    await service.reaches(id, "approved");
  });

  test("a restored backup continues waiting and unfinished items", {
    timeout: 90_000,
    skip: noTools,
  }, async () => {
    const waiting = await service.create();
    const shown = await service.reaches(waiting.id, "waiting-for-decision");
    // No worker runs when this decision is saved, so the backup contains work that is not done yet.
    await service.killAll();
    await service.startApi("api");
    const decided = await service.create();
    assert.equal(
      (await service.decide(waiting.id, { action: "change", version: 1, comment: "After the backup" })).status,
      202,
    );

    const backup = await runDatabaseTool(["pg_dump", "-U", "postgres", "-Fc", service.database]);
    await service.killAll();
    await service.useNewDatabase();
    await runDatabaseTool(["pg_restore", "-U", "postgres", "--exit-on-error", "-d", service.database], backup);
    await service.startApi("all");

    const second = await service.reaches(waiting.id, "waiting-for-decision");
    assert.equal(second.versions.length, 2);
    assert.deepEqual(second.versions[0], shown.versions[0]);
    await service.reaches(decided.id, "waiting-for-decision");
  });
});
