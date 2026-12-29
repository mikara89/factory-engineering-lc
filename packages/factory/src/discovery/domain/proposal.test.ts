import assert from "node:assert/strict";
import { test } from "node:test";
import { proposalSchema } from "./proposal.js";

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
