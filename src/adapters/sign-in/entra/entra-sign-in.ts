import { createRemoteJWKSet, errors, type JWTPayload, type JWTVerifyGetKey, jwtVerify } from "jose";
import type { SignIn, SignInResult, User } from "../../../access/ports/sign-in.js";
import { bearerToken } from "../bearer-token.js";

/** A person must have this app role in Entra ID. */
export const ROLE = "factory.user";
/** The application must have this permission to act for a person. Tokens of service accounts have no scopes. */
export const SCOPE = "access_as_user";

const MICROSOFT = "https://login.microsoftonline.com";
const CLOCK_DIFFERENCE_SECONDS = 30;
const MAX_NAME_LENGTH = 200;

export interface EntraSettings {
  readonly tenantId: string;
  /** The client ID of the Factory API in Entra ID. */
  readonly apiId: string;
  /** The client IDs of the applications that may call the API for a person. */
  readonly allowedClientIds: readonly string[];
}

/** These errors mean that the token is wrong. Other errors mean that the check was not possible. */
const WRONG_TOKEN = [
  errors.JWTExpired,
  errors.JWTClaimValidationFailed,
  errors.JWTInvalid,
  errors.JWSInvalid,
  errors.JWSSignatureVerificationFailed,
  errors.JWKSNoMatchingKey,
  // The token does not name its key.
  errors.JWKSMultipleMatchingKeys,
  errors.JOSEAlgNotAllowed,
  errors.JOSENotSupported,
];

/** Accepts access tokens (version 2.0) of one Microsoft Entra ID tenant. Only this file knows the claims of Entra ID. */
export class EntraSignIn implements SignIn {
  readonly #settings: EntraSettings;
  readonly #issuer: string;
  readonly #keys: JWTVerifyGetKey;

  constructor(settings: EntraSettings, authority = MICROSOFT) {
    this.#settings = settings;
    this.#issuer = `${authority}/${settings.tenantId}/v2.0`;
    this.#keys = createRemoteJWKSet(new URL(`${authority}/${settings.tenantId}/discovery/v2.0/keys`));
  }

  async check(authorization: string | undefined): Promise<SignInResult> {
    const token = bearerToken(authorization);
    const claims = token === undefined ? undefined : await this.#verify(token);
    if (!claims?.sub) {
      return { kind: "not-signed-in" };
    }
    if (!this.#hasAccess(claims)) {
      return { kind: "no-access" };
    }
    return { kind: "user", user: userOf(this.#issuer, claims.sub, claims) };
  }

  /** Undefined when the token is wrong. */
  async #verify(token: string): Promise<JWTPayload | undefined> {
    try {
      const { payload } = await jwtVerify(token, this.#keys, {
        algorithms: ["RS256"],
        issuer: this.#issuer,
        audience: this.#settings.apiId,
        requiredClaims: ["exp", "sub"],
        clockTolerance: CLOCK_DIFFERENCE_SECONDS,
      });
      return payload;
    } catch (error) {
      if (WRONG_TOKEN.some((type) => error instanceof type)) {
        return undefined;
      }
      throw error;
    }
  }

  #hasAccess({ azp, idtyp, roles, scp }: JWTPayload): boolean {
    const isPerson = idtyp !== "app" && typeof scp === "string" && scp.split(" ").includes(SCOPE);
    const isAllowedClient = typeof azp === "string" && this.#settings.allowedClientIds.includes(azp);
    return isPerson && isAllowedClient && Array.isArray(roles) && roles.includes(ROLE);
  }
}

function userOf(issuer: string, subject: string, claims: JWTPayload): User {
  const names = [claims.name, claims.preferred_username].map(readableName);
  return { id: `${issuer}|${subject}`, name: names.find((name) => name !== "") ?? subject };
}

/** The name goes into the evidence, so it must stay on one line. */
function readableName(value: unknown): string {
  const text = typeof value === "string" ? value : "";
  const line = text.replace(/[\p{C}\p{Z}]+/gu, " ").trim();
  // `slice` on the text could cut one character into two broken halves.
  return Array.from(line).slice(0, MAX_NAME_LENGTH).join("");
}
