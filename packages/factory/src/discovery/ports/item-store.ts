import type { Decision } from "../domain/decision.js";
import type { Item } from "../domain/item.js";

export interface NewItem {
  readonly id: string;
  readonly owner: string;
  readonly ownerName: string;
  readonly request: string;
}

/** What to save. `work` also requests a worker, in the same transaction. */
export type ItemChange =
  { readonly kind: "none" } | { readonly kind: "cancel" } | { readonly kind: "work"; readonly decision?: Decision };

/** The items of one user. An item of another user looks the same as a missing item. */
export interface UserItems {
  create(item: NewItem): Promise<Item>;
  find(owner: string, id: string): Promise<Item | undefined>;
  /** The newest 50. */
  list(owner: string): Promise<Item[]>;
  /** Changes of one item run one after another. `decide` sees the newest state. An error saves nothing. */
  change(owner: string, id: string, decide: (item: Item) => Promise<ItemChange>): Promise<Item | undefined>;
}

/** What a worker needs. */
export interface WorkItems {
  load(id: string): Promise<Item | undefined>;
  finishWork(id: string): Promise<void>;
  failWork(id: string, problem: string): Promise<void>;
}
