// Runs the generated Compose files with Podman. Usage: aspire publish, build the image, then node src/check-compose.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

const IMAGE = "localhost/factory-aspire-trial:check";
const token = randomBytes(24).toString("hex");
const env = {
  ...process.env,
  FACTORY_API_IMAGE: IMAGE,
  FACTORY_WORKER_1_IMAGE: IMAGE,
  FACTORY_WORKER_2_IMAGE: IMAGE,
  FACTORY_DB_PASSWORD: randomBytes(24).toString("hex"),
  ANA_TOKEN: token,
  BEN_TOKEN: randomBytes(24).toString("hex"),
};
const podman = (...args) => execFileSync("podman", args, { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const compose = (...args) =>
  podman("compose", "-p", "factory-aspire-check", "-f", "aspire-output/docker-compose.yaml", ...args);
const passed = (text) => console.log(`PASS ${text}`);

/** The API accepts connections from its own container only, so the request runs inside it. */
function call(method, path, body) {
  const script = `fetch("http://127.0.0.1:8000${path}",{method:"${method}",headers:{authorization:"Bearer ${token}"${
    body ? ',"content-type":"application/json"' : ""
  }}${body ? `,body:${JSON.stringify(JSON.stringify(body))}` : ""}}).then(async r=>console.log(await r.text()))`;
  return JSON.parse(compose("exec", "-T", "factory-api", "node", "-e", script));
}

async function until(check, what) {
  for (let attempt = 0; attempt < 30; attempt++) {
    try {
      const result = check();
      if (result) return result;
    } catch {
      // The service is not ready yet.
    }
    await sleep(1000);
  }
  throw new Error(`timeout: ${what}\n${compose("ps", "-a")}\n${compose("logs", "--tail", "20")}`);
}

try {
  compose("up", "-d");
  await until(() => call("GET", "/health"), "the API is healthy");
  const { id } = call("POST", "/items", { request: "Compose trial item" });
  await until(() => call("GET", `/items/${id}`).status === "waiting-for-decision", "the item is analysed");
  passed("the generated files start the API, two workers and the database, and an item is analysed");

  const outside = "fetch('http://factory-api:8000/health').then(()=>console.log('open'),e=>console.log(e.cause.code))";
  assert.equal(compose("exec", "-T", "factory-worker-1", "node", "-e", outside).trim(), "ECONNREFUSED");
  passed("as expected, no other container can reach the API");

  compose("down");
  compose("up", "-d");
  await until(() => call("GET", `/items/${id}`).status === "waiting-for-decision", "the item is still there");
  call("POST", `/items/${id}/decisions`, { action: "approve", version: 1 });
  await until(() => call("GET", `/items/${id}`).status === "approved", "the item is approved");
  passed("a waiting item survives new containers, and can be approved");
} finally {
  // Removes only the containers and the volume of this Compose project.
  compose("down", "--volumes");
}
