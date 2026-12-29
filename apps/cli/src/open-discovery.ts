import { SqliteAttemptStore } from "factory/adapters/storage/sqlite/sqlite-attempt-store.js";
import { AttemptService } from "factory/discovery/application/attempt-service.js";
import type { Analyst } from "factory/discovery/ports/analyst.js";
import { DiscoveryProgress } from "factory/discovery/workflow/discovery-progress.js";
import { disableTracing } from "factory/setup/disable-tracing.js";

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
