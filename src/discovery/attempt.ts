// Reads the saved state of one attempt. The command-line app and the server both use it.
import type { Pause, State } from "./workflow.js";

export type Status = "interrupted" | "waiting-for-decision" | "analysis-failed" | "approved" | "declined";
export interface Attempt extends Pick<State, "request" | "versions" | "events"> {
  id: string;
  status: Status;
}

interface Snapshot {
  createdAt?: string | undefined;
  values: unknown;
  tasks: readonly { interrupts: readonly { value?: unknown }[] }[];
}

/** Undefined when no work was saved yet. */
export function readAttempt(
  id: string,
  snapshot: Snapshot,
): { attempt: Attempt; pause: Pause | undefined } | undefined {
  if (!snapshot.createdAt) return undefined;
  const values = snapshot.values as Partial<State>;
  const pause = snapshot.tasks.flatMap((t) => t.interrupts).at(0)?.value as Pause | undefined;
  const status: Status =
    values.outcome ??
    (pause === undefined ? "interrupted" : pause.kind === "decision" ? "waiting-for-decision" : "analysis-failed");
  return {
    attempt: {
      id,
      status,
      request: values.request ?? "",
      versions: values.versions ?? [],
      events: values.events ?? [],
    },
    pause,
  };
}
