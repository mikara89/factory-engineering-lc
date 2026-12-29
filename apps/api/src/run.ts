import { UserError } from "factory/discovery/domain/errors.js";
import type { Analyst } from "factory/discovery/ports/analyst.js";
import { readCertificate } from "./certificate.js";
import { readPort } from "./port.js";
import { selectApiAccess } from "./select-sign-in.js";
import { type RunningService, type ServiceSettings, startService } from "./service.js";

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
    ...(role !== "worker" && { api: readApiSettings(process.env) }),
    ...(role !== "api" && { analyst: await selectAnalyst() }),
  });
  stopOnSignal(service);
  console.log(["ready", role, service.address].filter(Boolean).join(" "));
}

function readApiSettings(env: NodeJS.ProcessEnv): NonNullable<ServiceSettings["api"]> {
  return { ...selectApiAccess(env), port: readPort(env.FACTORY_PORT), certificate: readCertificate(env) };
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
