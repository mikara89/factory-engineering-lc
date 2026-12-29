import assert from "node:assert/strict";
import { test } from "node:test";
import { TestSignIn } from "factory/adapters/sign-in/test-sign-in.js";
import type { ItemService } from "factory/discovery/application/item-service.js";
import { buildApi } from "./api.js";

const ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const authorization = "Bearer 0123456789abcdef";

test("a change is accepted only as JSON, so a page of another origin cannot send it", async () => {
  let changes = 0;
  const change = async () => {
    changes++;
    return {};
  };
  const items = { create: change, decide: change, cancel: change, retry: change } as unknown as ItemService;
  const signIn = new TestSignIn("ana:0123456789abcdef");
  const api = buildApi({ items, signIn, checkHealth: async () => {} });
  const decision = JSON.stringify({ action: "approve", version: 1 });
  const post = async (path: string, type: string | undefined, payload?: string) => {
    const headers = { authorization, ...(type && { "content-type": type }) };
    return (await api.inject({ method: "POST", url: `/items${path}`, headers, ...(payload && { payload }) }))
      .statusCode;
  };

  // A browser sends these without asking the server first.
  for (const type of [undefined, "text/plain", "application/x-www-form-urlencoded", "text/plain; application/json"]) {
    assert.equal(await post(`/${ID}/cancel`, type), 415, type);
    assert.equal(await post(`/${ID}/retry`, type), 415, type);
    assert.equal(await post(`/${ID}/decisions`, type, decision), 415, type);
  }
  assert.equal(changes, 0);

  assert.equal(await post(`/${ID}/cancel`, "application/json", "{}"), 200);
  assert.equal(await post(`/${ID}/decisions`, "application/json; charset=utf-8", decision), 202);
  assert.equal(changes, 2);
});
