import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { AIMessage } from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import type { Proposal } from "../../../discovery/domain/proposal.js";
import type { Analyst, AnalystInput } from "../../../discovery/ports/analyst.js";
import { ModelAnalyst } from "../model-analyst.js";

/** For use without a provider. It repeats the request in the right form and analyses nothing. */
export function placeholderAnalyst(): Analyst {
  const name = "placeholder (no real analysis)";
  // A fake model answers only once, and a worker analyses many items.
  return { name, propose: (input) => new ModelAnalyst(name, echoModel()).propose(input) };
}

function echoModel(): BaseChatModel {
  return fakeModel().respond((messages) => {
    const { request, comments } = JSON.parse(String(messages.at(-1)?.content)) as AnalystInput;
    return new AIMessage(
      JSON.stringify({
        recommendation: "implement",
        summary: request,
        criteria: [
          `The result satisfies the request: ${request}`,
          ...comments.map((comment) => `The result respects the comment: ${comment}`),
        ],
        openQuestions: ["Which behavior shows that the request is satisfied?"],
      } satisfies Proposal),
    );
  });
}
