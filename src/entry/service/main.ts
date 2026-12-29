#!/usr/bin/env node
import { UserError } from "../../discovery/errors.js";
import { selectAnalyst } from "../../discovery/select.js";
import { runService } from "./run.js";

try {
  await runService(process.argv[2] ?? "all", selectAnalyst);
} catch (error) {
  console.error(error instanceof UserError ? error.message : error);
  process.exit(1);
}
