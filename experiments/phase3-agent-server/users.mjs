import { HTTPException } from "@langchain/langgraph-sdk/auth";

/** Test sign-in only: the token is the name. */
export function userOf(request) {
  const name = /^Bearer (ana|ben)$/.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!name) {
    throw new HTTPException(401, { message: "sign in first" });
  }
  return name;
}
