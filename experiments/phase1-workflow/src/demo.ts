// Writes the inputs, event history and result of two attempts to evidence/. Each step is a separate process.
import { mkdirSync, writeFileSync } from "node:fs";
import { authority, calls, open, publications, REQUEST, type Scenario } from "./doubles.js";
import { approve, ok, run, toPublication, world } from "./harness.js";

async function save(name: string, dir: string, scenario: Scenario, processes: string[]) {
  const attempt = open(dir, scenario);
  const { values } = await attempt.status();
  const history = await attempt.history();
  attempt.close();
  const record = {
    inputs: { request: REQUEST, scenario, authority, processes },
    result: values, workerCalls: calls(dir), publications: publications(dir), history,
  };
  mkdirSync("evidence", { recursive: true });
  writeFileSync(`evidence/${name}.json`, `${JSON.stringify(record, null, 2)}\n`);
  console.log(`${name}: ${values.outcome}, ${publications(dir).length} publication(s)`);
}

const published = world();
const { pending } = toPublication(published);
ok(run(published, {}, "submit", approve(pending, { actor: "coder" })));
const crashed = run(published, { crash: "after-create" }, "submit", approve(pending));
if (crashed.code !== 42) throw new Error("expected the simulated crash");
ok(run(published, {}, "recover"));
await save("published-after-crash", published, {}, [
  "start", "submit implementation approval", "submit unauthorized publication approval (coder)",
  "submit publication approval, crash after remote create", "recover",
]);

const declined = world();
const started = ok(run(declined, { recommendation: "do-not-implement" }, "start"));
ok(run(declined, { recommendation: "do-not-implement" }, "submit",
  approve(started.pending, { decision: "decline", reason: "Existing tool covers it" })));
await save("not-implemented", declined, { recommendation: "do-not-implement" }, ["start", "submit decision not to implement"]);
