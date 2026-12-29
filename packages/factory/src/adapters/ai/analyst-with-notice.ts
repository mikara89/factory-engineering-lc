import type { Analyst } from "../../discovery/ports/analyst.js";

/** Runs `notify` directly before each call. */
export const withNotice = (analyst: Analyst, notify: () => void): Analyst => ({
  name: analyst.name,
  propose(input) {
    notify();
    return analyst.propose(input);
  },
});
