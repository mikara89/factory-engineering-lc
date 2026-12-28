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
import type { Analyst } from "./analyst.js";
import { ANALYST, checkDecision, type Event, eventSchema, proposalSchema, versionSchema } from "./rules.js";

const append = <T>(schema: z.ZodType<T>) =>
  new ReducedValue(
    z.array(schema).default(() => []),
    { reducer: (a: T[], b: T[]) => [...a, ...b] },
  );

const state = new StateSchema({
  request: z.string(),
  versions: append(versionSchema),
  events: append(eventSchema),
  outcome: z.enum(["approved", "declined"]).optional(),
});
export type State = typeof state.State;

/** Why the attempt waits. */
export type Pause = { kind: "decision"; version: number } | { kind: "analysis-failed"; why: string };

export const event = (type: Event["type"], actor: string, extra: Pick<Event, "version" | "detail"> = {}): Event => ({
  at: new Date().toISOString(),
  type,
  actor,
  ...extra,
});

export function buildDiscovery(analyst: Analyst, checkpointer?: BaseCheckpointSaver) {
  return (
    new StateGraph(state)
      .addNode(
        "analyse",
        async (s: State) => {
          const previous = s.versions.at(-1)?.proposal;
          const failed = (why: string) =>
            new Command({
              goto: "analysisFailed",
              update: { events: [event("analysis-failed", ANALYST, { detail: why })] },
            });
          let reply: Awaited<ReturnType<Analyst["propose"]>>;
          try {
            reply = await analyst.propose({
              request: s.request,
              comments: s.events.filter((e) => e.type === "change").map((e) => e.detail ?? ""),
              ...(previous && { previous }),
            });
          } catch (error) {
            return failed(error instanceof Error ? error.message : String(error));
          }
          const proposal = proposalSchema.safeParse(reply.output);
          if (!proposal.success) return failed(`unusable output: ${z.prettifyError(proposal.error)}`);
          const version = s.versions.length + 1;
          return new Command({
            goto: "decide",
            update: {
              versions: [
                { version, proposal: proposal.data, analyst: analyst.name, ...(reply.usage && { usage: reply.usage }) },
              ],
              events: [event("proposed", ANALYST, { version, detail: proposal.data.recommendation })],
            },
          });
        },
        { ends: ["analysisFailed", "decide"] },
      )
      // LangGraph runs a paused node again from its start, so nothing may precede interrupt().
      .addNode(
        "analysisFailed",
        (s: State) => {
          interrupt({ kind: "analysis-failed", why: s.events.at(-1)?.detail ?? "" } satisfies Pause);
          return new Command({ goto: "analyse" });
        },
        { ends: ["analyse"] },
      )
      .addNode(
        "decide",
        (s: State) => {
          const current = s.versions.at(-1);
          if (!current) throw new Error("no proposal to decide on");
          const { version } = current;
          const input: unknown = interrupt({ kind: "decision", version } satisfies Pause);
          const check = checkDecision(input, current);
          if (!check.ok) {
            const actor = z.object({ actor: z.string() }).safeParse(input).data?.actor ?? "unknown";
            return new Command({
              goto: "decide",
              update: { events: [event("decision-rejected", actor, { detail: check.why })] },
            });
          }
          const { action, actor, comment } = check.decision;
          const events = [event(action, actor, { version, detail: comment })];
          if (action === "change") return new Command({ goto: "analyse", update: { events } });
          return new Command({
            goto: END,
            update: { events, outcome: action === "approve" ? "approved" : "declined" },
          });
        },
        { ends: ["decide", "analyse", END] },
      )
      .addEdge(START, "analyse")
      .compile(checkpointer ? { checkpointer } : {})
  );
}
