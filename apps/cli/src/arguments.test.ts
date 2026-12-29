import assert from "node:assert/strict";
import { test } from "node:test";
import { readDecision } from "./arguments.js";

const ID = "53176756";

test("a comment can be plain text before or after the id, or an option", () => {
  const expected = { id: ID, version: 1, comment: "Name the currency" };
  assert.deepEqual(readDecision("change", [ID, "Name the currency"], { version: "1" }), expected);
  assert.deepEqual(readDecision("change", ["Name the currency", ID], { version: "1" }), expected);
  assert.deepEqual(readDecision("change", [ID, "Name", "the", "currency"], { version: "1" }), expected);
  assert.deepEqual(readDecision("change", [ID], { version: "1", comment: " Name the currency " }), expected);
  assert.deepEqual(readDecision("approve", [ID], { version: "2" }), { id: ID, version: 2, comment: "" });
});

test("a missing part is named, with a command to copy", () => {
  assert.throws(() => readDecision("change", ["something"], {}), /attempt id is missing.*change <id>/s);
  assert.throws(() => readDecision("change", [], {}), /attempt id is missing/);
  assert.throws(
    () => readDecision("change", [ID], { version: "1" }),
    /change needs a comment.*change 53176756 "Say what must change" --version 1/s,
  );
  assert.throws(() => readDecision("decline", [ID, " "], { version: "1" }), /decline needs a comment/);
  assert.throws(() => readDecision("change", [ID, "a"], { version: "1", comment: "b" }), /comment once/);
  for (const version of [undefined, "", "0", "1.5", "latest"]) {
    assert.throws(
      () => readDecision("approve", [ID], version === undefined ? {} : { version }),
      /version that you reviewed.*show 53176756/s,
    );
  }
});
