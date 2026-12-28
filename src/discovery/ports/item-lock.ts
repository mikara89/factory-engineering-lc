export interface ItemLock {
  /**
   * Runs the work as the only writer of this item, across all processes. Waits until the item is free.
   * The signal of the work stops when the lock is lost or `signal` stops.
   */
  hold(id: string, signal: AbortSignal, work: (held: AbortSignal) => Promise<void>): Promise<void>;
}
