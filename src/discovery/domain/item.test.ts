import assert from "node:assert/strict";
import { test } from "node:test";
import type { AttemptStatus } from "./attempt.js";
import { type Item, statusOf, whyNotCancel, whyNotDecide, whyNotRetry } from "./item.js";

const item = (changes: Partial<Item> = {}): Item => ({
  id: "1",
  owner: "ana",
  request: "Round totals",
  createdAt: new Date(0),
  work: "idle",
  ...changes,
});
const decision = (action: "approve" | "change" | "decline") => ({ actor: "ana", action, version: 1, comment: "" });
const cancelled = item({ cancelledAt: new Date(0), work: "pending" });

test("the status follows cancel, then work, then the analysis", () => {
  const cases: [Item, AttemptStatus | undefined, string][] = [
    [cancelled, "waiting-for-decision", "cancelled"],
    [item({ work: "pending" }), undefined, "working"],
    [item({ work: "pending" }), "analysis-failed", "working"],
    [item({ work: "failed" }), "analysis-failed", "analysis-failed"],
    [item({ work: "failed" }), "waiting-for-decision", "failed"],
    [item({ work: "failed" }), undefined, "failed"],
    [item(), "waiting-for-decision", "waiting-for-decision"],
    [item(), "approved", "approved"],
    [item(), "interrupted", "failed"],
  ];
  for (const [given, analysis, expected] of cases) {
    assert.equal(statusOf(given, analysis), expected);
  }
});

test("a person decides only on idle work", () => {
  assert.equal(whyNotDecide(item()), undefined);
  assert.match(whyNotDecide(cancelled) ?? "", /cancelled/);
  assert.match(whyNotDecide(item({ work: "pending" })) ?? "", /works on/);
  assert.match(whyNotDecide(item({ work: "failed" })) ?? "", /Retry/);
});

test("a final decision cannot be cancelled, also before a worker applies it", () => {
  assert.equal(whyNotCancel(item({ work: "pending" })), undefined);
  assert.equal(whyNotCancel(item({ decision: decision("change") })), undefined);
  assert.match(whyNotCancel(item({ decision: decision("approve"), work: "pending" })) ?? "", /final/);
  assert.match(whyNotCancel(item({ decision: decision("decline") })) ?? "", /final/);
});

test("everything that is shown as failed can be retried, and nothing else", () => {
  const analyses: (AttemptStatus | undefined)[] = [
    undefined,
    "interrupted",
    "waiting-for-decision",
    "analysis-failed",
    "approved",
    "declined",
  ];
  for (const work of ["pending", "idle", "failed"] as const) {
    for (const analysis of analyses) {
      const given = item({ work });
      const isFailed = ["failed", "analysis-failed"].includes(statusOf(given, analysis));
      assert.equal(whyNotRetry(given, analysis) === undefined, isFailed, `${work} ${analysis}`);
    }
  }
  assert.match(whyNotRetry(item({ work: "failed", cancelledAt: new Date(0) }), undefined) ?? "", /cancelled/);
});
