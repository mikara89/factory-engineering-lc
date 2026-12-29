// The service with access tokens of a local identity provider. All parts are real, except the provider and the analyst.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { placeholderAnalyst } from "factory/adapters/ai/placeholder/placeholder-analyst.js";
import { EntraDouble } from "factory/adapters/sign-in/entra/entra-double.js";
import { createItemTables } from "factory/adapters/storage/postgres/item-tables.js";
import type { JWTPayload } from "jose";
import pg from "pg";
import { type RunningService, startService } from "./service.js";
import { noDatabase, runSql, TestService } from "./service-harness.js";

const OLD_ITEM = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

/** The tables as they were before names were recorded, with one decided item. */
const oldDatabase = (owner: string): string => `
  CREATE SCHEMA factory;
  CREATE TABLE factory.items (id uuid PRIMARY KEY, owner text NOT NULL, request text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(), cancelled_at timestamptz,
    work text NOT NULL DEFAULT 'pending' CHECK (work IN ('pending', 'idle', 'failed')), problem text);
  CREATE TABLE factory.decisions (item uuid NOT NULL REFERENCES factory.items (id), version integer NOT NULL,
    action text NOT NULL, actor text NOT NULL, comment text NOT NULL,
    decided_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (item, version));
  INSERT INTO factory.items (id, owner, request, work) VALUES ('${OLD_ITEM}', '${owner}', 'Old item', 'idle');
  INSERT INTO factory.decisions (item, version, action, actor, comment) VALUES ('${OLD_ITEM}', 1, 'change', '${owner}', 'x');`;

describe("service with access tokens", { skip: noDatabase }, () => {
  const databases = new TestService();
  let provider: EntraDouble;
  let service: RunningService;

  before(
    async () => {
      provider = await EntraDouble.start();
      await databases.useNewDatabase();
      await runSql(oldDatabase(`${provider.issuer}|subject-of-ana`), databases.database);
      service = await startService({
        databaseUrl: `${process.env.FACTORY_TEST_DATABASE_URL}/${databases.database}`,
        api: { signIn: provider.signIn(), host: "127.0.0.1", port: 0 },
        analyst: placeholderAnalyst(),
      });
    },
    { timeout: 60_000 },
  );
  after(
    async () => {
      await service?.stop();
      await provider?.stop();
      await databases.remove();
    },
    { timeout: 60_000 },
  );

  async function call(claims: JWTPayload, route: string, body?: object) {
    const [method = "", path = ""] = route.split(" ");
    const response = await fetch(`${service.address}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${await provider.token(claims)}`,
        ...(body && { "content-type": "application/json" }),
      },
      ...(body && { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return { status: response.status, text, json: text.startsWith("{") ? JSON.parse(text) : undefined };
  }

  async function waitingItem(): Promise<string> {
    const created = await call({}, "POST /items", { request: "Round totals" });
    assert.equal(created.status, 202, created.text);
    const { id } = created.json;
    await reaches(id, "waiting-for-decision");
    return id;
  }

  async function reaches(id: string, status: string): Promise<void> {
    for (let i = 0; (await call({}, `GET /items/${id}`)).json.status !== status; i++) {
      assert.ok(i < 100, `not reached: ${status}`);
      await sleep(100);
    }
  }

  test("the approver is recorded with the ID and the name at that time", async () => {
    const id = await waitingItem();
    // The person has a new name now. The item is still theirs.
    const approval = await call({ name: "Ana New" }, `POST /items/${id}/decisions`, { action: "approve", version: 1 });
    assert.equal(approval.status, 202, approval.text);
    await reaches(id, "approved");

    const actor = `${provider.issuer}|subject-of-ana`;
    const { events } = (await call({ name: "Ana Newest" }, `GET /items/${id}`)).json;
    assert.deepEqual(
      [events.at(0), events.at(-1)].map((event) => [event.type, event.actor, event.actorName]),
      [
        ["requested", actor, "Ana Example"],
        ["approve", actor, "Ana New"],
      ],
    );
    const document = await call({}, `GET /items/${id}/requirements`);
    assert.ok(document.text.includes(`- Approved by: Ana New (${actor}), `), document.text);
  });

  test("an item from before names were recorded can still be read", async () => {
    const old = await call({}, `GET /items/${OLD_ITEM}`);
    assert.equal(old.status, 200, old.text);
    assert.equal(old.json.request, "Old item");
  });

  test("another process can start while an item changes", async () => {
    const connectionString = `${process.env.FACTORY_TEST_DATABASE_URL}/${databases.database}`;
    const starting = new pg.Pool({ connectionString, lock_timeout: 1000 });
    const changing = new pg.Client({ connectionString });
    await changing.connect();
    try {
      await changing.query("BEGIN");
      await changing.query("UPDATE factory.items SET problem = problem");
      await changing.query("UPDATE factory.decisions SET comment = comment");
      // Fails after one second when it waits for the change.
      await createItemTables(starting);
    } finally {
      await Promise.all([changing.end(), starting.end()]);
    }
  });

  test("another person with the same name cannot reach the item", async () => {
    const id = await waitingItem();
    assert.equal((await call({ sub: "subject-of-another-ana" }, `GET /items/${id}`)).status, 404);
  });

  test("a service account and a person without the role cannot decide", async () => {
    const id = await waitingItem();
    for (const claims of [{ scp: undefined }, { roles: [] }]) {
      const refused = await call(claims, `POST /items/${id}/decisions`, { action: "approve", version: 1 });
      assert.equal(refused.status, 403);
    }
    const { rowCount } = await runSql(`SELECT 1 FROM factory.decisions WHERE item = '${id}'`, databases.database);
    assert.equal(rowCount, 0);
  });

  test("an expired token is refused, and the answer does not contain it", async () => {
    const answer = await call({ exp: 1 }, "GET /items");
    assert.equal(answer.status, 401);
    assert.equal(answer.text, '{"error":"sign in first"}');
  });
});
