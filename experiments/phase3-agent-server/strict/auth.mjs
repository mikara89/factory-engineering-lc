// Allows only what Factory needs. Everything else is refused, also what a later server version adds.
import { Auth, HTTPException } from "@langchain/langgraph-sdk/auth";
import { userOf } from "../users.mjs";

const refuse = (message) => {
  throw new HTTPException(403, { message });
};
const onlyKeys = (value, allowed) => Object.keys(value ?? {}).every((key) => value[key] == null || allowed.includes(key));
const own = ({ user }) => ({ owner: user.identity });

function setOwner({ value, user }) {
  value.metadata = { ...value.metadata, owner: user.identity };
  return { owner: user.identity };
}

function checkRun(event) {
  const { kwargs, thread_id } = event.value;
  if (!thread_id) refuse("a run needs an item");
  if (kwargs.webhook || kwargs.interrupt_before || kwargs.interrupt_after || kwargs.context) refuse("not allowed");
  const { checkpoint_id, checkpoint_ns, checkpoint_map } = kwargs.config?.configurable ?? {};
  if (checkpoint_id || checkpoint_ns || checkpoint_map) refuse("an older state cannot be used");
  const actor = event.user.identity;
  if (kwargs.command) {
    const { resume } = kwargs.command;
    if (!onlyKeys(kwargs.command, ["resume"]) || !onlyKeys(resume, ["action", "version", "comment", "actor"])) refuse("only a decision is allowed");
    // The actor always comes from the sign-in.
    kwargs.command = { resume: { ...resume, actor } };
  } else if (kwargs.input != null) {
    if (typeof kwargs.input?.request !== "string" || !onlyKeys(kwargs.input, ["request"])) refuse("only a request is allowed");
    kwargs.input = { request: kwargs.input.request, events: [{ at: new Date().toISOString(), type: "requested", actor }] };
  }
  return setOwner(event);
}

export const auth = new Auth()
  .authenticate(userOf)
  .on("*", () => false)
  .on("assistants:read", () => true)
  .on("threads:create", setOwner)
  .on("threads:read", own)
  .on("threads:search", own)
  // The same permission covers cancel and a direct change of the saved state. Only cancel has an action.
  .on("threads:update", (event) => ("action" in event.value ? own(event) : false))
  .on("threads:create_run", checkRun);
