import { UserError } from "factory/discovery/domain/errors.js";

const DEFAULT_PORT = 3000;
const MAX_PORT = 65_535;

/** Port 0 selects a free port. */
export function readPort(value: string | undefined): number {
  if (value === undefined) {
    return DEFAULT_PORT;
  }
  const port = Number(value);
  if (!/^\d+$/.test(value) || port > MAX_PORT) {
    throw new UserError(`FACTORY_PORT must be a number from 0 to ${MAX_PORT}, not "${value}"`);
  }
  return port;
}
