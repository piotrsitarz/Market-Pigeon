// Attempt-two offline plan / private inventory entry. Importing performs no I/O.
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  captureInventory,
  inventoryDigest,
  writeNewEvidence,
  requirePrivatePath,
  requireProtectedInventory,
} from "../../packages/db/test/metadataPortableD1Attempt2Operator.ts";
import { completeProvisioningPlan } from "../../packages/db/test/metadataPortableD1Attempt2Provisioning.ts";

export async function main(args) {
  const [action, filename] = args;
  // No existing SQL-capable action may bypass the missing reviewed provider.
  // Linux namespace, containerd snapshot attribution and Windows sub-second cadence
  // must be established separately; no WSL start or filesystem guessing is supplied.
  if (["recover", "preflight", "execute", "audit"].includes(action))
    throw new Error("D1_A2_REVIEWED_STORAGE_PROVIDER_REQUIRED");
  if (action === "recipe" && args.length === 2) {
    console.info(JSON.stringify(completeProvisioningPlan(filename)));
    return;
  }
  if (action !== "inventory" || args.length !== 2) throw new Error("D1_A2_ACTION_NOT_AVAILABLE");
  // Captures a PRIVATE candidate; never accepts it or replaces an existing baseline.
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
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  void main(process.argv.slice(2)).catch(() => {
    console.error("D1_A2_OPERATOR_STOP_RETAIN_RESOURCES");
    process.exitCode = 1;
  });
