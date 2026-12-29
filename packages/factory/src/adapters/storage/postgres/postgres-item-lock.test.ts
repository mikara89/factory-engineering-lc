import assert from "node:assert/strict";
import { connect, createServer } from "node:net";
import { test } from "node:test";
import { PostgresItemLock } from "./postgres-item-lock.js";

const DATABASE = process.env.FACTORY_TEST_DATABASE_URL;

/** Forwards to the database until `drop` is called. Then it stays open and silent, as a broken network does. */
async function startProxy(target: URL) {
  let dropped = false;
  const server = createServer((client) => {
    const database = connect(Number(target.port || 5432), target.hostname);
    client.on("data", (data) => dropped || database.write(data));
    database.on("data", (data) => dropped || client.write(data));
    client.on("close", () => database.destroy());
    database.on("close", () => client.destroy());
    client.on("error", () => {});
    database.on("error", () => {});
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return {
    port: address.port,
    drop: () => {
      dropped = true;
    },
    close: () => server.close(),
  };
}

test("work stops when the lock connection is silently lost", {
  skip: DATABASE ? false : "set FACTORY_TEST_DATABASE_URL",
  timeout: 30_000,
}, async () => {
  const url = new URL(`${DATABASE}/postgres`);
  const proxy = await startProxy(new URL(url));
  url.port = String(proxy.port);
  let stopped = false;
  await new PostgresItemLock(url.href).hold("silent-loss", new AbortController().signal, async (held) => {
    proxy.drop();
    await new Promise<void>((resolve) => {
      held.addEventListener("abort", () => resolve());
      setTimeout(resolve, 15_000).unref();
    });
    stopped = held.aborted;
  });
  proxy.close();
  assert.ok(stopped, "the worker did not notice");
});
