#!/usr/bin/env node
import { writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { parseArgs } from "node:util";
import type { AttemptService } from "factory/discovery/application/attempt-service.js";
import type { Attempt } from "factory/discovery/domain/attempt.js";
import { UserError } from "factory/discovery/domain/errors.js";
import { selectAnalyst } from "factory/setup/select-analyst.js";
import { type Action, type DecisionArguments, isAction, readDecision } from "./arguments.js";

const USAGE = `Factory Discovery

  start <request>                              Propose requirements for a request
  list                                         List attempts
  show <id>                                    Show the current proposal
  history <id>                                 Show every version, comment and decision
  approve <id> --version <n>                   Approve the version that you reviewed
  change  <id> <what to change> --version <n>  Ask for a new version
  decline <id> <reason> --version <n>          Decide not to implement
  continue <id>                                Continue interrupted or failed work
  export <id> --out <file>                     Write approved requirements to a new file

Options: --actor <name> (default: your system user), --json
Data: FACTORY_DATA (default: .factory)
Analyst: FACTORY_ANALYST=placeholder (default) or deepseek
  deepseek needs FACTORY_DEEPSEEK_KEY_FILE. It sends the request and comments to DeepSeek and costs money.`;

const COMMANDS = ["start", "list", "show", "history", "approve", "change", "decline", "continue", "export"];

type Options = ReturnType<typeof readArguments>["values"];
interface Call {
  readonly command: string;
  readonly argument: string;
  readonly options: Options;
  /** Present for approve, change and decline. */
  readonly decision: (DecisionArguments & { readonly action: Action }) | undefined;
}

function readArguments() {
  return parseArgs({
    allowPositionals: true,
    options: {
      version: { type: "string" },
      comment: { type: "string" },
      actor: { type: "string" },
      out: { type: "string" },
      json: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
}

/** Reports every mistake before a library is loaded. */
function readCall(command: string, words: string[], options: Options): Call {
  if (!COMMANDS.includes(command)) {
    throw new UserError(`unknown command: ${command}\n\n${USAGE}`);
  }
  const argument = words.join(" ");
  if (!argument && command !== "list") {
    throw new UserError(`${command} needs ${command === "start" ? "a request" : "an attempt id"}`);
  }
  const decision = isAction(command) ? { action: command, ...readDecision(command, words, options) } : undefined;
  return { command, argument, options, decision };
}

async function main(): Promise<void> {
  const { values: options, positionals } = readArguments();
  const [command, ...words] = positionals;
  if (!command || options.help) {
    console.log(USAGE);
    return;
  }
  const call = readCall(command, words, options);
  // The libraries take most of the start time. Load them only for a valid command.
  const [{ openDiscovery }, analyst] = await Promise.all([import("./open-discovery.js"), selectAnalyst()]);
  const discovery = openDiscovery(process.env.FACTORY_DATA ?? ".factory", analyst);
  try {
    await run(discovery.attempts, call);
  } finally {
    discovery.close();
  }
}

async function run(attempts: AttemptService, call: Call): Promise<void> {
  const { attemptView, historyView, listView } = await import("./views.js");
  const print = (data: unknown, view: string): void =>
    console.log(call.options.json ? JSON.stringify(data, null, 2) : view);
  if (call.command === "list") {
    const all = await attempts.list();
    print(all, listView(all));
    return;
  }
  if (call.command === "export") {
    await exportRequirements(attempts, call);
    return;
  }
  const attempt = await changeOrShow(attempts, call);
  print(attempt, call.command === "history" ? historyView(attempt) : attemptView(attempt));
}

/** Does what the command asks for, and returns the attempt after it. */
async function changeOrShow(attempts: AttemptService, call: Call): Promise<Attempt> {
  const { command, argument, options, decision } = call;
  const actor = options.actor ?? userInfo().username;
  if (decision) {
    const { id, ...content } = decision;
    return attempts.decide(id, { actor, ...content });
  }
  if (command === "start") {
    return attempts.start(argument, actor);
  }
  return command === "continue" ? attempts.resume(argument) : attempts.show(argument);
}

async function exportRequirements(attempts: AttemptService, { argument, options }: Call): Promise<void> {
  const file = options.out;
  if (!file) {
    throw new UserError("--out <file> is required");
  }
  const { requirementsDocument } = await import("factory/discovery/domain/requirements-document.js");
  const document = requirementsDocument(await attempts.show(argument));
  try {
    writeFileSync(file, document, { flag: "wx" });
  } catch (error) {
    throw codeOf(error) === "EEXIST" ? new UserError(`file already exists: ${file}`) : error;
  }
  console.log(`Written: ${file}`);
}

const codeOf = (error: unknown): string =>
  error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : "";

main().catch((error: unknown) => {
  const isWrongUse = error instanceof UserError || codeOf(error).startsWith("ERR_PARSE_ARGS");
  console.error(isWrongUse && error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
