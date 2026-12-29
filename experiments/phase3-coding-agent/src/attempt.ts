// One coding attempt: container, agent, scope check, commit.
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { AIMessage } from "@langchain/core/messages";
import type { BuildAgent } from "./agents.js";
import { archiveOf, branchCommit, changesOf, commitChanges, Refused } from "./candidate.js";
import { Container, IMAGE, type Limits, removeContainersOf } from "./container.js";

export interface Attempt {
  readonly id: string;
  readonly repository: string;
  readonly base: string;
  readonly task: string;
  readonly allowed: RegExp;
  readonly limits?: Partial<Limits> & { readonly seconds?: number; readonly steps?: number };
}
export type Result =
  | { readonly kind: "candidate"; readonly commit: string; readonly branch: string; readonly image: string; readonly tokens: number }
  | { readonly kind: "stopped"; readonly reason: string };

export async function runAttempt(attempt: Attempt, build: BuildAgent, model: BaseChatModel, cancel?: AbortSignal): Promise<Result> {
  const { allowed, base, id, limits, repository, task } = attempt;
  const branch = `factory/${id}`;
  const stopped = (reason: string): Result => ({ kind: "stopped", reason });
  if (branchCommit(repository, branch)) return stopped("this attempt already has a candidate");
  await removeContainersOf(id);

  const seconds = limits?.seconds ?? 120;
  const timeLimit = AbortSignal.timeout(seconds * 1000);
  const signal = cancel ? AbortSignal.any([cancel, timeLimit]) : timeLimit;
  const container = await Container.start(id, archiveOf(repository, base), {
    containerSeconds: seconds + 60,
    commandSeconds: limits?.commandSeconds ?? 20,
  });
  // A running command would continue without this.
  const removeNow = () => void container.remove();
  signal.addEventListener("abort", removeNow, { once: true });
  try {
    const { messages } = await build(model, container).invoke(
      { messages: [{ role: "user", content: task }] },
      { signal, recursionLimit: limits?.steps ?? 60 },
    );
    const files = await container.collect();
    signal.throwIfAborted();
    const changes = changesOf(repository, base, files, allowed);
    const commit = commitChanges(repository, base, branch, changes, `Factory candidate ${id}, not verified`);
    const tokens = messages.reduce((sum, one) => sum + (AIMessage.isInstance(one) ? (one.usage_metadata?.total_tokens ?? 0) : 0), 0);
    return { kind: "candidate", commit, branch, image: IMAGE, tokens };
  } catch (error) {
    if (cancel?.aborted) return stopped("cancelled");
    if (timeLimit.aborted) return stopped("time limit");
    if (error instanceof Refused) return stopped(`refused: ${error.message}`);
    if (error instanceof Error && error.name === "GraphRecursionError") return stopped("step limit");
    throw error;
  } finally {
    signal.removeEventListener("abort", removeNow);
    await container.remove();
  }
}
