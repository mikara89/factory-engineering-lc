import { spawn } from "node:child_process";
import type { Execution } from "./rules.js";

export const IMAGE = process.env.FACTORY_SANDBOX_IMAGE ?? "docker.io/library/node:24-slim";
const ATTEMPT = "factory-spike.attempt";

export function podman(args: string[], input = "", limitMs = 60_000): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn("podman", args, { timeout: limitMs, windowsHide: true });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (d: string) => {
      stdout += d;
      if (stdout.length > 1_000_000) child.kill(); // Output is untrusted. Do not buffer without limit.
    });
    child.stderr.setEncoding("utf8").on("data", (d: string) => { stderr = (stderr + d).slice(-10_000); });
    child.on("error", reject).on("close", (code) => resolve({ code, stdout, stderr }));
    child.stdin.on("error", () => {}).end(input); // The container may exit before it reads its input.
  });
}
async function must(args: string[]): Promise<string> {
  const { code, stdout, stderr } = await podman(args);
  if (code !== 0) throw new Error(`podman ${args[0]} failed: ${stderr}`);
  return stdout.trim();
}

export interface Job {
  attempt: string;
  role: Execution["role"];
  /** ES module source. Node runs it as the main process of the container. */
  program: string;
  input: unknown;
  timeoutSeconds?: number;
  /** These two weaken the sandbox. Only for control tests. */
  unsafeNetwork?: string;
  unsafeArgs?: string[];
}

/** Runs one job in a new container. Nothing is mounted: data enters by stdin and leaves by stdout. */
export async function runIsolated(job: Job): Promise<{ stdout: string; execution: Execution }> {
  const seconds = job.timeoutSeconds ?? 20;
  const id = await must([
    "create", "--interactive", "--pull=never", "--label", `${ATTEMPT}=${job.attempt}`,
    "--network", job.unsafeNetwork ?? "none", "--http-proxy=false", "--read-only", "--read-only-tmpfs=false",
    "--tmpfs", "/work:rw,noexec,nosuid,nodev,size=32m,mode=1777", "--tmpfs", "/tmp:rw,noexec,nosuid,nodev,size=32m,mode=1777",
    "--cap-drop", "all", "--security-opt", "no-new-privileges", "--user", "1000:1000",
    "--memory", "256m", "--memory-swap", "256m", "--cpus", "1", "--pids-limit", "64", "--timeout", String(seconds),
    "--workdir", "/work", ...(job.unsafeArgs ?? []), IMAGE, "node", "--input-type=module", "--eval", job.program,
  ]);
  try {
    const { stdout } = await podman(["start", "--attach", "--interactive", id], JSON.stringify(job.input), (seconds + 15) * 1000);
    const [c] = JSON.parse(await must(["container", "inspect", id]));
    const ran = (Date.parse(c.State.FinishedAt) - Date.parse(c.State.StartedAt)) / 1000;
    return {
      stdout,
      execution: {
        attempt: c.Config.Labels[ATTEMPT], role: job.role, containerId: c.Id, imageId: c.Image,
        network: c.HostConfig.NetworkMode, readOnlyRoot: c.HostConfig.ReadonlyRootfs,
        capabilities: c.EffectiveCaps ?? [], noNewPrivileges: (c.HostConfig.SecurityOpt ?? []).includes("no-new-privileges"),
        user: c.Config.User, mounts: (c.Mounts ?? []).map((m: { Destination: string }) => m.Destination),
        memoryBytes: c.HostConfig.Memory, pidsLimit: c.HostConfig.PidsLimit,
        startedAt: c.State.StartedAt, finishedAt: c.State.FinishedAt, exitCode: c.State.Running ? -1 : c.State.ExitCode,
        outOfMemory: c.State.OOMKilled, timedOut: c.State.Running || (c.State.ExitCode !== 0 && ran >= seconds - 0.5),
      },
    };
  } finally {
    await podman(["rm", "--force", "--volumes", "--time", "0", id]);
  }
}

export const containersOf = async (attempt: string): Promise<string[]> =>
  (await must(["ps", "--all", "--quiet", "--filter", `label=${ATTEMPT}=${attempt}`])).split(/\s+/).filter(Boolean);

/** Recovery after Factory itself stopped. Removes only the containers of this attempt. */
export async function cleanUp(attempt: string): Promise<void> {
  const ids = await containersOf(attempt);
  if (ids.length > 0) await podman(["rm", "--force", "--volumes", "--time", "0", ...ids]);
}
