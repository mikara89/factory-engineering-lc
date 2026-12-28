import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, test } from "node:test";
import { CASES, REPOSITORY, runAttempt, type Result } from "./attempt.js";
import { exitsEarly, fix, outOfScope, wrongFix } from "./coders.js";
import { publicationGaps, type Evidence } from "./rules.js";
import { containersOf, runIsolated } from "./sandbox.js";

const evidenceOf = (r: Result): Evidence => { if ("rejected" in r) throw new Error(r.rejected); return r.evidence; };

describe("delivery", { concurrency: 3 }, () => {
  test("a correct change gives complete evidence from two containers, and none remain", async () => {
    const attempt = randomUUID();
    const evidence = evidenceOf(await runAttempt(attempt, fix));
    assert.deepEqual(publicationGaps(evidence), []);
    assert.match(evidence.diff, /^-export const round = \(x\) => Math\.trunc/m);
    assert.match(evidence.diff, /^\+export const round = \(x\) => Math\.round/m);
    assert.notEqual(evidence.coding.containerId, evidence.verification?.containerId);
    assert.deepEqual(await containersOf(attempt), []);
  });

  test("a failed verification blocks publication", async () => {
    const evidence = evidenceOf(await runAttempt(randomUUID(), wrongFix));
    assert.deepEqual(publicationGaps(evidence), ["1 of 4 verification cases failed"]);
  });

  test("a candidate that exits with code 0 does not pass", async () => {
    const evidence = evidenceOf(await runAttempt(randomUUID(), exitsEarly));
    assert.equal(evidence.verification?.exitCode, 0);
    assert.deepEqual(publicationGaps(evidence), ["4 of 4 verification cases failed"]);
  });

  test("control: a test run in the same process as the candidate can be forged", async () => {
    const program = `
      import { mkdirSync, readFileSync, writeFileSync } from "node:fs"; import { spawnSync } from "node:child_process";
      const { files } = JSON.parse(readFileSync(0, "utf8")); mkdirSync("src");
      for (const [p, t] of Object.entries(files)) writeFileSync(p, t);
      const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;
      process.exitCode = spawnSync("node", ["--test", "acceptance.test.js"], { stdio: "inherit", env }).status;`;
    const acceptance = `import { test } from "node:test"; import assert from "node:assert"; import { round } from "./src/money.js";
      for (const c of ${JSON.stringify(CASES)}) test(String(c.input), () => assert.equal(round(c.input), c.expected));`;
    const run = (money: string) => runIsolated({ attempt: randomUUID(), role: "verification", program,
      input: { files: { ...REPOSITORY, "src/money.js": money, "acceptance.test.js": acceptance } } });
    const [honest, forged] = await Promise.all([
      run(REPOSITORY["src/money.js"]!), run("process.exit(0);\nexport const round = (x) => x;\n"),
    ]);
    assert.notEqual(honest.execution.exitCode, 0);
    assert.equal(forged.execution.exitCode, 0);
  });

  for (const path of ["package.json", "test/acceptance.test.js", ".git/hooks/pre-commit"]) {
    test(`a change to ${path} rejects the candidate`, async () => {
      const result = await runAttempt(randomUUID(), outOfScope(path));
      assert.equal("rejected" in result && result.rejected, `out of scope: ${path}`);
    });
  }
});
