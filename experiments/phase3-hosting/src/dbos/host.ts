import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { DBOSClient } from "@dbos-inc/dbos-sdk";
import { openEngine } from "../shared/engine.js";
import { createDatabase, type Host, spawnWorker } from "../shared/host.js";

export async function dbosHost(database: string): Promise<Host> {
  const url = await createDatabase(database);
  const engine = await openEngine(url);
  await engine.setup();
  await engine.pool.query("CREATE TABLE workers (id text PRIMARY KEY, seen timestamptz NOT NULL DEFAULT now())");
  // Two workers that start together on an empty database fail. The schema must exist first.
  const cli = fileURLToPath(new URL("./cli/cli.js", import.meta.resolve("@dbos-inc/dbos-sdk")));
  await promisify(execFile)(process.execPath, [cli, "schema", url], { windowsHide: true });
  let client: DBOSClient | undefined;
  const dbos = async () => (client ??= await DBOSClient.create({ systemDatabaseUrl: url }));
  return {
    startWorker: (name) => spawnWorker(new URL("./worker.js", import.meta.url).href, [name], { FACTORY_URL: url }),
    async start(user, item) {
      await engine.add(user, item);
      await (await dbos()).enqueue({ workflowName: "deliver", queueName: "items", workflowID: item, appVersion: "1" }, item);
    },
    async approve(user, item, decision) {
      await engine.own(user, item);
      await (await dbos()).send(item, { ...decision, actor: user }, "approval");
    },
    async cancel(user, item) {
      await engine.own(user, item);
      await engine.pool.query("UPDATE items SET cancelled = true WHERE id = $1", [item]);
      await (await dbos()).cancelWorkflow(item);
    },
    view: (user, item) => engine.view(user, item),
    async close() { await client?.destroy(); await engine.close(); },
  };
}
