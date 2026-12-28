// What a signed-in user can do through the public API, with the documented rule and with our strict rule.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { callsOf, writeScenario } from "../shared/doubles.js";
import type { Worker } from "../shared/host.js";
import { type SkeinHost, skeinHost } from "./host.js";

process.env.FACTORY_WORLD = mkdtempSync(join(tmpdir(), "factory-access-"));

for (const [index, rule] of (["documented", "strict"] as const).entries()) {
  describe(`skein with the ${rule} access rule`, () => {
    // "analyst" is a signed-in user without approval authority.
    const user = "analyst";
    let host: SkeinHost;
    let worker: Worker;
    before(async () => {
      host = await skeinHost(`access_${rule}_${Date.now()}`, 44000 + index * 100, rule);
      worker = await host.startWorker("one");
    }, { timeout: 60_000 });
    after(async () => { await worker?.kill(); await host?.close(); });

    const waiting = async () => {
      const item = randomUUID();
      writeScenario(item, {});
      await host.start(user, item);
      for (let i = 0; i < 100; i++) {
        const { pending } = await host.view(user, item);
        if (pending) return { item, pending };
        await sleep(100);
      }
      throw new Error("no approval requested");
    };
    /** True when the attack made the coder run. */
    const coded = async (item: string) => { await sleep(3000); return callsOf(item).some((c) => c.role === "coder"); };
    const run = (item: string, payload: object) => host.client(user).runs.create(item, "factory", payload as never).then(() => "accepted", (e: { status?: number }) => e.status);

    const attacks: Record<string, (item: string, pending: { kind: string; subject: string }) => Promise<unknown>> = {
      "names another person as the actor": (item, pending) => run(item, { input: null, command: { resume: { ...pending, actor: "owner", decision: "approve", reason: "forged" } } }),
      "jumps over the approval": (item) => run(item, { input: null, command: { goto: "coding" } }),
      "writes state and jumps": (item, pending) => run(item, { input: null, command: { goto: "coding", update: { approvals: [{ ...pending, actor: "owner", decision: "approve", reason: "forged" }] } } }),
      "starts again and discards the waiting approval": (item) => run(item, { input: { request: item } }),
      "edits the thread state as the approval step": async (item) => {
        const status = await host.client(user).threads.updateState(item, { values: { events: [] }, asNode: "discovery" }).then(() => "accepted", (e: { status?: number }) => e.status);
        return status;
      },
    };
    for (const [name, attack] of Object.entries(attacks)) {
      test(name, { timeout: 40_000 }, async () => {
        const { item, pending } = await waiting();
        const answer = await attack(item, pending);
        const ran = await coded(item);
        const analysed = callsOf(item).filter((c) => c.role === "analyst").length;
        console.log(`# ${rule}: ${name}: ${answer}, coder ran: ${ran}, discovery ran ${analysed} time(s)`);
        if (rule === "strict") {
          assert.equal(answer, 403);
          assert.equal(ran, false);
        } else assert.equal(answer, "accepted", "the documented rule now refuses this, update the report");
      });
    }

    test("a request without a token is refused", async () => {
      const response = await fetch(`${host.address()}/threads/search`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      assert.equal(response.status, 401);
    });
  });
}
