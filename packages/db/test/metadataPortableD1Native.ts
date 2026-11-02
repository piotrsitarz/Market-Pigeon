// Test-only bounded native reads. No process starts at import.
import { spawn } from "node:child_process";
import { toolEnvironment } from "./dockerTestSupport.js";
export type NativeRequest = {
  file: string;
  args: string[];
  deadline: number;
  maxBytes: number;
  env?: NodeJS.ProcessEnv;
};
export type NativeExecutor = (request: NativeRequest) => Promise<string>;
export const boundedNative: NativeExecutor = (request) =>
  new Promise((resolve, reject) => {
    const remaining = Math.min(5000, request.deadline - Date.now());
    if (
      !Number.isFinite(request.deadline) ||
      remaining <= 0 ||
      !Number.isInteger(request.maxBytes) ||
      request.maxBytes < 1 ||
      request.maxBytes > 1_048_576
    ) {
      reject(new Error("D1_A2_NATIVE_BOUND"));
      return;
    }
    const child = spawn(request.file, request.args, {
      shell: false,
      windowsHide: true,
      env: request.env ?? toolEnvironment(),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let bytes = 0,
      output = "",
      settled = false;
    const finish = (code?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code) {
        try {
          child.kill("SIGKILL");
        } catch {
          /* Outcome remains uncertain; never dispatch another call. */
        }
        reject(new Error(code));
      } else resolve(output);
    };
    const timer = setTimeout(() => finish("D1_A2_NATIVE_DEADLINE"), remaining);
    const capture = (data: Buffer, stdout: boolean) => {
      if (settled) return;
      bytes += data.length;
      if (bytes > request.maxBytes) {
        finish("D1_A2_NATIVE_OUTPUT_BOUND");
        return;
      }
      if (stdout) output += data.toString("utf8"); // stderr counts, but is NEVER exported.
    };
    child.stdout.on("data", (v: Buffer) => capture(v, true));
    child.stderr.on("data", (v: Buffer) => capture(v, false));
    child.on("error", () => finish("D1_A2_NATIVE_FAILED"));
    child.on("close", (code) =>
      finish(code === 0 && Date.now() < request.deadline ? undefined : "D1_A2_NATIVE_UNCERTAIN"),
    );
  });
