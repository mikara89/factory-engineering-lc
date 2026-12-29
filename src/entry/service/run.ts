import { TestSignIn } from "../../adapters/sign-in/test-sign-in.js";
import { UserError } from "../../discovery/domain/errors.js";
import type { Analyst } from "../../discovery/ports/analyst.js";
import { readPort } from "./port.js";
import { type RunningService, startService } from "./service.js";

const ROLES = ["api", "worker", "all"];

/** Reads the settings from the environment, starts the service and stops it in an orderly way. */
export async function runService(role: string, selectAnalyst: () => Promise<Analyst>): Promise<void> {
  if (!ROLES.includes(role)) {
    throw new UserError(`unknown role: ${role}. Use api, worker or all`);
  }
  const databaseUrl = process.env.FACTORY_DATABASE_URL;
  if (!databaseUrl) {
    throw new UserError("set FACTORY_DATABASE_URL to a PostgreSQL address");
  }
  const service = await startService({
    databaseUrl,
    port: readPort(process.env.FACTORY_PORT),
    ...(role !== "worker" && { signIn: new TestSignIn(process.env.FACTORY_TEST_USERS) }),
    ...(role !== "api" && { analyst: await selectAnalyst() }),
  });
  stopOnSignal(service);
  console.log(["ready", role, service.address].filter(Boolean).join(" "));
}

function stopOnSignal(service: RunningService): void {
  let stopping = false;
  const stop = (): void => {
    if (stopping) {
      return;
    }
    stopping = true;
    service.stop().catch((error: unknown) => {
      console.error(error);
      process.exit(1);
    });
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
