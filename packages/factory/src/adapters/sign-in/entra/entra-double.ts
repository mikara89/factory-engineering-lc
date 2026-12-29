// A local identity provider that signs tokens like Entra ID, for tests only.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { exportJWK, generateKeyPair, type JWTPayload, SignJWT } from "jose";
import { type EntraSettings, EntraSignIn, ROLE, SCOPE } from "./entra-sign-in.js";

const TENANT = "11111111-1111-1111-1111-111111111111";
const API = "22222222-2222-2222-2222-222222222222";
const CLIENT = "33333333-3333-3333-3333-333333333333";
const KEY_ID = "key-1";
type PrivateKey = Awaited<ReturnType<typeof generateKeyPair>>["privateKey"];

export class EntraDouble {
  readonly settings: EntraSettings = { tenantId: TENANT, apiId: API, allowedClientIds: [CLIENT] };
  readonly #server: Server;
  readonly #key: PrivateKey;
  readonly #authority: string;

  private constructor(server: Server, key: PrivateKey) {
    this.#server = server;
    this.#key = key;
    this.#authority = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  static async start(): Promise<EntraDouble> {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const other = await generateKeyPair("RS256");
    // Entra ID publishes several keys.
    const keys = JSON.stringify({
      keys: [
        { ...(await exportJWK(publicKey)), kid: KEY_ID, alg: "RS256", use: "sig" },
        { ...(await exportJWK(other.publicKey)), kid: "key-2", alg: "RS256", use: "sig" },
      ],
    });
    const server = createServer((request, response) => {
      response.statusCode = request.url === `/${TENANT}/discovery/v2.0/keys` ? 200 : 404;
      response.setHeader("content-type", "application/json").end(keys);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return new EntraDouble(server, privateKey);
  }

  get issuer(): string {
    return `${this.#authority}/${TENANT}/v2.0`;
  }

  signIn(): EntraSignIn {
    return new EntraSignIn(this.settings, this.#authority);
  }

  /** The claims of an accepted user. `undefined` removes a claim. */
  async token(changes: JWTPayload = {}, key: PrivateKey = this.#key): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    const claims: JWTPayload = {
      iss: this.issuer,
      aud: API,
      azp: CLIENT,
      sub: "subject-of-ana",
      name: "Ana Example",
      roles: [ROLE],
      scp: SCOPE,
      iat: now,
      exp: now + 600,
      ...changes,
    };
    return new SignJWT(claims).setProtectedHeader({ alg: "RS256", kid: KEY_ID }).sign(key);
  }

  stop(): Promise<void> {
    this.#server.closeAllConnections();
    return new Promise((resolve) => this.#server.close(() => resolve()));
  }
}
