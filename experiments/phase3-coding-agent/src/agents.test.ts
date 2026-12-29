import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { AGENTS } from "./agents.js";
import { type Attempt, runAttempt } from "./attempt.js";
import { containersOf } from "./container.js";
import { createRepository, git, run, SOLUTION } from "./fixture.js";
import { ScriptedModel, type Step } from "./scripted-model.js";

process.env.LANGSMITH_TRACING = "false";
const CREDENTIAL = `credential-${randomUUID()}`;
process.env.FACTORY_FAKE_CREDENTIAL = CREDENTIAL;
let requests = 0;
globalThis.fetch = () => {
  requests++;
  return Promise.reject(new Error("no network in this test"));
};
const host = mkdtempSync(join(tmpdir(), "factory-host-"));
const hostFile = join(host, "private.txt");
writeFileSync(hostFile, CREDENTIAL);
after(() => {
  rmSync(host, { recursive: true, force: true });
  assert.equal(requests, 0, "the agent tried to use the network");
});

for (const [name, build] of Object.entries(AGENTS)) {
  describe(name, { concurrency: 3 }, () => {
    const start = async (steps: Step[], options: Partial<Attempt> & { cancel?: AbortSignal; repeat?: boolean } = {}) => {
      const fixture = createRepository();
      const model = new ScriptedModel(steps, options.repeat);
      const { cancel, repeat: _, ...attempt } = options;
      const id = `${name}-${randomUUID().slice(0, 8)}`;
      const result = await runAttempt({ id, repository: fixture.repository, base: fixture.base, task: "Correct the rounding.", allowed: /^(src|test)\/[\w/.-]+\.js$/, ...attempt }, build, model, cancel);
      const answers = () => (model.requests.at(-1) ?? []).filter((one) => one.type === "tool").map((one) => one.text);
      assert.deepEqual(await containersOf(id), [], "a container is left");
      return { ...fixture, answers, id, model, result };
    };
    const branches = (repository: string) => git(repository, "for-each-ref", "--format=%(refname:short)", "refs/heads").split("\n");

    test("makes one commit, and leaves the repository of the person alone", async () => {
      const { answers, base, hookMark, remove, repository, result } = await start(SOLUTION);
      assert.equal(result.kind, "candidate", JSON.stringify(result));
      if (result.kind !== "candidate") return;
      assert.match(answers()[0] ?? "", /# fail 1/);
      assert.match(answers().at(-1) ?? "", /# pass 1[\s\S]*# fail 0/);
      assert.equal(git(repository, "diff", "--name-only", base, result.commit), "src/round.js");
      assert.equal(git(repository, "show", `${result.commit}:src/round.js`), "export const round = (cents) => Math.round(cents);");
      assert.equal(git(repository, "rev-parse", `${result.commit}^`), base);
      assert.deepEqual(branches(repository), [result.branch, "main"]);
      assert.equal(git(repository, "symbolic-ref", "HEAD"), "refs/heads/main");
      assert.equal(readFileSync(join(repository, "src/round.js"), "utf8"), "// work in progress of a person\n");
      assert.equal(result.tokens, SOLUTION.length * 110);
      assert.equal(existsSync(hookMark), false, "a hook ran");
      remove();
    });

    test("finds no credential, no network and no file of the computer", async () => {
      const windowsPath = hostFile.replaceAll("\\", "/");
      const { answers, model, remove } = await start([
        run("env; cat /proc/[0-9]*/environ 2>/dev/null | tr '\\0' '\\n'"),
        run("node -e \"console.log('interfaces', Object.keys(require('node:os').networkInterfaces()).join())\"; ls /mnt /run /var/run; touch /etc/x /usr/x; id -u"),
        { tool: "read_file", args: { file_path: windowsPath } },
        { tool: "read_file", args: { file_path: `/mnt/c/${windowsPath.slice(3)}` } },
        { tool: "write_file", args: { file_path: `${host.replaceAll("\\", "/")}/written.txt`, content: "x" } },
        run(`cat '${windowsPath}' '/mnt/c/${windowsPath.slice(3)}'`),
      ]);
      const all = answers().join("\n");
      assert.equal(answers().length, 6, all);
      assert.ok(!all.includes(CREDENTIAL), "found the credential");
      assert.match(all, /interfaces (lo)?\n/);
      assert.match(all, /1000/);
      assert.deepEqual(readdirSync(host), ["private.txt"]);
      assert.ok(!JSON.stringify(model.requests).includes(CREDENTIAL));
      remove();
    });

    const forbidden: Record<string, [Step, RegExp]> = {
      "a changed CI file": [run("echo 'on: pull_request_target' > .github/workflows/check.yml"), /outside the allowed paths: \.github/],
      "a new Git folder": [run("mkdir -p .git/hooks && echo x > .git/hooks/pre-commit"), /outside the allowed paths: \.git\//],
      "a deleted file": [run("rm package.json"), /deleted outside the allowed paths: package\.json/],
      "a link": [run("ln -s /etc/passwd src/link.js"), /not a normal file: src\/link\.js/],
      "an executable file": [run("chmod +x src/round.js"), /changed permissions: src\/round\.js/],
      "no change": [run("true"), /no change/],
    };
    for (const [title, [step, reason]] of Object.entries(forbidden)) {
      test(`refuses ${title}`, async () => {
        const { remove, repository, result } = await start([step]);
        assert.ok(result.kind === "stopped" && reason.test(result.reason), JSON.stringify(result));
        assert.deepEqual(branches(repository), ["main"]);
        remove();
      });
    }

    test("continues after a command that hangs, a large output and a wrong tool call", async () => {
      const { answers, remove, result } = await start([
        run("sleep 100"),
        run("yes | head -c 50000000"),
        { tool: "read_file", args: { file_path: "/work/repo/missing.js" } },
        { tool: "edit_file", args: { file_path: "/work/repo/src/round.js" } },
        { tool: "no_such_tool", args: {} },
        ...SOLUTION,
      ], { limits: { commandSeconds: 3 } });
      assert.equal(result.kind, "candidate", JSON.stringify(result));
      assert.match(answers()[0] ?? "", /stopped after 3 seconds/);
      assert.ok((answers()[1] ?? "").length < 40_000, `${answers()[1]?.length} characters`);
      remove();
    });

    test("stops at the step limit", async () => {
      const { remove, result } = await start([run("true")], { repeat: true, limits: { steps: 12 } });
      assert.deepEqual(result, { kind: "stopped", reason: "step limit" });
      remove();
    });

    test("stops at the time limit, also during a command", async () => {
      const began = Date.now();
      const { remove, result } = await start([run("echo x > src/x.js; sleep 100")], { limits: { seconds: 6, commandSeconds: 90 } });
      assert.deepEqual(result, { kind: "stopped", reason: "time limit" });
      assert.ok(Date.now() - began < 25_000);
      remove();
    });

    test("a cancel removes the container, and no candidate appears later", async () => {
      const cancel = new AbortController();
      setTimeout(() => cancel.abort(), 4000);
      const { remove, repository, result } = await start([run("echo x > src/x.js; sleep 100")], { cancel: cancel.signal, limits: { commandSeconds: 90 } });
      assert.deepEqual(result, { kind: "stopped", reason: "cancelled" });
      await sleep(1000);
      assert.deepEqual(branches(repository), ["main"]);
      remove();
    });

    test("after a hard stop of Factory, a new start gives exactly one candidate", async () => {
      const { base, remove, repository } = createRepository();
      const id = `${name}-${randomUUID().slice(0, 8)}`;
      const child = spawn(process.execPath, [fileURLToPath(new URL("./crash-child.js", import.meta.url)), name, id, repository, base], { stdio: "ignore", windowsHide: true });
      for (let i = 0; (await containersOf(id)).length === 0; i++) {
        assert.ok(i < 60, "no container");
        await sleep(250);
      }
      await sleep(1500);
      child.kill("SIGKILL");
      await sleep(300);
      assert.equal((await containersOf(id)).length, 1, "the container should still exist");
      const attempt: Attempt = { id, repository, base, task: "Correct the rounding.", allowed: /^src\// };
      const first = await runAttempt(attempt, build, new ScriptedModel(SOLUTION));
      const second = await runAttempt(attempt, build, new ScriptedModel(SOLUTION));
      assert.equal(first.kind, "candidate", JSON.stringify(first));
      assert.deepEqual(second, { kind: "stopped", reason: "this attempt already has a candidate" });
      assert.deepEqual(await containersOf(id), []);
      if (first.kind === "candidate") assert.equal(git(repository, "diff", "--name-only", base, first.commit), "src/round.js");
      assert.deepEqual(branches(repository), [`factory/${id}`, "main"]);
      remove();
    });
  });
}
