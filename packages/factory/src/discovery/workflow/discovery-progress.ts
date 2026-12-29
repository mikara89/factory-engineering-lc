import { type BaseCheckpointSaver, Command } from "@langchain/langgraph";
import type { Analyst } from "../ports/analyst.js";
import type { Step } from "./next-step.js";
import { type Progress, readAttempt } from "./read-attempt.js";
import { buildDiscovery, newEvent } from "./workflow.js";

type Discovery = ReturnType<typeof buildDiscovery>;

/** The request that a workflow works on. */
export interface Subject {
  readonly id: string;
  readonly owner: string;
  readonly ownerName?: string;
  readonly request: string;
}

/** Reads and continues the saved Discovery workflow of a request. */
export class DiscoveryProgress {
  readonly #graph: Discovery;

  constructor(analyst: Analyst, checkpoints: BaseCheckpointSaver) {
    this.#graph = buildDiscovery(analyst, checkpoints);
  }

  async read(id: string): Promise<Progress | undefined> {
    return readAttempt(id, await this.#graph.getState(this.#configOf(id)));
  }

  /** Runs until a person must act. A failed analysis and a rejected decision are saved, not thrown. */
  async perform(subject: Subject, step: Step, signal?: AbortSignal): Promise<void> {
    await this.#graph.invoke(this.#inputOf(subject, step), {
      ...this.#configOf(subject.id),
      ...(signal && { signal }),
    });
  }

  #inputOf({ request, owner, ownerName }: Subject, step: Step): Parameters<Discovery["invoke"]>[0] {
    switch (step.kind) {
      case "start":
        return { request, events: [newEvent("requested", { actor: owner, actorName: ownerName })] };
      case "continue":
        return null;
      case "analyse-again":
        return new Command({ resume: true });
      case "apply-decision":
        return new Command({ resume: step.decision });
    }
  }

  #configOf(id: string) {
    return { configurable: { thread_id: id }, durability: "sync" as const };
  }
}
