import { test } from "node:test";
import assert from "node:assert/strict";
import { runSpike } from "./spike.js";

// Never enable external tracing for this deterministic experiment.
process.env.LANGSMITH_TRACING = "false";
process.env.LANGCHAIN_TRACING_V2 = "false";

test("LangChain and LangGraph process a deterministic model response", async () => {
  const expected = { summary: "Inspect failing test", action: "investigate" };
  assert.deepEqual(await runSpike("A unit test fails", expected), expected);
});

test("invalid structured response is rejected", async () => {
  await assert.rejects(
    runSpike("A unit test fails", { summary: "", action: "publish" })
  );
});
