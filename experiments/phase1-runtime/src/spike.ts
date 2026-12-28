import { createAgent } from "langchain";
import { fakeModel } from "@langchain/core/testing";
import { AIMessage } from "@langchain/core/messages";
import { StateGraph, StateSchema, START, END } from "@langchain/langgraph";
import { z } from "zod/v4";

const decision = z.object({
  summary: z.string().min(1),
  action: z.enum(["investigate", "stop"]),
});
export type Decision = z.infer<typeof decision>;

const state = new StateSchema({
  request: z.string(),
  decision: decision.optional(),
});

export async function runSpike(request: string, fixture: unknown): Promise<Decision> {
  const fake = fakeModel().respond(new AIMessage(JSON.stringify(fixture)));
  const agent = createAgent({ model: fake, tools: [] });
  const graph = new StateGraph(state)
    .addNode("triage", async ({ request }) => {
      const result = await agent.invoke({ messages: [{ role: "user", content: request }] });
      const response = result.messages.at(-1)?.content;
      if (typeof response !== "string") throw new Error("Expected a JSON text response");
      return { decision: decision.parse(JSON.parse(response)) };
    })
    .addEdge(START, "triage")
    .addEdge("triage", END)
    .compile();

  const result = await graph.invoke({ request });
  if (fake.callCount !== 1) throw new Error("Unexpected number of fake model calls");
  return decision.parse(result.decision);
}
