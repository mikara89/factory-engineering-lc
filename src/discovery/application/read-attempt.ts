import type { Attempt, AttemptStatus, Pause } from "../domain/attempt.js";
import type { State } from "./workflow.js";

export interface Progress {
  readonly attempt: Attempt;
  /** Undefined when the work was interrupted or is complete. */
  readonly pause: Pause | undefined;
}

/** The part of a LangGraph state that Factory reads. */
interface Snapshot {
  createdAt?: string | undefined;
  values: unknown;
  tasks: readonly { interrupts: readonly { value?: unknown }[] }[];
}

/** Reads the saved state of one attempt. Undefined when no work was saved yet. */
export function readAttempt(id: string, snapshot: Snapshot): Progress | undefined {
  if (!snapshot.createdAt) {
    return undefined;
  }
  // Only our own workflow writes these values.
  const values = snapshot.values as Partial<State>;
  const pause = snapshot.tasks.flatMap((task) => task.interrupts).at(0)?.value as Pause | undefined;
  const attempt = {
    id,
    status: values.outcome ?? statusOfPause(pause),
    request: values.request ?? "",
    versions: values.versions ?? [],
    events: values.events ?? [],
  };
  return { attempt, pause };
}

function statusOfPause(pause: Pause | undefined): AttemptStatus {
  if (pause === undefined) {
    return "interrupted";
  }
  return pause.kind === "decision" ? "waiting-for-decision" : "analysis-failed";
}
