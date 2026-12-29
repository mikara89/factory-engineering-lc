// Three ways to build the coding agent. All of them use the same container and the same tool names.
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { BaseMessage } from "@langchain/core/messages";
import { BaseSandbox, createDeepAgent, createFilesystemMiddleware } from "deepagents";
import { createAgent, tool } from "langchain";
import { z } from "zod";
import { type Container, REPOSITORY } from "./container.js";

export interface CodingAgent {
  invoke(input: { messages: { role: "user"; content: string }[] }, options: { signal: AbortSignal; recursionLimit: number }): Promise<{ messages: BaseMessage[] }>;
}
export type BuildAgent = (model: BaseChatModel, container: Container) => CodingAgent;

const INSTRUCTIONS = `You change code in the repository ${REPOSITORY}. There is no network. Make the smallest change that meets the requirements.`;

/** Lets Deep Agents use our container. The base class builds its file tools on these three methods. */
class PodmanSandbox extends BaseSandbox {
  constructor(private readonly container: Container) {
    super();
  }
  get id() {
    return this.container.id;
  }
  execute(command: string) {
    return this.container.execute(command);
  }
  uploadFiles(files: [string, Uint8Array][]) {
    return Promise.all(files.map(async ([path, content]) => ({ path, error: (await this.container.writeFile(path, content)) ? null : ("permission_denied" as const) })));
  }
  downloadFiles(paths: string[]) {
    return Promise.all(paths.map(async (path) => {
      const content = await this.container.readFile(path);
      return content ? { path, content, error: null } : { path, content: null, error: "file_not_found" as const };
    }));
  }
}

const deepAgent: BuildAgent = (model, container) =>
  createDeepAgent({ model, systemPrompt: INSTRUCTIONS, backend: new PodmanSandbox(container) }) as unknown as CodingAgent;

const fileTools: BuildAgent = (model, container) =>
  createAgent({ model, systemPrompt: INSTRUCTIONS, middleware: [createFilesystemMiddleware({ backend: new PodmanSandbox(container) })] }) as unknown as CodingAgent;

const ownTools: BuildAgent = (model, container) => {
  const file_path = z.string();
  const read = async (path: string) => (await container.readFile(path))?.toString("utf8");
  const write = async (path: string, content: string) => ((await container.writeFile(path, Buffer.from(content))) ? "ok" : "Error: cannot write the file");
  const tools = [
    tool(async (input) => (await read(input.file_path)) ?? "Error: file not found", {
      name: "read_file", description: "Read a text file.", schema: z.object({ file_path }),
    }),
    tool((input) => write(input.file_path, input.content), {
      name: "write_file", description: "Create or replace a text file.", schema: z.object({ file_path, content: z.string() }),
    }),
    tool(async (input) => {
      const parts = (await read(input.file_path))?.split(input.old_string);
      return parts?.length === 2 ? write(input.file_path, parts.join(input.new_string)) : "Error: old_string must occur exactly once";
    }, {
      name: "edit_file", description: "Replace a text that occurs exactly once.", schema: z.object({ file_path, old_string: z.string().min(1), new_string: z.string() }),
    }),
    tool(async (input) => {
      const { exitCode, output, truncated } = await container.execute(input.command);
      return `${output}\n[exit code ${exitCode}${truncated ? ", output cut" : ""}]`;
    }, {
      name: "execute", description: "Run a shell command in the repository.", schema: z.object({ command: z.string() }),
    }),
  ];
  return createAgent({ model, systemPrompt: INSTRUCTIONS, tools }) as unknown as CodingAgent;
};

export const AGENTS: Record<string, BuildAgent> = { "deep-agent": deepAgent, "file-tools": fileTools, "own-tools": ownTools };
