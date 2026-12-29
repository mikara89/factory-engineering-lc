// The BFF with Express and express-openid-connect. Usage: node express/server.mjs, with the settings in the environment.
import { readFileSync } from "node:fs";
import { createServer } from "node:https";
import { fileURLToPath } from "node:url";
import express from "express";
import oidc from "express-openid-connect";
import { allowInsecureRequests, discovery } from "openid-client";
import pg from "pg";
import { SessionStore } from "./session-store.mjs";

const { BASE_URL, BFF_PORT, CLIENT_ID, CLIENT_SECRET, DATABASE_URL, FACTORY_URL, ISSUER, SCOPE, SESSION_SECRET, TLS_CERT, TLS_KEY } = process.env;
const ID = "/items/[0-9a-f-]+";
const ALLOWED = {
  GET: new RegExp(`^(/items|${ID}|${ID}/requirements)$`),
  POST: new RegExp(`^(/items|${ID}/(decisions|cancel|retry))$`),
};

const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 30, connectionTimeoutMillis: 3000 });
pool.on("error", () => {});
// Only the local provider uses HTTP.
const options = ISSUER.startsWith("http://localhost") ? { execute: [allowInsecureRequests] } : {};
const provider = await discovery(new URL(ISSUER), CLIENT_ID, CLIENT_SECRET, undefined, options);
const store = new SessionStore({ pool, provider, secret: SESSION_SECRET });
await store.setup();

const app = express();
app.disable("x-powered-by");
// The library treats each error of the store as "no session" and signs the user out. So errors must stop here.
app.use("/api", async (request, response, next) => {
  const id = /(?:^|; )factory_session=([^;]+)/.exec(request.get("cookie") ?? "")?.[1];
  try {
    await (id && store.check(id));
  } catch (error) {
    console.error("session not available:", error.name, error.code ?? "");
    return response.status(503).json({ error: "try again later" });
  }
  next();
});
app.use(
  oidc.auth({
    issuerBaseURL: ISSUER,
    baseURL: BASE_URL,
    clientID: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    secret: SESSION_SECRET,
    authRequired: false,
    idpLogout: true,
    enableTelemetry: false,
    authorizationParams: { response_type: "code", scope: SCOPE },
    session: {
      name: "factory_session",
      store,
      rolling: false,
      absoluteDuration: 8 * 60 * 60,
      cookie: { httpOnly: true, secure: true, sameSite: "Lax" },
    },
  }),
);

/** The browser sends `Origin` with each request that can change something, and a page cannot change it. */
function refuseOtherSites(request, response, next) {
  if (request.method !== "GET" && request.get("origin") !== BASE_URL) {
    return response.status(403).json({ error: "this request came from another site" });
  }
  next();
}

async function forward(request, response) {
  if (!request.oidc.isAuthenticated()) {
    return response.status(401).json({ error: "sign in first" });
  }
  if (!ALLOWED[request.method]?.test(request.path)) {
    return response.status(404).json({ error: "not found" });
  }
  // Only these headers reach Factory. The path was checked above, so the token cannot go to another address.
  const answer = await fetch(FACTORY_URL + request.path, {
    method: request.method,
    headers: {
      authorization: `Bearer ${request.oidc.accessToken.access_token}`,
      ...(request.body && { "content-type": "application/json" }),
    },
    ...(request.body && { body: request.body }),
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  response.status(answer.status).type(answer.headers.get("content-type") ?? "text/plain");
  response.send(Buffer.from(await answer.arrayBuffer()));
}

app.use("/api", refuseOtherSites, express.raw({ type: "application/json", limit: "128kb" }), forward);
app.use(express.static(fileURLToPath(new URL("../web", import.meta.url))));
app.use((error, _request, response, _next) => {
  // No details: an error can contain tokens.
  console.error("request failed:", error.name, error.cause?.code ?? error.code ?? "");
  response.status(error.status ?? 502).json({ error: "the request failed. Check the state before you try again" });
});
const tls = { cert: readFileSync(TLS_CERT), key: readFileSync(TLS_KEY) };
createServer(tls, app).listen(Number(BFF_PORT), "127.0.0.1", () => console.log("ready"));
