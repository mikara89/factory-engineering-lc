// Compares what the three agents send to a model, and how long the same work takes. Writes evidence/comparison.json.
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { convertToOpenAITool } from "@langchain/core/utils/function_calling";
import { AGENTS } from "./agents.js";
import { runAttempt } from "./attempt.js";
import { IMAGE } from "./container.js";
import { createRepository, SOLUTION } from "./fixture.js";
import { ScriptedModel } from "./scripted-model.js";

process.env.LANGSMITH_TRACING = "false";
const agents = [];
for (const [agent, build] of Object.entries(AGENTS)) {
  const { base, remove, repository } = createRepository();
  const model = new ScriptedModel(SOLUTION);
  const began = Date.now();
  const result = await runAttempt({ id: `measure-${randomUUID().slice(0, 8)}`, repository, base, task: "Correct the rounding.", allowed: /^src\// }, build, model);
  const seconds = Number(((Date.now() - began) / 1000).toFixed(1));
  remove();
  const tools = model.toolDefinitions.map((one) => convertToOpenAITool(one as Parameters<typeof convertToOpenAITool>[0]));
  const system = (model.requests[0] ?? []).filter((one) => one.type === "system").map((one) => one.text).join("\n");
  agents.push({
    agent, result: result.kind, seconds, modelCalls: model.requests.length,
    tools: tools.map((one) => one.function.name),
    charactersInEachModelCall: { instructions: system.length, tools: JSON.stringify(tools).length },
  });
}
mkdirSync("evidence", { recursive: true });
writeFileSync("evidence/comparison.json", `${JSON.stringify({ image: IMAGE, agents }, null, 2)}\n`);
console.log(JSON.stringify(agents, null, 1));
process.exit();
