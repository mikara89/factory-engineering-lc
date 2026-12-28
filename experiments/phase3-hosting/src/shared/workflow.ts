import {
  Command, END, ReducedValue, START, StateGraph, StateSchema, interrupt,
  type BaseCheckpointSaver,
} from "@langchain/langgraph";
import { z } from "zod/v4";
import {
  approvalSchema, candidateSchema, checkApproval, digest, evidenceGaps, publicationBlockers, publicationSubject,
  qaSchema, requirementsSchema, testRunSchema, verdictSchema,
  type ApprovalKind, type Authority, type Candidate, type QaReport, type Requirements, type TestRun,
} from "./rules.js";

/** Each role receives only the fields in its own signature. Worker output is untrusted. */
export interface Workers {
  analyst(input: { request: string }): Promise<unknown>;
  coder(input: { requirements: Requirements }): Promise<unknown>;
  testRunner(input: { candidate: Candidate; subject: string }): Promise<unknown>;
  qa(input: { requirements: Requirements; candidate: Candidate; testRun: TestRun | undefined }): Promise<unknown>;
  judge(input: { requirements: Requirements; testRun: TestRun | undefined; qa: QaReport | undefined }): Promise<unknown>;
}

/** External system that cannot take part in a checkpoint transaction, for example a repository host. */
export interface Remote {
  find(key: string): Promise<string | undefined>;
  create(key: string, diff: string): Promise<string>;
}

export interface Ports { workers: Workers; remote: Remote; authority: Authority }

const eventSchema = z.object({ type: z.string(), detail: z.string().optional() });
type Event = z.infer<typeof eventSchema>;
const append = <T>(schema: z.ZodType<T>) =>
  new ReducedValue(z.array(schema).default(() => []), { reducer: (a: T[], b: T[]) => [...a, ...b] });

const state = new StateSchema({
  request: z.string(),
  requirements: requirementsSchema.optional(),
  candidate: candidateSchema.optional(),
  testRun: testRunSchema.optional(),
  qa: qaSchema.optional(),
  verdict: verdictSchema.optional(),
  approvals: append(approvalSchema),
  outcome: z.enum(["not-implemented", "blocked", "not-published", "published"]).optional(),
  publication: z.string().optional(),
  events: append(eventSchema),
});

type State = typeof state.State;

const must = <T>(value: T | undefined, name: string): T => {
  if (value === undefined) throw new Error(`${name} missing`);
  return value;
};
const event = (type: string, detail?: string): Event => (detail === undefined ? { type } : { type, detail });

/** Unusable worker output counts as missing evidence. It never becomes a pass. */
function accept<T>(schema: z.ZodType<T>, output: unknown, name: string): { value: T | undefined; events: Event[] } {
  const parsed = schema.safeParse(output);
  return parsed.success
    ? { value: parsed.data, events: [event(`${name}.recorded`)] }
    : { value: undefined, events: [event(`${name}.missing`)] };
}

export function buildWorkflow({ workers, remote, authority }: Ports, checkpointer: BaseCheckpointSaver) {
  // On resume LangGraph runs the node again from its start, so nothing may precede interrupt().
  const decide = (kind: ApprovalKind, subject: string, next: string, declined: "not-implemented" | "not-published") => {
    const check = checkApproval(interrupt({ kind, subject }), { kind, subject }, authority);
    if (!check.ok) {
      return new Command({ goto: `${kind}Approval`, update: { events: [event(`${kind}.approval-rejected`, check.why)] } });
    }
    const { approval } = check;
    const events = [event(`${kind}.${approval.decision}`, `${approval.actor}: ${approval.reason}`)];
    return approval.decision === "approve"
      ? new Command({ goto: next, update: { approvals: [approval], events } })
      : new Command({ goto: END, update: { approvals: [approval], events, outcome: declined } });
  };

  return new StateGraph(state)
    .addNode("discovery", async ({ request }) => {
      const requirements = requirementsSchema.parse(await workers.analyst({ request }));
      return { requirements, events: [event("requirements.proposed", requirements.recommendation)] };
    })
    .addNode("implementationApproval", (s: State) =>
      decide("implementation", digest(must(s.requirements, "requirements")), "coding", "not-implemented"),
      { ends: ["implementationApproval", "coding", END] })
    .addNode("coding", async (s: State) => {
      const output = await workers.coder({ requirements: must(s.requirements, "requirements") });
      // Only the diff is kept. The coder's own claims are not evidence.
      return { candidate: candidateSchema.parse(output), events: [event("candidate.recorded")] };
    })
    .addNode("testing", async (s: State) => {
      const candidate = must(s.candidate, "candidate");
      const { value, events } = accept(testRunSchema, await workers.testRunner({ candidate, subject: digest(candidate) }), "test-run");
      return { testRun: value, events };
    })
    .addNode("verification", async (s: State) => {
      const { value, events } = accept(qaSchema, await workers.qa({
        requirements: must(s.requirements, "requirements"), candidate: must(s.candidate, "candidate"), testRun: s.testRun,
      }), "qa");
      return { qa: value, events };
    })
    .addNode("judgement", async (s: State) => {
      const { value, events } = accept(verdictSchema, await workers.judge({
        requirements: must(s.requirements, "requirements"), testRun: s.testRun, qa: s.qa,
      }), "verdict");
      return { verdict: value, events };
    })
    .addNode("evidenceGate", (s: State) => {
      const gaps = evidenceGaps(s);
      return gaps.length === 0
        ? new Command({ goto: "publicationApproval", update: { events: [event("evidence.complete")] } })
        : new Command({ goto: END, update: { outcome: "blocked", events: [event("evidence.blocked", gaps.join("; "))] } });
    }, { ends: ["publicationApproval", END] })
    .addNode("publicationApproval", (s: State) =>
      decide("publication", publicationSubject(s), "publish", "not-published"),
      { ends: ["publicationApproval", "publish", END] })
    .addNode("publish", async (s: State) => {
      const blockers = publicationBlockers(s, authority);
      if (blockers.length > 0) return { outcome: "blocked" as const, events: [event("publication.refused", blockers.join("; "))] };
      // The node can run again after a crash. Ask the remote before creating anything.
      const key = publicationSubject(s);
      const existing = await remote.find(key);
      const publication = existing ?? (await remote.create(key, must(s.candidate, "candidate").diff));
      return {
        outcome: "published" as const, publication,
        events: [event(existing ? "publication.reconciled" : "publication.created", publication)],
      };
    })
    .addEdge(START, "discovery")
    .addEdge("discovery", "implementationApproval")
    .addEdge("coding", "testing")
    .addEdge("testing", "verification")
    .addEdge("verification", "judgement")
    .addEdge("judgement", "evidenceGate")
    .addEdge("publish", END)
    .compile({ checkpointer });
}

export type Pending = { kind: ApprovalKind; subject: string };

/** One attempt is one LangGraph thread. */
export function openAttempt(ports: Ports, checkpointer: BaseCheckpointSaver, attempt: string) {
  const graph = buildWorkflow(ports, checkpointer);
  const config = { configurable: { thread_id: attempt }, durability: "sync" as const };

  const status = async () => {
    const snapshot = await graph.getState(config);
    const pending = snapshot.tasks.flatMap((t) => t.interrupts).at(0)?.value as Pending | undefined;
    return { values: snapshot.values as State, next: snapshot.next, pending };
  };
  return {
    graph, config, status,
    async start(request: string) {
      if ((await graph.getState(config)).createdAt) throw new Error("attempt already exists");
      await graph.invoke({ request }, config);
      return status();
    },
    async submit(approval: unknown) {
      if (!(await status()).pending) throw new Error("no approval is pending");
      await graph.invoke(new Command({ resume: approval }), config);
      return status();
    },
    /** Continue after a process failure. Does nothing at an approval boundary. */
    async recover() {
      const current = await status();
      if (current.pending || current.next.length === 0) return current;
      await graph.invoke(null, config);
      return status();
    },
    async history() {
      const steps = [];
      for await (const s of graph.getStateHistory(config)) {
        steps.unshift({ step: s.metadata?.step, source: s.metadata?.source, createdAt: s.createdAt, next: s.next,
          pending: s.tasks.flatMap((t) => t.interrupts.map((i) => i.value)) });
      }
      return steps;
    },
  };
}
