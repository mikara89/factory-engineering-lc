// One command per process, so each step in a test is a real restart.
import { open, REQUEST, type Scenario } from "./doubles.js";

const [dir, scenario, command, argument] = process.argv.slice(2);
if (!dir || !scenario || !command) throw new Error("usage: cli <dir> <scenario-json> start|submit|recover|status [approval-json]");
const attempt = open(dir, JSON.parse(scenario) as Scenario);
const run = {
  start: () => attempt.start(REQUEST),
  submit: () => attempt.submit(JSON.parse(argument ?? "null")),
  recover: () => attempt.recover(),
  status: () => attempt.status(),
}[command];
if (!run) throw new Error(`unknown command: ${command}`);
console.log(JSON.stringify({ pid: process.pid, ...(await run()) }));
attempt.close();
