import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { readCertificate } from "./certificate.js";

const NOT_A_CERTIFICATE = fileURLToPath(import.meta.url);

test("without a certificate the service uses HTTP", () => {
  assert.equal(readCertificate({}), undefined);
});

test("a mistake in the certificate settings does not lead to HTTP", () => {
  const cases: [string, NodeJS.ProcessEnv][] = [
    ["only a certificate", { FACTORY_TLS_CERT_FILE: NOT_A_CERTIFICATE }],
    ["only a key", { FACTORY_TLS_KEY_FILE: NOT_A_CERTIFICATE }],
    ["empty settings", { FACTORY_TLS_CERT_FILE: "", FACTORY_TLS_KEY_FILE: "" }],
    ["missing files", { FACTORY_TLS_CERT_FILE: "missing.pem", FACTORY_TLS_KEY_FILE: "missing.key" }],
    ["other content", { FACTORY_TLS_CERT_FILE: NOT_A_CERTIFICATE, FACTORY_TLS_KEY_FILE: NOT_A_CERTIFICATE }],
  ];
  for (const [name, env] of cases) {
    assert.throws(() => readCertificate(env), /FACTORY_TLS_CERT_FILE/, name);
  }
});
