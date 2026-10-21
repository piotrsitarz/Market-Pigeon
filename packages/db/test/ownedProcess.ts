// Test launcher containment only. No process enumeration, command-line inspection, or production API.
import { execFile, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";

export type TreeResult = {
  code: number;
  timedOut: boolean;
  forced: boolean;
  treeClean: boolean;
  totalProcesses?: number;
};
export type ProcessOptions = {
  env: NodeJS.ProcessEnv;
  workMs: number;
  graceMs?: number;
  forceMs?: number;
  onOutput?: (text: string) => void;
  signal?: AbortSignal;
};

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function runOwnedNode(args: string[], options: ProcessOptions): Promise<TreeResult> {
  const grace = options.graceMs ?? 500;
  const force = options.forceMs ?? 2_000;
  if (![options.workMs, grace, force].every((v) => Number.isInteger(v) && v > 0 && v <= 120_000))
    throw new Error("B2BA_INVALID_PROCESS_BOUNDS");
  if (options.signal?.aborted) return { code: 1, timedOut: false, forced: false, treeClean: true };
  const windows = process.platform === "win32";
  const child = windows
    ? spawn(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-ExecutionPolicy",
          "Bypass",
          "-File",
          fileURLToPath(new URL("./windowsProcessJob.ps1", import.meta.url)),
          "-NodePath",
          process.execPath,
          "-EncodedArguments",
          Buffer.from(JSON.stringify(args)).toString("base64"),
          "-WorkMs",
          String(options.workMs),
          "-GraceMs",
          String(grace),
          "-ForceMs",
          String(force),
        ],
        { env: options.env, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] },
      )
    : spawn(process.execPath, args, {
        env: options.env,
        detached: true,
        stdio: ["pipe", "pipe", "pipe"],
      });
  let exitCode: number | null = null;
  let ended = false;
  let nativeResult: TreeResult | undefined;
  let bytes = 0;
  let buffer = "";
  let aborted = false;
  const abort = () => {
    aborted = true;
  };
  options.signal?.addEventListener("abort", abort, { once: true });
  child.on("error", () => {
    ended = true;
  }); // Never forward raw spawn diagnostics.
  child.on("exit", (code) => {
    exitCode = code;
    ended = true;
  });
  child.stdin.on("error", () => {});
  const output = (data: Buffer) => {
    bytes += data.length;
    if (bytes > 1_048_576) {
      aborted = true;
      return;
    }
    buffer += data.toString("utf8");
    let index: number;
    while ((index = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, index).trimEnd();
      buffer = buffer.slice(index + 1);
      if (line === "B2BA_PROCESS_GRACE") child.stdin.write("B2BA_STOP\n");
      else if (line.startsWith("B2BA_PROCESS_RESULT:")) {
        try {
          nativeResult = JSON.parse(line.slice(20)) as TreeResult;
        } catch {
          aborted = true;
        }
      } else {
        try {
          options.onOutput?.(`${line}\n`);
        } catch {
          aborted = true;
        }
      }
    }
  };
  child.stdout.on("data", output);
  // Windows wrapper diagnostics are never forwarded. Real test output uses inherited stdout.
  child.stderr.on("data", windows ? () => {} : output);
  const groupAlive = () => {
    if (!child.pid) return false;
    try {
      process.kill(-child.pid, 0);
      return true;
    } catch (error) {
      return !(error && typeof error === "object" && "code" in error && error.code === "ESRCH");
    }
  };
  const signalGroup = (signal: NodeJS.Signals) => {
    if (child.pid && groupAlive()) {
      try {
        process.kill(-child.pid, signal);
      } catch {
        /* Confirm below. */
      }
    }
  };
  const started = performance.now();
  try {
    // Native wrapper also bounds work/grace/force. This outer bound includes PowerShell startup.
    const window = options.workMs + (windows ? 10_000 + grace + force : 0);
    while (!ended && !aborted && performance.now() - started < window) await delay(10);
    const timedOut = !ended || aborted;
    if (windows) {
      if (!ended) {
        // Killing this owned wrapper closes its Job handle and contains all assigned descendants.
        await new Promise<void>((resolve) => {
          if (!child.pid) {
            resolve();
            return;
          }
          execFile(
            "taskkill.exe",
            ["/PID", String(child.pid), "/T", "/F"],
            {
              timeout: force,
              killSignal: "SIGKILL",
              windowsHide: true,
              maxBuffer: 16_384,
              env: options.env,
            },
            () => resolve(),
          );
        });
        const end = performance.now() + force;
        while (!ended && performance.now() < end) await delay(10);
      }
      // Lack of an authoritative zero-active-process Job result is uncertainty, never success.
      return nativeResult?.treeClean === true && ended && !aborted
        ? { ...nativeResult, code: nativeResult.timedOut ? 1 : nativeResult.code }
        : { ...nativeResult, code: 1, timedOut, forced: true, treeClean: false };
    }
    let forced = false;
    if (groupAlive()) {
      signalGroup("SIGTERM");
      const end = performance.now() + grace;
      while (groupAlive() && performance.now() < end) await delay(10);
    }
    if (groupAlive()) {
      forced = true;
      signalGroup("SIGKILL");
      const end = performance.now() + force;
      while ((groupAlive() || !ended) && performance.now() < end) await delay(10);
    }
    const clean = !groupAlive() && ended;
    return { code: timedOut || !clean ? 1 : (exitCode ?? 1), timedOut, forced, treeClean: clean };
  } finally {
    options.signal?.removeEventListener("abort", abort);
    child.stdin.destroy();
    child.stdout.destroy();
    child.stderr.destroy();
    child.unref();
  }
}
