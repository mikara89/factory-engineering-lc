// What users can and cannot do. The service runs as separate processes with PostgreSQL.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { ItemView } from "factory/discovery/application/item-service.js";
import { noDatabase, TestService } from "./service-harness.js";

describe("service", { skip: noDatabase }, () => {
  const service = new TestService();
  before(() => service.start(), { timeout: 60_000 });
  after(() => service.remove(), { timeout: 60_000 });

  test("a user takes a request to approved requirements", async () => {
    const { id, request } = await service.create();
    await service.reaches(id, "waiting-for-decision");
    assert.equal((await service.decide(id, { action: "change", version: 1 })).status, 409, "a change needs a comment");
    assert.equal((await service.decide(id, { action: "change", version: 1, comment: "Name the format" })).status, 202);
    const second = await service.reaches(id, "waiting-for-decision");
    assert.equal(second.versions.length, 2);
    assert.equal(second.versions[1]?.proposal.summary, "Run 2: Name the format");
    assert.equal(
      (await service.decide(id, { action: "approve", version: 1 })).status,
      409,
      "an old version cannot be approved",
    );
    assert.equal((await service.call("ana", `GET /items/${id}/requirements`)).status, 409);
    assert.equal((await service.decide(id, { action: "approve", version: 2 })).status, 202);
    const approved = await service.reaches(id, "approved");
    assert.deepEqual(
      approved.events.map((e) => `${e.type} ${e.actor}`),
      ["requested ana", "proposed analyst", "change ana", "proposed analyst", "approve ana"],
    );
    const document = await service.call("ana", `GET /items/${id}/requirements`);
    assert.match(document.body, /Approved by: ana/);
    const list = await service.call("ana", "GET /items");
    assert.ok(list.body.some((i: ItemView) => i.id === id && i.status === "approved" && i.request === request));
  });

  test("a user can decline", async () => {
    const { id } = await service.create();
    await service.reaches(id, "waiting-for-decision");
    assert.equal((await service.decide(id, { action: "decline", version: 1, comment: "Not needed" })).status, 202);
    await service.reaches(id, "declined");
  });

  test("a request without sign-in is refused, and another user cannot reach the item", async () => {
    const { id } = await service.create();
    const before = await service.reaches(id, "waiting-for-decision");
    const requests: [string, object?][] = [
      [`GET /items/${id}`],
      [`GET /items/${id}/requirements`],
      [`POST /items/${id}/decisions`, { action: "approve", version: 1 }],
      [`POST /items/${id}/cancel`],
      [`POST /items/${id}/retry`],
    ];
    for (const [route, body] of requests) {
      assert.equal((await service.call(undefined, route, body)).status, 401, route);
      const other = await service.call("ben", route, body);
      assert.deepEqual(other, { status: 404, body: { error: "item not found" } }, route);
    }
    assert.equal((await service.call(undefined, "GET /items")).status, 401);
    assert.equal((await service.call(undefined, "POST /items", { request: "x" })).status, 401);
    assert.deepEqual((await service.call("ben", "GET /items")).body, []);
    await sleep(1000);
    assert.deepEqual(await service.view(id), before);
  });

  test("a name in the request is refused", async () => {
    const { id } = await service.create();
    await service.reaches(id, "waiting-for-decision");
    const forged = await service.call("ana", `POST /items/${id}/decisions`, {
      action: "approve",
      version: 1,
      actor: "ben",
    });
    assert.equal(forged.status, 400);
    assert.equal((await service.call("ana", "POST /items", { request: "x", owner: "ben" })).status, 400);
    assert.equal((await service.view(id)).status, "waiting-for-decision");
  });

  test("many decisions at the same time give one recorded decision", async () => {
    const { id } = await service.create();
    await service.reaches(id, "waiting-for-decision");
    const answers = await Promise.all(
      Array.from({ length: 30 }, (_, i) =>
        service.decide(id, { action: i % 2 ? "approve" : "decline", version: 1, comment: `Decision ${i}` }),
      ),
    );
    assert.equal(answers.filter((a) => a.status === 202).length, 1);
    assert.equal(answers.filter((a) => a.status === 409).length, 29);
    const winner = answers.findIndex((a) => a.status === 202);
    const final = await service.reaches(id, winner % 2 ? "approved" : "declined");
    const decisions = final.events.filter((e) => ["approve", "decline"].includes(e.type));
    assert.deepEqual(
      decisions.map((e) => e.detail),
      [`Decision ${winner}`],
    );
  });

  test("a cancelled item stays cancelled", async () => {
    const waiting = await service.create();
    await service.reaches(waiting.id, "waiting-for-decision");
    const busy = await service.create("slow=3000");
    await service.analysing(busy.request);
    for (const { id } of [waiting, busy]) {
      assert.equal((await service.call("ana", `POST /items/${id}/cancel`)).body.status, "cancelled");
      assert.equal((await service.decide(id, { action: "approve", version: 1 })).status, 409);
      assert.equal((await service.call("ana", `POST /items/${id}/retry`)).status, 409);
    }
    await sleep(4000);
    const stopped = await service.view(busy.id);
    assert.equal(stopped.status, "cancelled");
    assert.equal(stopped.versions.length, 0, "the analysis was saved after cancel");
  });

  test("a decided item cannot be cancelled", async () => {
    const { id } = await service.create();
    await service.reaches(id, "waiting-for-decision");
    await service.decide(id, { action: "approve", version: 1 });
    assert.equal((await service.call("ana", `POST /items/${id}/cancel`)).status, 409);
    await service.reaches(id, "approved");
  });

  test("a failed analysis is repeated at most three times, then the user can retry", async () => {
    const short = await service.create("fail=2");
    await service.reaches(short.id, "waiting-for-decision", 40);
    assert.equal(service.calls(short.request).length, 3);

    const long = await service.create("fail=3");
    for (let i = 0; i < 200 && service.calls(long.request).length < 3; i++) {
      await sleep(100);
    }
    await sleep(6000);
    assert.equal(service.calls(long.request).length, 3);
    assert.equal((await service.view(long.id)).status, "analysis-failed");
    assert.equal((await service.call("ana", `POST /items/${long.id}/retry`)).status, 202);
    await service.reaches(long.id, "waiting-for-decision");
    assert.equal(service.calls(long.request).length, 4);
  });

  test("the spelling of an item id does not change the rules", async () => {
    const { id, request } = await service.create();
    await service.reaches(id, "waiting-for-decision");
    const upper = id.toUpperCase();
    assert.equal((await service.call("ana", `POST /items/${upper}/retry`)).status, 409);
    assert.equal((await service.decide(upper, { action: "approve", version: 1 })).status, 202);
    await service.reaches(id, "approved");
    assert.equal((await service.call("ana", `POST /items/${upper}/cancel`)).status, 409);
    assert.equal((await service.call("ana", `GET /items/${upper}`)).body.id, id);
    assert.equal(service.calls(request).length, 1);
    assert.equal((await service.call("ana", `GET /items/urn:uuid:${id}`)).status, 400);
  });

  test("text that the database cannot save is refused", async () => {
    assert.equal((await service.call("ana", "POST /items", { request: "a\u0000b" })).status, 400);
    const { id } = await service.create();
    await service.reaches(id, "waiting-for-decision");
    assert.equal((await service.decide(id, { action: "decline", version: 1, comment: "a\u0000b" })).status, 400);
  });

  test("many retries at the same time start the work once", { timeout: 60_000 }, async () => {
    const { id, request } = await service.create("fail=3");
    const seen = new Set<string>();
    for (let i = 0; i < 300 && service.calls(request).length < 3; i++) {
      const { status } = await service.view(id);
      if (service.calls(request).length < 3) {
        seen.add(status);
      }
      await sleep(100);
    }
    assert.deepEqual([...seen], ["working"], "the failure was shown while attempts were left");
    await service.reaches(id, "analysis-failed");
    const answers = await Promise.all(Array.from({ length: 10 }, () => service.call("ana", `POST /items/${id}/retry`)));
    assert.equal(answers.filter((a) => a.status === 202).length, 1);
    await service.reaches(id, "waiting-for-decision");
    await sleep(3000);
    assert.equal(service.calls(request).length, 4);
  });

  test("only one of cancel and approve succeeds", { timeout: 60_000 }, async () => {
    for (let round = 0; round < 3; round++) {
      const { id } = await service.create();
      await service.reaches(id, "waiting-for-decision");
      const [cancelled, approved] = await service.whileItemIsLocked(id, () => [
        service.call("ana", `POST /items/${id}/cancel`),
        service.decide(id, { action: "approve", version: 1 }),
      ]);
      assert.deepEqual([cancelled.status, approved.status].sort(), cancelled.status === 200 ? [200, 409] : [202, 409]);
      await service.reaches(id, cancelled.status === 200 ? "cancelled" : "approved");
    }
  });
});
