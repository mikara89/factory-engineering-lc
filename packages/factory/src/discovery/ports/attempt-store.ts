/** Attempts on one computer. The workflow saves their content. */
export interface AttemptStore {
  ids(): Promise<string[]>;
  /** Runs the work as the only writer of this attempt, across processes. Refuses at once when another one works. */
  alone<T>(id: string, work: () => Promise<T>): Promise<T>;
}
