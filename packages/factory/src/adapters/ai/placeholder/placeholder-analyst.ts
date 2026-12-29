import type { Proposal } from "../../../discovery/domain/proposal.js";
import type { Analyst } from "../../../discovery/ports/analyst.js";

/** For use without a provider. It repeats the request in the right form and analyses nothing. */
export function placeholderAnalyst(): Analyst {
  return {
    name: "placeholder (no real analysis)",
    propose: async ({ request, comments }) => ({
      output: {
        recommendation: "implement",
        summary: request,
        criteria: [
          `The result satisfies the request: ${request}`,
          ...comments.map((comment) => `The result respects the comment: ${comment}`),
        ],
        openQuestions: ["Which behavior shows that the request is satisfied?"],
      } satisfies Proposal,
    }),
  };
}
