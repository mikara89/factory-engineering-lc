import type { Item } from "../domain/item.js";
import type { ItemLock } from "../ports/item-lock.js";
import type { WorkItems } from "../ports/item-store.js";
import type { DiscoveryProgress } from "../workflow/discovery-progress.js";
import { nextStep } from "../workflow/next-step.js";
import type { Progress } from "../workflow/read-attempt.js";

const CANCEL_CHECK_MS = 500;

const hasWork = (item: Item | undefined): item is Item => item?.work === "pending" && !item.cancelledAt;

/** The queue counts an error as a failed attempt. */
function throwIfFailed(progress: Progress | undefined): void {
  if (progress?.pause?.kind === "analysis-failed") {
    throw new Error(progress.pause.why);
  }
  if (progress?.attempt.events.at(-1)?.type === "decision-rejected") {
    throw new Error("a saved decision was rejected");
  }
}

/** Does the requested work of one item, until a person must decide. It is safe to repeat. */
export class ItemWorker {
  readonly #items: WorkItems;
  readonly #lock: ItemLock;
  readonly #progress: DiscoveryProgress;

  constructor(parts: { items: WorkItems; lock: ItemLock; progress: DiscoveryProgress }) {
    this.#items = parts.items;
    this.#lock = parts.lock;
    this.#progress = parts.progress;
  }

  async work(id: string, stop: AbortSignal): Promise<void> {
    if (!hasWork(await this.#items.load(id))) {
      return;
    }
    const cancelled = new AbortController();
    const check = setInterval(() => this.#stopWhenCancelled(id, cancelled), CANCEL_CHECK_MS);
    try {
      await this.#lock.hold(id, AbortSignal.any([stop, cancelled.signal]), (held) => this.#workAlone(id, held));
    } catch (error) {
      if (!cancelled.signal.aborted) {
        throw error;
      }
    } finally {
      clearInterval(check);
    }
  }

  async #workAlone(id: string, held: AbortSignal): Promise<void> {
    // Another worker can have changed the item while this one waited for the lock.
    const item = await this.#items.load(id);
    if (!hasWork(item)) {
      return;
    }
    await this.#advance(item, held);
    held.throwIfAborted();
    await this.#items.finishWork(id);
  }

  async #advance(item: Item, signal: AbortSignal): Promise<void> {
    let step = nextStep(await this.#progress.read(item.id), item.decision);
    while (step) {
      signal.throwIfAborted();
      await this.#progress.perform(item, step, signal);
      const progress = await this.#progress.read(item.id);
      throwIfFailed(progress);
      step = nextStep(progress, item.decision);
    }
  }

  #stopWhenCancelled(id: string, cancelled: AbortController): void {
    this.#items.load(id).then(
      (item) => {
        if (item?.cancelledAt) {
          cancelled.abort();
        }
      },
      () => {
        // The next check tries again.
      },
    );
  }
}
