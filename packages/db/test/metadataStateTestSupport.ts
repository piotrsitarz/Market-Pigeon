// Synthetic fixtures in verified disposable databases only. No application imports.
import pg from "pg";
import { canonicalJson } from "../../../apps/indexer/src/metadataContracts.js";
import {
  fixtureRun,
  stateFixture,
} from "../../../apps/indexer/src/metadataFixtures.test-support.js";
import {
  readMetadataState,
  stateFence,
  type MetadataState,
  type MetadataFence,
} from "../../../apps/indexer/src/metadataTransitions.js";
import type { Harness } from "./postgresHarness.js";

export const hold = {
  kind: "invalidate" as const,
  holdCode: "state_conflict",
  holdContextJson: canonicalJson(
    { version: "metadata-hold-v1", code: "state_conflict", anchor: null, assuranceId: null },
    4096,
  ),
};
export const invalidations = (states: readonly MetadataState[]) =>
  Promise.resolve(states.map((row) => ({ id: row.id, ...hold })));
export const participant = (
  row: MetadataState,
  lease: MetadataFence["lease"] = row.leaseExpiresAt === null ? "absent" : "live",
  create = false,
) => ({ expected: stateFence(row, lease), create: create ? row : null });
export async function seedParents(h: Harness) {
  await h.observer.query(
    `INSERT INTO "SourceDeployment" (id,"chainId",protocol,generation,"factoryAddress","descriptorVersion","runtimeHash","runtimeHashAlgorithm","runtimeVerifiedBlock","runtimeVerifiedHash","deploymentProvenance","deploymentSourceCommit","deploymentReviewedAt") VALUES ('src',4663,'synthetic','v2','factory','v1','hash','keccak256',1,'hash','fixture','fixture',clock_timestamp())`,
  );
  await h.observer.query(
    `INSERT INTO "AbiFragmentSet" (id,"sourceDeploymentId",version,signatures,"sourceReference","verifiedAt","liveVerified") VALUES ('abi','src','v1','[]','fixture',clock_timestamp(),true)`,
  );
  await h.observer.query(
    `INSERT INTO "ProcessingIdentity" (id,fingerprint,"sourceDeploymentId","abiFragmentSetId","adapterVersion","verificationPolicy","finalityPolicy","normalizationVersion","derivationSchema") VALUES ('pi','fingerprint','src','abi','v1','v1','v1','v1','v1')`,
  );
  await h.observer.query(
    `INSERT INTO "RawLogEvidence" (id,"chainId","blockNumber","blockHash","transactionHash","logIndex","emitterAddress","topicsJson",data,"contentHash","canonicalStatus") VALUES ('raw',4663,1,'hash','hash',0,'emitter','[]','0x','hash','canonical_at_verification')`,
  );
  await h.observer.query(
    `INSERT INTO "ProcessingOutcome" (id,"rawLogEvidenceId","processingIdentityId",disposition) VALUES ('outcome-1','raw','pi','verified')`,
  );
}
let sequence = 0;
export async function fixture(
  h: Harness,
  options: { claimed?: boolean; leaseMs?: number; insert?: boolean; id?: string } = {},
) {
  const id = options.id ?? `state-${++sequence}`;
  const times = (
    await h.observer.query(
      `SELECT to_char((clock_timestamp()+$1::int*interval '1 millisecond')::timestamptz(3) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS lease`,
      [options.leaseMs ?? 30_000],
    )
  ).rows[0];
  const row = readMetadataState({
    ...stateFixture(),
    id,
    assetId: id,
    ...(options.claimed
      ? {
          phase: "claimed",
          generation: "1",
          revision: "1",
          acquisitionCount: "1",
          activeOrdinal: "1",
          ownerRunId: fixtureRun,
          leaseExpiresAt: times.lease,
        }
      : {}),
  });
  await h.observer.query(`INSERT INTO "Asset" (id,"chainId","tokenAddress") VALUES ($1,4663,$1)`, [
    id,
  ]);
  if (options.insert !== false) {
    // Column names come from the fixed local fixture, never external input.
    const keys = Object.keys(row);
    await h.observer.query(
      `INSERT INTO "MetadataEnrichmentState" (${keys.map(pg.escapeIdentifier).join(",")},"updatedAt") VALUES (${keys.map((_, i) => `$${i + 1}`).join(",")},clock_timestamp())`,
      Object.values(row),
    );
  }
  return row;
}
export async function observed(h: Harness, id: string) {
  return (
    await h.observer.query(
      `SELECT "phase", "generation"::text, "revision"::text, "acquisitionCount", "holdCode" FROM "MetadataEnrichmentState" WHERE id=$1`,
      [id],
    )
  ).rows[0];
}
