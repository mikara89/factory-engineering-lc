import type { Analyst } from "../discovery/analyst.js";
import { UserError } from "../discovery/errors.js";
import { buildApi } from "./api.js";
import { openEngine } from "./engine.js";
import { openItems } from "./items.js";
import { testSignIn } from "./sign-in.js";

/** Runs the API, a worker, or both in one process. */
export async function serve(role: string, analyst: Analyst): Promise<void> {
  if (!["api", "worker", "all"].includes(role)) throw new UserError(`unknown role: ${role}. Use api, worker or all`);
  const url = process.env.FACTORY_DATABASE_URL;
  if (!url) throw new UserError("set FACTORY_DATABASE_URL to a PostgreSQL address");
  const signIn = role === "worker" ? undefined : testSignIn(process.env.FACTORY_TEST_USERS);
  const engine = await openEngine(url, analyst);
  const api = signIn && buildApi(openItems(engine), signIn, () => engine.db.pool.query("SELECT 1"));

  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    await api?.close();
    await engine.close();
  };
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      stop().catch((error: unknown) => {
        console.error(error);
        process.exit(1);
      });
    });
  }
  if (role !== "api") await engine.work();
  // Test sign-in is not safe on a network, so the API accepts connections from this computer only.
  const address = await api?.listen({ host: "127.0.0.1", port: Number(process.env.FACTORY_PORT ?? 3000) });
  console.log(`ready ${role}${address ? ` ${address}` : ""}`);
}
