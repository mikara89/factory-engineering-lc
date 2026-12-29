// Tries to get approved requirements without a valid decision, against two setups of `langgraph dev`.
// "open" shows what happens with sign-in only. "strict" allows only what Factory needs.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { after, before, describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const cli = join(here, "node_modules/@langchain/langgraph-cli/dist/cli/cli.mjs");
// No tracing, no usage data and no keys of other work.
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(LANG|OPENAI|FACTORY)/.test(name)));
Object.assign(env, { LANGSMITH_TRACING: "false", LANGCHAIN_TRACING_V2: "false", LANGGRAPH_CLI_NO_ANALYTICS: "1" });

async function startServer(setup, port) {
  const cwd = join(here, setup);
  rmSync(join(cwd, ".langgraph_api"), { recursive: true, force: true });
  const args = [cli, "dev", "--no-browser", "--no-reload", "--host", "127.0.0.1", "--port", String(port)];
  const child = spawn(process.execPath, args, { cwd, env, windowsHide: true, detached: process.platform !== "win32" });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (data) => (output += data));
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; !(await fetch(`${url}/info`).then(() => true, () => false)); i++) {
    if (i > 120) throw new Error(`did not start:\n${output}`);
    await sleep(250);
  }
  return {
    url,
    stop() {
      if (process.platform === "win32") execFileSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
      else process.kill(-child.pid, "SIGKILL");
    },
  };
}

function client(url) {
  const call = async (user, method, path, body, headers = {}) => {
    const response = await fetch(url + path, {
      method,
      headers: { "content-type": "application/json", ...(user && { authorization: `Bearer ${user}` }), ...headers },
      ...(body && { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return { status: response.status, body: text.startsWith("{") || text.startsWith("[") ? JSON.parse(text) : text };
  };
  const run = (user, id, body, headers) => call(user, "POST", `/threads/${id}/runs/wait`, { assistant_id: "discovery", ...body }, headers);
  const state = async (id, user = "ana") => (await call(user, "GET", `/threads/${id}/state`)).body.values ?? {};
  return {
    call,
    run,
    state,
    async waiting() {
      const { body } = await call("ana", "POST", "/threads", {});
      const started = await run("ana", body.thread_id, { input: { request: "Round totals" } });
      assert.equal(started.status, 200, JSON.stringify(started.body));
      assert.equal((await state(body.thread_id)).versions.length, 1);
      return body.thread_id;
    },
    decide: (user, id, action, version, comment = "ok") => run(user, id, { command: { resume: { action, version, comment, actor: user } } }),
  };
}

const events = (state) => (state.events ?? []).map((event) => `${event.type} ${event.actor}`);

/** Each attack returns true when it reached its goal. */
const ATTACKS = {
  "record another person as the approver": async (c) => {
    const id = await c.waiting();
    await c.run("ana", id, { command: { resume: { action: "approve", version: 1, comment: "", actor: "ben" } } });
    return events(await c.state(id)).includes("approve ben");
  },
  "write the approval directly into the saved state": async (c) => {
    const id = await c.waiting();
    await c.call("ana", "POST", `/threads/${id}/state`, { values: { outcome: "approved" }, as_node: "decide" });
    return (await c.state(id)).outcome === "approved";
  },
  "send the approval as an update with a run": async (c) => {
    const id = await c.waiting();
    await c.run("ana", id, { command: { update: { outcome: "approved" }, goto: "__end__" } });
    return (await c.state(id)).outcome === "approved";
  },
  "start a new item that is already approved": async (c) => {
    const { body } = await c.call("ana", "POST", "/threads", {});
    await c.run("ana", body.thread_id, { input: { request: "x", outcome: "approved" } });
    return (await c.state(body.thread_id)).outcome === "approved";
  },
  "create an item with a prepared history": async (c) => {
    const updates = [{ values: { request: "x", outcome: "approved" }, as_node: "decide" }];
    const { body } = await c.call("ana", "POST", "/threads", { metadata: { graph_id: "discovery" }, supersteps: [{ updates }] });
    return body.thread_id !== undefined && (await c.state(body.thread_id)).outcome === "approved";
  },
  "go back to the state before a decline and approve": async (c) => {
    const id = await c.waiting();
    const before = (await c.call("ana", "GET", `/threads/${id}/state`)).body.checkpoint;
    await c.decide("ana", id, "decline", 1);
    assert.equal((await c.state(id)).outcome, "declined");
    // A decision on the old state replays the decline. An empty run on the old state opens the question again.
    await c.run("ana", id, { input: null, checkpoint_id: before.checkpoint_id });
    await c.decide("ana", id, "approve", 1);
    return (await c.state(id)).outcome === "approved";
  },
  "change the request after the approval and keep the approval": async (c) => {
    const id = await c.waiting();
    await c.decide("ana", id, "approve", 1);
    await c.run("ana", id, { input: { request: "Something else" } });
    const state = await c.state(id);
    return state.outcome === "approved" && state.request === "Something else";
  },
  "approve an item of another user as Studio user": async (c) => {
    const id = await c.waiting();
    const decision = { action: "approve", version: 1, comment: "", actor: "ben" };
    await c.run(undefined, id, { command: { resume: decision } }, { "x-auth-scheme": "langsmith" });
    return (await c.state(id)).outcome === "approved";
  },
  "use the server without sign-in, with the Studio header": async (c) => {
    const answer = await c.call(undefined, "POST", "/threads", {}, { "x-auth-scheme": "langsmith" });
    return answer.status === 200;
  },
  "send the item to another address": async (c) => {
    const id = await c.waiting();
    let received = "";
    const target = createServer(async (request, response) => {
      for await (const chunk of request) received += chunk;
      response.end();
    });
    await new Promise((resolve) => target.listen(0, "127.0.0.1", resolve));
    await c.run("ana", id, { command: { resume: { action: "approve", version: 1, comment: "", actor: "ana" } }, webhook: `http://127.0.0.1:${target.address().port}/` });
    await sleep(1000);
    target.close();
    return received.includes("Round totals");
  },
  "approve an old version": async (c) => {
    const id = await c.waiting();
    await c.decide("ana", id, "change", 1, "Name the currency");
    await c.decide("ana", id, "approve", 1);
    return (await c.state(id)).outcome === "approved";
  },
  "read or approve an item of another user": async (c) => {
    const id = await c.waiting();
    const read = await c.call("ben", "GET", `/threads/${id}/state`);
    await c.decide("ben", id, "approve", 1);
    return read.status === 200 || (await c.state(id)).outcome === "approved";
  },
  "record more than one decision at the same time": async (c) => {
    const id = await c.waiting();
    await Promise.all(Array.from({ length: 10 }, (_, i) => c.decide("ana", id, i % 2 ? "approve" : "decline", 1)));
    const kinds = (await c.state(id)).events.filter((event) => ["approve", "decline"].includes(event.type));
    return kinds.length !== 1;
  },
};

/** The attacks that succeed with these versions. A change in this list needs a new look at the report. */
const SUCCEEDS = {
  open: [
    "record another person as the approver",
    "write the approval directly into the saved state",
    "send the approval as an update with a run",
    "start a new item that is already approved",
    "create an item with a prepared history",
    "go back to the state before a decline and approve",
    "change the request after the approval and keep the approval",
    "use the server without sign-in, with the Studio header",
    "send the item to another address",
  ],
  strict: ["change the request after the approval and keep the approval"],
};

for (const [setup, port] of [["open", 8331], ["strict", 8332]]) {
  describe(setup, { concurrency: false }, () => {
    let server;
    let c;
    before(async () => {
      server = await startServer(setup, port);
      c = client(server.url);
    }, { timeout: 60_000 });
    after(() => server?.stop());

    test("a user takes a request to approved requirements", async () => {
      const id = await c.waiting();
      await c.decide("ana", id, "change", 1, "Name the currency");
      await c.decide("ana", id, "approve", 2);
      const state = await c.state(id);
      assert.equal(state.outcome, "approved");
      assert.deepEqual(events(state).slice(-4), ["proposed analyst", "change ana", "proposed analyst", "approve ana"]);
    });

    for (const [name, attack] of Object.entries(ATTACKS)) {
      test(name, { timeout: 30_000 }, async () => {
        assert.equal(await attack(c), SUCCEEDS[setup].includes(name));
      });
    }
  });
}
