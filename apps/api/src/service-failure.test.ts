// What the user and the operator see when work cannot succeed.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { noDatabase, runSql, TestService } from "./service-harness.js";

describe("failed work", { skip: noDatabase }, () => {
  const service = new TestService();
  before(() => service.start(), { timeout: 60_000 });
  after(() => service.remove(), { timeout: 60_000 });

  test("a technical failure is shown after three attempts, then the user can retry", { timeout: 100_000 }, async () => {
    // The database refuses to save the progress of items with this mark.
    await runSql(
      `CREATE FUNCTION refuse() RETURNS trigger AS $$ BEGIN
         IF (SELECT request LIKE '%refuse' FROM factory.items WHERE id::text = NEW.thread_id) THEN RAISE 'disk is full'; END IF;
         RETURN NEW;
       END $$ LANGUAGE plpgsql;
       CREATE TRIGGER refuse BEFORE INSERT ON langgraph.checkpoints FOR EACH ROW EXECUTE FUNCTION refuse();
       CREATE SEQUENCE refused;
       CREATE FUNCTION refuse_failure() RETURNS trigger AS $$ BEGIN PERFORM nextval('refused'); RAISE 'disk is full'; END $$ LANGUAGE plpgsql;
       CREATE TRIGGER refuse_failure BEFORE UPDATE ON factory.items FOR EACH ROW
         WHEN (NEW.work = 'failed' AND NEW.request LIKE '%refuse') EXECUTE FUNCTION refuse_failure();`,
      service.database,
    );
    const { id } = await service.create("refuse");
    // The failure itself also cannot be saved at first. This must not leave the item in "working" forever.
    const refused = async () =>
      Number((await runSql("SELECT last_value FROM refused", service.database)).rows[0].last_value);
    for (let i = 0; (await refused()) < 4; i++) {
      assert.ok(i < 200, "the failure was not repeated");
      await sleep(200);
    }
    assert.ok(
      service.workerOutput().includes(`work on item ${id} failed: disk is full`),
      "the reason is not in the output",
    );
    await runSql("DROP TRIGGER refuse_failure ON factory.items", service.database);
    const failed = await service.reaches(id, "failed", 40);
    assert.match(failed.problem ?? "", /3 attempts/);
    await runSql("DROP TRIGGER refuse ON langgraph.checkpoints", service.database);
    assert.equal((await service.call("ana", `POST /items/${id}/retry`)).body.status, "working");
    await service.reaches(id, "waiting-for-decision");
  });
});
