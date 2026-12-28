// Selects the adapters and connects them. Runs the API, a worker, or both in one process.
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import type { SignIn } from "../../access/ports/sign-in.js";
import { DiscoveryQueue, MAX_ATTEMPTS } from "../../adapters/queue/pg-boss/discovery-queue.js";
import { createItemTables } from "../../adapters/storage/postgres/item-tables.js";
import { PostgresConnections } from "../../adapters/storage/postgres/postgres-connections.js";
import { PostgresItemLock } from "../../adapters/storage/postgres/postgres-item-lock.js";
import { PostgresItemStore } from "../../adapters/storage/postgres/postgres-item-store.js";
import type { Analyst } from "../../discovery/analyst.js";
import { DiscoveryProgress } from "../../discovery/application/discovery-progress.js";
import { ItemService } from "../../discovery/application/item-service.js";
import { ItemWorker } from "../../discovery/application/item-worker.js";
import { buildApi } from "../http/api.js";

export interface ServiceSettings {
  readonly databaseUrl: string;
  readonly port: number;
  /** Present when this process serves the API. */
  readonly signIn?: SignIn;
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
  const { databaseUrl, port, signIn, analyst } = settings;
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
  const api = signIn && buildApi({ items: new ItemService(store, progress), signIn, checkHealth });
  // Test sign-in is not safe on a network, so the API accepts connections from this computer only.
  const address = await api?.listen({ host: "127.0.0.1", port });
  return {
    ...(address && { address }),
    async stop() {
      await api?.close();
      await queue.stop();
      await connections.close();
    },
  };
}

/** Requests can be private. External tracing needs owner approval. */
function disableTracing(): void {
  process.env.LANGSMITH_TRACING = "false";
  process.env.LANGCHAIN_TRACING_V2 = "false";
}
