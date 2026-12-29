import type { SignIn } from "factory/access/ports/sign-in.js";
import { EntraSignIn } from "factory/adapters/sign-in/entra/entra-sign-in.js";
import { TestSignIn } from "factory/adapters/sign-in/test-sign-in.js";
import { UserError } from "factory/discovery/domain/errors.js";

const THIS_COMPUTER = "127.0.0.1";
const ENTRA_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Who may call the API, and from where. */
export interface ApiAccess {
  readonly signIn: SignIn;
  readonly host: string;
}

export function selectApiAccess(env: NodeJS.ProcessEnv): ApiAccess {
  const name = env.FACTORY_SIGN_IN ?? "test";
  // Not `??`: Node.js accepts connections from everywhere when the host is empty.
  const host = env.FACTORY_HOST || THIS_COMPUTER;
  if (name === "entra") {
    return { signIn: entraSignIn(env), host };
  }
  if (name !== "test") {
    throw new UserError(`unknown FACTORY_SIGN_IN: ${name}. Use test or entra`);
  }
  if (host !== THIS_COMPUTER) {
    throw new UserError(`test sign-in is not safe on a network. FACTORY_HOST must be ${THIS_COMPUTER}`);
  }
  return { signIn: new TestSignIn(env.FACTORY_TEST_USERS), host };
}

function entraSignIn(env: NodeJS.ProcessEnv): SignIn {
  return new EntraSignIn({
    tenantId: readEntraId(env, "FACTORY_ENTRA_TENANT_ID"),
    apiId: readEntraId(env, "FACTORY_ENTRA_API_ID"),
    allowedClientIds: (env.FACTORY_ENTRA_CLIENT_IDS ?? "")
      .split(",")
      .map((id) => checkEntraId("FACTORY_ENTRA_CLIENT_IDS", id)),
  });
}

const readEntraId = (env: NodeJS.ProcessEnv, name: string): string => checkEntraId(name, env[name] ?? "");

/** Names such as "common" would accept every tenant, so only IDs are allowed. */
function checkEntraId(name: string, value: string): string {
  const id = value.trim().toLowerCase();
  if (!ENTRA_ID.test(id)) {
    throw new UserError(`${name} needs an ID from Entra ID, for example 00000000-0000-0000-0000-000000000000`);
  }
  return id;
}
