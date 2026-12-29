import { createHash } from "node:crypto";
import type { SignIn, SignInResult } from "../../access/ports/sign-in.js";
import { ANALYST } from "../../discovery/domain/decision.js";
import { UserError } from "../../discovery/domain/errors.js";
import { bearerToken } from "./bearer-token.js";

const MIN_TOKEN_LENGTH = 16;
const hash = (token: string): string => createHash("sha256").update(token).digest("hex");

/** Fixed users with tokens. For tests on one computer only. */
export class TestSignIn implements SignIn {
  readonly #userByToken = new Map<string, string>();

  /** Format: `name:token,name:token`. */
  constructor(users: string | undefined) {
    for (const entry of (users ?? "").split(",").filter(Boolean)) {
      this.#add(entry.trim());
    }
    if (this.#userByToken.size === 0) {
      throw new UserError("set FACTORY_TEST_USERS, for example: ana:<token>,ben:<token>");
    }
  }

  async check(authorization: string | undefined): Promise<SignInResult> {
    const token = bearerToken(authorization);
    const name = token === undefined ? undefined : this.#userByToken.get(hash(token));
    return name === undefined ? { kind: "not-signed-in" } : { kind: "user", user: { id: name, name } };
  }

  #add(entry: string): void {
    const [name = "", token = "", ...rest] = entry.split(":");
    if (!/^[\w.-]+$/.test(name) || token.length < MIN_TOKEN_LENGTH || rest.length > 0) {
      throw new UserError(`FACTORY_TEST_USERS needs name:token pairs with at least ${MIN_TOKEN_LENGTH} characters`);
    }
    if (name.toLowerCase() === ANALYST) {
      throw new UserError(`${name} is the name of an agent, not of a user`);
    }
    if (this.#userByToken.has(hash(token))) {
      throw new UserError("two test users have the same token");
    }
    this.#userByToken.set(hash(token), name);
  }
}
