// Pure recipe only. This module contains NO Docker/native dispatch or SQL boundary.
import { provisioningRecipe } from "./metadataPortableD1Attempt2Operator.js";
import { PREPARED_TARGET_SETTINGS } from "./metadataPortableD1PreparedVerifier.js";
import { STORAGE_POLICY } from "./metadataPortableD1Attempt2Capacity.js";

export function completeProvisioningPlan(nonce: string) {
  const base = provisioningRecipe(nonce);
  const postgres = [
    "postgres",
    ...Object.entries(PREPARED_TARGET_SETTINGS)
      // Only the independent verifier/auditor sessions are read-only.
      .filter(([name]) => name !== "default_transaction_read_only")
      .flatMap(([name, value]) => ["-c", `${name}=${value}`]),
  ];
  return {
    ...base,
    capacityPolicy: STORAGE_POLICY,
    storageExceptionApproved: false,
    provisioningAuthorized: false,
    container: [
      "run",
      "--detach",
      "--pull",
      "never",
      "--restart",
      "no",
      "--name",
      `mp-b2ba-${nonce}`,
      "--label",
      `market-pigeon.b2ba=${nonce}`,
      "--label",
      "market-pigeon.purpose=mp007-d1d-prepared",
      "--label",
      "market-pigeon.attempt=2",
      "--network",
      "bridge",
      "--publish",
      "127.0.0.1::5432",
      ...base.mount,
      "--memory",
      "512m",
      "--memory-swap",
      "512m",
      "--cpus",
      "1",
      "--pids-limit",
      "64",
      "--log-driver",
      "local",
      "--log-opt",
      "max-size=1m",
      "--log-opt",
      "max-file=1",
      "--log-opt",
      "compress=false",
      "--env",
      "POSTGRES_USER=mp_b2ba_verify",
      "--env",
      "POSTGRES_DB=mp_b2ba_bootstrap",
      "--env",
      "POSTGRES_PASSWORD",
      "--env",
      "POSTGRES_INITDB_ARGS=--auth-local=scram-sha-256 --auth-host=scram-sha-256",
      "--health-cmd",
      "pg_isready -U mp_b2ba_verify -d mp_b2ba_bootstrap",
      "--health-interval",
      "1s",
      "--health-timeout",
      "1s",
      "--health-retries",
      "5",
      base.image,
      ...postgres,
    ],
    secretDelivery:
      "Fresh random POSTGRES_PASSWORD injected into the one subprocess environment; never an argument, printed recipe or committed file.",
    steps: [
      "Review source pins, read-only Linux namespace and Windows VHDX/filesystem mapping, private paths and exclusive operator control; verify the pinned image is already cached. No pull/start/repair fallback.",
      "Capture two complete bounded inventories and independently accept a new baseline/hash; preserve all historical baselines and forbid retired IDs/system identity/credentials.",
      "Start an admitted before-create monitor: exact absence and 4 GiB on both layers, inode reserve, 256 MiB PGDATA threshold. A monitor/namespace/cadence gap denies dispatch.",
      "After separate exception and creation approval, create-new and fsync a private nonce/baseline/source-bound 35-second marker before either dispatch. Authorize at most one volume and one container; never retry an unknown result.",
      "Create only the exact named volume, capture its inspect fingerprint and compare the full protected inventory delta before permitting container dispatch. A reused name or extra resource consumes the attempt.",
      "Inject fresh credentials, create only the pinned container using the exact recipe. Capture returned full ID and creation/start evidence; independently attribute PGDATA, writable snapshot and all local log files. No anonymous/extra mounts.",
      "Continue initialization monitoring with receipt-bound resource transitions inside the original creation deadline; no automatic WSL/Docker starts. Preserve receipts even if initialization or health fails.",
      "Independently attest complete command/environment, exact image, mounts, exclusive attachment, lifecycle, volume and PostgreSQL system identity; fsync a creation receipt bound to the marker and accepted baseline. Never rewrite it.",
      "Under separate read-only preflight authorization, monitor the complete window, require the five SELECTs/22 settings, SCRAM rejection, pristine census and exact system identity. PASS does not authorize PD1-08.",
      "Every later window re-admits monitoring under its own one-shot grant and original deadline. Only a separately authorized proof-owned process tree may be contained. Hand off attended retained resources explicitly before ending a healthy monitor; missing handoff means STOP.",
      "Unknown SQL/PREPARE/rollback, retained prepared work, lifecycle/source drift, threshold violation or missing cleanup evidence: consume authority, preserve exact resources and evidence, deny retry/cleanup. Restart, recovery and destruction each need separate review and authorization.",
    ],
    runtimeReady: false,
  } as const;
}
