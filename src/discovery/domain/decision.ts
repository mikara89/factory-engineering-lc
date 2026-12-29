// What a person decides on a proposal, and when the decision is valid.
import { z } from "zod/v4";
import type { Version } from "./proposal.js";

export const decisionSchema = z.object({
  /** The ID of the person. */
  actor: z.string().trim().min(1),
  actorName: z.string().optional(),
  action: z.enum(["approve", "change", "decline"]),
  version: z.number().int().positive(),
  comment: z.string().trim().default(""),
});
export type Decision = z.infer<typeof decisionSchema>;

/** Name of the agent role in the history. An agent cannot decide on requirements. */
export const ANALYST = "analyst";

export type DecisionCheck = { ok: true; decision: Decision } | { ok: false; why: string };
type Current = Pick<Version, "version" | "proposal">;

/** A decision applies only to the version that is current when it is recorded. */
export function checkDecision(input: unknown, current: Current): DecisionCheck {
  const parsed = decisionSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, why: `invalid decision: ${z.prettifyError(parsed.error)}` };
  }
  const decision = parsed.data;
  const why = whyNotAllowed(decision, current);
  return why === undefined ? { ok: true, decision } : { ok: false, why };
}

function whyNotAllowed({ actor, action, version, comment }: Decision, current: Current): string | undefined {
  if (actor.toLowerCase() === ANALYST) {
    return "an agent cannot decide on requirements";
  }
  if (version !== current.version) {
    return `the decision is for version ${version}, but the current version is ${current.version}`;
  }
  if (action === "approve" && current.proposal.recommendation !== "implement") {
    return "the proposal is not to implement, so there are no requirements to approve. Decline it, or use change to explain why it is needed";
  }
  if (action !== "approve" && comment === "") {
    return `${action} needs a comment`;
  }
  return undefined;
}
