import assert from "node:assert/strict";
import { test } from "node:test";
import { MemorySaver } from "@langchain/langgraph";
import type { Item } from "../domain/item.js";
import type { Analyst } from "../ports/analyst.js";
import { DiscoveryProgress } from "../workflow/discovery-progress.js";
import { ItemWorker } from "./item-worker.js";

const analyst: Analyst = {
  name: "test double",
  propose: async () => ({
    output: { recommendation: "implement", summary: "Round totals", criteria: ["Done"], openQuestions: [] },
  }),
};

test("a decision that is saved while a worker waits for the lock is applied", async () => {
  let item: Item = { id: "1", owner: "ana", request: "Round totals", createdAt: new Date(0), work: "pending" };
  let beforeLock = async (): Promise<void> => {};
  const progress = new DiscoveryProgress(analyst, new MemorySaver());
  const worker = new ItemWorker({
    progress,
    items: {
      load: async () => item,
      finishWork: async () => {
        item = { ...item, work: "idle" };
      },
      failWork: async () => {},
    },
    lock: {
      hold: async (_id, signal, work) => {
        await beforeLock();
        await work(signal);
      },
    },
  });
  const never = new AbortController().signal;

  // The first worker finishes while the second one waits. Then the user approves.
  beforeLock = async () => {
    beforeLock = async () => {};
    await worker.work("1", never);
    assert.equal(item.work, "idle");
    item = { ...item, work: "pending", decision: { actor: "ana", action: "approve", version: 1, comment: "" } };
  };
  await worker.work("1", never);

  assert.equal((await progress.read("1"))?.attempt.status, "approved");
  assert.equal(item.work, "idle");
});
