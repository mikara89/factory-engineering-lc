// Discovery rules. No LangChain or LangGraph imports: the rules do not depend on a provider or framework.
import { createHash } from "node:crypto";
import { z } from "zod/v4";

const text = z.string().trim().min(1);

const implementSchema = z.object({
  recommendation: z.literal("implement"),
  summary: text,
  criteria: z.array(text).min(1),
  openQuestions: z.array(text),
});
const declineSchema = z
  .object({
    recommendation: z.literal("do-not-implement"),
    summary: text,
    /** Information that the request needs before it can be considered again. */
    missing: z.array(text),
    /** Existing solutions that cover the need. */
    alternatives: z.array(text),
  })
  .refine((p) => p.missing.length + p.alternatives.length > 0, "name what is missing or an alternative");
export const proposalSchema = z.discriminatedUnion("recommendation", [implementSchema, declineSchema]);
export const usageSchema = z.object({ inputTokens: z.number(), outputTokens: z.number() });
export const versionSchema = z.object({
  version: z.number().int().positive(),
  proposal: proposalSchema,
  /** The model that wrote the proposal. */
  analyst: text,
  usage: usageSchema.optional(),
});
export const decisionSchema = z.object({
  actor: text,
  action: z.enum(["approve", "change", "decline"]),
  version: z.number().int().positive(),
  comment: z.string().trim().default(""),
});
export const eventSchema = z.object({
  at: z.string(),
  type: z.enum(["requested", "proposed", "analysis-failed", "approve", "change", "decline", "decision-rejected"]),
  actor: z.string(),
  version: z.number().optional(),
  detail: z.string().optional(),
});

export type Proposal = z.infer<typeof proposalSchema>;
export type Usage = z.infer<typeof usageSchema>;
export type Version = z.infer<typeof versionSchema>;
export type Decision = z.infer<typeof decisionSchema>;
export type Event = z.infer<typeof eventSchema>;

/** Name of the agent role in the history. An agent cannot decide on requirements. */
export const ANALYST = "analyst";

export const digest = (version: Version): string => createHash("sha256").update(JSON.stringify(version)).digest("hex");

export type DecisionCheck = { ok: true; decision: Decision } | { ok: false; why: string };

/** A decision applies only to the version that is current when it is recorded. */
export function checkDecision(input: unknown, current: Pick<Version, "version" | "proposal">): DecisionCheck {
  const parsed = decisionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, why: `invalid decision: ${z.prettifyError(parsed.error)}` };
  const decision = parsed.data;
  if (decision.actor.toLowerCase() === ANALYST) return { ok: false, why: "an agent cannot decide on requirements" };
  if (decision.version !== current.version) {
    return {
      ok: false,
      why: `the decision is for version ${decision.version}, but the current version is ${current.version}`,
    };
  }
  if (decision.action === "approve" && current.proposal.recommendation !== "implement") {
    return {
      ok: false,
      why: "the proposal is not to implement, so there are no requirements to approve. Decline it, or use change to explain why it is needed",
    };
  }
  if (decision.action !== "approve" && decision.comment === "")
    return { ok: false, why: `${decision.action} needs a comment` };
  return { ok: true, decision };
}
