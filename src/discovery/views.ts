import { ACTIONS, example, PROGRAM } from "../arguments.js";
import { UserError } from "./errors.js";
import { digest, type Version } from "./rules.js";
import type { Attempt } from "./service.js";

/** Requests and model output are untrusted. Remove control characters that could change the terminal. */
const clean = (text: string) => text.replace(/(?![\n\t])[\p{Cc}\p{Bidi_Control}]/gu, "");
const bullets = (items: string[]) => (items.length > 0 ? items.map((i) => `- ${i}`) : ["- None"]);

const proposalLines = ({ version, proposal, analyst, usage }: Version) => [
  `Version ${version}: ${proposal.recommendation}`,
  `Analyst: ${analyst}${usage ? ` (${usage.inputTokens} input and ${usage.outputTokens} output tokens)` : ""}`,
  "",
  proposal.summary,
  "",
  "Acceptance criteria:",
  ...bullets(proposal.criteria),
  "",
  "Open questions:",
  ...bullets(proposal.openQuestions),
];

const NEXT: Record<Attempt["status"], (a: Attempt) => string> = {
  interrupted: (a) => `Work was interrupted. Next:\n  ${PROGRAM} continue ${a.id}`,
  "analysis-failed": (a) => `Analysis failed: ${a.events.at(-1)?.detail}\nNext:\n  ${PROGRAM} continue ${a.id}`,
  "waiting-for-decision": (a) =>
    ["Next:", ...ACTIONS.map((c) => `  ${example(c, a.id, a.versions.length)}`)].join("\n"),
  approved: (a) => `Next:\n  ${PROGRAM} export ${a.id} --out requirements.md`,
  declined: () => "The decision is not to implement.",
};

export function attemptView(a: Attempt): string {
  const current = a.versions.at(-1);
  return clean(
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
    : clean(
        attempts
          .map((a) => `${a.id}  ${a.status.padEnd(20)}  ${a.request.replace(/\s+/g, " ").slice(0, 80)}`)
          .join("\n"),
      );

export function historyView(a: Attempt): string {
  const events = a.events.map(
    (e) => `${e.at}  ${e.type}${e.version ? ` v${e.version}` : ""}  ${e.actor}${e.detail ? `: ${e.detail}` : ""}`,
  );
  return clean(
    [
      `Attempt ${a.id}: ${a.status}`,
      `Request: ${a.request}`,
      "",
      ...events,
      ...a.versions.flatMap((v) => ["", ...proposalLines(v)]),
    ].join("\n"),
  );
}

export function requirementsDocument(a: Attempt): string {
  const version = a.versions.at(-1);
  const approval = a.events.findLast((e) => e.type === "approve");
  if (a.status !== "approved" || !version || !approval)
    throw new UserError(`only approved requirements can be exported: ${a.status}`);
  const { proposal } = version;
  return clean(
    [
      "# Approved requirements",
      "",
      `- Attempt: ${a.id}`,
      `- Version: ${version.version}`,
      `- Approved by: ${approval.actor}, ${approval.at}`,
      ...(approval.detail ? [`- Comment: ${approval.detail}`] : []),
      `- Analyst: ${version.analyst}`,
      `- Analyst recommendation: ${proposal.recommendation}`,
      `- SHA-256 of the version: ${digest(version)}`,
      "",
      "## Request",
      "",
      a.request,
      "",
      "## Summary",
      "",
      proposal.summary,
      "",
      "## Acceptance criteria",
      "",
      ...proposal.criteria.map((c, i) => `${i + 1}. ${c}`),
      "",
      "## Open questions",
      "",
      ...bullets(proposal.openQuestions),
      "",
    ].join("\n"),
  );
}
