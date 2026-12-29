// The library as its documentation shows it: a session store of the community, and a refresh in the route.
// Only for comparison with server.mjs. It has no protection against requests of other sites.
import { readFileSync } from "node:fs";
import { createServer } from "node:https";
import connectPgSimple from "connect-pg-simple";
import express from "express";
import oidc from "express-openid-connect";
import session from "express-session";
import pg from "pg";

const { BASE_URL, BFF_PORT, CLIENT_ID, CLIENT_SECRET, DATABASE_URL, FACTORY_URL, ISSUER, SCOPE, SESSION_SECRET, TLS_CERT, TLS_KEY } = process.env;
const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 30, connectionTimeoutMillis: 3000 });
pool.on("error", () => {});
await pool.query(`SELECT pg_advisory_xact_lock(38);
  CREATE TABLE IF NOT EXISTS session (sid varchar PRIMARY KEY, sess json NOT NULL, expire timestamp(6) NOT NULL)`);
const Store = connectPgSimple(session);

const app = express();
app.use(
  oidc.auth({
    issuerBaseURL: ISSUER,
    baseURL: BASE_URL,
    clientID: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    secret: SESSION_SECRET,
    authRequired: false,
    enableTelemetry: false,
    authorizationParams: { response_type: "code", scope: SCOPE },
    session: { name: "factory_session", store: new Store({ pool }) },
  }),
);
app.use("/api", express.raw({ type: "application/json" }), async (request, response) => {
  if (!request.oidc.isAuthenticated()) {
    return response.status(401).json({ error: "sign in first" });
  }
  let token = request.oidc.accessToken;
  if (token.isExpired()) {
    token = await token.refresh();
  }
  const answer = await fetch(FACTORY_URL + request.path, {
    method: request.method,
    headers: { authorization: `Bearer ${token.access_token}`, ...(request.body && { "content-type": "application/json" }) },
    ...(request.body && { body: request.body }),
  });
  response.status(answer.status).type(answer.headers.get("content-type") ?? "text/plain").send(await answer.text());
});
app.use((error, _request, response, _next) => response.status(error.status ?? 500).json({ error: "failed" }));
createServer({ cert: readFileSync(TLS_CERT), key: readFileSync(TLS_KEY) }, app).listen(Number(BFF_PORT), "127.0.0.1");
