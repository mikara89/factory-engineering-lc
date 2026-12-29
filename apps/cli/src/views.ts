// What the command line shows.
import type { Attempt } from "factory/discovery/domain/attempt.js";
import { bulletList, removeControlCharacters } from "factory/discovery/domain/plain-text.js";
import type { Version } from "factory/discovery/domain/proposal.js";
import { ACTIONS, example, PROGRAM } from "./arguments.js";

/** Shows the lists that are present. Attempts from before the two proposal forms can have other lists. */
const LISTS = [
  ["criteria", "Acceptance criteria"],
  ["openQuestions", "Open questions"],
  ["missing", "Missing information"],
  ["alternatives", "Alternatives"],
] as const;

const proposalLines = ({ version, proposal, analyst, usage }: Version) => {
  const lists: Partial<Record<(typeof LISTS)[number][0], string[]>> = proposal;
  return [
    `Version ${version}: ${proposal.recommendation}`,
    `Analyst: ${analyst}${usage ? ` (${usage.inputTokens} input and ${usage.outputTokens} output tokens)` : ""}`,
    "",
    proposal.summary,
    ...LISTS.flatMap(([key, title]) => (lists[key] ? ["", `${title}:`, ...bulletList(lists[key])] : [])),
  ];
};

const NEXT: Record<Attempt["status"], (a: Attempt) => string> = {
  interrupted: (a) => `Work was interrupted. Next:\n  ${PROGRAM} continue ${a.id}`,
  "analysis-failed": (a) => `Analysis failed: ${a.events.at(-1)?.detail}\nNext:\n  ${PROGRAM} continue ${a.id}`,
  "waiting-for-decision": (a) =>
    [
      "Next:",
      ...ACTIONS.filter((c) => c !== "approve" || a.versions.at(-1)?.proposal.recommendation === "implement").map(
        (c) => `  ${example(c, a.id, a.versions.length)}`,
      ),
    ].join("\n"),
  approved: (a) => `Next:\n  ${PROGRAM} export ${a.id} --out requirements.md`,
  declined: () => "The decision is not to implement.",
};

export function attemptView(a: Attempt): string {
  const current = a.versions.at(-1);
  return removeControlCharacters(
    [
      `Attempt ${a.id}: ${a.status}`,
      `Request: ${a.request}`,
      "",
      ...(current ? [...proposalLines(current), ""] : []),
      NEXT[a.status](a),
    ].join("\n"),
  );
}

export const listView = (attempts: Attempt[]): string =>
  attempts.length === 0
    ? "No attempts"
    : removeControlCharacters(
        attempts
          .map((a) => `${a.id}  ${a.status.padEnd(20)}  ${a.request.replace(/\s+/g, " ").slice(0, 80)}`)
          .join("\n"),
      );

export function historyView(a: Attempt): string {
  const events = a.events.map(
    (e) => `${e.at}  ${e.type}${e.version ? ` v${e.version}` : ""}  ${e.actor}${e.detail ? `: ${e.detail}` : ""}`,
  );
  return removeControlCharacters(
    [
      `Attempt ${a.id}: ${a.status}`,
      `Request: ${a.request}`,
      "",
      ...events,
      ...a.versions.flatMap((v) => ["", ...proposalLines(v)]),
    ].join("\n"),
  );
}
