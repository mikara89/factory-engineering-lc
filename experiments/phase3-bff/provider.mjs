// A local identity provider. Issuer, key address and access token claims have the form of Entra ID (version 2.0),
// so the Factory adapter runs unchanged. For tests only: a user signs in by name, without a password.
import { randomUUID } from "node:crypto";
import express from "express";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { Provider } from "oidc-provider";

export const TENANT = "11111111-1111-1111-1111-111111111111";
export const API = "22222222-2222-2222-2222-222222222222";
export const CLIENT = "33333333-3333-3333-3333-333333333333";
export const CLIENT_SECRET = "a-local-test-secret-with-no-value";
export const PORT = 4500;
export const AUTHORITY = `http://localhost:${PORT}`;
export const ISSUER = `${AUTHORITY}/${TENANT}/v2.0`;
/** `cid` has no role. */
const PEOPLE = { ana: "Ana Example", ben: "Ben Example", cid: "Cid Example" };

export async function startProvider({ origins }) {
  const settings = { accessTokenSeconds: 3600, rotate: true, refuseRefresh: false, stopped: false };
  const refreshes = [];
  const issued = [];
  const { publicKey, privateKey } = await generateKeyPair("RS256", { extractable: true });
  const key = { ...(await exportJWK(privateKey)), kid: "key-1", alg: "RS256", use: "sig" };
  const accessClaims = (account) => ({
    ver: "2.0",
    azp: CLIENT,
    name: PEOPLE[account],
    scp: "access_as_user",
    ...(account !== "cid" && { roles: ["factory.user"] }),
  });

  const provider = new Provider(ISSUER, {
    jwks: { keys: [key] },
    clients: [
      {
        client_id: CLIENT,
        client_secret: CLIENT_SECRET,
        grant_types: ["authorization_code", "refresh_token"],
        redirect_uris: origins.flatMap((origin) => [`${origin}/oauth2/callback`, `${origin}/callback`]),
        post_logout_redirect_uris: origins.flatMap((origin) => [origin, `${origin}/`]),
      },
    ],
    cookies: { keys: [randomUUID()] },
    scopes: ["openid", "profile", "email", "offline_access"],
    claims: { openid: ["sub"], profile: ["name", "preferred_username"], email: ["email", "email_verified"] },
    conformIdTokenClaims: false,
    pkce: { required: () => false },
    rotateRefreshToken: () => settings.rotate,
    issueRefreshToken: () => true,
    ttl: { AccessToken: () => settings.accessTokenSeconds, IdToken: () => settings.accessTokenSeconds },
    findAccount: (_context, id) => ({
      accountId: id,
      claims: () => ({ sub: id, name: PEOPLE[id], preferred_username: `${id}@example.com`, email: `${id}@example.com`, email_verified: true }),
    }),
    extraTokenClaims: (_context, token) => accessClaims(token.accountId),
    features: {
      devInteractions: { enabled: false },
      resourceIndicators: {
        enabled: true,
        defaultResource: () => `api://${API}`,
        useGrantedResource: () => true,
        getResourceServerInfo: () => ({
          scope: "access_as_user",
          audience: API,
          accessTokenTTL: settings.accessTokenSeconds,
          accessTokenFormat: "jwt",
          jwt: { sign: { alg: "RS256" } },
        }),
      },
    },
    interactions: { url: (_context, interaction) => `/interaction/${interaction.uid}` },
    loadExistingGrant: async (context) => {
      const grant = new provider.Grant({ clientId: CLIENT, accountId: context.oidc.session.accountId });
      grant.addOIDCScope("openid profile email offline_access");
      grant.addResourceScope(`api://${API}`, "access_as_user");
      await grant.save();
      return grant;
    },
  });
  provider.on("grant.success", ({ body }) =>
    issued.push(...[body.access_token, body.refresh_token, body.id_token].filter(Boolean)),
  );
  provider.on("server_error", (_context, error) => console.error("provider:", error.message));

  const app = express();
  app.use((_request, response, next) => (settings.stopped ? response.status(503).end() : next()));
  app.get("/interaction/:uid", (request, response) =>
    response.send(`<form method="post">${Object.keys(PEOPLE).map((name) => `<button name="account" value="${name}">${name}</button>`)}</form>`),
  );
  app.post("/interaction/:uid", express.urlencoded(), (request, response) =>
    provider.interactionFinished(request, response, { login: { accountId: request.body.account } }),
  );
  app.get(`/${TENANT}/discovery/v2.0/keys`, async (_request, response) =>
    response.json({ keys: [{ ...(await exportJWK(publicKey)), kid: "key-1", alg: "RS256", use: "sig" }] }),
  );
  app.post(`/${TENANT}/v2.0/token`, express.urlencoded(), async (request, response, next) => {
    if (request.body.grant_type === "refresh_token") {
      refreshes.push(Date.now());
      // A real provider needs some time. This makes parallel refreshes overlap.
      await new Promise((resolve) => setTimeout(resolve, 200));
      if (settings.refuseRefresh) {
        return response.status(400).json({ error: "invalid_grant" });
      }
    }
    next();
  });
  app.use(`/${TENANT}/v2.0`, provider.callback());
  const server = await new Promise((resolve) => {
    const started = app.listen(PORT, "localhost", () => resolve(started));
  });
  return {
    settings,
    refreshes,
    issued,
    /** A token that no login produced, for example of a service account. */
    sign: (claims) =>
      new SignJWT({ iss: ISSUER, aud: API, ...claims })
        .setProtectedHeader({ alg: "RS256", kid: "key-1" })
        .setIssuedAt()
        .setExpirationTime("10m")
        .sign(privateKey),
    accessClaims,
    stop() {
      server.closeAllConnections();
      server.close();
    },
  };
}
