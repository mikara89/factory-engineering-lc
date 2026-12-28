import assert from "node:assert/strict";
import { test } from "node:test";
import { Command } from "@langchain/langgraph";
import { calls, CODER_CLAIM, open, publications } from "./doubles.js";
import { approve, ok, run, toPublication, world } from "./harness.js";

test("the owner can decline publication of a verified candidate", () => {
  const dir = world();
  const done = ok(run(dir, {}, "submit", approve(toPublication(dir).pending, { decision: "decline" })));
  assert.equal(done.values.outcome, "not-published");
  assert.deepEqual(publications(dir), []);
});

test("rejected approvals leave the attempt paused and are recorded", () => {
  const dir = world();
  const { pending } = toPublication(dir);
  const implementation = approve({ kind: "implementation", subject: "x" });
  const bad = [approve(pending, { actor: "coder" }), approve(pending, { actor: "requirements-owner" }), approve(pending, { subject: "stale" }), implementation, true];
  for (const approval of bad) {
    const state = ok(run(dir, {}, "submit", approval));
    assert.deepEqual(state.pending, pending);
    assert.deepEqual(state.values.events.at(-1)?.type, "publication.approval-rejected");
  }
  assert.deepEqual(publications(dir), []);
  assert.equal(ok(run(dir, {}, "submit", approve(pending))).values.outcome, "published");
});

test("publish refuses when the graph route is bypassed", async () => {
  const dir = world();
  toPublication(dir, { testRun: "missing" });
  const attempt = open(dir);
  // Move the saved position directly to the publish step, without evidence or approval.
  const config = await attempt.graph.updateState(attempt.config, { outcome: undefined }, "publicationApproval");
  await attempt.graph.updateState(config, new Command({ goto: "publish" }), "evidenceGate");
  await attempt.graph.invoke(null, attempt.config);
  const { values } = await attempt.status();
  attempt.close();
  assert.equal(values.outcome, "blocked");
  assert.deepEqual(values.events.at(-1), { type: "publication.refused", detail: "test run missing; publication not approved" });
  assert.deepEqual(publications(dir), []);
});

test("QA and the Judge get independent input and the Judge has no tools", () => {
  const dir = world();
  toPublication(dir);
  const by = Object.fromEntries(calls(dir).map((c) => [c.role, c]));
  assert.deepEqual(Object.keys(JSON.parse(by.qa!.input)), ["requirements", "candidate", "testRun"]);
  assert.deepEqual(Object.keys(JSON.parse(by.judge!.input)), ["requirements", "testRun", "qa"]);
  for (const role of ["qa", "judge"]) assert.ok(!by[role]!.input.includes(CODER_CLAIM));
  assert.equal(by.judge!.tools, 0);
});
