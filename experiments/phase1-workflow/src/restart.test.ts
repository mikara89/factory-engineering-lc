import assert from "node:assert/strict";
import { test } from "node:test";
import { publications } from "./doubles.js";
import { allRoles, approve, ok, roles, run, world } from "./harness.js";

test("each approval survives a process restart and no completed step runs again", () => {
  const dir = world();
  const started = ok(run(dir, {}, "start"));
  assert.equal(started.pending?.kind, "implementation");
  assert.deepEqual(roles(dir), ["analyst"]);

  const recovered = ok(run(dir, {}, "recover"));
  assert.notEqual(recovered.pid, started.pid);
  assert.deepEqual(recovered.pending, started.pending);

  const verified = ok(run(dir, {}, "submit", approve(recovered.pending)));
  assert.equal(verified.pending?.kind, "publication");
  assert.deepEqual(publications(dir), []);

  const done = ok(run(dir, {}, "submit", approve(verified.pending)));
  assert.equal(done.values.outcome, "published");
  assert.deepEqual(roles(dir), allRoles);
  assert.equal(publications(dir).length, 1);

  ok(run(dir, {}, "recover"));
  const repeated = run(dir, {}, "submit", approve(verified.pending));
  assert.match(repeated.stderr, /no approval is pending/);
  assert.equal(publications(dir).length, 1);
});

test("the owner can decide not to implement", () => {
  const dir = world();
  const scenario = { recommendation: "do-not-implement" } as const;
  const started = ok(run(dir, scenario, "start"));
  const done = ok(run(dir, scenario, "submit", approve(started.pending, { decision: "decline", reason: "Existing tool covers it" })));
  assert.equal(done.values.outcome, "not-implemented");
  assert.deepEqual(done.values.events.at(-1), { type: "implementation.decline", detail: "owner: Existing tool covers it" });
  assert.deepEqual(roles(dir), ["analyst"]);
});

test("an attempt cannot be started twice", () => {
  const dir = world();
  ok(run(dir, {}, "start"));
  assert.match(run(dir, {}, "start").stderr, /attempt already exists/);
  assert.equal(roles(dir).length, 1);
});
