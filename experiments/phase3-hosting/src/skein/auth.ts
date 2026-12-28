import { Auth, HTTPException } from "@langchain/langgraph-sdk/auth";

/** Test tokens only. A real service checks a signed token from an identity provider. */
async function authenticate(request: Request) {
  const user = /^Bearer test-token-(\w+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!user) throw new HTTPException(401, { message: "Unauthorized" });
  return { identity: user, permissions: [] };
}

/** The rule from the Skein.js documentation: a user can only reach their own threads. */
export const documented = new Auth().authenticate(authenticate).on("threads", ({ user }) => ({ owner: user.identity }));

const onlyKeys = (value: object, allowed: string[]) => Object.entries(value).every(([key, v]) => v === undefined || v === null || allowed.includes(key));
interface RunRequest { thread_id?: string; input?: unknown; command?: { resume?: { actor?: unknown } }; if_thread_status?: unknown }

/** The client may start an item, answer as itself and cancel. It may not write state, jump, or act as another user. */
function allowedRun(value: RunRequest, identity: string): boolean {
  if (!onlyKeys(value, ["thread_id", "assistant_id", "input", "command", "durability", "if_thread_status", "multitask_strategy", "stream_mode", "stream_subgraphs", "stream_resumable"])) return false;
  const { input, command } = value;
  if (command) return input == null && onlyKeys(command, ["resume"]) && command.resume?.actor === identity;
  // Without this field a second start discards a waiting approval.
  if (JSON.stringify(value.if_thread_status) !== '["idle"]') return false;
  return typeof input === "object" && input !== null && onlyKeys(input, ["request"]) && (input as { request?: unknown }).request === value.thread_id;
}

export const strict = new Auth()
  .authenticate(authenticate)
  .on("*", () => false)
  .on("threads:create", ({ user, value }) => onlyKeys(value, ["thread_id", "metadata", "if_exists"]) && { owner: user.identity })
  .on("threads:read", ({ user }) => ({ owner: user.identity }))
  .on("threads:search", ({ user }) => ({ owner: user.identity }))
  .on("threads:create_run", ({ user, value }) => allowedRun(value as RunRequest, user.identity) && { owner: user.identity })
  // Cancel and "write state" are the same action for Skein.js. Only the fields show the difference.
  .on("threads:update", ({ user, value }) => onlyKeys(value, ["thread_id", "run_id", "wait", "action"]) && { owner: user.identity });
