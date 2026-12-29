import type { Usage } from "../domain/proposal.js";

export interface Answer {
  /** Undefined when the model did not answer with text. */
  readonly text: string | undefined;
  readonly usage?: Usage;
}

/** Answers one question. The model gets no tools, and its answer is untrusted. */
export interface LanguageModel {
  readonly name: string;
  ask(instructions: string, input: string): Promise<Answer>;
}
