// Tests OAuth2 Proxy with a real Entra ID tenant. A person signs in, then the checks run in that browser.
// The output has no names, IDs or tokens. Usage: see README.md. `--dry-run` stops at the sign-in page of Microsoft.
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { startService } from "../../apps/api/dist/service.js";
import { placeholderAnalyst } from "../../packages/factory/dist/adapters/ai/placeholder/placeholder-analyst.js";
import { EntraSignIn } from "../../packages/factory/dist/adapters/sign-in/entra/entra-sign-in.js";
import { startRecorder } from "./recorder.mjs";

const need = (name) => {
  if (!process.env[name]) {
    throw new Error(`${name} is missing`);
  }
  return process.env[name];
};
const TENANT = need("TENANT_ID");
const API = need("API_ID");
const CLIENT = need("WEB_CLIENT_ID");
const SECRET = readFileSync(need("WEB_SECRET_FILE"), "utf8").trim();
const PROXY = need("OAUTH2_PROXY");
const EDGE = process.env.BROWSER ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const DRY_RUN = process.argv.includes("--dry-run");
const HERE = fileURLToPath(new URL(".", import.meta.url));
const ORIGIN = "http://localhost:4180";
const ISSUER = `https://login.microsoftonline.com/${TENANT}/v2.0`;
const [RECORDER, WEB] = [4610, 4612];
const REFRESH_SECONDS = 15;
const COOKIE = "__Host-factory";
const JWT = /eyJ[\w-]{10,}\.[\w-]{10,}/;
const [DATABASE, STORE] = ["factory-real-pg", "factory-real-valkey"];
const podman = (...args) => execFileSync("podman", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const folder = mkdtempSync(join(tmpdir(), "factory-real-"));
const password = randomBytes(16).toString("hex");
const cookieSecret = randomBytes(16).toString("hex");
const logs = [];
const results = [];
const cleanup = [() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })];

async function until(action, seconds = 30) {
  for (const end = Date.now() + seconds * 1000; ; await sleep(300)) {
    try {
      return await action();
    } catch (error) {
      if (Date.now() > end) {
        throw error;
      }
    }
  }
}
function expect(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}
async function check(title, action) {
  let result;
  try {
    const note = await action();
    result = { title, pass: true, ...(note && { note }) };
  } catch (error) {
    result = { title, pass: false, note: error.message.split("\n")[0] };
  }
  results.push(result);
  console.log(`${result.pass ? "PASS" : "FAIL"} ${title}${result.note ? ` (${result.note})` : ""}`);
}

async function startStores() {
  cleanup.push(() => podman("rm", "-f", "-v", "-i", DATABASE, STORE));
  podman("rm", "-f", "-v", "-i", DATABASE, STORE);
  podman("run", "-d", "--name", DATABASE, "-p", "127.0.0.1:55443:5432", "-e", `POSTGRES_PASSWORD=${password}`, "docker.io/library/postgres:17-alpine");
  podman("run", "-d", "--name", STORE, "-p", "127.0.0.1:56380:6379", "docker.io/valkey/valkey:8-alpine", "valkey-server", "--requirepass", password);
  await until(() => podman("exec", DATABASE, "pg_isready", "-h", "127.0.0.1", "-U", "postgres"));
}

async function startProxy() {
  const alpha = readFileSync(`${HERE}oauth2-proxy/alpha.yaml`, "utf8");
  const file = join(folder, "alpha.yaml");
  // The registered address uses http, which Entra ID allows only for localhost.
  writeFileSync(file, alpha.replace(/^server:[\s\S]*?(?=^providers:)/m, "server:\n  bindAddress: 127.0.0.1:4180\n"));
  const child = spawn(PROXY, ["--config=oauth2-proxy/core.cfg", `--alpha-config=${file}`, `--cookie-refresh=${REFRESH_SECONDS}s`], {
    cwd: HERE,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      CLIENT_ID: CLIENT,
      CLIENT_SECRET: SECRET,
      FACTORY_URL: `http://127.0.0.1:${RECORDER}`,
      ISSUER,
      SCOPE: `openid profile offline_access api://${API}/access_as_user`,
      WEB_URL: `http://127.0.0.1:${WEB}`,
      OAUTH2_PROXY_REDIRECT_URL: `${ORIGIN}/oauth2/callback`,
      OAUTH2_PROXY_COOKIE_SECRET: cookieSecret,
      OAUTH2_PROXY_REDIS_CONNECTION_URL: "redis://127.0.0.1:56380",
      OAUTH2_PROXY_REDIS_PASSWORD: password,
    },
  });
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (data) => logs.push(String(data)));
  }
  const closed = new Promise((resolve) => child.once("close", resolve));
  const stop = async () => {
    child.kill("SIGKILL");
    await closed;
  };
  cleanup.push(stop);
  await until(async () => fetch(ORIGIN, { redirect: "manual" }));
  return stop;
}

async function main() {
  await startStores();
  const factory = await startService({
    databaseUrl: `postgres://postgres:${password}@127.0.0.1:55443/postgres`,
    api: { signIn: new EntraSignIn({ tenantId: TENANT, apiId: API, allowedClientIds: [CLIENT] }), host: "127.0.0.1", port: 0 },
    analyst: placeholderAnalyst(),
  });
  cleanup.push(() => Promise.race([factory.stop().catch(() => {}), sleep(5000)]));
  const recorder = await startRecorder({ port: RECORDER, target: Number(new URL(factory.address).port) });
  cleanup.push(() => recorder.stop());
  const web = createServer((_request, response) =>
    response.setHeader("content-type", "text/html").end(readFileSync(`${HERE}web/index.html`)),
  );
  await new Promise((resolve) => web.listen(WEB, "127.0.0.1", resolve));
  cleanup.push(() => {
    web.closeAllConnections();
    web.close();
  });
  const stopProxy = await startProxy();
  const browser = await puppeteer.launch({
    executablePath: EDGE,
    headless: DRY_RUN,
    defaultViewport: null,
    userDataDir: join(folder, "profile"),
    args: ["--no-first-run"],
  });
  cleanup.push(() => browser.close());
  const [page] = await browser.pages();
  await page.goto(`${ORIGIN}/oauth2/start?rd=/`, { waitUntil: "domcontentloaded" });
  if (DRY_RUN) {
    const cookies = (await browser.cookies()).filter(({ domain }) => domain === "localhost");
    const text = await page.evaluate(() => document.body.innerText);
    console.log({ host: new URL(page.url()).host, cookies: cookies.map(({ name }) => name), error: /AADSTS\d+/.exec(text)?.[0] ?? "none" });
    return;
  }
  console.log("WAITING for the sign-in in the Edge window (15 minutes)");
  await until(async () => {
    expect(!page.isClosed(), "the window was closed");
    expect(page.url() === `${ORIGIN}/`, `no sign-in: ${new URL(page.url()).host}`);
  }, 900);
  console.log("SIGNED IN");

  const call = (path, body) =>
    page.evaluate(
      async (to, content) => {
        const answer = await fetch(to, content && { method: "POST", headers: { "content-type": "application/json" }, body: content });
        return { status: answer.status, text: await answer.text() };
      },
      path,
      body && JSON.stringify(body),
    );
  const lastToken = () => String(recorder.seen.at(-1)?.headers.authorization).replace("Bearer ", "");
  const claims = () => JSON.parse(Buffer.from(lastToken().split(".")[1] ?? "e30", "base64url"));
  const fingerprint = () => createHash("sha256").update(lastToken()).digest("hex");
  const sessionCookies = async () => (await browser.cookies()).filter(({ name }) => name.startsWith(COOKIE));
  let subject;
  let id;

  await check("Factory accepts the person after the sign-in", async () => {
    const { status } = await call("/api/items");
    expect(status === 200, `status ${status}`);
  });
  await check("the access token is for the Factory API, from the web application, with scope and role", async () => {
    const { aud, azp, exp, iat, iss, roles, scp, sub, ver } = claims();
    const facts = { audience: aud === API, client: azp === CLIENT, issuer: iss === ISSUER, version: ver === "2.0", scope: scp === "access_as_user", role: Boolean(roles?.includes("factory.user")) };
    expect(Object.values(facts).every(Boolean), JSON.stringify(facts));
    subject = sub;
    return `valid for ${Math.round((exp - iat) / 60)} minutes`;
  });
  await check("the session cookie is short, HttpOnly, Secure, and has no token", async () => {
    const cookies = await sessionCookies();
    expect(cookies.length === 1, `${cookies.length} cookies`);
    const [{ httpOnly, sameSite, secure, value }] = cookies;
    expect(httpOnly && secure && sameSite === "Lax" && !JWT.test(value), JSON.stringify({ httpOnly, secure, sameSite }));
    expect(!(await page.evaluate(() => document.cookie)).includes(COOKIE), "a script can read it");
    return `${value.length} characters`;
  });
  await check("the session cookie does not reach Factory", async () =>
    expect(!String(recorder.seen.at(-1).headers.cookie).includes(COOKIE), "it reached Factory"));
  await check("without a session, nothing reaches Factory", async () => {
    const before = recorder.seen.length;
    const { status } = await fetch(`${ORIGIN}/api/items`, { redirect: "manual" });
    expect(status === 401 && recorder.seen.length === before, `status ${status}`);
  });
  await check("the person can approve, and the evidence names the person and the ID", async () => {
    const made = await call("/api/items", { request: "Test with the real tenant" });
    expect(made.status === 202, `create: ${made.status}`);
    id = JSON.parse(made.text).id;
    await until(async () => expect(JSON.parse((await call(`/api/items/${id}`)).text).status === "waiting-for-decision", "not ready"));
    const { status } = await call(`/api/items/${id}/decisions`, { action: "approve", version: 1 });
    expect(status === 202, `approve: ${status}`);
    const { name } = claims();
    await until(async () => {
      const { text } = await call(`/api/items/${id}/requirements`);
      expect(name && text.includes(`- Approved by: ${name} (${ISSUER}|${subject}), `), "the person is not in the evidence");
    });
  });
  await check("a refresh gives a new token for the same person", async () => {
    const before = fingerprint();
    await sleep((REFRESH_SECONDS + 1) * 1000);
    const { status } = await call("/api/items");
    expect(status === 200 && fingerprint() !== before, `status ${status}, new token: ${fingerprint() !== before}`);
    expect(claims().sub === subject && claims().roles?.includes("factory.user"), "another person, or no role");
  });
  await check("20 parallel requests at refresh time all succeed", async () => {
    await sleep((REFRESH_SECONDS + 1) * 1000);
    const before = recorder.seen.length;
    const statuses = await page.evaluate(() => Promise.all(Array.from({ length: 20 }, async () => (await fetch("/api/items")).status)));
    const tokens = new Set(recorder.seen.slice(before).map((one) => one.headers.authorization));
    expect(statuses.every((status) => status === 200), `statuses ${[...new Set(statuses)]}`);
    return `${tokens.size} different tokens`;
  });
  await check("the session continues after a restart of the proxy", async () => {
    await stopProxy();
    await startProxy();
    const { status } = await call("/api/items");
    expect(status === 200, `status ${status}`);
  });
  await check("after sign-out, a copy of the old cookie does not work", async () => {
    const [{ value }] = await sessionCookies();
    const use = async () => (await fetch(`${ORIGIN}/api/items`, { redirect: "manual", headers: { cookie: `${COOKIE}=${value}` } })).status;
    const before = await use();
    await page.goto(`${ORIGIN}/oauth2/sign_out`, { waitUntil: "domcontentloaded" }).catch(() => {});
    const after = await use();
    expect(before === 200 && after === 401, `before ${before}, after ${after}`);
  });
  await check("the logs of the proxy have no token and no secret", async () => {
    const text = logs.join("");
    expect(text.length > 0 && !JWT.test(text) && !text.includes(SECRET) && !text.includes(cookieSecret), "found one");
  });
  writeFileSync(`${HERE}evidence/oauth2-proxy-real-tenant.json`, `${JSON.stringify({ candidate: "oauth2-proxy", tenant: "real", results }, null, 2)}\n`);
}

try {
  await main();
} catch (error) {
  console.log(`STOPPED: ${error.message}`);
  if (DRY_RUN) {
    console.log(logs.join("").slice(-1500));
  }
  process.exitCode = 1;
} finally {
  for (const action of cleanup.reverse()) {
    await Promise.resolve().then(action).catch((error) => console.log(`cleanup: ${error.message}`));
  }
}
process.exit();
