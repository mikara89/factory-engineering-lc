import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptCandidate, digest, publicationGaps, type Evidence, type Execution } from "./rules.js";

const execution = (role: Execution["role"], over: Partial<Execution> = {}): Execution => ({
  attempt: "a", role, containerId: role, imageId: "i", network: "none", readOnlyRoot: true, capabilities: [], noNewPrivileges: true,
  user: "1000:1000", mounts: [], memoryBytes: 1, pidsLimit: 1, startedAt: "", finishedAt: "", exitCode: 0, outOfMemory: false, timedOut: false, ...over,
});
const good: Evidence = {
  attempt: "a", baseCommit: "c", coding: execution("coding"), diff: "d", verification: execution("verification"),
  verifiedDiff: digest("d"), verificationInputs: "v", cases: [{ input: 1, expected: 1, actual: 1, pass: true }],
};

test("complete evidence can be published", () => assert.deepEqual(publicationGaps(good), []));
for (const [change, gap] of [
  [{ coding: execution("coding", { attempt: "b" }) }, "coding belongs to another attempt"],
  [{ verification: execution("verification", { attempt: "b" }) }, "verification belongs to another attempt"],
  [{ verification: execution("verification", { containerId: "coding" }) }, "coding and verification shared a container"],
  [{ verifiedDiff: digest("other") }, "verification is for another diff"],
  [{ verification: undefined }, "verification missing"],
  [{ cases: [] }, "no verification cases"],
  [{ coding: execution("coding", { network: "bridge" }) }, "coding container has network"],
  [{ coding: execution("coding", { mounts: ["/host"] }) }, "coding container has host mounts or volumes"],
  [{ coding: execution("coding", { user: "" }) }, "coding container runs as root"],
] as [Partial<Evidence>, string][]) {
  test(`blocked: ${gap}`, () => assert.deepEqual(publicationGaps({ ...good, ...change } as Evidence), [gap]));
}

const base = { "package.json": "{}", "src/a.js": "1" };
test("only text changes under src are accepted", () => {
  assert.equal(acceptCandidate(base, { ...base, "src/a.js": "2", "src/sub/b.js": "3" }).ok, true);
  for (const path of ["../x.js", "src/../../x.js", "/etc/x.js", "src\\..\\x.js", ".git/hooks/pre-commit", "src/.git/x.js", "test/a.js", "C:/x.js", "src/a.js\n"]) {
    assert.equal(acceptCandidate(base, { ...base, [path]: "x" }).ok, false, path);
  }
  assert.deepEqual(acceptCandidate(base, base), { ok: false, why: "no change" });
  assert.deepEqual(acceptCandidate(base, { "src/a.js": "1" }), { ok: false, why: "out of scope: package.json" });
  for (const output of [undefined, null, "x", [], { ...base, "src/a.js": 5 }]) assert.equal(acceptCandidate(base, output).ok, false);
});
