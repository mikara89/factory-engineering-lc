// An item is one request of a user. These rules decide what is allowed and what the user sees.
import type { Decision } from "../rules.js";

/** `pending`: a worker must act, and one job exists. `idle`: nothing to do. `failed`: the last attempt failed. */
export type WorkState = "pending" | "idle" | "failed";

export interface Item {
  readonly id: string;
  readonly owner: string;
  readonly request: string;
  readonly createdAt: Date;
  readonly cancelledAt?: Date;
  readonly work: WorkState;
  /** Why the work failed. */
  readonly problem?: string;
  /** The newest decision. A worker applies it later. */
  readonly decision?: Decision;
}

/** How far the analysis is. Undefined when nothing was saved yet. */
export type AnalysisStatus = "interrupted" | "waiting-for-decision" | "analysis-failed" | "approved" | "declined";
export type ItemStatus = Exclude<AnalysisStatus, "interrupted"> | "working" | "failed" | "cancelled";

export function statusOf(item: Item, analysis: AnalysisStatus | undefined): ItemStatus {
  if (item.cancelledAt) {
    return "cancelled";
  }
  if (item.work === "pending") {
    return "working";
  }
  if (item.work === "failed") {
    return analysis === "analysis-failed" ? "analysis-failed" : "failed";
  }
  return analysis === undefined || analysis === "interrupted" ? "failed" : analysis;
}

const hasFinalDecision = (item: Item): boolean => item.decision !== undefined && item.decision.action !== "change";

/** Each function returns the reason why the action is not allowed, or undefined. */
export function whyNotDecide(item: Item): string | undefined {
  if (item.cancelledAt) {
    return "the item is cancelled";
  }
  if (item.work === "pending") {
    return "Factory works on the item. Try again later";
  }
  if (item.work === "failed") {
    return "the last work failed. Retry it first";
  }
  return undefined;
}

export function whyNotCancel(item: Item): string | undefined {
  return hasFinalDecision(item) ? "the item already has a final decision" : undefined;
}

/** Everything that the user sees as failed can be retried. */
export function whyNotRetry(item: Item, analysis: AnalysisStatus | undefined): string | undefined {
  if (item.cancelledAt) {
    return "the item is cancelled";
  }
  const status = statusOf(item, analysis);
  return status === "failed" || status === "analysis-failed" ? undefined : "there is no failed work to retry";
}
