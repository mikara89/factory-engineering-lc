import assert from "node:assert/strict";
import { test } from "node:test";
import { open, publications } from "./doubles.js";
import { allRoles, approve, ok, roles, run, toPublication, types, world } from "./harness.js";

for (const crash of ["before-create", "after-create"] as const) {
  test(`a crash ${crash} publishes exactly once after recovery`, () => {
    const dir = world();
    const { pending } = toPublication(dir);
    assert.equal(run(dir, { crash }, "submit", approve(pending)).code, 42);
    assert.equal(publications(dir).length, crash === "after-create" ? 1 : 0);
    const done = ok(run(dir, {}, "recover"));
    assert.equal(done.values.outcome, "published");
    assert.equal(types(done).at(-1), crash === "after-create" ? "publication.reconciled" : "publication.created");
    assert.equal(publications(dir).length, 1);
    assert.deepEqual(roles(dir), allRoles);
  });
}

test("control: without reconciliation the same crash publishes twice", () => {
  const dir = world();
  const { pending } = toPublication(dir);
  assert.equal(run(dir, { crash: "after-create", skipReconciliation: true }, "submit", approve(pending)).code, 42);
  ok(run(dir, { skipReconciliation: true }, "recover"));
  assert.equal(publications(dir).length, 2);
});

test("known gap: two simultaneous submissions both reach the remote", { timeout: 20_000 }, async () => {
  const dir = world();
  const { pending } = toPublication(dir);
  let created = 0;
  let release = () => {};
  const bothLooked = new Promise<void>((resolve) => (release = resolve));
  let looked = 0;
  const remote = {
    find: async () => { if (++looked === 2) release(); await bothLooked; return undefined; },
    create: async () => `draft-${++created}`,
  };
  const attempts = [open(dir, {}, { remote }), open(dir, {}, { remote })];
  await Promise.all(attempts.map((a) => a.submit(approve(pending))));
  for (const a of attempts) a.close();
  assert.equal(created, 2);
});
