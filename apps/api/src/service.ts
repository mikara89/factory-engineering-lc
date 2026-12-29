// Selects the adapters and connects them. Runs the API, a worker, or both in one process.
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { DiscoveryQueue, MAX_ATTEMPTS } from "factory/adapters/queue/pg-boss/discovery-queue.js";
import { createItemTables } from "factory/adapters/storage/postgres/item-tables.js";
import { PostgresConnections } from "factory/adapters/storage/postgres/postgres-connections.js";
import { PostgresItemLock } from "factory/adapters/storage/postgres/postgres-item-lock.js";
import { PostgresItemStore } from "factory/adapters/storage/postgres/postgres-item-store.js";
import { ItemService } from "factory/discovery/application/item-service.js";
import { ItemWorker } from "factory/discovery/application/item-worker.js";
import type { Analyst } from "factory/discovery/ports/analyst.js";
import { DiscoveryProgress } from "factory/discovery/workflow/discovery-progress.js";
import { disableTracing } from "factory/setup/disable-tracing.js";
import type { Certificate } from "./certificate.js";
import { buildApi } from "./http/api.js";
import type { ApiAccess } from "./select-sign-in.js";

export interface ServiceSettings {
  readonly databaseUrl: string;
  /** Present when this process serves the API. */
  readonly api?: ApiAccess & { readonly port: number; readonly certificate?: Certificate | undefined };
  /** Present when this process does the background work. The API needs no model and no key. */
  readonly analyst?: Analyst;
}
export interface RunningService {
  readonly address?: string;
  stop(): Promise<void>;
}

const NO_ANALYST: Analyst = {
  name: "none",
  propose: () => Promise.reject(new Error("this process does not analyse")),
};

export async function startService(settings: ServiceSettings): Promise<RunningService> {
  const { databaseUrl, api: access, analyst } = settings;
  disableTracing();
  const connections = new PostgresConnections(databaseUrl);
  const checkpoints = new PostgresSaver(connections.shared, undefined, { schema: "langgraph" });
  const queue = new DiscoveryQueue(databaseUrl);
  const lock = new PostgresItemLock(databaseUrl);
  // Several processes can start at the same time on an empty database.
  await lock.hold("factory-setup", new AbortController().signal, async () => {
    await createItemTables(connections.shared);
    await checkpoints.setup();
    await queue.start();
  });

  const store = new PostgresItemStore(connections, queue);
  const progress = new DiscoveryProgress(analyst ?? NO_ANALYST, checkpoints);
  if (analyst) {
    const worker = new ItemWorker({ items: store, lock, progress });
    await queue.process({
      work: (id, stop) => worker.work(id, stop),
      giveUp: (id) => store.failWork(id, `the work stopped after ${MAX_ATTEMPTS} attempts`),
    });
  }
  const checkHealth = () => connections.shared.query("SELECT 1");
  const items = new ItemService(store, progress);
  const api = access && buildApi({ items, signIn: access.signIn, certificate: access.certificate, checkHealth });
  const address = access && (await api?.listen({ host: access.host, port: access.port }));
  return {
    ...(address && { address }),
    async stop() {
      await api?.close();
      await queue.stop();
      await connections.close();
    },
  };
}
