import assert from "node:assert/strict";
import { test } from "node:test";
import { TestSignIn } from "./test-sign-in.js";

const TOKEN = "0123456789abcdef";

test("a token identifies one user", async () => {
  const signIn = new TestSignIn(`ana:${TOKEN},ben:${TOKEN}2`);
  assert.deepEqual(await signIn.check(`Bearer ${TOKEN}`), { kind: "user", user: { id: "ana", name: "ana" } });
  assert.deepEqual(await signIn.check(`Bearer ${TOKEN}2`), { kind: "user", user: { id: "ben", name: "ben" } });
  for (const wrong of [undefined, "", TOKEN, "Bearer ", "Bearer ana", `Basic ${TOKEN}`]) {
    assert.deepEqual(await signIn.check(wrong), { kind: "not-signed-in" });
  }
});

test("unsafe test users are refused", () => {
  for (const users of [undefined, "", "ana", "ana:short", `Analyst:${TOKEN}`, `ana:${TOKEN},ben:${TOKEN}`]) {
    assert.throws(() => new TestSignIn(users));
  }
});
