// Runs one attempt whose command never ends. The test kills this process.
import { AGENTS } from "./agents.js";
import { runAttempt } from "./attempt.js";
import { run } from "./fixture.js";
import { ScriptedModel } from "./scripted-model.js";

const [agent = "", id = "", repository = "", base = ""] = process.argv.slice(2);
const build = AGENTS[agent];
if (!build) throw new Error(`unknown agent ${agent}`);
await runAttempt({ id, repository, base, task: "test", allowed: /^src\// }, build, new ScriptedModel([run("echo half > src/half.js; sleep 60")]));
