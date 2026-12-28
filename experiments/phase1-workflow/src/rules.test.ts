import assert from "node:assert/strict";
import { test } from "node:test";
import { checkApproval, digest, evidenceGaps, publicationBlockers, publicationSubject, type Approval, type Work } from "./rules.js";

const authority = { owner: ["implementation", "publication"], "requirements-owner": ["implementation"] } as const;
const requirements = { recommendation: "implement" as const, summary: "s", criteria: ["a", "b"] };
const candidate = { diff: "d" };
const work: Work = {
  requirements, candidate,
  testRun: { subject: digest(candidate), exitCode: 0 },
  qa: { outcome: "pass", checkedCriteria: ["a", "b"] },
  verdict: { verdict: "ready", reason: "r" },
  approvals: [],
};
const approval = (kind: Approval["kind"], subject: string): Approval => ({ kind, subject, actor: "owner", decision: "approve", reason: "r" });

test("complete evidence has no gaps", () => assert.deepEqual(evidenceGaps(work), []));

for (const [name, change, gap] of [
  ["missing test run", { testRun: undefined }, "test run missing"],
  ["failed test run", { testRun: { subject: digest(candidate), exitCode: 1 } }, "test run failed"],
  ["test run of another candidate", { testRun: { subject: "other", exitCode: 0 } }, "test run is for a different candidate"],
  ["missing QA", { qa: undefined }, "QA report missing"],
  ["unchecked criterion", { qa: { outcome: "pass", checkedCriteria: ["a"] } }, "criterion not checked: b"],
  ["missing verdict", { verdict: undefined }, "Judge verdict missing"],
] as [string, Partial<Work>, string][]) {
  test(`${name} blocks readiness`, () => assert.deepEqual(evidenceGaps({ ...work, ...change }), [gap]));
}

test("approval must match kind, subject and authority", () => {
  const expected = { kind: "publication", subject: "x" } as const;
  assert.equal(checkApproval(approval("publication", "x"), expected, authority).ok, true);
  assert.equal(checkApproval(approval("implementation", "x"), expected, authority).ok, false);
  assert.equal(checkApproval(approval("publication", "y"), expected, authority).ok, false);
  for (const actor of ["requirements-owner", "coder", "toString", ""]) {
    assert.equal(checkApproval({ ...approval("publication", "x"), actor }, expected, authority).ok, false, actor);
  }
  assert.equal(checkApproval(true, expected, authority).ok, false);
});

test("changing requirements or candidate invalidates earlier approvals", () => {
  const approvals = [approval("implementation", digest(requirements)), approval("publication", publicationSubject(work))];
  assert.deepEqual(publicationBlockers({ ...work, approvals }, authority), []);
  const changed = { ...work, approvals, requirements: { ...requirements, summary: "changed" } };
  assert.deepEqual(publicationBlockers(changed, authority), ["implementation not approved", "publication not approved"]);
});
