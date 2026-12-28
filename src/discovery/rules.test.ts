import assert from "node:assert/strict";
import { test } from "node:test";
import { checkDecision, proposalSchema } from "./rules.js";

const decision = { actor: "owner", action: "approve", version: 2, comment: "" };

test("a decision must be valid, for the current version, and by a person", () => {
  assert.equal(checkDecision(decision, 2).ok, true);
  for (const [change, why] of [
    [{ version: 1 }, /current version is 2/],
    [{ version: 3 }, /current version is 2/],
    [{ actor: "Analyst " }, /agent cannot decide/],
    [{ actor: " " }, /invalid/],
    [{ action: "publish" }, /invalid/],
    [{ action: "change" }, /needs a comment/],
    [{ action: "decline", comment: "  " }, /needs a comment/],
  ] as const) {
    const check = checkDecision({ ...decision, ...change }, 2);
    assert.match(check.ok ? "accepted" : check.why, why, JSON.stringify(change));
  }
  assert.equal(checkDecision(true, 2).ok, false);
});

test("a proposal needs a summary and at least one criterion", () => {
  const proposal = { recommendation: "implement", summary: "s", criteria: ["c"], openQuestions: [] };
  assert.equal(proposalSchema.safeParse(proposal).success, true);
  for (const change of [
    { summary: " " },
    { criteria: [] },
    { criteria: [""] },
    { recommendation: "maybe" },
    { openQuestions: undefined },
  ]) {
    assert.equal(proposalSchema.safeParse({ ...proposal, ...change }).success, false, JSON.stringify(change));
  }
});
