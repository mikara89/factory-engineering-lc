import assert from "node:assert/strict";
import { test } from "node:test";
import type { Status } from "../attempt.js";
import type { Pause } from "../workflow.js";
import { nextStep } from "./next-step.js";

const progress = (status: Status, pause?: Pause) => ({
  attempt: { id: "1", status, request: "", versions: [], events: [] },
  pause,
});
const decision = { actor: "ana", action: "approve", version: 2, comment: "" } as const;

test("a worker starts, continues and repeats work", () => {
  assert.deepEqual(nextStep(undefined, undefined), { kind: "start" });
  assert.deepEqual(nextStep(progress("interrupted"), decision), { kind: "continue" });
  const failed = progress("analysis-failed", { kind: "analysis-failed", why: "no answer" });
  assert.deepEqual(nextStep(failed, decision), { kind: "analyse-again" });
});

test("a decision applies only to the version that waits", () => {
  const waiting = (version: number) => progress("waiting-for-decision", { kind: "decision", version });
  assert.deepEqual(nextStep(waiting(2), decision), { kind: "apply-decision", decision });
  assert.equal(nextStep(waiting(3), decision), undefined);
  assert.equal(nextStep(waiting(1), undefined), undefined);
});

test("nothing follows a final decision", () => {
  assert.equal(nextStep(progress("approved"), decision), undefined);
  assert.equal(nextStep(progress("declined"), undefined), undefined);
});
