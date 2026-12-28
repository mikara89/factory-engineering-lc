import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("the hosts run the unchanged workflow from issue #7", () => {
  for (const file of ["rules.ts", "workflow.ts"]) {
    assert.equal(readFileSync(`src/shared/${file}`, "utf8"), readFileSync(`../phase1-workflow/src/${file}`, "utf8"));
  }
});
