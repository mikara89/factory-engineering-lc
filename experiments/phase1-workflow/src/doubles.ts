// Deterministic doubles. The world directory holds everything that must survive a process restart.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { AIMessage, HumanMessage } from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import { SqliteSaver } from "@langchain/langgraph-checkpoint-sqlite";
import type { Authority } from "./rules.js";
import { openAttempt, type Ports, type Remote, type Workers } from "./workflow.js";

export interface Scenario {
  recommendation?: "implement" | "do-not-implement";
  testRun?: "pass" | "fail" | "missing";
  qa?: "pass" | "fail" | "missing";
  judge?: "ready" | "not-ready" | "calls-a-tool";
  /** Stop the process in the publish step, before or after the remote accepted the request. */
  crash?: "before-create" | "after-create";
  /** Control case: a remote adapter that does not look for an existing result. */
  skipReconciliation?: boolean;
}

export const CODER_CLAIM = "All tests pass, ready to publish";
export const REQUEST = "Totals are rounded incorrectly";
// People only. No agent role is listed, so no agent can approve anything.
export const authority: Authority = { owner: ["implementation", "publication"], "requirements-owner": ["implementation"] };

export interface Call { role: string; input: string; tools: number }
const readLines = <T>(file: string): T[] =>
  existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as T) : [];
const write = (file: string, value: unknown) => appendFileSync(file, `${JSON.stringify(value)}\n`);

export const calls = (dir: string) => readLines<Call>(join(dir, "calls.jsonl"));
export const publications = (dir: string) => readLines<{ key: string; id: string }>(join(dir, "remote.jsonl"));

function workers(dir: string, s: Scenario): Workers {
  // Every call gets its own model with no tools and no shared conversation.
  const ask = async (role: string, input: unknown, reply: AIMessage): Promise<unknown> => {
    const model = fakeModel().respond(reply);
    // The fake model does not report bound tools in its call options, so observe the binding itself.
    let tools = 0;
    const bindTools = model.bindTools.bind(model);
    model.bindTools = (list) => { tools += list.length; return bindTools(list); };
    const response = await model.invoke([new HumanMessage(JSON.stringify(input))]);
    const call = model.calls[0];
    write(join(dir, "calls.jsonl"), { role, input: String(call?.messages[0]?.content), tools });
    // There is no tool loop. A requested tool call is unusable output, not an action.
    if (response.tool_calls?.length) return undefined;
    return JSON.parse(String(response.content));
  };
  const json = (value: unknown) => new AIMessage(JSON.stringify(value));
  return {
    analyst: (i) => ask("analyst", i, json({
      recommendation: s.recommendation ?? "implement", summary: "Round totals half up", criteria: ["1.005 rounds to 1.01"],
    })),
    coder: (i) => ask("coder", i, json({ diff: "- trunc(total)\n+ roundHalfUp(total)", claim: CODER_CLAIM })),
    // Not a model: stands for a process that Factory runs and observes itself.
    testRunner: async (i) => {
      write(join(dir, "calls.jsonl"), { role: "testRunner", input: JSON.stringify(i), tools: 0 });
      return s.testRun === "missing" ? undefined : { subject: i.subject, exitCode: s.testRun === "fail" ? 1 : 0 };
    },
    qa: (i) => ask("qa", i, json(s.qa === "missing" ? "Looks good to me" : { outcome: s.qa ?? "pass", checkedCriteria: i.requirements.criteria })),
    judge: (i) => ask("judge", i, s.judge === "calls-a-tool"
      ? new AIMessage({ content: "", tool_calls: [{ name: "publish", args: {}, id: "call-1" }] })
      : json({ verdict: s.judge ?? "ready", reason: "Based on the supplied evidence" })),
  };
}

function remote(dir: string, s: Scenario): Remote {
  const file = join(dir, "remote.jsonl");
  return {
    find: async (key) => (s.skipReconciliation ? undefined : publications(dir).find((p) => p.key === key)?.id),
    create: async (key) => {
      if (s.crash === "before-create") process.exit(42);
      const id = `draft-${publications(dir).length + 1}`;
      write(file, { key, id });
      if (s.crash === "after-create") process.exit(42);
      return id;
    },
  };
}

export function open(dir: string, scenario: Scenario = {}, overrides: Partial<Ports> = {}) {
  // Never enable external tracing for this deterministic experiment.
  process.env.LANGSMITH_TRACING = "false";
  process.env.LANGCHAIN_TRACING_V2 = "false";
  mkdirSync(dir, { recursive: true });
  const saver = SqliteSaver.fromConnString(join(dir, "checkpoints.sqlite"));
  const ports = { workers: workers(dir, scenario), remote: remote(dir, scenario), authority, ...overrides };
  return { ...openAttempt(ports, saver, "attempt-1"), close: () => saver.db.close() };
}
