// Business rules. No LangChain or LangGraph imports: these must stay provider independent.
import { createHash } from "node:crypto";
import { z } from "zod/v4";

export const requirementsSchema = z.object({
  recommendation: z.enum(["implement", "do-not-implement"]),
  summary: z.string().min(1),
  criteria: z.array(z.string().min(1)).min(1),
});
export const candidateSchema = z.object({ diff: z.string().min(1) });
export const testRunSchema = z.object({ subject: z.string(), exitCode: z.number().int() });
export const qaSchema = z.object({
  outcome: z.enum(["pass", "fail"]),
  checkedCriteria: z.array(z.string()),
});
export const verdictSchema = z.object({ verdict: z.enum(["ready", "not-ready"]), reason: z.string().min(1) });
export const approvalSchema = z.object({
  kind: z.enum(["implementation", "publication"]),
  actor: z.string().min(1),
  decision: z.enum(["approve", "decline"]),
  subject: z.string().min(1),
  reason: z.string().min(1),
});

export type Requirements = z.infer<typeof requirementsSchema>;
export type Candidate = z.infer<typeof candidateSchema>;
export type TestRun = z.infer<typeof testRunSchema>;
export type QaReport = z.infer<typeof qaSchema>;
export type Verdict = z.infer<typeof verdictSchema>;
export type Approval = z.infer<typeof approvalSchema>;
export type ApprovalKind = Approval["kind"];

/** Which actors may take which decisions. An actor that is not listed has no authority. */
export type Authority = Readonly<Record<string, readonly ApprovalKind[]>>;

export const digest = (value: unknown): string =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

export type ApprovalCheck = { ok: true; approval: Approval } | { ok: false; why: string };

export function checkApproval(
  input: unknown,
  expected: { kind: ApprovalKind; subject: string },
  authority: Authority,
): ApprovalCheck {
  const parsed = approvalSchema.safeParse(input);
  if (!parsed.success) return { ok: false, why: "malformed approval" };
  const approval = parsed.data;
  if (approval.kind !== expected.kind) return { ok: false, why: `approval is for ${approval.kind}, not ${expected.kind}` };
  if (approval.subject !== expected.subject) return { ok: false, why: "approval is for a different subject" };
  const granted = Object.hasOwn(authority, approval.actor) ? authority[approval.actor] : undefined;
  if (!granted?.includes(expected.kind)) return { ok: false, why: `${approval.actor} has no ${expected.kind} authority` };
  return { ok: true, approval };
}

export interface Work {
  requirements?: Requirements | undefined;
  candidate?: Candidate | undefined;
  testRun?: TestRun | undefined;
  qa?: QaReport | undefined;
  verdict?: Verdict | undefined;
  approvals: readonly Approval[];
}

/** Every reason why the evidence does not support readiness. Empty means complete. */
export function evidenceGaps(work: Work): string[] {
  const { requirements, candidate, testRun, qa, verdict } = work;
  if (!requirements) return ["requirements missing"];
  if (!candidate) return ["candidate missing"];
  const gaps: string[] = [];
  if (!testRun) gaps.push("test run missing");
  else {
    if (testRun.subject !== digest(candidate)) gaps.push("test run is for a different candidate");
    if (testRun.exitCode !== 0) gaps.push("test run failed");
  }
  if (!qa) gaps.push("QA report missing");
  else {
    if (qa.outcome !== "pass") gaps.push("QA did not pass");
    for (const c of requirements.criteria) if (!qa.checkedCriteria.includes(c)) gaps.push(`criterion not checked: ${c}`);
  }
  if (!verdict) gaps.push("Judge verdict missing");
  else if (verdict.verdict !== "ready") gaps.push("Judge verdict is not ready");
  return gaps;
}

/** What a publication approval is bound to: the exact candidate and all evidence for it. */
export const publicationSubject = ({ requirements, candidate, testRun, qa, verdict }: Work): string =>
  digest([requirements, candidate, testRun, qa, verdict]);

/** Checked again at the point of effect. The graph route alone is not trusted. */
export function publicationBlockers(work: Work, authority: Authority): string[] {
  const approved = (kind: ApprovalKind, subject: string) =>
    work.approvals.some((a) => a.decision === "approve" && checkApproval(a, { kind, subject }, authority).ok);
  const blockers = evidenceGaps(work);
  if (!work.requirements || !approved("implementation", digest(work.requirements))) blockers.push("implementation not approved");
  if (!approved("publication", publicationSubject(work))) blockers.push("publication not approved");
  return blockers;
}
