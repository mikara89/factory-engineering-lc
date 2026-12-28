import { PgBoss } from "pg-boss";
import { openEngine } from "../shared/engine.js";
import { createDatabase, type Host, spawnWorker } from "../shared/host.js";
import { BOSS, QUEUE, QUEUE_OPTIONS } from "./queue.js";

export async function simpleHost(database: string): Promise<Host> {
  const url = await createDatabase(database);
  const engine = await openEngine(url);
  await engine.setup();
  const boss = new PgBoss({ connectionString: url, ...BOSS, supervise: false });
  boss.on("error", console.error);
  await boss.start();
  await boss.createQueue(QUEUE, QUEUE_OPTIONS);
  const enqueue = async (data: { item: string; approval?: object }) => { await boss.send(QUEUE, data, { singletonKey: data.item }); };
  return {
    startWorker: () => spawnWorker(new URL("./worker.js", import.meta.url).href, [], { FACTORY_URL: url }),
    async start(user, item) { await engine.add(user, item); await enqueue({ item }); },
    async approve(user, item, decision) { await engine.own(user, item); await enqueue({ item, approval: { ...decision, actor: user } }); },
    async cancel(user, item) { await engine.own(user, item); await engine.pool.query("UPDATE items SET cancelled = true WHERE id = $1", [item]); },
    view: (user, item) => engine.view(user, item),
    async close() { await boss.stop({ graceful: false }); await engine.close(); },
  };
}
