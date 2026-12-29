import assert from "node:assert/strict";
import { test } from "node:test";
import { CallbackManager } from "@langchain/core/callbacks/manager";
import { disableTracing } from "./tracing.js";

const NAMES = ["LANGSMITH_TRACING_V2", "LANGCHAIN_TRACING_V2", "LANGSMITH_TRACING", "LANGCHAIN_TRACING"];
const tracers = async (): Promise<number> => (await CallbackManager.configure())?.handlers.length ?? 0;

test("no setting of the environment can turn on tracing", async () => {
  for (const name of NAMES) {
    for (const other of NAMES) {
      delete process.env[other];
    }
    process.env[name] = "true";
    assert.equal(await tracers(), 1, `${name} does not turn on tracing, so this test proves nothing`);
    disableTracing();
    assert.equal(await tracers(), 0, name);
  }
});
