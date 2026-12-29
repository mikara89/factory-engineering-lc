// What an analyst proposes. Nothing here depends on an AI provider.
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

export type Proposal = z.infer<typeof proposalSchema>;
export type Usage = z.infer<typeof usageSchema>;
export type Version = z.infer<typeof versionSchema>;

export const digest = (version: Version): string => createHash("sha256").update(JSON.stringify(version)).digest("hex");
