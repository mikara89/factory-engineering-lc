import { createHash } from "node:crypto";
import { UserError } from "../discovery/errors.js";
import { ANALYST } from "../discovery/rules.js";

/** Returns the user of a request, or undefined. A real identity provider can replace the test version. */
export type SignIn = (authorization: string | undefined) => Promise<string | undefined>;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** For tests on one computer only. Format: `name:token,name:token`. */
export function testSignIn(users: string | undefined): SignIn {
  const byToken = new Map<string, string>();
  for (const entry of (users ?? "").split(",").filter(Boolean)) {
    const [name = "", token = "", ...rest] = entry.trim().split(":");
    if (!/^[\w.-]+$/.test(name) || token.length < 16 || rest.length > 0)
      throw new UserError("FACTORY_TEST_USERS needs name:token pairs, with at least 16 characters in each token");
    if (name.toLowerCase() === ANALYST) throw new UserError(`${name} is the name of an agent, not of a user`);
    if (byToken.has(hash(token))) throw new UserError("two test users have the same token");
    byToken.set(hash(token), name);
  }
  if (byToken.size === 0) throw new UserError("set FACTORY_TEST_USERS, for example: ana:<token>,ben:<token>");
  return async (authorization) => {
    const token = /^Bearer (\S+)$/.exec(authorization ?? "")?.[1];
    return token === undefined ? undefined : byToken.get(hash(token));
  };
}
