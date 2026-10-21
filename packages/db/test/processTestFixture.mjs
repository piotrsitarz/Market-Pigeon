// Synthetic owned subprocesses only: no database, environment dump or external service.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
const mode = process.argv[2];
if (mode === "success") process.exit(0);
if (mode === "failure") process.exit(7);
process.on("SIGTERM", () => {});
process.stdin.on("data", () => {});
if (mode === "stubborn") {
  const worker = spawn(process.execPath, [fileURLToPath(import.meta.url), "worker"], {
    stdio: ["ignore", "pipe", "ignore"],
  });
  worker.stdout.on("data", () =>
    console.log(JSON.stringify({ fixture: "ready", parent: process.pid, worker: worker.pid })),
  );
}
if (mode === "worker") console.log("worker-ready");
setInterval(() => {}, 1000);
