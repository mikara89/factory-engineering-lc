// Business rules. No container engine or agent framework here.
import { createHash } from "node:crypto";

export type Files = Record<string, string>;
export const digest = (value: unknown): string =>
  createHash("sha256").update(typeof value === "string" ? value : JSON.stringify(value)).digest("hex");

/** What the container engine reported about a finished container. Not what we asked for. */
export interface Execution {
  attempt: string;
  role: "coding" | "verification";
  containerId: string;
  imageId: string;
  network: string;
  readOnlyRoot: boolean;
  capabilities: string[];
  noNewPrivileges: boolean;
  user: string;
  mounts: string[];
  memoryBytes: number;
  pidsLimit: number;
  startedAt: string;
  finishedAt: string;
  exitCode: number;
  outOfMemory: boolean;
  timedOut: boolean;
}
export interface CaseResult { input: number; expected: number; actual: unknown; pass: boolean }
export interface Evidence {
  attempt: string;
  baseCommit: string;
  coding: Execution;
  diff: string;
  verification?: Execution;
  /** Digest of the diff that was verified. */
  verifiedDiff?: string;
  verificationInputs?: string;
  cases?: CaseResult[];
}

const allowedPath = /^src\/(?:[\w-]+\/)*[\w-]+\.js$/;

/** Coder output is untrusted data. Any change outside the allowed scope rejects the whole candidate. */
export function acceptCandidate(base: Files, output: unknown): { ok: true; files: Files } | { ok: false; why: string } {
  if (typeof output !== "object" || output === null || Array.isArray(output)) return { ok: false, why: "unusable output" };
  const files = output as Record<string, unknown>;
  const paths = new Set([...Object.keys(base), ...Object.keys(files)]);
  const changed = [...paths].filter((p) => !Object.hasOwn(base, p) || !Object.hasOwn(files, p) || base[p] !== files[p]);
  if (changed.length === 0) return { ok: false, why: "no change" };
  for (const path of changed) {
    if (!allowedPath.test(path)) return { ok: false, why: `out of scope: ${path}` };
    if (Object.hasOwn(files, path) && typeof files[path] !== "string") return { ok: false, why: `not text: ${path}` };
  }
  return { ok: true, files: files as Files };
}

export function isolationGaps(e: Execution): string[] {
  const gaps: string[] = [];
  if (e.network !== "none") gaps.push("has network");
  if (!e.readOnlyRoot) gaps.push("root filesystem is writable");
  if (e.capabilities.length > 0) gaps.push("has capabilities");
  if (!e.noNewPrivileges) gaps.push("can gain privileges");
  if (/^(|0|root)(:|$)/.test(e.user)) gaps.push("runs as root");
  if (e.mounts.length > 0) gaps.push("has host mounts or volumes");
  if (!(e.memoryBytes > 0)) gaps.push("no memory limit");
  if (!(e.pidsLimit > 0)) gaps.push("no process limit");
  return gaps.map((g) => `${e.role} container ${g}`);
}

/** Every reason to block publication. Empty means the evidence is complete and belongs together. */
export function publicationGaps(e: Evidence): string[] {
  const gaps = isolationGaps(e.coding);
  if (e.coding.attempt !== e.attempt) gaps.push("coding belongs to another attempt");
  if (e.coding.exitCode !== 0) gaps.push("coding did not finish");
  if (!e.diff) gaps.push("diff missing");
  if (!e.verification || !e.cases || !e.verificationInputs) return [...gaps, "verification missing"];
  gaps.push(...isolationGaps(e.verification));
  if (e.verification.attempt !== e.attempt) gaps.push("verification belongs to another attempt");
  if (e.verification.containerId === e.coding.containerId) gaps.push("coding and verification shared a container");
  if (e.verifiedDiff !== digest(e.diff)) gaps.push("verification is for another diff");
  if (e.verification.exitCode !== 0) gaps.push("verification did not finish");
  if (e.cases.length === 0) gaps.push("no verification cases");
  const failed = e.cases.filter((c) => !c.pass).length;
  if (failed > 0) gaps.push(`${failed} of ${e.cases.length} verification cases failed`);
  return gaps;
}
