// One coding container. The agent runs outside, and only its commands and files are in here.
// The restrictions come from experiments/phase1-isolation.
import { spawn } from "node:child_process";
import { posix } from "node:path";

export const IMAGE = process.env.FACTORY_SANDBOX_IMAGE ?? "docker.io/library/node:24-slim";
export const REPOSITORY = "/work/repo";
const LABEL = "factory-coding.attempt";
const MAX_OUTPUT_BYTES = 30_000;
const MAX_COLLECT_BYTES = 20_000_000;

export interface Limits {
  /** The container stops after this time, also when Factory is gone. */
  readonly containerSeconds: number;
  readonly commandSeconds: number;
}
export interface CommandResult {
  readonly output: string;
  readonly exitCode: number | null;
  readonly truncated: boolean;
}
/** A file as it is in the container. This is untrusted data. */
export interface CollectedFile {
  readonly path: string;
  readonly kind: "file" | "executable" | "other";
  readonly base64: string;
}

interface Run {
  readonly code: number | null;
  readonly stdout: Buffer;
  readonly stderr: string;
  readonly truncated: boolean;
}

function podman(args: string[], input: Buffer | string = "", maxBytes = 1_000_000, limitMs = 60_000): Promise<Run> {
  return new Promise((resolve, reject) => {
    const child = spawn("podman", args, { timeout: limitMs, windowsHide: true });
    const chunks: Buffer[] = [];
    let size = 0;
    let stderr = "";
    let truncated = false;
    child.stdout.on("data", (data: Buffer) => {
      truncated ||= size + data.length > maxBytes;
      const kept = data.subarray(0, Math.max(0, maxBytes - size));
      size += kept.length;
      chunks.push(kept);
      if (truncated) child.kill();
    });
    child.stderr.setEncoding("utf8").on("data", (data: string) => {
      stderr = (stderr + data).slice(-10_000);
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout: Buffer.concat(chunks), stderr, truncated }));
    child.stdin.on("error", () => {}).end(input);
  });
}
async function must(args: string[], input: Buffer | string = ""): Promise<string> {
  const { code, stdout, stderr } = await podman(args, input);
  if (code !== 0) throw new Error(`podman ${args[0]} failed: ${stderr}`);
  return stdout.toString("utf8").trim();
}

/** Lists all files with their content. Links are not followed. */
const COLLECT = `
const { lstatSync, readdirSync, readFileSync } = require("node:fs");
const files = [];
const walk = (folder) => {
  for (const name of readdirSync(folder || ".")) {
    const path = folder ? folder + "/" + name : name;
    const info = lstatSync(path);
    if (info.isDirectory()) walk(path);
    else if (info.isFile()) files.push({ path, kind: info.mode & 0o111 ? "executable" : "file", base64: readFileSync(path, "base64") });
    else files.push({ path, kind: "other", base64: "" });
  }
};
walk("");
process.stdout.write(JSON.stringify(files));`;

export class Container {
  private constructor(
    readonly id: string,
    private readonly limits: Limits,
  ) {}

  /** `archive` is a tar file of the repository at one commit, without the folder .git. */
  static async start(attempt: string, archive: Buffer, limits: Limits): Promise<Container> {
    const id = await must([
      "run", "--detach", "--init", "--pull=never", "--label", `${LABEL}=${attempt}`,
      "--network", "none", "--http-proxy=false", "--read-only", "--read-only-tmpfs=false",
      "--tmpfs", "/work:rw,noexec,nosuid,nodev,size=128m,mode=1777", "--tmpfs", "/tmp:rw,noexec,nosuid,nodev,size=64m,mode=1777",
      "--cap-drop", "all", "--security-opt", "no-new-privileges", "--user", "1000:1000", "--env", "HOME=/tmp",
      "--memory", "512m", "--memory-swap", "512m", "--cpus", "1", "--pids-limit", "128",
      "--timeout", String(limits.containerSeconds), "--workdir", "/work", IMAGE, "sleep", "infinity",
    ]);
    const container = new Container(id, limits);
    try {
      const gaps = await container.isolationGaps();
      if (gaps.length > 0) throw new Error(`the container is not isolated: ${gaps.join(", ")}`);
      await must(["exec", "--interactive", id, "sh", "-c", `mkdir ${REPOSITORY} && tar -x -C ${REPOSITORY}`], archive);
      return container;
    } catch (error) {
      await container.remove();
      throw error;
    }
  }

  /** Reads what Podman reports, not what we asked for. */
  async isolationGaps(): Promise<string[]> {
    const [report] = JSON.parse(await must(["container", "inspect", this.id]));
    const checks: Record<string, boolean> = {
      network: report.HostConfig.NetworkMode === "none",
      "writable root": report.HostConfig.ReadonlyRootfs === true,
      capabilities: (report.EffectiveCaps ?? []).length === 0,
      privileges: (report.HostConfig.SecurityOpt ?? []).includes("no-new-privileges"),
      user: report.Config.User === "1000:1000",
      mounts: (report.Mounts ?? []).length === 0,
      limits: report.HostConfig.Memory > 0 && report.HostConfig.PidsLimit > 0,
    };
    return Object.keys(checks).filter((name) => !checks[name]);
  }

  /** `timeout` runs in the container, because stopping `podman exec` does not stop the command. */
  async execute(command: string): Promise<CommandResult> {
    const seconds = this.limits.commandSeconds;
    const args = ["exec", "--workdir", REPOSITORY, this.id, "timeout", "--signal=KILL", String(seconds), "sh", "-c", `exec 2>&1\n${command}`];
    const { code, stdout, stderr, truncated } = await podman(args, "", MAX_OUTPUT_BYTES, (seconds + 10) * 1000);
    const note = code === 137 ? `\n[stopped after ${seconds} seconds, or killed]` : "";
    return { output: stdout.toString("utf8") + stderr + note, exitCode: code, truncated };
  }

  async writeFile(path: string, content: Uint8Array): Promise<boolean> {
    const script = 'mkdir -p "$1" && cat > "$2"';
    const target = posix.resolve(REPOSITORY, path);
    const { code } = await podman(["exec", "--interactive", this.id, "sh", "-c", script, "sh", posix.dirname(target), target], Buffer.from(content));
    return code === 0;
  }

  async readFile(path: string): Promise<Buffer | undefined> {
    const { code, stdout } = await podman(["exec", this.id, "cat", "--", posix.resolve(REPOSITORY, path)]);
    return code === 0 ? stdout : undefined;
  }

  async collect(): Promise<CollectedFile[]> {
    const { code, stdout, stderr, truncated } = await podman(["exec", "--workdir", REPOSITORY, this.id, "node", "-e", COLLECT], "", MAX_COLLECT_BYTES);
    if (truncated) throw new Error("the result is too large");
    if (code !== 0) throw new Error(`cannot read the result: ${stderr}`);
    return JSON.parse(stdout.toString("utf8"));
  }

  async remove(): Promise<void> {
    await podman(["rm", "--force", "--volumes", "--time", "0", this.id]);
  }
}

export async function containersOf(attempt: string): Promise<string[]> {
  return (await must(["ps", "--all", "--quiet", "--filter", `label=${LABEL}=${attempt}`])).split(/\s+/).filter(Boolean);
}
/** Removes what an earlier, interrupted run of this attempt left behind. */
export async function removeContainersOf(attempt: string): Promise<void> {
  const ids = await containersOf(attempt);
  if (ids.length > 0) await podman(["rm", "--force", "--volumes", "--time", "0", ...ids]);
}
