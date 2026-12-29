import { randomBytes } from "node:crypto";
import type { Attempt } from "../domain/attempt.js";
import { isAttemptId } from "../domain/attempt-id.js";
import type { Decision } from "../domain/decision.js";
import { UserError } from "../domain/errors.js";
import type { AttemptStore } from "../ports/attempt-store.js";
import type { DiscoveryProgress } from "../workflow/discovery-progress.js";
import { nextStep } from "../workflow/next-step.js";
import type { Progress } from "../workflow/read-attempt.js";

const ownerOf = (attempt: Attempt): string => attempt.events.at(0)?.actor ?? "unknown";
const startOf = (attempt: Attempt): string => attempt.events.at(0)?.at ?? "";

/** Discovery for one user, on one computer. Each call does its work before it returns. */
export class AttemptService {
  readonly #progress: DiscoveryProgress;
  readonly #store: AttemptStore;

  constructor(progress: DiscoveryProgress, store: AttemptStore) {
    this.#progress = progress;
    this.#store = store;
  }

  async start(text: string, actor: string): Promise<Attempt> {
    const request = text.trim();
    if (request === "") {
      throw new UserError("the request is empty");
    }
    const id = randomBytes(4).toString("hex");
    return this.#store.alone(id, async () => {
      if (await this.#progress.read(id)) {
        throw new Error(`attempt id collision: ${id}`);
      }
      await this.#progress.perform({ id, request, owner: actor }, { kind: "start" });
      return this.show(id);
    });
  }

  /** A rejected decision is recorded, and then reported as an error. */
  async decide(id: string, decision: Decision): Promise<Attempt> {
    return this.#change(id, async ({ attempt, pause }) => {
      if (pause?.kind !== "decision") {
        throw new UserError(`attempt ${id} does not wait for a decision: ${attempt.status}`);
      }
      await this.#progress.perform({ ...attempt, owner: ownerOf(attempt) }, { kind: "apply-decision", decision });
      const changed = await this.show(id);
      const last = changed.events.at(-1);
      if (last?.type === "decision-rejected") {
        throw new UserError(`decision rejected: ${last.detail}`);
      }
      return changed;
    });
  }

  /** Continues interrupted work, or tries a failed analysis again. Does nothing when a person must decide. */
  async resume(id: string): Promise<Attempt> {
    return this.#change(id, async (progress) => {
      const { attempt } = progress;
      const step = nextStep(progress, undefined);
      if (step) {
        await this.#progress.perform({ ...attempt, owner: ownerOf(attempt) }, step);
      }
      return this.show(id);
    });
  }

  async show(id: string): Promise<Attempt> {
    return (await this.#read(id)).attempt;
  }

  /** Newest first. */
  async list(): Promise<Attempt[]> {
    const attempts = await Promise.all((await this.#store.ids()).map((id) => this.show(id)));
    return attempts.sort((a, b) => startOf(b).localeCompare(startOf(a)));
  }

  async #change(id: string, work: (progress: Progress) => Promise<Attempt>): Promise<Attempt> {
    // An unknown id is reported before a lock is created for it.
    await this.#read(id);
    return this.#store.alone(id, async () => work(await this.#read(id)));
  }

  async #read(id: string): Promise<Progress> {
    if (!isAttemptId(id)) {
      throw new UserError(`invalid attempt id: ${id}`);
    }
    const progress = await this.#progress.read(id);
    if (!progress) {
      throw new UserError(`attempt not found: ${id}`);
    }
    return progress;
  }
}
