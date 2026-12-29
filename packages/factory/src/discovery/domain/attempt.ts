// The history of one request: every proposal, every decision and how far the work is.
import { z } from "zod/v4";
import type { Version } from "./proposal.js";

export const eventSchema = z.object({
  at: z.string(),
  type: z.enum(["requested", "proposed", "analysis-failed", "approve", "change", "decline", "decision-rejected"]),
  /** The ID of a person, or the name of an agent role. */
  actor: z.string(),
  /** The name of the person at that time. */
  actorName: z.string().optional(),
  version: z.number().optional(),
  detail: z.string().optional(),
});
export type Event = z.infer<typeof eventSchema>;

export type AttemptStatus = "interrupted" | "waiting-for-decision" | "analysis-failed" | "approved" | "declined";

export interface Attempt {
  readonly id: string;
  readonly status: AttemptStatus;
  readonly request: string;
  readonly versions: Version[];
  readonly events: Event[];
}

/** Why the attempt waits. */
export type Pause = { kind: "decision"; version: number } | { kind: "analysis-failed"; why: string };
