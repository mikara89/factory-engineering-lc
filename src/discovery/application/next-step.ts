import type { Attempt } from "../attempt.js";
import type { Decision } from "../rules.js";
import type { Pause } from "../workflow.js";

export interface Progress {
  readonly attempt: Attempt;
  readonly pause: Pause | undefined;
}
export type Step =
  | { readonly kind: "start" }
  | { readonly kind: "continue" }
  | { readonly kind: "analyse-again" }
  | { readonly kind: "apply-decision"; readonly decision: Decision };

/** What a worker does next. Undefined when only a person can continue, or when all work is done. */
export function nextStep(progress: Progress | undefined, decision: Decision | undefined): Step | undefined {
  if (!progress) {
    return { kind: "start" };
  }
  const { attempt, pause } = progress;
  if (attempt.status === "interrupted") {
    return { kind: "continue" };
  }
  if (pause?.kind === "analysis-failed") {
    return { kind: "analyse-again" };
  }
  if (pause?.kind === "decision" && decision?.version === pause.version) {
    return { kind: "apply-decision", decision };
  }
  return undefined;
}
