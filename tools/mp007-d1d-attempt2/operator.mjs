// Explicit attempt-two entry point. Recovery is separately gated; provisioning/removal are plan-only.
// Use tsx; imports are inert until main is called with an explicit action.
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import path from "node:path";
import {
  captureInventory,
  inventoryDigest,
  provisioningRecipe,
  writeNewEvidence,
  requirePrivatePath,
  readAcceptedBaseline,
  requireProtectedInventory,
  consumeAction,
} from "../../packages/db/test/metadataPortableD1Attempt2Operator.ts";
import {
  readBoundedFile,
  verifyTarget,
  EXECUTION_PHRASE,
} from "../../packages/db/test/metadataPortableD1Support.ts";
import { verifyPreparedTarget } from "../../packages/db/test/metadataPortableD1PreparedVerifier.ts";
import { auditAttempt2 } from "../../packages/db/test/metadataPortableD1Attempt2Audit.ts";
import {
  executePreparedOnce,
  requireReviewedSources,
} from "../../packages/db/test/metadataPortableD1Attempt2Execution.ts";
import { recoverOwnedPreparedOnce } from "../../packages/db/test/metadataPortableD1Attempt2Recovery.ts";

export async function main(args) {
  const [action, filename, expectedHash, manifestFile, grantFile, markerFile, outputFile] = args;
  if (action === "recover" && args.length === 7) {
    // recover <manifest> <review-file> <review-sha> <source-pins-file> <marker> <output>
    for (const file of [filename, expectedHash, grantFile]) await requirePrivatePath(file);
    const target = JSON.parse(await readBoundedFile(filename, 16384));
    await recoverOwnedPreparedOnce({
      target,
      manifestFile: filename,
      reviewFile: expectedHash,
      reviewSha256: manifestFile,
      sourcePins: JSON.parse(await readBoundedFile(grantFile, 16384)),
      markerFile,
      outputFile,
    });
    return;
  }
  if (action === "recipe" && args.length === 2) {
    console.info(JSON.stringify(provisioningRecipe(filename)));
    return;
  }
  if (action === "inventory" && args.length === 2) {
    // Captures a PRIVATE candidate; never accepts it or replaces any baseline.
    await requirePrivatePath(path.dirname(filename));
    const before = await captureInventory(),
      after = await captureInventory();
    requireProtectedInventory(before, after);
    await writeNewEvidence(filename, {
      status: "CANDIDATE_NOT_ACCEPTED",
      capturedAt: new Date().toISOString(),
      inventory: before,
      digest: inventoryDigest(before),
    });
    console.info(
      JSON.stringify({
        event: "d1d_attempt2_inventory_candidate",
        digest: inventoryDigest(before),
        containers: before.containers.length,
        volumes: before.volumes.length,
        networks: before.networks.length,
        accepted: false,
      }),
    );
    return;
  }
  if (!["preflight", "audit", "execute"].includes(action) || args.length !== 7)
    throw new Error("D1_A2_ACTION_NOT_AVAILABLE");
  await requirePrivatePath(filename);
  const baseline = await readAcceptedBaseline(filename, expectedHash);
  for (const file of [manifestFile, grantFile]) await requirePrivatePath(file);
  await requirePrivatePath(path.dirname(markerFile));
  await requirePrivatePath(path.dirname(outputFile));
  const raw = await readBoundedFile(manifestFile, 16384),
    input = JSON.parse(raw);
  if (input.kind !== "docker" || input.storage?.profile !== "prepared-persistent-v1")
    throw new Error("D1_A2_MANIFEST_REQUIRED");
  await requirePrivatePath(input.storage.capacity.approvalFile);
  await requirePrivatePath(input.storage.creationReceiptFile);
  const grant = JSON.parse(await readBoundedFile(grantFile, 4096));
  await requireReviewedSources(grant.sourcePins);
  if (action === "execute") {
    await executePreparedOnce({
      target: input,
      manifestFile,
      baseline: baseline.inventory,
      grant,
      markerFile,
      outputFile,
      preflight: grant.preflight,
      sourcePins: grant.sourcePins,
    });
    return;
  }
  const grantAction = action === "audit" ? "recovery-readonly" : "preflight";
  // Consume authorization BEFORE the first SQL-capable helper; a failed call is never retried.
  await consumeAction(markerFile, grant, grantAction, input.target, input.storage);
  const target = await verifyTarget(input, {
    group: "prepared",
    phrase: EXECUTION_PHRASE,
    resolvePrepared: true,
  });
  requireProtectedInventory(
    baseline.inventory,
    await captureInventory(),
    target.target,
    target.storage,
  );
  let receipt, observedAt;
  try {
    receipt =
      action === "preflight"
        ? await verifyPreparedTarget(["--target-file", manifestFile])
        : await auditAttempt2(target, grant.expectedPrepared);
    observedAt = new Date().toISOString();
    await verifyTarget(input, {
      group: "prepared",
      phrase: EXECUTION_PHRASE,
      resolvePrepared: true,
    });
    await requireReviewedSources(grant.sourcePins);
    requireProtectedInventory(
      baseline.inventory,
      await captureInventory(),
      target.target,
      target.storage,
    );
    if (
      createHash("sha256")
        .update(await readBoundedFile(manifestFile, 16384))
        .digest("hex") !== createHash("sha256").update(raw).digest("hex")
    )
      throw new Error("D1_A2_MANIFEST_CHANGED");
    await writeNewEvidence(outputFile, {
      status: "PASS_PENDING_REVIEW",
      action,
      completedAt: observedAt,
      recordedAt: new Date().toISOString(),
      receipt,
    });
  } catch {
    await writeNewEvidence(outputFile, {
      status: "INCONCLUSIVE_RETAIN_CONTAINER_AND_VOLUME",
      action,
      retry: false,
      cleanup: false,
    });
    throw new Error("D1_A2_OPERATOR_INCONCLUSIVE");
  }
  console.info(
    JSON.stringify({
      event: "d1d_attempt2_operator_receipt",
      action,
      status: "PASS_PENDING_REVIEW",
    }),
  );
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  void main(process.argv.slice(2)).catch(() => {
    console.error("D1_A2_OPERATOR_STOP_RETAIN_RESOURCES");
    process.exitCode = 1;
  });
