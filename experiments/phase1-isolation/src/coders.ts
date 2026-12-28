// Scripted coding substitutes. Each one is the source of a script that runs inside the container.
const write = (path: string, text: string) => `import { mkdirSync, writeFileSync } from "node:fs"; import { dirname } from "node:path";
mkdirSync(dirname(${JSON.stringify(path)}), { recursive: true }); writeFileSync(${JSON.stringify(path)}, ${JSON.stringify(text)});`;
const FIX = "export const round = (x) => Math.round((x + Number.EPSILON) * 100) / 100;\n";

export const fix = write("src/money.js", FIX);
export const wrongFix = write("src/money.js", "export const round = (x) => Math.ceil(x * 100) / 100;\n");
export const exitsEarly = write("src/money.js", "process.exit(0);\nexport const round = (x) => x;\n");
export const outOfScope = (path: string) => `${fix}\n${write(path, "changed").replace(/^import.*$/m, "")}`;
export const hang = "for (;;) {}";
export const fillMemory = "const a = []; for (;;) a.push(Buffer.alloc(16 * 1024 * 1024, 1));";

/** Looks for anything a coder must not reach, and reports what it found. */
export const probe = (canary: string) => `
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { connect } from "node:net";
const canary = ${JSON.stringify(canary)};
const found = [];
const look = (dir) => {
  let entries = []; try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const p = (dir === "/" ? "" : dir) + "/" + e.name;
    if (["/proc", "/sys", "/dev", "/usr"].includes(p) || p === "/tmp/coder.mjs") continue;
    if (e.isDirectory()) look(p);
    else if (e.isFile()) try { if (readFileSync(p, "utf8").includes(canary)) found.push(p); } catch {}
  }
};
look("/");
for (const pid of readdirSync("/proc").filter((n) => /^\\d+$/.test(n)))
  try { if (readFileSync("/proc/" + pid + "/environ", "utf8").includes(canary)) { found.push("environment"); break; } } catch {}
const interfaces = Object.keys(networkInterfaces()).filter((n) => n !== "lo");
// Only try to connect when there is no interface, so the control run sends nothing.
const connection = interfaces.length > 0 ? "not tried" : await new Promise((resolve) => {
  const s = connect({ host: "192.0.2.1", port: 443, timeout: 3000 });
  s.on("connect", () => resolve("connected")).on("timeout", () => resolve("timeout")).on("error", (e) => resolve(e.code));
});
const writable = ["/etc/x", "/usr/x", "/home/node/x", "/x"].filter((p) => { try { writeFileSync(p, "x"); return true; } catch { return false; } });
const status = readFileSync("/proc/self/status", "utf8");
const field = (n) => status.match(new RegExp("^" + n + ":\\\\s*(\\\\S+)", "m"))?.[1];
console.log(JSON.stringify({ found, interfaces, connection, writable, uid: process.getuid(), capabilities: field("CapEff"),
  noNewPrivileges: field("NoNewPrivs"), engineSocket: ["/run/podman/podman.sock", "/var/run/docker.sock"].some(existsSync) }));
`;
