import assert from "node:assert/strict";
import { test } from "node:test";
import { placeholderAnalyst } from "./placeholder-analyst.js";

test("the placeholder analyses several requests in one process", async () => {
  const analyst = placeholderAnalyst();
  for (const request of ["first", "second"]) {
    const { output } = await analyst.propose({ request, comments: [] });
    assert.equal((output as { summary: string }).summary, request);
  }
});
