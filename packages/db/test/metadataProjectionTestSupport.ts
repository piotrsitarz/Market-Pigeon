// Verified isolated-harness fixtures only. No production assurance/coverage issuer.
import pg from "pg";
import { interpretationFixture } from "../../../apps/indexer/src/metadataFixtures.test-support.js";
import { historyFixture } from "../../../apps/indexer/src/metadataProjection.test-support.js";
import type { Harness } from "./postgresHarness.js";

const tables = [
  "Asset",
  "SourceDeployment",
  "AbiFragmentSet",
  "ProcessingIdentity",
  "RawLogEvidence",
  "ProcessingOutcome",
  "PonsV2LaunchFact",
  "MetadataEnrichmentState",
  "TokenMetadataSnapshot",
] as const;

export async function seedAdditionalLaunch(h: Harness, index: number) {
  const p = interpretationFixture();
  const asset = { ...p.asset, id: `asset-${index}`, tokenAddress: `0x${String(index).repeat(40)}` };
  const evidence = {
    ...p.evidence,
    id: `evidence-${index}`,
    logIndex: String(index + 6),
    topicsJson: "[]",
    data: "0x",
  };
  const outcome = { ...p.outcome, id: `outcome-${index}`, rawLogEvidenceId: evidence.id };
  const fact = {
    ...p.fact,
    id: `fact-${index}`,
    processingOutcomeId: outcome.id,
    tokenAssetId: asset.id,
  };
  await insertProjectionFixture(h, "Asset", asset);
  await insertProjectionFixture(h, "RawLogEvidence", evidence);
  await insertProjectionFixture(h, "ProcessingOutcome", outcome);
  await insertProjectionFixture(h, "PonsV2LaunchFact", fact);
  return { chainId: "4663" as const, tokenAddress: asset.tokenAddress };
}
export async function insertProjectionFixture(
  h: Harness,
  table: (typeof tables)[number],
  row: Record<string, unknown>,
  client = h.observer,
) {
  if (!tables.includes(table)) throw new Error("B2CA_FIXTURE_TABLE_INVALID");
  // Identifiers originate exclusively in fixed synthetic fixtures in this file.
  const columns = Object.keys(row);
  await client.query(
    `INSERT INTO ${pg.escapeIdentifier(table)} (${columns.map(pg.escapeIdentifier).join(",")}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(",")})`,
    Object.values(row),
  );
}
export async function seedProjection(h: Harness) {
  const p = interpretationFixture();
  for (const [table, row] of [
    ["Asset", p.asset],
    ["SourceDeployment", p.source],
    ["AbiFragmentSet", p.abi],
    ["ProcessingIdentity", p.processing],
    ["RawLogEvidence", { ...p.evidence, topicsJson: "[]", data: "0x" }],
    ["ProcessingOutcome", p.outcome],
    ["PonsV2LaunchFact", p.fact],
  ] as const)
    await insertProjectionFixture(h, table, row);
}
export async function clearProjection(h: Harness) {
  // Exact disposable schema only, after per-test owner disposal.
  await h.observer.query(
    `TRUNCATE "TokenMetadataSnapshot", "MetadataEnrichmentState", "PonsV2LaunchFact", "ProcessingOutcome", "RawLogEvidence", "CheckpointStream", "IngestionRun", "ProcessingIdentity", "AbiFragmentSet", "SourceDeployment", "Asset" CASCADE`,
  );
  await seedProjection(h);
}
export async function seedHistory(
  h: Harness,
  states = 1,
  maximum = false,
  producingGenerationOffset = 0,
) {
  for (let i = 1; i <= states; i++) {
    const history = historyFixture([1, 2, 3], 3, maximum);
    const id = `state-${i}`;
    // Alternate assurances are real complete synthetic payloads, never arbitrary
    // approval hashes. A distinct decoder ID is part of their content identity.
    if (i > 1) {
      const { canonicalJson, contentIdentity } =
        await import("../../../apps/indexer/src/metadataContracts.js");
      const payload = JSON.parse(history.state.assurancePayload);
      payload.b3.decoderVersion = `synthetic-decoder-fixture-${i}`;
      history.state.assurancePayload = canonicalJson(payload, 65536);
      history.state.assuranceId = contentIdentity("assurance", history.state.assurancePayload);
    }
    const { canonicalJson, contentIdentity } =
      await import("../../../apps/indexer/src/metadataContracts.js");
    const { metadataFields } = await import("../../../apps/indexer/src/metadataAssurance.js");
    const rows: ReturnType<typeof historyFixture>["snapshots"] = [];
    for (const row of history.snapshots) {
      const p = JSON.parse(row.payloadJson);
      p.stateId = id;
      p.snapshotId = `state-${i}-${p.acquisitionOrdinal}`;
      p.assuranceId = history.state.assuranceId;
      p.producingGeneration = String(
        BigInt(p.producingGeneration) + BigInt(producingGenerationOffset),
      );
      for (const f of metadataFields) p.fields[f].provenance.snapshotId = p.snapshotId;
      p.acquisition.historicalContributors = rows.map((r) => ({
        snapshotId: r.id,
        acquisitionOrdinal: r.acquisitionOrdinal,
        contentHash: r.contentHash,
        blockNumber: r.observationBlockNumber,
        blockHash: r.observationBlockHash,
      }));
      const payloadJson = canonicalJson(p, 131072);
      rows.push({
        ...row,
        id: p.snapshotId,
        stateId: id,
        payloadJson,
        contentHash: contentIdentity("snapshot", payloadJson),
        producingGeneration: p.producingGeneration,
      });
    }
    const first = rows[0];
    history.state.resolutionInputsJson = canonicalJson(
      {
        version: "metadata-resolution-inputs-v1",
        fields: metadataFields.map((field) => ({
          field,
          snapshotId: first.id,
          acquisitionOrdinal: first.acquisitionOrdinal,
          contentHash: first.contentHash,
          blockNumber: first.observationBlockNumber,
          blockHash: first.observationBlockHash,
          status: JSON.parse(first.payloadJson).fields[field].status,
        })),
      },
      8192,
    );
    await insertProjectionFixture(h, "MetadataEnrichmentState", {
      ...history.state,
      id,
      generation: String(3 + producingGenerationOffset),
      revision: String(3 + producingGenerationOffset),
      updatedAt: "2026-10-22T10:00:00.000Z",
    });
    for (const row of rows) await insertProjectionFixture(h, "TokenMetadataSnapshot", row);
  }
}
export async function seedStream(
  h: Harness,
  id: string,
  options: {
    status?: "active" | "blocked" | "completed";
    from?: string;
    to?: string;
    processing?: string;
    leaseMs?: number;
  } = {},
) {
  const p = interpretationFixture();
  const processing = options.processing ?? p.processing.id;
  const from = options.from ?? p.evidence.blockNumber;
  const to = options.to ?? from;
  const writer = options.leaseMs === undefined ? null : `writer-${id}`;
  if (writer)
    await h.observer.query(
      `INSERT INTO "IngestionRun" (id,mode,"fromBlock","toBlock",status,"providerAlias","limitsJson","countersJson") VALUES ($1,'backfill',$2,$3,'running','fixture','{}','{}')`,
      [writer, from, to],
    );
  await h.observer.query(
    `INSERT INTO "CheckpointStream" (id,"streamKey","sourceDeploymentId","processingIdentityId",mode,"fromBlock","toBlock",status,"writerRunId","leaseExpiresAt","updatedAt") VALUES ($1,$1,'source-1',$2,'backfill',$3,$4,$5::"CheckpointStreamStatus",$6,CASE WHEN $6::text IS NULL THEN NULL ELSE clock_timestamp()+$7::int*interval '1 millisecond' END,clock_timestamp())`,
    [id, processing, from, to, options.status ?? "completed", writer, options.leaseMs ?? 0],
  );
}
