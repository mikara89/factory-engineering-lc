import { AIMessage } from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import type { Proposal } from "../../../discovery/domain/proposal.js";
import type { Analyst, AnalystInput } from "../../../discovery/ports/analyst.js";
import { ModelAnalyst } from "../model-analyst.js";

/** For use without a provider. It repeats the request in the right form and analyses nothing. */
export function placeholderAnalyst(): Analyst {
  const model = fakeModel().respond((messages) => {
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
  return new ModelAnalyst("placeholder (no real analysis)", model);
}
