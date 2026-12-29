import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Attempt } from "../../discovery/domain/attempt.js";

const root = mkdtempSync(join(tmpdir(), "factory-cli-"));
after(() => rmSync(root, { recursive: true, force: true }));
const cli = fileURLToPath(new URL("../../cli.js", import.meta.url));

function runner(name: string) {
  const env = { ...process.env, FACTORY_ANALYST: "placeholder", FACTORY_DATA: join(root, name) };
  const run = (args: string[]) =>
    new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
      execFile(process.execPath, args, { env }, (error, stdout, stderr) =>
        resolve({ code: error ? Number(error.code) : 0, stdout, stderr }),
      );
    });
  const factory = (...args: string[]) => run([cli, ...args]);
  const attempt = async (...args: string[]): Promise<Attempt> => {
    const { code, stdout, stderr } = await factory(...args, "--json");
    if (code !== 0) {
      throw new Error(stderr);
    }
    return JSON.parse(stdout) as Attempt;
  };
  return { env, run, factory, attempt };
}

describe("command line", { concurrency: 4 }, () => {
  test("a request reaches approved requirements in separate processes", async () => {
    const { factory, attempt } = runner("approve");
    const { id } = await attempt("start", "Totals", "are", "wrong", "--actor", "owner");
    assert.equal((await factory("approve", id)).code, 1);
    await attempt("change", id, "Name the currency", "--version", "1", "--actor", "owner");
    assert.match((await factory("approve", id, "--version", "1")).stderr, /current version is 2/);
    const out = join(root, "requirements.md");
    assert.match((await factory("export", id, "--out", out)).stderr, /only approved requirements/);
    assert.equal((await attempt("approve", id, "--version", "2", "--actor", "owner")).status, "approved");
    assert.equal((await factory("export", id, "--out", out)).code, 0);
    assert.match(readFileSync(out, "utf8"), /Analyst: placeholder \(no real analysis\)/);
    assert.match((await factory("export", id, "--out", out)).stderr, /already exists/);
    assert.match((await factory("list")).stdout, new RegExp(`${id} +approved`));
  });

  test("work continues after the process is killed during analysis", async () => {
    const { env, factory, attempt } = runner("killed");
    const service = new URL("./open-discovery.js", import.meta.url).href;
    const child = spawn(
      process.execPath,
      [
        "--input-type=module",
        "--eval",
        `
      import { openDiscovery } from ${JSON.stringify(service)};
      const d = openDiscovery(process.env.FACTORY_DATA, { name: "stuck", propose: () => { console.log("analysing"); return new Promise(() => {}); } });
      setInterval(() => {}, 1000);
      await d.attempts.start("Totals are wrong", "owner");`,
      ],
      { env },
    );
    await new Promise((resolve) => child.stdout.once("data", resolve));
    const [interrupted] = JSON.parse((await factory("list", "--json")).stdout) as Attempt[];
    assert.equal(interrupted?.status, "interrupted");
    assert.match((await factory("continue", interrupted.id)).stderr, /in use by another process/);
    const closed = new Promise((resolve) => child.once("close", resolve));
    child.kill("SIGKILL");
    await closed;
    const resumed = await attempt("continue", interrupted.id);
    assert.equal(resumed.status, "waiting-for-decision");
    assert.deepEqual(
      resumed.events.map((e) => e.type),
      ["requested", "proposed"],
    );
    assert.deepEqual(await attempt("continue", interrupted.id), resumed);
  });

  test("two processes that decide at the same time record one decision", async () => {
    const { factory, attempt } = runner("race");
    const { id } = await attempt("start", "Totals are wrong");
    const results = await Promise.all([
      factory("approve", id, "--version", "1", "--actor", "a"),
      factory("decline", id, "--version", "1", "--comment", "No", "--actor", "b"),
    ]);
    assert.deepEqual(results.map((r) => r.code).sort(), [0, 1]);
    assert.match(
      results.find((r) => r.code === 1)?.stderr ?? "",
      /in use by another process|does not wait for a decision/,
    );
    assert.equal((await attempt("show", id)).events.filter((e) => ["approve", "decline"].includes(e.type)).length, 1);
  });

  test("wrong use gives a short message and code 1", async () => {
    const { factory, attempt } = runner("usage");
    const { id } = await attempt("start", "Totals are wrong");
    assert.match((await factory("change", id, "--version", "1")).stderr, /change needs a comment/);
    assert.equal((await attempt("show", id)).events.length, 2);
    for (const args of [["fly"], ["show", "nothing"], ["list", "--wrong"], ["start"]]) {
      const { code, stderr } = await factory(...args);
      assert.equal(code, 1, args.join(" "));
      assert.doesNotMatch(stderr, /\n\s+at /, args.join(" "));
    }
    assert.match((await factory()).stdout, /Factory Discovery/);
  });
});
