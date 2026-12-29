import type { Proposal, Usage } from "../domain/proposal.js";

export interface AnalystInput {
  request: string;
  previous?: Proposal;
  comments: string[];
}

/** Proposes requirements. `output` is untrusted. The workflow validates it. */
export interface Analyst {
  readonly name: string;
  propose(input: AnalystInput): Promise<{ output: unknown; usage?: Usage }>;
}
