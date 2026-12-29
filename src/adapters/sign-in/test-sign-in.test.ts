import assert from "node:assert/strict";
import { test } from "node:test";
import { TestSignIn } from "./test-sign-in.js";

const TOKEN = "0123456789abcdef";

test("a token identifies one user", async () => {
  const signIn = new TestSignIn(`ana:${TOKEN},ben:${TOKEN}2`);
  assert.equal(await signIn.userOf(`Bearer ${TOKEN}`), "ana");
  assert.equal(await signIn.userOf(`Bearer ${TOKEN}2`), "ben");
  for (const wrong of [undefined, "", TOKEN, "Bearer ", "Bearer ana", `Basic ${TOKEN}`]) {
    assert.equal(await signIn.userOf(wrong), undefined);
  }
});

test("unsafe test users are refused", () => {
  for (const users of [undefined, "", "ana", "ana:short", `Analyst:${TOKEN}`, `ana:${TOKEN},ben:${TOKEN}`]) {
    assert.throws(() => new TestSignIn(users));
  }
});
