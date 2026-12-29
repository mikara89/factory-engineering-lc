import assert from "node:assert/strict";
import { test } from "node:test";
import { proposalSchema } from "../domain/proposal.js";
import type { Answer } from "../ports/language-model.js";
import { AnalystAgent } from "./analyst-agent.js";

const PROPOSAL = { recommendation: "implement", summary: "s", criteria: ["c"], openQuestions: [] };

function analystWith(answer: Answer) {
  const questions: string[][] = [];
  const ask = async (...question: string[]) => {
    questions.push(question);
    return answer;
  };
  return { analyst: new AnalystAgent({ name: "fake", ask }), questions };
}

test("the model gets the instructions and the request, and its proposal and token use are returned", async () => {
  const usage = { inputTokens: 12, outputTokens: 34 };
  const { analyst, questions } = analystWith({ text: JSON.stringify(PROPOSAL), usage });
  const input = { request: "Totals are wrong", comments: ["Use euros"] };
  assert.deepEqual(await analyst.propose(input), { output: PROPOSAL, usage });
  assert.equal(analyst.name, "fake");
  const [instructions = "", data = ""] = questions[0] ?? [];
  assert.match(instructions, /Do not write code/);
  // The request is data. It must not mix with the instructions.
  assert.deepEqual(JSON.parse(data), input);
  assert.doesNotMatch(instructions, /Totals are wrong/);
});

test("blank, cut or missing output is not a proposal", async () => {
  for (const text of ["   ", '{"recommendation": "impl', undefined]) {
    const { output } = await analystWith({ text }).analyst.propose({ request: "r", comments: [] });
    assert.equal(proposalSchema.safeParse(output).success, false);
  }
});
