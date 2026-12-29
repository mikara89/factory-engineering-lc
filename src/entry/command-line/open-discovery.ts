import { SqliteAttemptStore } from "../../adapters/storage/sqlite/sqlite-attempt-store.js";
import { AttemptService } from "../../discovery/application/attempt-service.js";
import { DiscoveryProgress } from "../../discovery/application/discovery-progress.js";
import type { Analyst } from "../../discovery/ports/analyst.js";
import { disableTracing } from "../disable-tracing.js";

export interface LocalDiscovery {
  readonly attempts: AttemptService;
  close(): void;
}

/** Connects Discovery with the data in one folder. */
export function openDiscovery(folder: string, analyst: Analyst): LocalDiscovery {
  disableTracing();
  const store = new SqliteAttemptStore(folder);
  const progress = new DiscoveryProgress(analyst, store.checkpoints);
  return { attempts: new AttemptService(progress, store), close: () => store.close() };
}
