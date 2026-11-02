// Separately authorized recovery only. Never starts a container, reruns PD1-08 or drops fixtures.
import { createHash } from "node:crypto";
import pg from "pg";
import path from "node:path";
import { open } from "node:fs/promises";
import {
  baseConfig,
  authorize,
  EXECUTION_PHRASE,
  preparedControl,
  readBoundedFile,
  requireD1,
  requirePreparedCensus,
  requirePreparedCommand,
  PREPARED_CENSUS_SQL,
  validateTarget,
  within,
  type PreparedIdentity,
  type Target,
} from "./metadataPortableD1Support.js";
import {
  fingerprint,
  inspectPersistentTarget,
  requireCapacityApproval,
  requireCreationReceipt,
} from "./metadataPortableD1Persistent.js";
import {
  consumeAction,
  requireActionGrant,
  requirePrivatePath,
  inventoryDigest,
  captureInventory,
  writeNewEvidence,
  type ActionGrant,
} from "./metadataPortableD1Attempt2Operator.js";
import { requireReviewedSources } from "./metadataPortableD1Attempt2Execution.js";
import {
  PREPARED_HOLDER_AUDIT_SQL,
  requireHolderAudit,
} from "./metadataPortableD1Attempt2Audit.js";
import { boundedNative } from "./metadataPortableD1Native.js";
import {
  RESOLUTION_AUDIT_SQL,
  requireResolutionAudit,
  requireRetainedSnapshot,
  resolutionAuditIdentity,
} from "./metadataPortableD1ResolutionAudit.js";

export type RecoveryReview = {
  grant: ActionGrant;
  prepared: PreparedIdentity;
  baselineControlSha256: string;
  acknowledgedPrepareReceiptFile: string;
  acknowledgedPrepareReceiptSha256: string;
  originalManifestSha256: string;
  reviewedInventorySha256: string;
  startedAt: string;
  restarts: number;
  capacityApprovalFile: string;
  capacityApprovalSha256: string;
};
export function requirePriorPrepareEvidence(raw: string, review: RecoveryReview, target: Target) {
  requireD1(
    target.kind === "docker" &&
      target.storage &&
      createHash("sha256").update(raw).digest("hex") === review.acknowledgedPrepareReceiptSha256,
    "D1_A2_PRIOR_PREPARE_EVIDENCE",
  );
  const record = JSON.parse(raw) as {
    event?: string;
    containerId?: string;
    volumeName?: string;
    output?: unknown;
  };
  requireD1(
    record.event === "d1d_attempt2_single_prepared_execution" &&
      record.containerId === target.target.containerId &&
      record.volumeName === target.storage.volumeName &&
      typeof record.output === "string",
    "D1_A2_PRIOR_PREPARE_EVIDENCE",
  );
  const frames: { id: string; details: Record<string, unknown> }[] = [];
  for (const line of record.output.split(/\r?\n/)) {
    try {
      const row = JSON.parse(line);
      if (row.event === "portable_d1_evidence") frames.push(row);
    } catch {
      /* Ordinary runner output is not evidence. */
    }
  }
  const identity = frames.filter((f) => f.id === "PD1-08-prepared-identity"),
    baseline = frames.filter((f) => f.id === "PD1-08-baseline");
  requireD1(
    identity.length === 1 &&
      baseline.length === 1 &&
      baseline[0].details.controlSha256 === review.baselineControlSha256 &&
      Number.isSafeInteger(identity[0].details.originatingPid) &&
      (identity[0].details.originatingPid as number) > 0 &&
      ["gid", "owner", "database", "xid", "prepared_at"].every(
        (k) => identity[0].details[k] === review.prepared[k as keyof PreparedIdentity],
      ),
    "D1_A2_PRIOR_PREPARE_EVIDENCE",
  );
}
async function readPriorReceipt(filename: string) {
  await requirePrivatePath(filename);
  const file = await open(filename, "r");
  try {
    requireD1((await file.stat()).size <= 1_048_576, "D1_A2_PRIOR_PREPARE_EVIDENCE");
    const buffer = Buffer.alloc(1_048_577);
    let total = 0;
    for (let n = 0; n < 32; n++) {
      const r = await file.read(buffer, total, Math.min(65_536, buffer.length - total), total);
      if (!r.bytesRead) break;
      total += r.bytesRead;
    }
    requireD1(
      total <= 1_048_576 && (await file.stat()).size === total,
      "D1_A2_PRIOR_PREPARE_EVIDENCE",
    );
    return buffer.subarray(0, total).toString("utf8");
  } finally {
    await file.close();
  }
}
export function requireRecoveryReview(review: RecoveryReview, target: Target) {
  requireD1(target.kind === "docker" && target.storage, "D1_A2_RECOVERY_TARGET");
  requireActionGrant(review.grant, "rollback-owned", target.target, target.storage);
  requirePreparedCensus({ rowCount: 1, rows: [review.prepared] }, review.prepared);
  requireD1(
    [
      review.baselineControlSha256,
      review.acknowledgedPrepareReceiptSha256,
      review.originalManifestSha256,
      review.reviewedInventorySha256,
      review.capacityApprovalSha256,
    ].every((v) => typeof v === "string" && /^[0-9a-f]{64}$/.test(v)) &&
      typeof review.startedAt === "string" &&
      Number.isFinite(Date.parse(review.startedAt)) &&
      Number.isSafeInteger(review.restarts) &&
      review.restarts >= 0,
    "D1_A2_RECOVERY_REVIEW_REQUIRED",
  );
}
export async function recoverOwnedPreparedOnce(input: {
  target: Target;
  manifestFile: string;
  reviewFile: string;
  reviewSha256: string;
  markerFile: string;
  outputFile: string;
  sourcePins: Record<string, string>;
}) {
  const runDeadline = Date.now() + 210_000;
  authorize({ group: "prepared", phrase: EXECUTION_PHRASE, resolvePrepared: true });
  const target = validateTarget(input.target);
  requireD1(target.kind === "docker" && target.storage, "D1_A2_RECOVERY_TARGET");
  await requireReviewedSources(input.sourcePins);
  await requirePrivatePath(path.dirname(input.markerFile));
  await requirePrivatePath(path.dirname(input.outputFile));
  for (const filename of [input.manifestFile, input.reviewFile, target.storage.creationReceiptFile])
    await requirePrivatePath(filename);
  const original = await readBoundedFile(input.manifestFile, 16_384),
    rawReview = await readBoundedFile(input.reviewFile, 16_384);
  requireD1(
    fingerprint(JSON.parse(original)) === fingerprint(target) &&
      createHash("sha256").update(rawReview).digest("hex") === input.reviewSha256,
    "D1_A2_RECOVERY_REVIEW_REQUIRED",
  );
  const review = JSON.parse(rawReview) as RecoveryReview;
  requireRecoveryReview(review, target);
  requirePriorPrepareEvidence(
    await readPriorReceipt(review.acknowledgedPrepareReceiptFile),
    review,
    target,
  );
  requireD1(
    createHash("sha256").update(original).digest("hex") === review.originalManifestSha256,
    "D1_A2_MANIFEST_CHANGED",
  );
  requireCreationReceipt(
    await readBoundedFile(target.storage.creationReceiptFile, 16_384),
    target.storage,
    target.target,
  );
  await requirePrivatePath(review.capacityApprovalFile);
  const effective = {
    ...target.storage,
    startedAt: review.startedAt,
    capacity: {
      approvalFile: review.capacityApprovalFile,
      approvalSha256: review.capacityApprovalSha256,
    },
  };
  requireCapacityApproval(
    await readBoundedFile(review.capacityApprovalFile, 4096),
    effective,
    target.target.runId,
  );
  // Review binds the complete current inventory after lifecycle drift. No baseline is rewritten.
  requireD1(
    inventoryDigest(
      await captureInventory(undefined, Math.min(runDeadline, Date.now() + 35_000)),
    ) === review.reviewedInventorySha256,
    "D1_A2_RECOVERY_INVENTORY_DRIFT",
  );
  await inspectPersistentTarget(
    target.target,
    effective,
    review.restarts,
    Math.min(runDeadline, Date.now() + 35_000),
  );
  const control = await boundedNative({
    file: "docker",
    args: [
      "--host",
      target.target.dockerEndpoint,
      "exec",
      target.target.containerId,
      "env",
      "LC_ALL=C",
      "pg_controldata",
      "/var/lib/postgresql/data",
    ],
    deadline: runDeadline,
    maxBytes: 16_384,
  });
  requireD1(
    control.match(/Database system identifier:\s+(\d{10,20})/)?.[1] ===
      target.storage.systemIdentifier,
    "D1_A2_RECOVERY_SYSTEM_MISMATCH",
  );
  await consumeAction(
    input.markerFile,
    review.grant,
    "rollback-owned",
    target.target,
    target.storage,
  );
  const deadline = Math.min(runDeadline, Date.now() + 30_000);
  let dispatches = 0,
    connections = 0,
    rollbackDispatched = false,
    rollbackAcknowledged = false;
  const record: Record<string, unknown> = {
    event: "d1d_attempt2_exact_owned_recovery",
    status: "INCONCLUSIVE_RETAIN_CONTAINER_AND_VOLUME",
    containerId: target.target.containerId,
    volumeName: target.storage.volumeName,
    prepared: review.prepared,
    baselineControlSha256: review.baselineControlSha256,
    reviewSha256: input.reviewSha256,
    automaticRetry: false,
    fixtureCleanupDispatched: false,
  };
  const query = async (client: pg.Client, text: string, values: unknown[] = []) => {
    requireD1(dispatches < 20 && Date.now() < deadline, "D1_A2_RECOVERY_SQL_BOUND");
    dispatches++;
    return within(
      client.query(text, values),
      Math.min(500, deadline - Date.now()),
      () => void client.end().catch(() => {}),
    );
  };
  const suffix = review.prepared.owner.slice("mp_d1_worker_".length);
  const owner = `mp_d1_owner_${suffix}`;
  const roles = [owner, `mp_d1_admission_${suffix}`, review.prepared.owner].sort();
  const session = async (readOnly: boolean, body: (client: pg.Client) => Promise<void>) => {
    requireD1(++connections <= 3 && Date.now() < deadline, "D1_A2_RECOVERY_CONNECTION_BOUND");
    const client = new pg.Client({
      ...baseConfig(target),
      database: review.prepared.database,
      options: readOnly ? "-c default_transaction_read_only=on" : "",
      application_name: "mp-d1d-attempt2-exact-recovery",
    });
    client.on("error", () => {});
    try {
      await within(
        client.connect(),
        Math.min(500, deadline - Date.now()),
        () => void client.end().catch(() => {}),
      );
      const identity = await query(
        client,
        `SELECT current_database() AS database,session_user AS role,(pg_control_system()).system_identifier::text AS system,current_setting('server_version_num')::int AS version,pg_is_in_recovery() AS recovery,current_setting('default_transaction_read_only') AS readonly,current_setting('max_prepared_transactions') AS slots,
       current_setting('synchronous_commit') AS sync,current_setting('fsync') AS fsync,current_setting('full_page_writes') AS full,current_setting('data_directory') AS directory,(SELECT rolsuper FROM pg_roles WHERE rolname=session_user) AS superuser,
       (SELECT count(*)::int FROM pg_stat_activity WHERE backend_type='client backend' AND pid<>pg_backend_pid()) AS peers,
       (SELECT array_agg(datname::text ORDER BY datname) FROM pg_database WHERE NOT datistemplate AND datname NOT IN ('postgres',$1)) AS databases,
       (SELECT array_agg(rolname::text ORDER BY rolname) FROM pg_roles WHERE rolname !~ '^pg_' AND rolname<>$2) AS roles`,
        [target.target.database, target.target.user],
      );
      const row = identity.rows[0];
      requireD1(
        identity.rowCount === 1 &&
          identity.rows.length === 1 &&
          row.database === review.prepared.database &&
          row.role === target.target.user &&
          row.system === target.storage!.systemIdentifier &&
          row.version === 160011 &&
          row.recovery === false &&
          row.readonly === (readOnly ? "on" : "off") &&
          row.slots === "1" &&
          row.sync === "on" &&
          row.fsync === "on" &&
          row.full === "on" &&
          row.directory === "/var/lib/postgresql/data" &&
          row.superuser === true &&
          row.peers === 0 &&
          JSON.stringify(row.databases) === JSON.stringify([review.prepared.database]) &&
          JSON.stringify(row.roles) === JSON.stringify(roles),
        "D1_A2_RECOVERY_IDENTITY",
      );
      await body(client);
    } finally {
      await within(client.end(), Math.max(1, Math.min(500, deadline - Date.now())));
    }
  };
  let before: ReturnType<typeof preparedControl> | undefined;
  try {
    await session(true, async (client) => {
      requirePreparedCensus(await query(client, PREPARED_CENSUS_SQL), review.prepared);
      requireHolderAudit(
        await query(client, PREPARED_HOLDER_AUDIT_SQL, [
          review.prepared.gid,
          review.prepared.owner,
          review.prepared.database,
          review.prepared.xid,
          review.prepared.prepared_at,
        ]),
      );
      const result = await query(client, RESOLUTION_AUDIT_SQL, [review.prepared.xid]);
      const row = result.rows[0];
      requireD1(
        result.rowCount === 1 &&
          result.rows.length === 1 &&
          row.prepared === 1 &&
          Number.isSafeInteger(row.retained_locks) &&
          row.retained_locks >= 1,
        "D1_A2_RECOVERY_BASELINE",
      );
      before = preparedControl(row.control);
      requireD1(fingerprint(before) === review.baselineControlSha256, "D1_A2_RECOVERY_BASELINE");
      requireRetainedSnapshot(result, {
        database: review.prepared.database,
        role: target.target.user,
        system: target.storage!.systemIdentifier,
        owner,
        before,
        identity: resolutionAuditIdentity(target, row.directory),
      });
    });
    await session(false, async (client) => {
      requirePreparedCensus(await query(client, PREPARED_CENSUS_SQL), review.prepared);
      requireActionGrant(review.grant, "rollback-owned", target.target, target.storage!);
      requireD1(!rollbackDispatched, "D1_A2_RECOVERY_NO_RETRY");
      rollbackDispatched = true;
      // Validated exact tuple + same-database autocommit session. Never iterate catalog GIDs.
      requirePreparedCommand(
        await query(client, `ROLLBACK PREPARED ${pg.escapeLiteral(review.prepared.gid)}`),
        "ROLLBACK",
      );
      rollbackAcknowledged = true;
    });
    await session(true, async (client) => {
      const result = await query(client, RESOLUTION_AUDIT_SQL, [review.prepared.xid]);
      requireResolutionAudit(result, {
        database: review.prepared.database,
        role: target.target.user,
        system: target.storage!.systemIdentifier,
        owner,
        before,
        identity: resolutionAuditIdentity(target, "/var/lib/postgresql/data"),
      });
    });
    await inspectPersistentTarget(
      target.target,
      effective,
      review.restarts,
      Math.min(runDeadline, Date.now() + 35_000),
    );
    requireD1(
      inventoryDigest(
        await captureInventory(undefined, Math.min(runDeadline, Date.now() + 35_000)),
      ) === review.reviewedInventorySha256,
      "D1_A2_RECOVERY_INVENTORY_DRIFT",
    );
    await requireReviewedSources(input.sourcePins);
    requireD1(Date.now() < runDeadline, "D1_A2_RECOVERY_DEADLINE");
    record.status = "ROLLBACK_AND_INDEPENDENT_VALIDATION_PASS_FIXTURE_RETAINED";
  } finally {
    await writeNewEvidence(input.outputFile, {
      ...record,
      dispatches,
      connections,
      rollbackDispatched,
      rollbackAcknowledged,
      completeProofPassed: false,
    });
  }
  return { status: record.status, rollbackAcknowledged, completeProofPassed: false };
}
