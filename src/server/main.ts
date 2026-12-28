#!/usr/bin/env node
import { UserError } from "../discovery/errors.js";
import { selectAnalyst } from "../discovery/select.js";
import { serve } from "./serve.js";

try {
  await serve(process.argv[2] ?? "all", await selectAnalyst());
} catch (error) {
  console.error(error instanceof UserError ? error.message : error);
  process.exit(1);
}
