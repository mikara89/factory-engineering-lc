// What a first version would do: sign-in, and each user sees only their own threads.
import { Auth } from "@langchain/langgraph-sdk/auth";
import { userOf } from "../users.mjs";

export const auth = new Auth().authenticate(userOf).on("threads", ({ value, user }) => {
  if ("metadata" in value) {
    value.metadata = { ...value.metadata, owner: user.identity };
  }
  return { owner: user.identity };
});
