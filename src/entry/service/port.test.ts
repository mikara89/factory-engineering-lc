import assert from "node:assert/strict";
import { test } from "node:test";
import { readPort } from "./port.js";

test("a wrong port is refused", () => {
  assert.equal(readPort(undefined), 3000);
  assert.equal(readPort("0"), 0);
  assert.equal(readPort("8080"), 8080);
  for (const wrong of ["", " ", "3000a", "-1", "1.5", "1e3", "65536"]) {
    assert.throws(() => readPort(wrong), /FACTORY_PORT/, wrong);
  }
});
