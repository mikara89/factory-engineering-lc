import { type BaseCheckpointSaver, Command } from "@langchain/langgraph";
import type { Analyst } from "../analyst.js";
import { readAttempt } from "../attempt.js";
import type { Item } from "../domain/item.js";
import { buildDiscovery, event } from "../workflow.js";
import type { Progress, Step } from "./next-step.js";

type Discovery = ReturnType<typeof buildDiscovery>;

/** Reads and continues the saved Discovery workflow of an item. */
export class DiscoveryProgress {
  readonly #graph: Discovery;

  constructor(analyst: Analyst, checkpoints: BaseCheckpointSaver) {
    this.#graph = buildDiscovery(analyst, checkpoints);
  }

  async read(id: string): Promise<Progress | undefined> {
    return readAttempt(id, await this.#graph.getState(this.#configOf(id)));
  }

  /** Throws when the step does not succeed, so that the queue counts a failed attempt. */
  async perform(item: Item, step: Step, signal: AbortSignal): Promise<void> {
    await this.#graph.invoke(this.#inputOf(item, step), { ...this.#configOf(item.id), signal });
    const progress = await this.read(item.id);
    if (progress?.pause?.kind === "analysis-failed") {
      throw new Error(progress.pause.why);
    }
    if (progress?.attempt.events.at(-1)?.type === "decision-rejected") {
      throw new Error("a saved decision was rejected");
    }
  }

  #inputOf(item: Item, step: Step): Parameters<Discovery["invoke"]>[0] {
    switch (step.kind) {
      case "start":
        return { request: item.request, events: [event("requested", item.owner)] };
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
