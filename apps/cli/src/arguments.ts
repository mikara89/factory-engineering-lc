// Reads the arguments of a decision. Kept free of libraries, so that a mistake is reported without delay.
import { isAttemptId } from "factory/discovery/domain/attempt-id.js";
import { UserError } from "factory/discovery/domain/errors.js";

export const PROGRAM = "node apps/cli/dist/main.js";

export const ACTIONS = ["approve", "change", "decline"] as const;
export type Action = (typeof ACTIONS)[number];
export const isAction = (word: string): word is Action => (ACTIONS as readonly string[]).includes(word);
const EXAMPLES: Record<Action, string> = {
  approve: "",
  change: ' "Say what must change"',
  decline: ' "Give the reason"',
};
export const example = (action: Action, id = "<id>", version: number | string = "<n>"): string =>
  `${PROGRAM} ${action} ${id}${EXAMPLES[action]} --version ${version}`;

export interface DecisionOptions {
  readonly version?: string;
  readonly comment?: string;
}
export interface DecisionArguments {
  readonly id: string;
  readonly version: number;
  readonly comment: string;
}

/** The comment can be `--comment <text>`, or plain text before or after the attempt id. */
export function readDecision(action: Action, words: string[], options: DecisionOptions): DecisionArguments {
  const { id, text } = splitWords(action, words);
  if (text && options.comment !== undefined) {
    throw new UserError("give the comment once: as text or with --comment");
  }
  if (!/^[1-9]\d*$/.test(options.version ?? "")) {
    throw new UserError(
      `add the version that you reviewed:\n  ${example(action, id)}\nTo see it: ${PROGRAM} show ${id}`,
    );
  }
  const comment = text || (options.comment ?? "").trim();
  if (!comment && action !== "approve") {
    throw new UserError(`${action} needs a comment. Example:\n  ${example(action, id, options.version)}`);
  }
  return { id, version: Number(options.version), comment };
}

function splitWords(action: Action, words: string[]): { id: string; text: string } {
  const isFirst = isAttemptId(words[0] ?? "");
  const id = isFirst ? words[0] : words.at(-1);
  if (!id || !isAttemptId(id)) {
    throw new UserError(`the attempt id is missing. Example:\n  ${example(action)}`);
  }
  const rest = isFirst ? words.slice(1) : words.slice(0, -1);
  return { id, text: rest.join(" ").trim() };
}
