// Reads the arguments of a decision. Kept free of libraries, so that a mistake is reported without delay.
import { UserError } from "./discovery/errors.js";

export const PROGRAM = "node dist/cli.js";
export const ATTEMPT_ID = /^[0-9a-f]{8}$/;

export const ACTIONS = ["approve", "change", "decline"] as const;
export type Action = (typeof ACTIONS)[number];
export const isAction = (word: string): word is Action => (ACTIONS as readonly string[]).includes(word);
const EXAMPLES: Record<Action, string> = {
  approve: "",
  change: ' "Say what must change"',
  decline: ' "Give the reason"',
};
export const example = (action: Action, id = "<id>", version: number | string = "<n>") =>
  `${PROGRAM} ${action} ${id}${EXAMPLES[action]} --version ${version}`;

/** The comment can be `--comment <text>`, or plain text before or after the attempt id. */
export function readDecision(action: Action, words: string[], options: { version?: string; comment?: string }) {
  const first = ATTEMPT_ID.test(words[0] ?? "");
  const id = first ? words[0] : words.at(-1);
  if (!id || !ATTEMPT_ID.test(id)) throw new UserError(`the attempt id is missing. Example:\n  ${example(action)}`);
  const text = (first ? words.slice(1) : words.slice(0, -1)).join(" ").trim();
  if (text && options.comment !== undefined) throw new UserError("give the comment once: as text or with --comment");
  const comment = text || (options.comment ?? "").trim();
  if (!/^[1-9]\d*$/.test(options.version ?? "")) {
    throw new UserError(
      `add the version that you reviewed:\n  ${example(action, id)}\nTo see it: ${PROGRAM} show ${id}`,
    );
  }
  if (!comment && action !== "approve") {
    throw new UserError(`${action} needs a comment. Example:\n  ${example(action, id, options.version)}`);
  }
  return { id, version: Number(options.version), comment };
}
