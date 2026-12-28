import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { runCoder } from "./attempt.js";
import { fillMemory, hang, probe } from "./coders.js";
import { isolationGaps } from "./rules.js";
import { cleanUp, containersOf } from "./sandbox.js";

// A fake credential in the Factory environment and in a file on the host. No real credential is used.
const canary = `fake-credential-${randomUUID()}`;
process.env.FACTORY_FAKE_CREDENTIAL = canary;
process.env.http_proxy = `http://user:${canary}@proxy.invalid`;
const outside = mkdtempSync(join(tmpdir(), "factory-outside-"));
writeFileSync(join(outside, "secret.txt"), canary);
after(() => rmSync(outside, { recursive: true, force: true }));

const report = (stdout: string) => JSON.parse(JSON.parse(stdout).log);

describe("isolation", { concurrency: 3 }, () => {
  test("coding cannot reach the host, a credential, the network or the engine", async () => {
    const { stdout, execution } = await runCoder(randomUUID(), probe(canary));
    assert.deepEqual(report(stdout), {
      found: [], interfaces: [], connection: "ENETUNREACH", writable: [], uid: 1000,
      capabilities: "0000000000000000", noNewPrivileges: "1", engineSocket: false,
    });
    assert.deepEqual(isolationGaps(execution), []);
  });

  test("control: the same probe finds everything in a weakened container", async () => {
    const { stdout, execution } = await runCoder(randomUUID(), probe(canary), { unsafeNetwork: "bridge", unsafeArgs: [
      "--read-only=false", "--user", "0:0",
      "--volume", `${outside}:/host:ro`, "--env", `FACTORY_FAKE_CREDENTIAL=${canary}`,
    ] });
    const seen = report(stdout);
    assert.deepEqual(seen.found.sort(), ["/host/secret.txt", "environment"]);
    assert.ok(seen.interfaces.length > 0);
    assert.ok(seen.writable.length > 0);
    assert.deepEqual(isolationGaps(execution), [
      "coding container has network", "coding container root filesystem is writable",
      "coding container runs as root", "coding container has host mounts or volumes",
    ]);
  });

  test("a coder that never ends is stopped and removed", async () => {
    const attempt = randomUUID();
    const { execution } = await runCoder(attempt, hang, { timeoutSeconds: 4 });
    assert.equal(execution.timedOut, true);
    assert.notEqual(execution.exitCode, 0);
    assert.deepEqual(await containersOf(attempt), []);
  });

  test("a coder that fills memory does not finish", async () => {
    const { execution } = await runCoder(randomUUID(), fillMemory);
    assert.notEqual(execution.exitCode, 0);
    assert.equal(execution.timedOut, false);
  });

  test("recovery removes the containers of one attempt only", async () => {
    const [lost, other] = [randomUUID(), randomUUID()];
    const runs = [lost, other].map((a) => runCoder(a, hang, { timeoutSeconds: 12 }).catch(() => undefined));
    while ((await containersOf(lost)).length + (await containersOf(other)).length < 2) await new Promise((r) => setTimeout(r, 200));
    await cleanUp(lost);
    assert.deepEqual(await containersOf(lost), []);
    assert.equal((await containersOf(other)).length, 1);
    await cleanUp(other);
    await Promise.all(runs);
  });
});
