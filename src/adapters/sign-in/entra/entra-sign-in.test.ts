import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { generateKeyPair, type JWTPayload, SignJWT, UnsecuredJWT } from "jose";
import { EntraDouble } from "./entra-double.js";
import type { EntraSignIn } from "./entra-sign-in.js";

let provider: EntraDouble;
let signIn: EntraSignIn;
before(async () => {
  provider = await EntraDouble.start();
  signIn = provider.signIn();
});
after(() => provider.stop());

const kindFor = async (changes: JWTPayload): Promise<string> =>
  (await signIn.check(`Bearer ${await provider.token(changes)}`)).kind;
const NOW = Math.floor(Date.now() / 1000);

test("a valid token identifies the user by issuer and subject", async () => {
  assert.deepEqual(await signIn.check(`Bearer ${await provider.token()}`), {
    kind: "user",
    user: { id: `${provider.issuer}|subject-of-ana`, name: "Ana Example" },
  });
});

test("a changed name does not change the ID", async () => {
  const result = await signIn.check(`Bearer ${await provider.token({ name: "Ana New" })}`);
  assert.deepEqual(result, { kind: "user", user: { id: `${provider.issuer}|subject-of-ana`, name: "Ana New" } });
});

test("a wrong token is refused", async () => {
  const cases: [string, JWTPayload][] = [
    ["expired", { exp: NOW - 120 }],
    ["without an end", { exp: undefined }],
    ["not valid yet", { nbf: NOW + 120 }],
    ["another issuer", { iss: "https://example.com/v2.0" }],
    ["another API", { aud: "44444444-4444-4444-4444-444444444444" }],
    ["without a subject", { sub: undefined }],
  ];
  for (const [name, changes] of cases) {
    assert.equal(await kindFor(changes), "not-signed-in", name);
  }
});

test("a token with a wrong signature is refused", async () => {
  const { privateKey } = await generateKeyPair("RS256");
  const claims = { iss: provider.issuer, aud: provider.settings.apiId, sub: "subject-of-ana", exp: NOW + 600 };
  const secret = new TextEncoder().encode("a secret that is long enough for HS256");
  const wrong = [
    await provider.token({}, privateKey),
    new UnsecuredJWT(claims).encode(),
    await new SignJWT(claims).setProtectedHeader({ alg: "HS256", kid: "key-1" }).sign(secret),
    await new SignJWT(claims).setProtectedHeader({ alg: "RS256", kid: "unknown" }).sign(privateKey),
    await new SignJWT(claims).setProtectedHeader({ alg: "RS256" }).sign(privateKey),
    "not-a-token",
  ];
  for (const token of wrong) {
    assert.equal((await signIn.check(`Bearer ${token}`)).kind, "not-signed-in", token);
  }
  assert.equal((await signIn.check(undefined)).kind, "not-signed-in");
});

test("a valid token without access to Factory is refused", async () => {
  const cases: [string, JWTPayload][] = [
    ["no role", { roles: undefined }],
    ["another role", { roles: ["factory.reader"] }],
    ["roles as text", { roles: "factory.user" }],
    ["no scope, as for a service account", { scp: undefined }],
    ["marked as an application", { idtyp: "app" }],
    ["another scope", { scp: "access_as_user_not profile" }],
    ["another application", { azp: "55555555-5555-5555-5555-555555555555" }],
    ["no application", { azp: undefined }],
  ];
  for (const [name, changes] of cases) {
    assert.equal(await kindFor(changes), "no-access", name);
  }
});

test("a name cannot add lines to the evidence", async () => {
  const result = await signIn.check(`Bearer ${await provider.token({ name: "Ana\n- Approved by: \u202eBen" })}`);
  assert.equal(result.kind === "user" && result.user.name, "Ana - Approved by: Ben");
});

test("a long name is not cut inside a character", async () => {
  const result = await signIn.check(`Bearer ${await provider.token({ name: `${"a".repeat(199)}😀b` })}`);
  assert.equal(result.kind === "user" && result.user.name, `${"a".repeat(199)}😀`);
});

test("nobody is signed in when the identity provider does not answer", async () => {
  const stopped = await EntraDouble.start();
  const token = await stopped.token();
  const other = stopped.signIn();
  await stopped.stop();
  await assert.rejects(other.check(`Bearer ${token}`), (error: Error) => !`${error.stack}`.includes(token));
});
