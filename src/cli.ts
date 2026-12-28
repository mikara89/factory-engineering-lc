#!/usr/bin/env node
import { writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { parseArgs } from "node:util";
import type { Analyst } from "./discovery/analyst.js";
import { UserError } from "./discovery/errors.js";
import type { Decision } from "./discovery/rules.js";

const USAGE = `Factory Discovery

  start <request>                              Propose requirements for a request
  list                                         List attempts
  show <id>                                    Show the current proposal
  history <id>                                 Show every version, comment and decision
  approve <id> --version <n> [--comment <text>]
  change  <id> --version <n> --comment <text>  Ask for a new version
  decline <id> --version <n> --comment <text>  Decide not to implement
  continue <id>                                Continue interrupted or failed work
  export <id> --out <file>                     Write approved requirements to a new file

Options: --actor <name> (default: your system user), --json
Data: FACTORY_DATA (default: .factory)
Analyst: FACTORY_ANALYST=placeholder (default) or deepseek
  deepseek needs FACTORY_DEEPSEEK_KEY_FILE. It sends the request and comments to DeepSeek and costs money.`;

/** The external service is used only when the user selects it. */
async function selectAnalyst(command: string): Promise<Analyst> {
  const name = process.env.FACTORY_ANALYST ?? "placeholder";
  if (name === "placeholder") return (await import("./discovery/analyst.js")).placeholderAnalyst();
  if (name !== "deepseek") throw new UserError(`unknown FACTORY_ANALYST: ${name}`);
  const { deepseekAnalyst, readKey } = await import("./discovery/deepseek.js");
  const analyst = deepseekAnalyst(readKey(process.env.FACTORY_DEEPSEEK_KEY_FILE));
  if (["start", "change", "continue"].includes(command))
    console.error("Using DeepSeek: the request and comments leave this computer. Do not use private data.");
  return analyst;
}

const COMMANDS = ["start", "list", "show", "history", "approve", "change", "decline", "continue", "export"];

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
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
  const [command, ...rest] = positionals;
  if (!command || values.help) return console.log(USAGE);
  if (!COMMANDS.includes(command)) throw new UserError(`unknown command: ${command}\n\n${USAGE}`);
  const argument = rest.join(" ");
  if (!argument && command !== "list")
    throw new UserError(`${command} needs ${command === "start" ? "a request" : "an attempt id"}`);

  // The libraries take most of the start time. Load them only for a valid command.
  const [{ openDiscovery }, analyst, { attemptView, historyView, listView, requirementsDocument }] = await Promise.all([
    import("./discovery/service.js"),
    selectAnalyst(command),
    import("./discovery/views.js"),
  ]);
  const actor = values.actor ?? userInfo().username;
  const discovery = openDiscovery(process.env.FACTORY_DATA ?? ".factory", analyst);
  const print = (data: unknown, view: string) => console.log(values.json ? JSON.stringify(data, null, 2) : view);
  try {
    switch (command) {
      case "start": {
        const a = await discovery.start(argument, actor);
        return print(a, attemptView(a));
      }
      case "list": {
        const all = await discovery.list();
        return print(all, listView(all));
      }
      case "show": {
        const a = await discovery.show(argument);
        return print(a, attemptView(a));
      }
      case "history": {
        const a = await discovery.show(argument);
        return print(a, historyView(a));
      }
      case "continue": {
        const a = await discovery.resume(argument);
        return print(a, attemptView(a));
      }
      case "approve":
      case "change":
      case "decline": {
        if (!/^[1-9]\d*$/.test(values.version ?? ""))
          throw new UserError("--version <n> is required: name the version that you reviewed");
        const decision: Decision = {
          actor,
          action: command,
          version: Number(values.version),
          comment: values.comment ?? "",
        };
        const a = await discovery.decide(argument, decision);
        return print(a, attemptView(a));
      }
      case "export": {
        if (!values.out) throw new UserError("--out <file> is required");
        const document = requirementsDocument(await discovery.show(argument));
        try {
          writeFileSync(values.out, document, { flag: "wx" });
        } catch (error) {
          if ((error as { code?: string }).code === "EEXIST") throw new UserError(`file already exists: ${values.out}`);
          throw error;
        }
        return console.log(`Written: ${values.out}`);
      }
    }
  } finally {
    discovery.close();
  }
}

main().catch((error: unknown) => {
  const usage = error instanceof UserError || String((error as { code?: string }).code).startsWith("ERR_PARSE_ARGS");
  console.error(usage ? (error as Error).message : error);
  process.exitCode = 1;
});
