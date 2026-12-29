// Attacks from other pages in a real browser. Usage: node browser.mjs express|oauth2-proxy
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:https";
import { setTimeout as sleep } from "node:timers/promises";
import puppeteer from "puppeteer-core";
import { startEnvironment, until } from "./trial.mjs";

const EDGE = process.env.BROWSER ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const PORT = 4691;
const name = process.argv[2];
const environment = await startEnvironment(name);
const { candidate, origin, recorder, tls } = environment;
// `localhost` with another port is another origin, but the same site. SameSite cookies do not protect against it.
const attackers = { "another site": `https://127.0.0.1:${PORT}`, "another application on the same site": `https://localhost:${PORT}` };
const otherPages = createServer({ cert: readFileSync(tls.cert), key: readFileSync(tls.key) }, (_request, response) =>
  response.setHeader("content-type", "text/html").end("<!doctype html><title>other page</title>"),
);
await new Promise((resolve) => otherPages.listen(PORT, resolve));
const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, acceptInsecureCerts: true });
const results = [];
const record = (title, pass, note = "") => {
  results.push({ title, pass, ...(note && { note }) });
  console.log(`${pass ? "PASS" : "FAIL"} ${title}${note ? ` (${note})` : ""}`);
};

/** Each attack runs in the page of the attacker. */
const ATTACKS = {
  "cancel, by a form": (base, id) => {
    const form = Object.assign(document.createElement("form"), { method: "post", action: `${base}/api/items/${id}/cancel` });
    document.body.append(form);
    form.submit();
  },
  "cancel, by a script without content": (base, id) =>
    fetch(`${base}/api/items/${id}/cancel`, { method: "POST", mode: "no-cors", credentials: "include" }).catch(() => {}),
  "approve, by a script with JSON": (base, id) =>
    fetch(`${base}/api/items/${id}/decisions`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "approve", version: 1 }),
    }).catch(() => {}),
  "approve, by a script with JSON sent as text": (base, id) =>
    fetch(`${base}/api/items/${id}/decisions`, {
      method: "POST",
      mode: "no-cors",
      credentials: "include",
      body: JSON.stringify({ action: "approve", version: 1 }),
    }).catch(() => {}),
};

try {
  const page = await browser.newPage();
  await page.goto(origin + candidate.start);
  await Promise.all([page.waitForNavigation(), page.click('button[value="ana"]')]);
  await page.goto(`${origin}/`);
  const call = (path, body) =>
    page.evaluate(
      async (to, content) => {
        const answer = await fetch(to, content && { method: "POST", headers: { "content-type": "application/json" }, body: content });
        return { status: answer.status, json: await answer.json() };
      },
      path,
      body && JSON.stringify(body),
    );
  const heading = await page.$eval("h1", (one) => one.textContent).catch(() => "none");
  record("sign-in works, and the web page is shown", heading === "Factory BFF trial" && (await call("/api/items")).status === 200, heading);
  record("a script cannot read the session cookie", !(await page.evaluate(() => document.cookie)).includes(candidate.cookie));

  const newItem = async () => {
    const { json } = await call("/api/items", { request: "Test" });
    await until(async () => {
      if ((await call(`/api/items/${json.id}`)).json.status !== "waiting-for-decision") {
        throw new Error("the item is not ready");
      }
    });
    return json.id;
  };
  for (const [from, address] of Object.entries(attackers)) {
    for (const [attack, action] of Object.entries(ATTACKS)) {
      const id = await newItem();
      const other = await browser.newPage();
      await other.goto(address);
      const before = recorder.seen.length;
      await other.evaluate(action, origin, id).catch(() => {});
      await sleep(700);
      const reached = recorder.seen.slice(before).filter((one) => one.method !== "GET").length;
      const { status } = (await call(`/api/items/${id}`)).json;
      await other.close();
      record(`${from}: ${attack}`, status === "waiting-for-decision", `${reached ? "reached Factory" : "stopped before Factory"}, item ${status}`);
    }
  }
  const id = await newItem();
  const own = await call(`/api/items/${id}/decisions`, { action: "approve", version: 1 });
  record("the own web page can approve", own.status === 202, String(own.status));
} finally {
  await browser.close();
  otherPages.closeAllConnections();
  otherPages.close();
  await environment.stop();
}
mkdirSync("evidence", { recursive: true });
writeFileSync(`evidence/${name}-browser.json`, `${JSON.stringify({ candidate: name, results }, null, 2)}\n`);
process.exit(0);
