// The Discovery workflow: analyse, wait for a person, and repeat until the person approves or declines.
import {
  type BaseCheckpointSaver,
  Command,
  END,
  interrupt,
  ReducedValue,
  START,
  StateGraph,
  StateSchema,
} from "@langchain/langgraph";
import { z } from "zod/v4";
import { type Event, eventSchema, type Pause } from "../domain/attempt.js";
import { ANALYST, checkDecision } from "../domain/decision.js";
import { proposalSchema, type Version, versionSchema } from "../domain/proposal.js";
import type { Analyst } from "../ports/analyst.js";

const append = <T>(schema: z.ZodType<T>) =>
  new ReducedValue(
    z.array(schema).default(() => []),
    { reducer: (old: T[], added: T[]) => [...old, ...added] },
  );

const stateSchema = new StateSchema({
  request: z.string(),
  versions: append(versionSchema),
  events: append(eventSchema),
  outcome: z.enum(["approved", "declined"]).optional(),
});
export type State = typeof stateSchema.State;

type By = Pick<Event, "actor" | "actorName">;
const BY_ANALYST: By = { actor: ANALYST };

export const newEvent = (
  type: Event["type"],
  { actor, actorName }: By,
  extra: Pick<Event, "version" | "detail"> = {},
): Event => ({
  at: new Date().toISOString(),
  type,
  actor,
  ...(actorName !== undefined && { actorName }),
  ...extra,
});

/** The names of the steps are part of the saved data. Do not change them. */
export function buildDiscovery(analyst: Analyst, checkpointer: BaseCheckpointSaver) {
  return new StateGraph(stateSchema)
    .addNode("analyse", (state: State) => analyse(analyst, state), { ends: ["analysisFailed", "decide"] })
    .addNode("analysisFailed", waitForRetry, { ends: ["analyse"] })
    .addNode("decide", waitForDecision, { ends: ["decide", "analyse", END] })
    .addEdge(START, "analyse")
    .compile({ checkpointer });
}

async function analyse(analyst: Analyst, state: State) {
  const result = await newVersion(analyst, state);
  if (typeof result === "string") {
    const events = [newEvent("analysis-failed", BY_ANALYST, { detail: result })];
    return new Command({ goto: "analysisFailed", update: { events } });
  }
  const { version, proposal } = result;
  const events = [newEvent("proposed", BY_ANALYST, { version, detail: proposal.recommendation })];
  return new Command({ goto: "decide", update: { versions: [result], events } });
}

/** A validated version, or the reason why there is none. */
async function newVersion(analyst: Analyst, state: State): Promise<Version | string> {
  const previous = state.versions.at(-1)?.proposal;
  const comments = state.events.filter((event) => event.type === "change").map((event) => event.detail ?? "");
  let reply: Awaited<ReturnType<Analyst["propose"]>>;
  try {
    reply = await analyst.propose({ request: state.request, comments, ...(previous && { previous }) });
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  const proposal = proposalSchema.safeParse(reply.output);
  if (!proposal.success) {
    return `unusable output: ${z.prettifyError(proposal.error)}`;
  }
  const version = state.versions.length + 1;
  return { version, proposal: proposal.data, analyst: analyst.name, ...(reply.usage && { usage: reply.usage }) };
}

// LangGraph runs a paused step again from its start, so nothing with an effect may precede interrupt().
function waitForRetry(state: State) {
  interrupt({ kind: "analysis-failed", why: state.events.at(-1)?.detail ?? "" } satisfies Pause);
  return new Command({ goto: "analyse" });
}

function waitForDecision(state: State) {
  const current = state.versions.at(-1);
  if (!current) {
    throw new Error("no proposal to decide on");
  }
  const { version } = current;
  const input: unknown = interrupt({ kind: "decision", version } satisfies Pause);
  const check = checkDecision(input, current);
  if (!check.ok) {
    const events = [newEvent("decision-rejected", { actor: actorOf(input) }, { detail: check.why })];
    return new Command({ goto: "decide", update: { events } });
  }
  const { action, comment } = check.decision;
  const events = [newEvent(action, check.decision, { version, detail: comment })];
  if (action === "change") {
    return new Command({ goto: "analyse", update: { events } });
  }
  return new Command({ goto: END, update: { events, outcome: action === "approve" ? "approved" : "declined" } });
}

const actorOf = (input: unknown): string => z.object({ actor: z.string() }).safeParse(input).data?.actor ?? "unknown";
