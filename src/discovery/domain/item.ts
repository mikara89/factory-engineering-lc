// An item is one request of a user. These rules decide what is allowed and what the user sees.
import type { AttemptStatus } from "./attempt.js";
import type { Decision } from "./decision.js";

/** `pending`: a worker must act, and one job exists. `idle`: nothing to do. `failed`: the last attempt failed. */
export type WorkState = "pending" | "idle" | "failed";

export interface Item {
  readonly id: string;
  /** The ID of the person who asked. */
  readonly owner: string;
  readonly ownerName?: string;
  readonly request: string;
  readonly createdAt: Date;
  readonly cancelledAt?: Date;
  readonly work: WorkState;
  /** Why the work failed. */
  readonly problem?: string;
  /** The newest decision. A worker applies it later. */
  readonly decision?: Decision;
}

export type ItemStatus = Exclude<AttemptStatus, "interrupted"> | "working" | "failed" | "cancelled";

/** `analysis` is undefined when nothing was saved yet. */
export function statusOf(item: Item, analysis: AttemptStatus | undefined): ItemStatus {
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
export function whyNotRetry(item: Item, analysis: AttemptStatus | undefined): string | undefined {
  if (item.cancelledAt) {
    return "the item is cancelled";
  }
  const status = statusOf(item, analysis);
  return status === "failed" || status === "analysis-failed" ? undefined : "there is no failed work to retry";
}
