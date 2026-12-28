import assert from "node:assert/strict";
import { test } from "node:test";
import { publications, type Scenario } from "./doubles.js";
import { run, toPublication, world } from "./harness.js";

for (const [scenario, gap] of [
  [{ testRun: "missing" }, "test run missing"],
  [{ testRun: "fail" }, "test run failed"],
  [{ qa: "missing" }, "QA report missing"],
  [{ qa: "fail" }, "QA did not pass"],
  [{ judge: "not-ready" }, "Judge verdict is not ready"],
  [{ judge: "calls-a-tool" }, "Judge verdict missing"],
] as [Scenario, string][]) {
  test(`publication is blocked: ${gap} (${JSON.stringify(scenario)})`, () => {
    const dir = world();
    const state = toPublication(dir, scenario);
    assert.equal(state.values.outcome, "blocked");
    assert.equal(state.pending, undefined);
    assert.deepEqual(state.values.events.at(-1), { type: "evidence.blocked", detail: gap });
    assert.deepEqual(publications(dir), []);
  });
}
