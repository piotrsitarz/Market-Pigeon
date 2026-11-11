// No executable default. Explicit operator grant + fresh preflight + pins + marker.
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { open } from "node:fs/promises";
import { toolEnvironment } from "./dockerTestSupport.js";
import { runOwnedNode } from "./ownedProcess.js";
import {
  EXECUTION_PHRASE,
  readBoundedFile,
  requireD1,
  verifyTarget,
  type Target,
  within,
} from "./metadataPortableD1Support.js";
import {
  captureInventory,
  consumeAction,
  requireActionGrant,
  requirePrivatePath,
  requireProtectedInventory,
  writeNewEvidence,
  sampleAttempt2Resources,
  type ActionGrant,
  type Inventory,
  requireBoundCreationReceipt,
} from "./metadataPortableD1Attempt2Operator.js";
import { fingerprint, type PersistentStorage } from "./metadataPortableD1Persistent.js";
import { type TestTarget } from "./postgresHarness.js";
import { auditAttempt2 } from "./metadataPortableD1Attempt2Audit.js";
import { type StorageMonitor, type RetentionHandoff } from "./metadataPortableD1Attempt2Monitor.js";

export const ATTEMPT2_SOURCE_FILES = [
  "packages/db/test/metadataPortableD1Attempt2Capacity.ts",
  "packages/db/test/metadataPortableD1Attempt2Monitor.ts",
  "packages/db/test/metadataPortableD1Attempt2Provisioning.ts",
  "tools/mp007-d1d-attempt2/measure-windows.ps1",
  "docs/operations/MP-007-D1-D-ATTEMPT-2-OFFLINE-SAFETY-CLOSURE.md",
  "packages/db/test/metadataPortableD1Support.ts",
  "packages/db/test/metadataPortableD1Persistent.ts",
  "packages/db/test/metadataPortableD1Native.ts",
  "packages/db/test/metadataPortableD1ResolutionAudit.ts",
  "packages/db/test/metadataPortableD1Attempt2Audit.ts",
  "packages/db/test/metadataPortableD1Attempt2Operator.ts",
  "packages/db/test/metadataPortableD1Attempt2Execution.ts",
  "packages/db/test/metadataPortableD1Attempt2Recovery.ts",
  "packages/db/test/metadataPortableD1PreparedVerifier.ts",
  "packages/db/test/metadataPortableD1.prepared.d1.ts",
  "packages/db/test/runMetadataPortableD1.ts",
  "packages/db/vitest.portable-d1.config.ts",
  "packages/db/test/dockerTestSupport.ts",
  "packages/db/test/postgresHarness.ts",
  "packages/db/package.json",
  "packages/db/tsconfig.test.json",
  "packages/db/tsconfig.json",
  "tsconfig.base.json",
  "packages/db/test/ownedProcess.ts",
  "packages/db/test/windowsProcessJob.ps1",
  "tools/mp007-d1d-attempt2/operator.mjs",
  "docs/operations/MP-007-D1-D-ATTEMPT-2-PERSISTENT-PREPARATION.md",
] as const;
export async function requireReviewedSources(pins: Record<string, string>) {
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  requireD1(
    Object.keys(pins).sort().join(",") === [...ATTEMPT2_SOURCE_FILES].sort().join(","),
    "D1_A2_SOURCE_PINS_REQUIRED",
  );
  for (const name of ATTEMPT2_SOURCE_FILES) {
    requireD1(/^[0-9a-f]{64}$/.test(pins[name]), "D1_A2_SOURCE_PINS_REQUIRED");
    const file = await open(path.join(root, name), "r");
    try {
      requireD1((await file.stat()).size <= 262_144, "D1_A2_REVIEWED_SOURCE_CHANGED");
      const buffer = Buffer.alloc(262_145);
      let total = 0;
      for (let attempt = 0; attempt < 32 && total < buffer.length; attempt++) {
        const r = await file.read(buffer, total, Math.min(65_536, buffer.length - total), total);
        if (!r.bytesRead) break;
        total += r.bytesRead;
      }
      requireD1(
        total <= 262_144 &&
          (await file.stat()).size === total &&
          createHash("sha256").update(buffer.subarray(0, total)).digest("hex") === pins[name],
        "D1_A2_REVIEWED_SOURCE_CHANGED",
      );
    } finally {
      await file.close();
    }
  }
}
type Preflight = {
  completedAt: string;
  receipt: {
    event: string;
    containerId: string;
    runId: string;
    systemIdentifier: string;
    sqlDispatches: number;
    readOnly: boolean;
    fixtureInstalled: boolean;
  };
};
export function requireFreshPreflight(target: Target, preflight: Preflight, now = Date.now()) {
  requireD1(
    target.kind === "docker" &&
      target.storage &&
      Number.isFinite(Date.parse(preflight.completedAt)) &&
      Date.parse(preflight.completedAt) <= now &&
      now - Date.parse(preflight.completedAt) <= 60_000 &&
      preflight.receipt.event === "d1d_readonly_preflight_passed" &&
      preflight.receipt.containerId === target.target.containerId &&
      preflight.receipt.runId === target.target.runId &&
      preflight.receipt.systemIdentifier === target.storage.systemIdentifier &&
      preflight.receipt.sqlDispatches === 5 &&
      preflight.receipt.readOnly === true &&
      preflight.receipt.fixtureInstalled === false,
    "D1_A2_FRESH_PREFLIGHT_REQUIRED",
  );
}
const dependencies = {
  sampleAttempt2Resources,
  verifyTarget,
  captureInventory,
  runOwnedNode,
  auditAttempt2,
  requireReviewedSources,
  consumeAction,
  writeNewEvidence,
  requirePrivatePath,
  readBoundedFile,
  requireBoundCreationReceipt,
};
type ExecutionInput = {
  target: Target;
  manifestFile: string;
  baseline: Inventory;
  grant: ActionGrant;
  markerFile: string;
  outputFile: string;
  preflight: Preflight;
  sourcePins: Record<string, string>;
  creation?: { markerFile: string; markerSha256: string; acceptedBaselineSha256: string };
  monitor?: Pick<
    StorageMonitor,
    "start" | "assertHealthy" | "signal" | "finish" | "fail" | "requireExecutionBinding"
  >;
  handoff?: () => Promise<RetentionHandoff>;
};
export function executionStorageLifecycle(target: TestTarget, storage: PersistentStorage) {
  return fingerprint({
    daemonId: storage.daemonId,
    containerId: target.containerId,
    nonce: target.runId,
    volumeName: storage.volumeName,
    volumeFingerprint: storage.volumeFingerprint,
    containerFingerprint: storage.containerFingerprint,
    systemIdentifier: storage.systemIdentifier,
    containerCreatedAt: storage.containerCreatedAt,
    volumeCreatedAt: storage.volumeCreatedAt,
    startedAt: storage.startedAt,
  });
}
export async function executePreparedOnce(input: ExecutionInput, deps = dependencies) {
  const deadline = Date.now() + 240_000;
  requireD1(input.monitor && input.creation && input.handoff, "D1_A2_MONITORED_WINDOW_REQUIRED");
  requireD1(input.target.kind === "docker" && input.target.storage, "D1_A2_EXECUTION_TARGET");
  input.monitor.requireExecutionBinding({
    daemonId: input.target.storage.daemonId,
    nonce: input.target.target.runId,
    volumeName: input.target.storage.volumeName,
    lifecycle: executionStorageLifecycle(input.target.target, input.target.storage),
  });
  await deps.requireReviewedSources(input.sourcePins);
  await deps.requirePrivatePath(input.creation.markerFile);
  await deps.requirePrivatePath(input.target.storage.creationReceiptFile);
  deps.requireBoundCreationReceipt({
    raw: await deps.readBoundedFile(input.target.storage.creationReceiptFile, 16_384),
    marker: await deps.readBoundedFile(input.creation.markerFile, 4096),
    markerSha256: input.creation.markerSha256,
    acceptedBaselineSha256: input.creation.acceptedBaselineSha256,
    sourcePinsSha256: fingerprint(input.sourcePins),
    target: input.target.target,
    storage: input.target.storage,
    baseline: input.baseline,
  });
  try {
    await input.monitor.start();
    return await executePreparedWork(input, deps, deadline);
  } catch (error) {
    input.monitor.fail("EXECUTION_OR_HANDOFF_UNCERTAIN");
    throw error;
  }
}
async function executePreparedWork(
  input: ExecutionInput,
  deps = dependencies,
  deadline = Date.now() + 240_000,
) {
  requireFreshPreflight(input.target, input.preflight);
  requireD1(input.target.kind === "docker" && input.target.storage, "D1_A2_EXECUTION_TARGET");
  await deps.requireReviewedSources(input.sourcePins);
  await deps.requirePrivatePath(input.manifestFile);
  await deps.requirePrivatePath(input.target.storage.capacity.approvalFile);
  await deps.requirePrivatePath(input.target.storage.creationReceiptFile);
  await deps.requirePrivatePath(path.dirname(input.markerFile));
  await deps.requirePrivatePath(path.dirname(input.outputFile));
  const raw = await deps.readBoundedFile(input.manifestFile, 16_384);
  requireD1(fingerprint(JSON.parse(raw)) === fingerprint(input.target), "D1_A2_MANIFEST_CHANGED");
  const target = await deps.verifyTarget(
    input.target,
    {
      group: "prepared",
      phrase: EXECUTION_PHRASE,
      resolvePrepared: true,
    },
    Math.min(deadline, Date.now() + 45_000),
  );
  requireD1(target.kind === "docker" && target.storage, "D1_A2_EXECUTION_TARGET");
  input.monitor!.assertHealthy();
  requireProtectedInventory(
    input.baseline,
    await deps.captureInventory(undefined, Math.min(deadline, Date.now() + 35_000)),
    target.target,
    target.storage,
  );
  const beforeResources = await deps.sampleAttempt2Resources(target.target, undefined, deadline);
  input.monitor!.assertHealthy();
  requireFreshPreflight(target, input.preflight);
  await deps.consumeAction(input.markerFile, input.grant, "execute", target.target, target.storage);
  // Reserve bounded post-run verification and owned-tree containment inside 240 s.
  const workMs = Math.min(120_000, deadline - Date.now() - 105_000);
  requireD1(workMs > 0, "D1_A2_EXECUTION_DEADLINE");
  const abort = new AbortController();
  const stop = () => abort.abort();
  input.monitor!.signal.addEventListener("abort", stop, { once: true });
  if (input.monitor!.signal.aborted) abort.abort();
  let captured = "",
    bytes = 0;
  const record: Record<string, unknown> = {
    event: "d1d_attempt2_single_prepared_execution",
    status: "INCONCLUSIVE_RETAIN_CONTAINER_AND_VOLUME",
    containerId: target.target.containerId,
    volumeName: target.storage.volumeName,
    sourcePins: input.sourcePins,
    automaticRetry: false,
    startedAt: new Date().toISOString(),
    beforeResources,
  };
  try {
    const require = createRequire(import.meta.url);
    requireActionGrant(input.grant, "execute", target.target, target.storage);
    requireFreshPreflight(target, input.preflight);
    input.monitor!.assertHealthy();
    const result = await deps.runOwnedNode(
      [
        require.resolve("tsx/cli"),
        "--tsconfig",
        fileURLToPath(new URL("../tsconfig.test.json", import.meta.url)),
        fileURLToPath(new URL("./runMetadataPortableD1.ts", import.meta.url)),
        "--group",
        "prepared",
        "--target-file",
        input.manifestFile,
        "--execute",
        EXECUTION_PHRASE,
        "--resolve-owned-prepared",
        "yes",
      ],
      {
        env: toolEnvironment(),
        workMs,
        graceMs: 500,
        forceMs: 2000,
        signal: abort.signal,
        onOutput: (text) => {
          bytes += Buffer.byteLength(text);
          if (bytes > 131_072) {
            abort.abort();
            return;
          }
          captured += text.split(target.target.password).join("[REDACTED]");
        },
      },
    );
    record.launcher = result;
    record.output = captured;
    record.capturedBytes = bytes;
    requireD1(
      result.code === 0 &&
        result.treeClean === true &&
        !result.timedOut &&
        !result.forced &&
        bytes <= 131_072,
      "D1_A2_PROOF_INCONCLUSIVE",
    );
    input.monitor!.assertHealthy();
    record.audit = await deps.auditAttempt2(target, undefined, deadline);
    input.monitor!.assertHealthy();
    record.afterResources = await deps.sampleAttempt2Resources(target.target, undefined, deadline);
    // Re-inspect lifecycle, capacity and global attachment after the run, not just inventory names.
    await deps.verifyTarget(
      input.target,
      {
        group: "prepared",
        phrase: EXECUTION_PHRASE,
        resolvePrepared: true,
      },
      Math.min(deadline, Date.now() + 45_000),
    );
    requireProtectedInventory(
      input.baseline,
      await deps.captureInventory(undefined, Math.min(deadline, Date.now() + 35_000)),
      target.target,
      target.storage,
    );
    await deps.requireReviewedSources(input.sourcePins);
    requireD1(Date.now() < deadline, "D1_A2_EXECUTION_DEADLINE");
    requireD1(
      (await deps.readBoundedFile(input.manifestFile, 16384)) === raw,
      "D1_A2_MANIFEST_CHANGED",
    );
    input.monitor!.assertHealthy();
    const handoff = await within(input.handoff!(), Math.max(0, deadline - Date.now()), () =>
      input.monitor!.fail("HANDOFF_DEADLINE"),
    );
    record.monitoring = input.monitor!.finish(handoff);
    requireD1(
      (record.monitoring as { status: string }).status === "COMPLETE_PENDING_REVIEW",
      "D1_A2_STORAGE_HANDOFF_REQUIRED",
    );
    requireD1(Date.now() < deadline, "D1_A2_EXECUTION_DEADLINE");
    record.status = "PASS_PENDING_INDEPENDENT_EVIDENCE_REVIEW";
  } finally {
    input.monitor!.signal.removeEventListener("abort", stop);
    record.output = captured;
    record.capturedBytes = bytes;
    record.completedAt = new Date().toISOString();
    // No resource cleanup in any path. A failed/ambiguous execution consumes its marker.
    await deps.writeNewEvidence(input.outputFile, record);
  }
  return { status: record.status, cleanupDispatched: false, retries: 0 };
}
