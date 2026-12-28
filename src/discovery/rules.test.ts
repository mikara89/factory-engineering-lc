import assert from "node:assert/strict";
import { test } from "node:test";
import { checkDecision, proposalSchema } from "./rules.js";

const implement = { recommendation: "implement" as const, summary: "s", criteria: ["c"], openQuestions: [] };
const doNot = { recommendation: "do-not-implement" as const, summary: "s", missing: ["m"], alternatives: [] };
const current = { version: 2, proposal: implement };
const decision = { actor: "owner", action: "approve", version: 2, comment: "" };

test("a decision must be valid, for the current version, and by a person", () => {
  assert.equal(checkDecision(decision, current).ok, true);
  for (const [change, why] of [
    [{ version: 1 }, /current version is 2/],
    [{ version: 3 }, /current version is 2/],
    [{ actor: "Analyst " }, /agent cannot decide/],
    [{ actor: " " }, /invalid/],
    [{ action: "publish" }, /invalid/],
    [{ action: "change" }, /needs a comment/],
    [{ action: "decline", comment: "  " }, /needs a comment/],
  ] as const) {
    const check = checkDecision({ ...decision, ...change }, current);
    assert.match(check.ok ? "accepted" : check.why, why, JSON.stringify(change));
  }
  assert.equal(checkDecision(true, current).ok, false);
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

test("a proposal not to implement names what is missing or an alternative, and cannot be approved", () => {
  assert.equal(proposalSchema.safeParse(doNot).success, true);
  assert.equal(proposalSchema.safeParse({ ...doNot, missing: [], alternatives: ["a"] }).success, true);
  assert.equal(proposalSchema.safeParse({ ...doNot, missing: [] }).success, false);
  assert.equal(proposalSchema.safeParse({ ...implement, recommendation: "do-not-implement" }).success, false);
  const refused = checkDecision(decision, { version: 2, proposal: doNot });
  assert.match(refused.ok ? "accepted" : refused.why, /no requirements to approve/);
  for (const action of ["change", "decline"]) {
    assert.equal(
      checkDecision({ ...decision, action, comment: "c" }, { version: 2, proposal: doNot }).ok,
      true,
      action,
    );
  }
});
