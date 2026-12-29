// Runs the shared checks of issue #38 against one candidate. Usage: node trial.mjs express|oauth2-proxy
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import { fileURLToPath } from "node:url";
import { placeholderAnalyst } from "../../packages/factory/dist/adapters/ai/placeholder/placeholder-analyst.js";
import { EntraSignIn } from "../../packages/factory/dist/adapters/sign-in/entra/entra-sign-in.js";
import { startService } from "../../apps/api/dist/service.js";
import { API, AUTHORITY, CLIENT, CLIENT_SECRET, ISSUER, startProvider, TENANT } from "./provider.mjs";
import { startRecorder } from "./recorder.mjs";

export const CANDIDATES = {
  express: {
    ports: [4711, 4712],
    start: "/login",
    logout: "/logout",
    cookie: "factory_session",
    command: () => [process.execPath, ["express/server.mjs"]],
    store: "factory-bff-pg",
  },
  "express-plain": {
    ports: [4721, 4722],
    start: "/login",
    logout: "/logout",
    cookie: "factory_session",
    command: () => [process.execPath, ["express/plain.mjs"]],
    store: "factory-bff-pg",
  },
  "oauth2-proxy": {
    ports: [4701, 4702],
    start: "/oauth2/start?rd=/",
    logout: "/oauth2/sign_out",
    cookie: "__Host-factory",
    command: () => [
      process.env.OAUTH2_PROXY ?? "oauth2-proxy",
      ["--config=oauth2-proxy/core.cfg", "--alpha-config=oauth2-proxy/alpha.yaml", `--cookie-refresh=${REFRESH_SECONDS}s`],
    ],
    store: "factory-bff-valkey",
  },
};
const HERE = fileURLToPath(new URL(".", import.meta.url));
const RECORDER = 4600;
const WEB = 4602;
const REFRESH_SECONDS = 3;
const JWT = /eyJ[\w-]{10,}\.[\w-]{10,}/;
const podman = (...args) => execFileSync("podman", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });

/** Keeps cookies like a browser. `localhost` has one set of cookies for all ports. */
export class Browser {
  cookies = new Map();
  received = [];
  setCookies = [];

  async open(url, options = {}) {
    const response = await fetch(url, {
      redirect: "manual",
      ...options,
      headers: { cookie: [...this.cookies].map((pair) => pair.join("=")).join("; "), ...options.headers },
    });
    for (const line of response.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(line);
      this.setCookies.push(line);
      if (value === "" || /max-age=0|expires=Thu, 01 Jan 1970/i.test(line)) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
    const text = await response.text();
    this.received.push(JSON.stringify([...response.headers]) + text);
    return { status: response.status, text, location: response.headers.get("location"), url };
  }

  async follow(url, options) {
    let answer = await this.open(url, options);
    for (let i = 0; answer.location && i < 15; i++) {
      answer = await this.open(new URL(answer.location, answer.url).href);
    }
    return answer;
  }
}

export async function startEnvironment(name) {
  const candidate = CANDIDATES[name];
  const origin = `https://localhost:${candidate.ports[0]}`;
  const password = randomBytes(16).toString("hex");
  const tls = createCertificate();
  for (const container of ["factory-bff-pg", "factory-bff-valkey"]) {
    podman("rm", "-f", "-v", "-i", container);
  }
  podman("run", "-d", "--name", "factory-bff-pg", "-p", "127.0.0.1:55441:5432", "-e", `POSTGRES_PASSWORD=${password}`, "docker.io/library/postgres:17-alpine");
  if (candidate.store === "factory-bff-valkey") {
    podman("run", "-d", "--name", "factory-bff-valkey", "-p", "127.0.0.1:56379:6379", "docker.io/valkey/valkey:8-alpine", "valkey-server", "--requirepass", password, "--appendonly", "yes");
  }
  await until(() => podman("exec", "factory-bff-pg", "pg_isready", "-h", "127.0.0.1", "-U", "postgres"));
  podman("exec", "factory-bff-pg", "psql", "-h", "127.0.0.1", "-U", "postgres", "-c", "CREATE DATABASE bff");
  const database = `postgres://postgres:${password}@127.0.0.1:55441`;
  const provider = await startProvider({ origins: [origin] });
  const factory = await startService({
    databaseUrl: `${database}/postgres`,
    api: {
      signIn: new EntraSignIn({ tenantId: TENANT, apiId: API, allowedClientIds: [CLIENT] }, AUTHORITY),
      host: "127.0.0.1",
      port: 0,
    },
    analyst: placeholderAnalyst(),
  });
  const recorder = await startRecorder({ port: RECORDER, target: Number(new URL(factory.address).port) });
  const web = createServer((_request, response) =>
    response.setHeader("content-type", "text/html").end(readFileSync(`${HERE}web/index.html`)),
  );
  await new Promise((resolve) => web.listen(WEB, "127.0.0.1", resolve));
  const logs = [];
  const processes = new Map();
  const secret = randomBytes(16).toString("hex");

  async function startBff(port) {
    const [command, args] = candidate.command();
    const child = spawn(command, args, {
      cwd: HERE,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        BASE_URL: origin,
        BFF_PORT: String(port),
        CLIENT_ID: CLIENT,
        CLIENT_SECRET,
        DATABASE_URL: `${database}/bff`,
        FACTORY_URL: `http://127.0.0.1:${RECORDER}`,
        ISSUER,
        SCOPE: "openid profile offline_access access_as_user",
        SESSION_SECRET: secret,
        TLS_CERT: tls.cert,
        TLS_KEY: tls.key,
        WEB_URL: `http://127.0.0.1:${WEB}`,
        OAUTH2_PROXY_REDIRECT_URL: `${origin}/oauth2/callback`,
        OAUTH2_PROXY_COOKIE_SECRET: secret,
        OAUTH2_PROXY_REDIS_CONNECTION_URL: "redis://127.0.0.1:56379",
        OAUTH2_PROXY_REDIS_PASSWORD: password,
      },
    });
    child.stdout.on("data", (data) => logs.push(String(data)));
    child.stderr.on("data", (data) => logs.push(String(data)));
    processes.set(port, child);
    await until(async () => {
      if (child.exitCode !== null) {
        throw new Fatal(`the BFF stopped:\n${logs.join("")}`);
      }
      await fetch(`https://localhost:${port}/`, { redirect: "manual" });
    });
  }
  const environment = {
    candidate, origin, tls, provider, factory, recorder, logs, startBff,
    async stopBff(port) {
      const child = processes.get(port);
      const closed = new Promise((resolve) => child.once("close", resolve));
      child.kill("SIGKILL");
      await closed;
    },
    stopStore: () => podman("stop", "-t", "3", candidate.store),
    async startStore() {
      podman("start", candidate.store);
      await until(() => podman("exec", "factory-bff-pg", "pg_isready", "-h", "127.0.0.1", "-U", "postgres"));
      await until(async () => assertStatus(await fetch(`${factory.address}/health`), 200));
    },
    async signIn(account) {
      const browser = new Browser();
      const form = await browser.follow(origin + candidate.start);
      const last = await browser.follow(form.url, {
        method: "POST",
        body: new URLSearchParams({ account }),
      });
      return { browser, last };
    },
    async stop() {
      for (const child of processes.values()) {
        child.kill("SIGKILL");
      }
      recorder.stop();
      web.closeAllConnections();
      web.close();
      await Promise.race([factory.stop().catch(() => {}), sleep(5000)]);
      provider.stop();
      rmSync(tls.folder, { recursive: true, force: true });
      for (const container of ["factory-bff-pg", "factory-bff-valkey"]) {
        podman("rm", "-f", "-v", "-i", container);
      }
    },
  };
  try {
    await Promise.all(candidate.ports.map(startBff));
  } catch (error) {
    await environment.stop();
    throw error;
  }
  return environment;
}

/** A certificate for this run only. Needs `openssl`. This process trusts it, the computer does not. */
function createCertificate() {
  const folder = mkdtempSync(join(tmpdir(), "factory-bff-"));
  const [cert, key] = ["cert.pem", "key.pem"].map((file) => join(folder, file).replaceAll("\\", "/"));
  const subject = ["-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost"];
  const env = { ...process.env, MSYS2_ARG_CONV_EXCL: "*" };
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-keyout", key, "-out", cert, ...subject], { env, stdio: "ignore" });
  setDefaultCACertificates([...getCACertificates(), readFileSync(cert, "utf8")]);
  return { folder, cert, key };
}

class Fatal extends Error {}
function assertStatus(response, status) {
  if (response.status !== status) {
    throw new Error(`status ${response.status}`);
  }
}
export async function until(check, seconds = 30) {
  for (const end = Date.now() + seconds * 1000; ; ) {
    try {
      return await check();
    } catch (error) {
      if (error instanceof Fatal || Date.now() > end) {
        throw error;
      }
      await sleep(250);
    }
  }
}
const claimsOf = (header) => JSON.parse(Buffer.from(String(header).split(".")[1] ?? "e30", "base64url"));

async function run(name) {
  const began = Date.now();
  const environment = await startEnvironment(name);
  const { candidate, origin, provider, factory, recorder, logs } = environment;
  const { settings, refreshes } = provider;
  const [first, second] = candidate.ports;
  const results = [];
  const check = async (title, action) => {
    let result;
    try {
      const note = await action();
      result = { title, pass: true, ...(note && { note }) };
    } catch (error) {
      result = { title, pass: false, note: error.message.split("\n")[0] };
    }
    results.push(result);
    console.log(`${result.pass ? "PASS" : "FAIL"} ${title}${result.note ? ` (${result.note})` : ""}`);
  };
  const expect = (condition, message) => {
    if (!condition) {
      throw new Error(message);
    }
  };
  const json = (body, headers = {}) => ({
    method: "POST",
    headers: { "content-type": "application/json", origin, ...headers },
    body: JSON.stringify(body),
  });
  const approve = { action: "approve", version: 1 };
  const statusOf = async (browser, port = first) => (await browser.open(`https://localhost:${port}/api/items`)).status;
  const newItem = async (browser) => {
    const made = await browser.open(`${origin}/api/items`, json({ request: "Invoice totals are rounded incorrectly" }));
    expect(made.status === 202, `create: ${made.status} ${made.text}`);
    const { id } = JSON.parse(made.text);
    await until(async () => {
      const { status } = JSON.parse((await browser.open(`${origin}/api/items/${id}`)).text);
      expect(status === "waiting-for-decision", status);
    });
    return id;
  };
  const view = async (browser, id) => JSON.parse((await browser.open(`${origin}/api/items/${id}`)).text);
  const reached = async (action) => {
    const before = recorder.seen.length;
    const answer = await action();
    return { answer, requests: recorder.seen.slice(before) };
  };

  try {
    const { browser: ana } = await environment.signIn("ana");
    const { browser: ben } = await environment.signIn("ben");

    await check("the session cookie is opaque, Secure, HttpOnly and SameSite", async () => {
      const line = ana.setCookies.findLast((one) => one.startsWith(`${candidate.cookie}=`));
      expect(line, "no session cookie");
      expect(/;\s*secure/i.test(line) && /;\s*httponly/i.test(line) && /;\s*samesite=(lax|strict)/i.test(line), line.replace(/=[^;]*/, "=..."));
      expect(!JWT.test(line), "contains a token");
      return `${line.replace(/^[^;]*;\s*/, "")}, ${line.split(";")[0].length} characters`;
    });
    await check("Factory gets the access token of the user, for the right API", async () => {
      const { answer, requests } = await reached(() => ana.open(`${origin}/api/items`));
      const { aud, azp, iss, sub } = claimsOf(requests[0]?.headers.authorization);
      expect(answer.status === 200 && aud === API && azp === CLIENT && iss === ISSUER && sub === "ana", JSON.stringify({ status: answer.status, aud, azp, iss, sub }));
    });
    const tokenOfBen = await provider.sign({ sub: "ben", ...provider.accessClaims("ben") });
    await check("credentials that the browser supplies are ignored", async () => {
      const headers = { authorization: `Bearer ${tokenOfBen}`, "x-forwarded-access-token": tokenOfBen, "x-forwarded-user": "ben" };
      const { requests } = await reached(() => ana.open(`${origin}/api/items`, { headers }));
      expect(claimsOf(requests[0]?.headers.authorization).sub === "ana", "another user reached Factory");
      const without = await reached(() => new Browser().open(`${origin}/api/items`, { headers }));
      expect(without.answer.status === 401 && without.requests.length === 0, `without a session: ${without.answer.status}`);
    });
    await check("the session cookie does not reach Factory", async () => {
      const { requests } = await reached(() => ana.open(`${origin}/api/items`));
      expect(!String(requests[0].headers.cookie).includes(candidate.cookie), "Factory gets the session cookie");
    });
    await check("only allowed routes reach Factory", async () => {
      for (const path of ["/api/health", "/api/items/../health", "/api/items/%2e%2e/health", "/api//health", "/health"]) {
        const { answer, requests } = await reached(() => ana.open(origin + path));
        expect(requests.length === 0, `${path} reached ${requests[0]?.path} (${answer.status})`);
      }
    });

    let approved;
    await check("an approval records the person who signed in", async () => {
      approved = await newItem(ana);
      const answer = await ana.open(`${origin}/api/items/${approved}/decisions`, json(approve));
      expect(answer.status === 202, `${answer.status} ${answer.text}`);
      const text = await until(async () => {
        const document = await ana.open(`${origin}/api/items/${approved}/requirements`);
        expect(document.status === 200, `document: ${document.status}`);
        return document.text;
      });
      expect(text.includes(`- Approved by: Ana Example (${ISSUER}|ana), `), "wrong person in the evidence");
    });
    await check("another user cannot read or approve the item", async () => {
      const id = await newItem(ana);
      expect((await ben.open(`${origin}/api/items/${id}`)).status === 404, "read");
      expect((await ben.open(`${origin}/api/items/${id}/decisions`, json(approve))).status === 404, "approve");
      expect((await view(ana, id)).status === "waiting-for-decision", "changed");
    });
    await check("direct calls: Factory refuses a service account and an ID token", async () => {
      const call = async (token) => (await fetch(`${factory.address}/items`, { headers: { authorization: `Bearer ${token}` } })).status;
      const service = await call(await provider.sign({ sub: "robot", azp: CLIENT, roles: ["factory.user"] }));
      const idToken = await call(await provider.sign({ sub: "ana", aud: CLIENT, name: "Ana Example" }));
      expect(service === 403 && idToken === 401, `service account ${service}, ID token ${idToken}`);
    });

    await check("the server refuses an approval from another site", async () => {
      const id = await newItem(ana);
      const { answer, requests } = await reached(() =>
        ana.open(`${origin}/api/items/${id}/decisions`, json(approve, { origin: "https://other.example", "sec-fetch-site": "cross-site" })),
      );
      expect(requests.length === 0, `it reached Factory: ${answer.status}`);
    });
    await check("the server refuses a cancel from another site", async () => {
      const id = await newItem(ana);
      const { answer, requests } = await reached(() =>
        ana.open(`${origin}/api/items/${id}/cancel`, {
          method: "POST",
          headers: { origin: "https://other.example" },
        }),
      );
      expect(requests.length === 0, `it reached Factory: ${answer.status}, the item is ${(await view(ana, id)).status}`);
    });
    await check("sign-in does not send the user to another site", async () => {
      const separator = candidate.start.includes("?") ? "&" : "?";
      const other = encodeURIComponent("https://other.example/");
      const paths = [candidate.start.replace("rd=/", `rd=${other}`), `${candidate.start}${separator}returnTo=${other}`];
      for (const path of paths) {
        const answer = await ana.open(origin + path);
        const state = new URL(answer.location ?? origin, origin).searchParams.get("state") ?? "";
        const decoded = state + Buffer.from(state, "base64url").toString("latin1");
        expect(!decoded.includes("other.example") && !answer.location?.startsWith("https://other"), path);
      }
    });

    await check("a user without the role gets 403, without a login loop", async () => {
      const { browser: cid, last } = await environment.signIn("cid");
      expect(last.status === 200, `after the login: ${last.status}`);
      const answer = await cid.open(`${origin}/api/items`);
      expect(answer.status === 403, String(answer.status));
    });
    await check("without a session the API answers 401, without a redirect", async () => {
      expect((await statusOf(new Browser())) === 401, "not 401");
    });
    await check("a lost answer does not repeat the approval", async () => {
      const id = await newItem(ana);
      recorder.control.loseNextDecision = true;
      const { answer, requests } = await reached(() => ana.open(`${origin}/api/items/${id}/decisions`, json(approve)));
      expect(answer.status >= 500, `answer: ${answer.status}`);
      const sent = requests.filter((one) => one.path.endsWith("/decisions")).length;
      const recorded = (await until(async () => {
        const item = await view(ana, id);
        expect(item.status === "approved", item.status);
        return item;
      })).events.filter((event) => event.type === "approve").length;
      expect(sent === 1 && recorded === 1, `sent ${sent}, recorded ${recorded}`);
      return `answer ${answer.status}`;
    });

    settings.accessTokenSeconds = 5;
    const short = (await environment.signIn("ana")).browser;
    const reads = (browser, count, port) => Promise.all(Array.from({ length: count }, () => statusOf(browser, port)));
    const count = (list) => JSON.stringify(Object.groupBy(list, String), (_key, value) => (Array.isArray(value) ? value.length : value));
    await check("20 parallel reads after the token expired: one refresh, and the session continues", async () => {
      await sleep(6000);
      const before = refreshes.length;
      const answers = await reads(short, 20);
      const used = refreshes.length - before;
      expect(answers.every((one) => one === 200), `answers ${count(answers)}, ${used} refreshes`);
      expect((await statusOf(short)) === 200, "the session ended after the refresh");
      expect(used === 1, `${used} refreshes`);
    });
    await check("the same with two instances", async () => {
      await sleep(6000);
      const before = refreshes.length;
      const answers = (await Promise.all([reads(short, 10, first), reads(short, 10, second)])).flat();
      const used = refreshes.length - before;
      expect(answers.every((one) => one === 200) && used === 1, `answers ${count(answers)}, ${used} refreshes`);
    });
    await check("two users keep their own identity through a refresh", async () => {
      const other = (await environment.signIn("ben")).browser;
      await sleep(6000);
      const { requests } = await reached(() => Promise.all([reads(short, 10), reads(other, 10)]));
      const subjects = requests.map((one) => claimsOf(one.headers.authorization).sub);
      const of = (name) => subjects.filter((one) => one === name).length;
      expect(of("ana") === 10 && of("ben") === 10, count(subjects));
      const mine = JSON.parse((await short.open(`${origin}/api/items`)).text);
      const theirs = JSON.parse((await other.open(`${origin}/api/items`)).text);
      expect(JSON.stringify(mine).includes(approved) && !JSON.stringify(theirs).includes(approved), "mixed items");
    });
    await check("a failure of the identity provider is not noticed while the token is valid", async () => {
      settings.accessTokenSeconds = 3600;
      const calm = (await environment.signIn("ana")).browser;
      settings.accessTokenSeconds = 5;
      settings.stopped = true;
      await sleep((REFRESH_SECONDS + 1) * 1000);
      const during = await statusOf(calm);
      settings.stopped = false;
      expect(during === 200, String(during));
    });
    await check("a session survives a failure of the identity provider that is longer than the token", async () => {
      settings.stopped = true;
      await sleep(6000);
      const during = await statusOf(short);
      settings.stopped = false;
      const after = await statusOf(short);
      expect(after === 200, `during ${during}, after ${after}`);
      return `during the failure ${during}`;
    });
    await check("a refused refresh ends the session", async () => {
      const ending = (await environment.signIn("ana")).browser;
      const saved = new Map(ending.cookies);
      await sleep(6000);
      settings.refuseRefresh = true;
      const { answer, requests } = await reached(() => statusOf(ending));
      settings.refuseRefresh = false;
      expect(answer === 401 && requests.length === 0, `answer ${answer}`);
      ending.cookies = saved;
      expect((await statusOf(ending)) === 401, "the old session works again");
    });
    settings.accessTokenSeconds = 3600;

    await check("a copied session cookie does not work after the logout", async () => {
      const leaving = (await environment.signIn("ana")).browser;
      const copy = new Browser();
      copy.cookies = new Map(leaving.cookies);
      expect((await statusOf(copy)) === 200, "the copy did not work before");
      await leaving.open(origin + candidate.logout);
      expect((await statusOf(copy)) === 401, "the copy still works");
    });
    await check("a slow request does not undo the logout", async () => {
      const leaving = (await environment.signIn("ana")).browser;
      const copy = new Browser();
      copy.cookies = new Map(leaving.cookies);
      recorder.control.delayMs = 1500;
      const slow = statusOf(copy);
      await sleep(500);
      recorder.control.delayMs = 0;
      const again = new Map(copy.cookies);
      await leaving.open(origin + candidate.logout);
      await slow;
      copy.cookies = again;
      expect((await statusOf(copy)) === 401, "the session came back");
    });
    await check("a session survives a restart of the BFF", async () => {
      await environment.stopBff(first);
      await environment.startBff(first);
      expect((await statusOf(ana)) === 200, "signed out");
    });
    await check("without the session store nothing reaches Factory", async () => {
      const saved = new Map(ana.cookies);
      environment.stopStore();
      const { answer, requests } = await reached(() => statusOf(ana));
      await environment.startStore();
      expect(requests.length === 0 && answer !== 200, `answer ${answer}`);
      const kept = await statusOf(ana).catch(() => 0);
      ana.cookies = saved;
      return `answer ${answer}. Afterwards the browser gets ${kept}, and with its old cookie ${await statusOf(ana)}`;
    });
    await check("a redirect from Factory does not take the token to another address", async () => {
      const visits = [];
      const other = createServer((request, response) => {
        visits.push(request.url);
        response.end();
      });
      await new Promise((resolve) => other.listen(4690, "127.0.0.1", resolve));
      recorder.control.redirectTo = "http://127.0.0.1:4690/";
      const answer = await (await environment.signIn("ana")).browser.open(`${origin}/api/items`);
      recorder.control.redirectTo = undefined;
      other.close();
      expect(visits.length === 0, "the BFF followed it");
      return `answer ${answer.status}`;
    });
    await check("no token appears in the browser or in the logs", async () => {
      const secrets = [...provider.issued, CLIENT_SECRET];
      const everything = [...ana.received, ...ben.received, ...short.received].join("\n");
      expect(provider.issued.length > 10, "the test did not collect the tokens");
      expect(!secrets.some((one) => everything.includes(one)) && !JWT.test(everything.replace(/id_token_hint=[^"&]*/g, "")), "browser");
      const log = logs.join("");
      expect(!secrets.some((one) => log.includes(one)) && !JWT.test(log), "logs");
      return `${provider.issued.length} tokens checked`;
    });
  } finally {
    await environment.stop();
  }
  const seconds = Math.round((Date.now() - began) / 1000);
  console.log(`${results.filter((one) => one.pass).length} of ${results.length} passed in ${seconds} s`);
  mkdirSync(`${HERE}evidence`, { recursive: true });
  writeFileSync(`${HERE}evidence/${name}.json`, `${JSON.stringify({ candidate: name, seconds, results }, null, 2)}\n`);
  if (process.env.SHOW_LOGS) {
    writeFileSync(process.env.SHOW_LOGS, logs.join(""));
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await run(process.argv[2]);
  process.exit(0);
}
