import assert from "node:assert/strict";
import { test } from "node:test";
import { selectApiAccess } from "./select-sign-in.js";

const TEST = { FACTORY_TEST_USERS: "ana:0123456789abcdef" };
const ENTRA = {
  FACTORY_SIGN_IN: "entra",
  FACTORY_ENTRA_TENANT_ID: "11111111-1111-1111-1111-111111111111",
  FACTORY_ENTRA_API_ID: "22222222-2222-2222-2222-222222222222",
  FACTORY_ENTRA_CLIENT_IDS: "33333333-3333-3333-3333-333333333333, 44444444-4444-4444-4444-444444444444",
};

test("only real sign-in can be used from other computers", () => {
  assert.equal(selectApiAccess(TEST).host, "127.0.0.1");
  assert.throws(() => selectApiAccess({ ...TEST, FACTORY_HOST: "0.0.0.0" }), /not safe on a network/);
  assert.equal(selectApiAccess(ENTRA).host, "127.0.0.1");
  assert.equal(selectApiAccess({ ...ENTRA, FACTORY_HOST: "" }).host, "127.0.0.1");
  assert.equal(selectApiAccess({ ...ENTRA, FACTORY_HOST: "0.0.0.0" }).host, "0.0.0.0");
});

test("incomplete or unsafe settings are refused", () => {
  assert.throws(() => selectApiAccess({ FACTORY_SIGN_IN: "none" }), /unknown FACTORY_SIGN_IN/);
  for (const name of ["FACTORY_ENTRA_TENANT_ID", "FACTORY_ENTRA_API_ID", "FACTORY_ENTRA_CLIENT_IDS"]) {
    assert.throws(() => selectApiAccess({ ...ENTRA, [name]: undefined }), new RegExp(name));
    assert.throws(() => selectApiAccess({ ...ENTRA, [name]: "common" }), new RegExp(name));
  }
});
