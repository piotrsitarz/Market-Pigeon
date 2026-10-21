// Test launcher only. No application singleton, dotenv, or production connection owner.
import { randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";
import { inspectTarget, POSTGRES_IMAGE, type TestTarget } from "./postgresHarness.js";
import {
  cleanupOwned,
  DockerFailure,
  localDocker,
  parseDockerJson,
  resolveLocalEndpoint,
  toolEnvironment,
  type LocalDocker,
} from "./dockerTestSupport.js";
import { runOwnedNode } from "./ownedProcess.js";

// Test-only policy: provisioning <=30s, validation <=45s, work <=120s, process
// startup/termination <=15s, metrics <=5s, container cleanup <=20s. No production budgets changed.
const TOTAL_MS = 240_000;
const launchedAt = performance.now();
const runId = randomUUID().replaceAll("-", "");
const containerName = `mp-b2ba-${runId}`;
const ci = process.env.GITHUB_ACTIONS === "true";
const abort = new AbortController();
const interrupt = () => abort.abort();
process.once("SIGINT", interrupt);
process.once("SIGTERM", interrupt);
let docker: LocalDocker | undefined;
let provisioningAttempted = false;
try {
  const endpoint = await resolveLocalEndpoint();
  docker = localDocker(endpoint);
  let target: TestTarget;
  if (ci) {
    target = {
      containerId: process.env.MP_PG_CONTAINER_ID ?? "",
      port: Number(process.env.MP_PG_TEST_PORT),
      user: "mp_b2ba_verify",
      password: process.env.MP_PG_TEST_PASSWORD ?? "",
      database: "mp_b2ba_bootstrap",
      runId,
      ci: true,
      dockerEndpoint: endpoint,
    };
  } else {
    const password = randomBytes(24).toString("hex");
    provisioningAttempted = true;
    const id = (
      await docker.run(
        "provision",
        [
          "run",
          "--detach",
          "--name",
          containerName,
          "--label",
          `market-pigeon.b2ba=${runId}`,
          "--publish",
          "127.0.0.1::5432",
          "--tmpfs",
          "/var/lib/postgresql/data:rw,size=256m",
          "--memory",
          "512m",
          "--cpus",
          "1",
          "--env",
          "POSTGRES_USER=mp_b2ba_verify",
          "--env",
          "POSTGRES_DB=mp_b2ba_bootstrap",
          "--env",
          "POSTGRES_PASSWORD",
          "--health-cmd",
          "pg_isready -h 127.0.0.1 -U mp_b2ba_verify -d mp_b2ba_bootstrap",
          "--health-interval",
          "1s",
          "--health-timeout",
          "2s",
          "--health-retries",
          "20",
          POSTGRES_IMAGE,
        ],
        password,
      )
    ).trim();
    if (!/^[0-9a-f]{64}$/.test(id)) throw new Error("B2BA_INVALID_PROVISION_RESULT");
    const info = parseDockerJson<
      Array<{ NetworkSettings: { Ports: Record<string, Array<{ HostPort: string }>> } }>
    >(await docker.run("inspect", ["inspect", id]), "inspect")[0];
    target = {
      containerId: id,
      port: Number(info.NetworkSettings.Ports["5432/tcp"][0].HostPort),
      user: "mp_b2ba_verify",
      password,
      database: "mp_b2ba_bootstrap",
      runId,
      ci: false,
      dockerEndpoint: endpoint,
    };
  }
  await inspectTarget(target);
  if (abort.signal.aborted) throw new Error("B2BA_INTERRUPTED");
  console.info(
    JSON.stringify({
      event: "postgres_target_verified",
      containerId: target.containerId,
      containerName: ci ? "ci-service" : containerName,
      endpoint: "verified-local",
      image: POSTGRES_IMAGE,
      host: "127.0.0.1",
      port: target.port,
      storage: "tmpfs-256MiB",
    }),
  );
  if (process.argv.slice(2).includes("--fail-after-provision"))
    throw new Error("B2BA_SYNTHETIC_LAUNCH_FAILURE");
  const testsStartedAt = performance.now();
  const remaining = TOTAL_MS - (performance.now() - launchedAt) - 45_000;
  if (remaining <= 0) throw new Error("B2BA_LAUNCH_BUDGET_EXHAUSTED");
  const result = await runOwnedNode(
    [
      fileURLToPath(new URL("../../../node_modules/vitest/vitest.mjs", import.meta.url)),
      "run",
      "--config",
      "vitest.postgres.config.ts",
    ],
    {
      workMs: Math.min(120_000, Math.floor(remaining)),
      signal: abort.signal,
      env: {
        ...toolEnvironment(),
        GITHUB_ACTIONS: ci ? "true" : "false",
        DATABASE_URL: "",
        ROBINHOOD_RPC_URL: "",
        MP_PG_VERIFIED_TARGET: JSON.stringify(target),
      },
      onOutput: (text) => process.stdout.write(text),
    },
  );
  process.exitCode = result.code === 0 && result.treeClean ? 0 : 1;
  console.info(JSON.stringify({ event: "verification_process_result", ...result }));
  if (!result.treeClean) console.error("B2BA_PROCESS_TREE_CLEANUP_UNCERTAIN");
  const snapshot = (
    await docker.run("stats", [
      "stats",
      "--no-stream",
      "--format",
      "{{.MemUsage}}|{{.CPUPerc}}|{{.PIDs}}",
      target.containerId,
    ])
  )
    .trim()
    .split("|");
  console.info(
    JSON.stringify({
      event: "postgres_resource_sample",
      phase: "after_suite_not_peak",
      memory: snapshot[0],
      cpu: snapshot[1],
      pids: snapshot[2],
      childMs: Math.round(performance.now() - testsStartedAt),
      elapsedMs: Math.round(performance.now() - launchedAt),
      limits: { memoryMiB: 512, cpus: 1, tmpfsMiB: 256 },
    }),
  );
} catch (error) {
  const known = new Set([
    "B2BA_CONTAINER_MISMATCH",
    "B2BA_INVALID_TARGET",
    "B2BA_WRONG_SERVER_VERSION",
    "B2BA_LOCAL_DOCKER_ENDPOINT_REQUIRED",
    "B2BA_DOCKER_CONFIGURATION_CONFLICT",
    "B2BA_INVALID_DOCKER_CONTEXT",
    "B2BA_SYNTHETIC_LAUNCH_FAILURE",
    "B2BA_INTERRUPTED",
    "B2BA_DISPOSABLE_STORAGE_REQUIRED",
  ]);
  console.error(
    error instanceof DockerFailure || (error instanceof Error && known.has(error.message))
      ? error.message
      : "B2BA_VERIFICATION_FAILED",
  );
  process.exitCode = 1;
} finally {
  if (!ci && provisioningAttempted && docker) {
    const cleanup = await cleanupOwned(docker, containerName, runId, POSTGRES_IMAGE);
    console.info(
      JSON.stringify({
        event: "postgres_container_cleanup",
        ...cleanup,
        totalMs: Math.round(performance.now() - launchedAt),
      }),
    );
    if (cleanup.state === "uncertain") {
      console.error(`B2BA_CONTAINER_CLEANUP_UNCERTAIN ${containerName}`);
      process.exitCode = 1;
    }
  }
  process.removeListener("SIGINT", interrupt);
  process.removeListener("SIGTERM", interrupt);
}
