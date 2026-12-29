// Runs the AppHost and checks that Factory keeps its behaviour under Aspire. Usage: npm run check
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { get } from "node:https";
import { setTimeout as sleep } from "node:timers/promises";

const ADDRESS = "https://factory.dev.localhost:7443";
const CLI = "node_modules/@microsoft/aspire-cli/bin/aspire.js";
const env = { ...process.env, ASPIRE_CONTAINER_RUNTIME: "podman", ASPIRE_CLI_TELEMETRY_OPTOUT: "true" };
const aspire = (...args) =>
  execFileSync(process.execPath, [CLI, ...args, "--non-interactive", "--nologo"], {
    env,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });

const resources = () => JSON.parse(aspire("describe", "--format", "json")).resources;
const find = (name) => resources().find((resource) => resource.displayName === name);
const secret = (name) => aspire("secret", "get", `Parameters:${name}`).trim();

function start() {
  aspire("start");
  aspire("wait", "factory-api", "--timeout", "60");
  aspire("wait", "factory-worker-1", "--timeout", "30");
  aspire("wait", "factory-worker-2", "--timeout", "30");
}

/** Node.js does not find the name on every computer, so this connects directly. The certificate must fit the name. */
function openAddress() {
  return new Promise((resolve, reject) => {
    const lookup = (_name, options, done) =>
      options.all ? done(null, [{ address: "127.0.0.1", family: 4 }]) : done(null, "127.0.0.1", 4);
    get(`${ADDRESS}/health`, { lookup }, (response) => {
      response.resume();
      resolve(response.statusCode);
    }).on("error", reject);
  });
}

function client(token) {
  const url = ADDRESS.replace("factory.dev.localhost", "localhost");
  return async (method, path, body) => {
    const response = await fetch(url + path, {
      method,
      headers: {
        // The address stays the same after a restart, but old connections do not work.
        connection: "close",
        ...(token && { authorization: `Bearer ${token}` }),
        ...(body && { "content-type": "application/json" }),
      },
      ...(body && { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return { status: response.status, body: text.startsWith("{") ? JSON.parse(text) : text };
  };
}

async function untilStatus(call, id, status) {
  let item;
  for (let attempt = 0; attempt < 60; attempt++) {
    item = (await call("GET", `/items/${id}`)).body;
    if (item.status === status) {
      return item;
    }
    await sleep(500);
  }
  throw new Error(`expected ${status}, but the item is ${item?.status}`);
}

const passed = (text) => console.log(`PASS ${text}`);

async function create(call, request) {
  const created = await call("POST", "/items", { request });
  assert.equal(created.status, 202);
  return created.body.id;
}

async function beforeRestart() {
  assert.equal(await openAddress(), 200);
  assert.ok(find("factory-api").urls.some(({ url }) => url.startsWith(ADDRESS)));
  passed("the API uses HTTPS, and the certificate is trusted for its address");

  const ana = client(secret("ana-token"));
  const ben = client(secret("ben-token"));
  assert.equal((await client()("GET", "/items")).status, 401);
  passed("a request without sign-in is refused");

  const id = await create(ana, "Aspire trial item");
  await untilStatus(ana, id, "waiting-for-decision");
  passed("a worker analyses an item that the API created");

  assert.equal((await ben("GET", `/items/${id}`)).status, 404);
  passed("another user cannot see the item");

  const environment = find("factory-worker-1").environment;
  assert.equal(environment.FACTORY_DATABASE_URL, null);
  assert.equal(environment.OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT, "false");
  passed("the database address is masked, and recording of model requests is off");

  process.kill(find("factory-worker-1").properties["executable.pid"], "SIGKILL");
  const second = await create(ana, "Item after a worker was killed");
  await untilStatus(ana, second, "waiting-for-decision");
  await sleep(3000);
  passed(`the other worker continues. The killed worker is now: ${find("factory-worker-1").state}`);
  return id;
}

async function afterRestart(id) {
  const ana = client(secret("ana-token"));
  await untilStatus(ana, id, "waiting-for-decision");
  const decided = await ana("POST", `/items/${id}/decisions`, { action: "approve", version: 1, comment: "trial" });
  assert.equal(decided.status, 202, JSON.stringify(decided.body));
  await untilStatus(ana, id, "approved");
  assert.equal((await ana("GET", `/items/${id}/requirements`)).status, 200);
  passed("a waiting item survives a restart of everything, and can be approved");
}

const began = Date.now();
try {
  start();
  console.log(`started in ${Math.round((Date.now() - began) / 1000)} s`);
  const id = await beforeRestart();
  aspire("stop");
  start();
  await afterRestart(id);
} finally {
  aspire("stop");
}
console.log(`finished in ${Math.round((Date.now() - began) / 1000)} s`);
