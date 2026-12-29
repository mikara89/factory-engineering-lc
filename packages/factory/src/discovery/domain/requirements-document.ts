import type { Attempt, Event } from "./attempt.js";
import { UserError } from "./errors.js";
import { bulletList, removeControlCharacters } from "./plain-text.js";
import { digest } from "./proposal.js";

/** Approved requirements as Markdown. */
export function requirementsDocument(attempt: Attempt): string {
  const version = attempt.versions.at(-1);
  const approval = attempt.events.findLast((event) => event.type === "approve");
  if (attempt.status !== "approved" || !version || !approval) {
    throw new UserError(`only approved requirements can be exported: ${attempt.status}`);
  }
  const { proposal } = version;
  if (proposal.recommendation !== "implement") {
    throw new UserError("the attempt has no requirements to export");
  }
  const lines = [
    "# Approved requirements",
    "",
    `- Attempt: ${attempt.id}`,
    `- Version: ${version.version}`,
    `- Approved by: ${personOf(approval)}, ${approval.at}`,
    ...(approval.detail ? [`- Comment: ${approval.detail}`] : []),
    `- Analyst: ${version.analyst}`,
    `- SHA-256 of the version: ${digest(version)}`,
    ...section("Request", [attempt.request]),
    ...section("Summary", [proposal.summary]),
    ...section(
      "Acceptance criteria",
      proposal.criteria.map((criterion, index) => `${index + 1}. ${criterion}`),
    ),
    ...section("Open questions", bulletList(proposal.openQuestions)),
    "",
  ];
  return removeControlCharacters(lines.join("\n"));
}

/** Names can change and are not unique, so the ID is always there. */
const personOf = ({ actor, actorName }: Event): string =>
  actorName === undefined || actorName === actor ? actor : `${actorName} (${actor})`;

const section = (title: string, lines: string[]): string[] => ["", `## ${title}`, "", ...lines];
