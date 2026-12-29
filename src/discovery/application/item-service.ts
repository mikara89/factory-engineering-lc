import { randomUUID } from "node:crypto";
import type { Attempt } from "../domain/attempt.js";
import { checkDecision, type Decision } from "../domain/decision.js";
import { type Item, type ItemStatus, statusOf, whyNotCancel, whyNotDecide, whyNotRetry } from "../domain/item.js";
import { requirementsDocument } from "../domain/requirements-document.js";
import type { ItemChange, UserItems } from "../ports/item-store.js";
import type { DiscoveryProgress } from "./discovery-progress.js";
import { ItemNotFound, NotAllowedNow } from "./errors.js";

export interface ItemView extends Pick<Item, "id" | "request" | "createdAt" | "cancelledAt" | "problem"> {
  readonly status: ItemStatus;
  readonly versions: Attempt["versions"];
  readonly events: Attempt["events"];
}
export type ItemSummary = Pick<ItemView, "id" | "status" | "request" | "createdAt">;
export type DecisionInput = Omit<Decision, "actor">;

function refuseIf(reason: string | undefined): void {
  if (reason !== undefined) {
    throw new NotAllowedNow(reason);
  }
}

/** What a signed-in user can do. `user` always comes from the sign-in, never from the request. */
export class ItemService {
  readonly #items: UserItems;
  readonly #progress: DiscoveryProgress;

  constructor(items: UserItems, progress: DiscoveryProgress) {
    this.#items = items;
    this.#progress = progress;
  }

  async create(user: string, request: string): Promise<ItemView> {
    return this.#viewOf(await this.#items.create({ id: randomUUID(), owner: user, request }));
  }

  async list(user: string): Promise<ItemSummary[]> {
    const views = await Promise.all((await this.#items.list(user)).map((item) => this.#viewOf(item)));
    return views.map(({ id, status, request, createdAt }) => ({ id, status, request, createdAt }));
  }

  async view(user: string, id: string): Promise<ItemView> {
    return this.#viewOf(await this.#items.find(user, id));
  }

  /** Approved requirements as Markdown. */
  async requirements(user: string, id: string): Promise<string> {
    const { status, ...item } = await this.view(user, id);
    if (status !== "approved") {
      throw new NotAllowedNow(`only approved requirements can be exported: ${status}`);
    }
    return requirementsDocument({ ...item, status });
  }

  async decide(user: string, id: string, input: DecisionInput): Promise<ItemView> {
    return this.#change(user, id, async (item) => {
      refuseIf(whyNotDecide(item));
      const progress = await this.#progress.read(item.id);
      const current = progress?.attempt.versions.at(-1);
      if (progress?.pause?.kind !== "decision" || !current) {
        throw new NotAllowedNow("the item does not wait for a decision");
      }
      const check = checkDecision({ ...input, actor: user }, current);
      if (!check.ok) {
        throw new NotAllowedNow(check.why);
      }
      return { kind: "work", decision: check.decision };
    });
  }

  async cancel(user: string, id: string): Promise<ItemView> {
    return this.#change(user, id, async (item) => {
      refuseIf(whyNotCancel(item));
      return { kind: item.cancelledAt ? "none" : "cancel" };
    });
  }

  async retry(user: string, id: string): Promise<ItemView> {
    return this.#change(user, id, async (item) => {
      refuseIf(whyNotRetry(item, (await this.#progress.read(item.id))?.attempt.status));
      return { kind: "work" };
    });
  }

  async #change(user: string, id: string, decide: (item: Item) => Promise<ItemChange>): Promise<ItemView> {
    return this.#viewOf(await this.#items.change(user, id, decide));
  }

  async #viewOf(item: Item | undefined): Promise<ItemView> {
    if (!item) {
      throw new ItemNotFound();
    }
    const attempt = (await this.#progress.read(item.id))?.attempt;
    const { id, request, createdAt, cancelledAt, problem } = item;
    return {
      id,
      status: statusOf(item, attempt?.status),
      request,
      createdAt,
      ...(cancelledAt && { cancelledAt }),
      ...(problem && { problem }),
      versions: attempt?.versions ?? [],
      events: attempt?.events ?? [],
    };
  }
}
