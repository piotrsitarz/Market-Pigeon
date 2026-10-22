// Internal fixed statement. The owner supplies the only database capability.
import type {
  MetadataOperatorOwner,
  TransactionPlan,
  TransactionOutcome,
} from "@market-pigeon/db/metadata-operator";
import {
  addressValue,
  canonicalInput,
  canonicalJson,
  contract,
  decimal,
  freezeContract,
  list,
  record,
  requireContract,
  timestamp,
  type ContractResult,
} from "./metadataContracts.js";
import {
  assessPersistedEligibility,
  type MetadataPreparation,
  type PreparationRequest,
} from "./metadataPreparation.js";

/** Isolated invocation plan, selected before owner construction. Not an extra
 * allowance for a future multi-transaction B2C-B invocation. */
export const METADATA_PREPARATION_PLAN: TransactionPlan = Object.freeze({
  phase: "claim",
  sql: 5,
  windowMs: 3000,
  poolWaitMs: 500,
});

export const METADATA_PROJECTION_LIMITS = Object.freeze({
  assets: 3,
  states: 3,
  snapshotsPerState: 3,
  snapshots: 9,
  fields: 9,
  rows: 16,
  launchBytes: 65536,
  assuranceBytes: 65536,
  stateOtherBytes: 32768,
  assetControlBytes: 8192,
  snapshotBytes: 131072,
  snapshotScalarBytes: 4096,
  batchControlBytes: 8192,
  projectedBytes: 1740800,
});

export type AssetIdentity = Readonly<{ chainId: "4663"; tokenAddress: string }>;
export type ProjectionRow = Readonly<{ tag: string; data: unknown }>;
export type ValidatedMetadataProjection = Readonly<{
  authority: "statement-snapshot-only";
  databaseNow: string;
  projectedBytes: string;
  overflow: boolean;
  oversized: boolean;
  assets: readonly Readonly<Record<string, unknown>>[];
  states: readonly unknown[];
  snapshots: readonly Readonly<Record<string, unknown>>[];
}>;

export function validatePreparationRequest(input: unknown): ContractResult<PreparationRequest> {
  return contract(() => {
    const p = record(canonicalInput(input, 8192).value, [
      "assets",
      "purpose",
      "priorMutation",
      "incidentScope",
    ]);
    requireContract(p.purpose === "production" || p.purpose === "synthetic-test");
    requireContract(["none", "unresolved"].includes(String(p.priorMutation)));
    requireContract(
      ["requested-assets-only", "global-anchor", "future-assurance", "unknown"].includes(
        String(p.incidentScope),
      ),
    );
    const items = list(p.assets, 3);
    requireContract(items.length >= 1);
    const assets = items.map((item) => {
      const a = record(item, ["chainId", "tokenAddress"]);
      requireContract(a.chainId === "4663", "ASSET_INELIGIBLE");
      return { chainId: "4663" as const, tokenAddress: addressValue(a.tokenAddress) };
    });
    requireContract(new Set(assets.map((a) => a.tokenAddress)).size === assets.length);
    return freezeContract({
      assets,
      purpose: p.purpose,
      priorMutation: p.priorMutation,
      incidentScope: p.incidentScope,
    } as PreparationRequest);
  });
}

/** Bounds and detaches each SQL row before any semantic/content validation. */
export function validateMetadataProjection(
  input: unknown,
  requested: readonly AssetIdentity[],
): ContractResult<ValidatedMetadataProjection> {
  return contract(() => {
    const rows = list(input, 16).map((value) => {
      const row = record(value, ["tag", "data"]);
      requireContract(["summary", "asset", "state", "snapshot"].includes(String(row.tag)));
      return { tag: row.tag as string, data: canonicalInput(row.data, 2_100_000).value };
    });
    const summaries = rows.filter((r) => r.tag === "summary");
    requireContract(summaries.length === 1);
    const s = record(summaries[0].data, ["overflow", "oversized", "bytes", "databaseNow"]);
    requireContract(typeof s.overflow === "boolean" && typeof s.oversized === "boolean");
    timestamp(s.databaseNow);
    decimal(s.bytes);
    const controls = s.overflow || s.oversized;
    requireContract(!controls || rows.length === 1);
    const assets = rows
      .filter((r) => r.tag === "asset")
      .map((r) =>
        record(r.data, [
          "request",
          "requestedAsset",
          "assetCount",
          "launchCount",
          "interpretation",
          "streamsInvalid",
          "blocked",
          "active",
        ]),
      );
    const states = rows.filter((r) => r.tag === "state").map((r) => r.data);
    const snapshots = rows
      .filter((r) => r.tag === "snapshot")
      .map((r) => r.data as Record<string, unknown>);
    requireContract(assets.length <= 3 && states.length <= 3 && snapshots.length <= 9);
    if (!controls) {
      requireContract(BigInt(s.bytes as string) <= 1740800n && assets.length === requested.length);
      let minimumBytes = 8192;
      for (const row of rows.filter((r) => r.tag !== "summary")) {
        const data = row.data as Record<string, unknown>;
        const key =
          row.tag === "asset"
            ? "interpretation"
            : row.tag === "state"
              ? "assurancePayload"
              : "payloadJson";
        const other = Object.fromEntries(Object.entries(data).filter(([k]) => k !== key));
        const otherLimit = row.tag === "asset" ? 8192 : row.tag === "state" ? 32768 : 4096;
        const contentLimit = row.tag === "snapshot" ? 131072 : 65536;
        const otherJson = canonicalJson(other, otherLimit);
        const content = data[key];
        requireContract(row.tag === "asset" || typeof content === "string");
        const contentBytes = Buffer.byteLength(
          typeof content === "string" ? content : canonicalJson(content, contentLimit),
        );
        requireContract(contentBytes <= contentLimit, "INPUT_TOO_LARGE");
        minimumBytes += Buffer.byteLength(otherJson) + contentBytes;
      }
      requireContract(BigInt(minimumBytes) <= BigInt(s.bytes as string), "INPUT_TOO_LARGE");
      const seen = new Set<string>();
      for (const a of assets) {
        requireContract(typeof a.request === "string" && !seen.has(a.request));
        seen.add(a.request);
        const index = decimal(a.request, BigInt(requested.length));
        requireContract(index > 0n);
        const expected = requested[Number(index) - 1];
        const identity = record(a.requestedAsset, ["chainId", "tokenAddress"]);
        requireContract(
          identity.chainId === expected.chainId && identity.tokenAddress === expected.tokenAddress,
        );
        requireContract(
          ["0", "1", "2"].includes(String(a.assetCount)) &&
            ["0", "1", "2"].includes(String(a.launchCount)),
        );
        requireContract(
          [a.streamsInvalid, a.blocked, a.active].every((v) => typeof v === "boolean"),
        );
      }
    }
    return freezeContract({
      authority: "statement-snapshot-only" as const,
      databaseNow: s.databaseNow as string,
      projectedBytes: s.bytes as string,
      overflow: s.overflow,
      oversized: s.oversized,
      assets,
      states,
      snapshots,
    });
  });
}

/** Exactly one bounded SELECT in an existing, preplanned SERIALIZABLE owner slot. */
export async function readMetadataPreparation(
  owner: MetadataOperatorOwner,
  planIndex: number,
  input: unknown,
): Promise<TransactionOutcome<MetadataPreparation>> {
  const admitted = validatePreparationRequest(input);
  if (admitted.kind !== "valid")
    return Object.freeze({
      outcome: "not_committed",
      code: admitted.code,
      value: freezeContract({
        kind: "rejected_input" as const,
        code: admitted.code,
        authority: "preparation-only" as const,
        executionAuthorized: false as const,
        productionTrusted: false as const,
        publicationAuthorized: false as const,
      }),
    });
  requireContract(Number.isSafeInteger(planIndex) && planIndex >= 0);
  const requested = admitted.value.assets;
  return owner.transaction(planIndex, async (tx) => {
    const rows = await tx.$queryRaw<ProjectionRow[]>`
    WITH requested AS MATERIALIZED (
      SELECT value->>'chainId' AS chain, value->>'tokenAddress' AS token,
        ordinality::int AS request
      FROM jsonb_array_elements(${JSON.stringify(requested)}::jsonb) WITH ORDINALITY
    ), census AS MATERIALIZED (
      SELECT r.*, (SELECT count(*)::text FROM
        (SELECT 1 FROM "Asset" a WHERE a."chainId"::text=r.chain
          AND lower(a."tokenAddress")=r.token LIMIT 2) x) AS assets,
        (SELECT a.id FROM "Asset" a WHERE a."chainId"::text=r.chain
          AND lower(a."tokenAddress")=r.token ORDER BY a.id COLLATE "C" LIMIT 1) AS asset
      FROM requested r
    ), candidates AS MATERIALIZED (
      SELECT c.*, (SELECT count(*)::text FROM
        (SELECT 1 FROM "PonsV2LaunchFact" f WHERE f."tokenAssetId"=c.asset LIMIT 2) x) AS launches,
        (SELECT f.id FROM "PonsV2LaunchFact" f WHERE f."tokenAssetId"=c.asset
          ORDER BY f.id COLLATE "C" LIMIT 1) AS fact
      FROM census c
    ), selected AS MATERIALIZED (
      SELECT c.*, f."sourceDeploymentId" AS deployment, o."processingIdentityId" AS processing,
        e."blockNumber" AS block,
        CASE WHEN c.assets='1' AND c.launches='1' AND (COALESCE(octet_length(a."id"::text),0)::bigint+COALESCE(octet_length(a."chainId"::text),0)::bigint+COALESCE(octet_length(a."tokenAddress"::text),0)::bigint+COALESCE(octet_length(f."id"::text),0)::bigint+COALESCE(octet_length(f."processingOutcomeId"::text),0)::bigint+COALESCE(octet_length(f."sourceDeploymentId"::text),0)::bigint+COALESCE(octet_length(f."tokenAssetId"::text),0)::bigint+COALESCE(octet_length(f."deployerAddress"::text),0)::bigint+COALESCE(octet_length(f."curveAddress"::text),0)::bigint+COALESCE(octet_length(f."rawPairToken"::text),0)::bigint+COALESCE(octet_length(f."quoteKind"::text),0)::bigint+COALESCE(octet_length(f."quoteAssetId"::text),0)::bigint+COALESCE(octet_length(f."launchConfigId"::text),0)::bigint+COALESCE(octet_length(f."graduationThreshold"::text),0)::bigint+COALESCE(octet_length(f."finalityPolicy"::text),0)::bigint+COALESCE(octet_length(f."adapterVersion"::text),0)::bigint+COALESCE(octet_length(f."abiVersion"::text),0)::bigint+COALESCE(octet_length(f."derivationVersion"::text),0)::bigint+COALESCE(octet_length(o."id"::text),0)::bigint+COALESCE(octet_length(o."rawLogEvidenceId"::text),0)::bigint+COALESCE(octet_length(o."processingIdentityId"::text),0)::bigint+COALESCE(octet_length(o."disposition"::text),0)::bigint+COALESCE(octet_length(o."quarantineCode"::text),0)::bigint+COALESCE(octet_length(o."quarantineJson"::text),0)::bigint+COALESCE(octet_length(e."id"::text),0)::bigint+COALESCE(octet_length(e."chainId"::text),0)::bigint+COALESCE(octet_length(e."blockNumber"::text),0)::bigint+COALESCE(octet_length(e."blockHash"::text),0)::bigint+COALESCE(octet_length(e."transactionHash"::text),0)::bigint+COALESCE(octet_length(e."logIndex"::text),0)::bigint+COALESCE(octet_length(e."emitterAddress"::text),0)::bigint+COALESCE(octet_length(e."contentHash"::text),0)::bigint+COALESCE(octet_length(e."canonicalStatus"::text),0)::bigint+COALESCE(octet_length(d."id"::text),0)::bigint+COALESCE(octet_length(d."chainId"::text),0)::bigint+COALESCE(octet_length(d."protocol"::text),0)::bigint+COALESCE(octet_length(d."generation"::text),0)::bigint+COALESCE(octet_length(d."factoryAddress"::text),0)::bigint+COALESCE(octet_length(d."descriptorVersion"::text),0)::bigint+COALESCE(octet_length(d."runtimeHash"::text),0)::bigint+COALESCE(octet_length(d."runtimeHashAlgorithm"::text),0)::bigint+COALESCE(octet_length(d."runtimeVerifiedBlock"::text),0)::bigint+COALESCE(octet_length(d."runtimeVerifiedHash"::text),0)::bigint+COALESCE(octet_length(d."proxyImplementation"::text),0)::bigint+COALESCE(octet_length(d."proxyImplementationHash"::text),0)::bigint+COALESCE(octet_length(d."deploymentProvenance"::text),0)::bigint+COALESCE(octet_length(d."deploymentSourceCommit"::text),0)::bigint+COALESCE(octet_length(d."deploymentReviewedAt"::text),0)::bigint+COALESCE(octet_length(p."id"::text),0)::bigint+COALESCE(octet_length(p."fingerprint"::text),0)::bigint+COALESCE(octet_length(p."sourceDeploymentId"::text),0)::bigint+COALESCE(octet_length(p."abiFragmentSetId"::text),0)::bigint+COALESCE(octet_length(p."adapterVersion"::text),0)::bigint+COALESCE(octet_length(p."verificationPolicy"::text),0)::bigint+COALESCE(octet_length(p."finalityPolicy"::text),0)::bigint+COALESCE(octet_length(p."normalizationVersion"::text),0)::bigint+COALESCE(octet_length(p."derivationSchema"::text),0)::bigint+COALESCE(octet_length(b."id"::text),0)::bigint+COALESCE(octet_length(b."sourceDeploymentId"::text),0)::bigint+COALESCE(octet_length(b."version"::text),0)::bigint+COALESCE(octet_length(b."signatures"::text),0)::bigint+COALESCE(octet_length(b."sourceReference"::text),0)::bigint+COALESCE(octet_length(b."verifiedAt"::text),0)::bigint+COALESCE(octet_length(b."liveVerified"::text),0)::bigint+COALESCE(octet_length(q."id"::text),0)::bigint+COALESCE(octet_length(q."chainId"::text),0)::bigint+COALESCE(octet_length(q."tokenAddress"::text),0)::bigint) <= 65536
          THEN jsonb_build_object('asset', jsonb_build_object('id', a."id", 'chainId', a."chainId"::text, 'tokenAddress', a."tokenAddress"),
'fact', jsonb_build_object('id', f."id", 'processingOutcomeId', f."processingOutcomeId", 'sourceDeploymentId', f."sourceDeploymentId", 'tokenAssetId', f."tokenAssetId", 'deployerAddress', f."deployerAddress", 'curveAddress', f."curveAddress", 'rawPairToken', f."rawPairToken", 'quoteKind', f."quoteKind", 'quoteAssetId', f."quoteAssetId", 'launchConfigId', f."launchConfigId", 'graduationThreshold', f."graduationThreshold", 'finalityPolicy', f."finalityPolicy", 'adapterVersion', f."adapterVersion", 'abiVersion', f."abiVersion", 'derivationVersion', f."derivationVersion"),
'outcome', jsonb_build_object('id', o."id", 'rawLogEvidenceId', o."rawLogEvidenceId", 'processingIdentityId', o."processingIdentityId", 'disposition', o."disposition", 'quarantineCode', o."quarantineCode", 'quarantineJson', o."quarantineJson"),
'evidence', jsonb_build_object('id', e."id", 'chainId', e."chainId"::text, 'blockNumber', e."blockNumber"::text, 'blockHash', e."blockHash", 'transactionHash', e."transactionHash", 'logIndex', e."logIndex"::text, 'emitterAddress', e."emitterAddress", 'contentHash', e."contentHash", 'canonicalStatus', e."canonicalStatus"),
'source', jsonb_build_object('id', d."id", 'chainId', d."chainId"::text, 'protocol', d."protocol", 'generation', d."generation", 'factoryAddress', d."factoryAddress", 'descriptorVersion', d."descriptorVersion", 'runtimeHash', d."runtimeHash", 'runtimeHashAlgorithm', d."runtimeHashAlgorithm", 'runtimeVerifiedBlock', d."runtimeVerifiedBlock"::text, 'runtimeVerifiedHash', d."runtimeVerifiedHash", 'proxyImplementation', d."proxyImplementation", 'proxyImplementationHash', d."proxyImplementationHash", 'deploymentProvenance', d."deploymentProvenance", 'deploymentSourceCommit', d."deploymentSourceCommit", 'deploymentReviewedAt', to_char(d."deploymentReviewedAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
'processing', jsonb_build_object('id', p."id", 'fingerprint', p."fingerprint", 'sourceDeploymentId', p."sourceDeploymentId", 'abiFragmentSetId', p."abiFragmentSetId", 'adapterVersion', p."adapterVersion", 'verificationPolicy', p."verificationPolicy", 'finalityPolicy', p."finalityPolicy", 'normalizationVersion', p."normalizationVersion", 'derivationSchema', p."derivationSchema"),
'abi', jsonb_build_object('id', b."id", 'sourceDeploymentId', b."sourceDeploymentId", 'version', b."version", 'signatures', b."signatures", 'sourceReference', b."sourceReference", 'verifiedAt', to_char(b."verifiedAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'liveVerified', b."liveVerified"),
'quoteAsset', CASE WHEN q.id IS NULL THEN NULL ELSE jsonb_build_object('id', q."id", 'chainId', q."chainId"::text, 'tokenAddress', q."tokenAddress") END) ELSE NULL END AS interpretation
      FROM candidates c
      LEFT JOIN "Asset" a ON a.id=c.asset
      LEFT JOIN "PonsV2LaunchFact" f ON f.id=c.fact
      LEFT JOIN "ProcessingOutcome" o ON o.id=f."processingOutcomeId"
      LEFT JOIN "RawLogEvidence" e ON e.id=o."rawLogEvidenceId"
      LEFT JOIN "SourceDeployment" d ON d.id=f."sourceDeploymentId"
      LEFT JOIN "ProcessingIdentity" p ON p.id=o."processingIdentityId"
      LEFT JOIN "AbiFragmentSet" b ON b.id=p."abiFragmentSetId"
      LEFT JOIN "Asset" q ON q.id=f."quoteAssetId"
    ), state_set AS MATERIALIZED (
      SELECT s.* FROM "MetadataEnrichmentState" s
      WHERE EXISTS (SELECT 1 FROM requested r JOIN "Asset" a
        ON a."chainId"::text=r.chain AND lower(a."tokenAddress")=r.token WHERE a.id=s."assetId")
      ORDER BY s.id COLLATE "C" LIMIT 4
    ), state_count AS MATERIALIZED (SELECT count(*) AS n FROM state_set),
    snapshot_set AS MATERIALIZED (
      SELECT n.* FROM state_set s CROSS JOIN LATERAL (
        SELECT * FROM "TokenMetadataSnapshot" n WHERE n."stateId"=s.id
        ORDER BY n."acquisitionOrdinal" LIMIT 4
      ) n WHERE (SELECT n FROM state_count)<=3
    ), flags AS MATERIALIZED (
      SELECT ((SELECT n FROM state_count)>3 OR EXISTS (
        SELECT 1 FROM snapshot_set GROUP BY "stateId" HAVING count(*)>3
      ) OR (SELECT count(*) FROM snapshot_set)>9) AS overflow
    ), data_rows AS MATERIALIZED (
      SELECT 'asset'::text AS tag, jsonb_build_object(
        'request', s.request::text, 'requestedAsset', jsonb_build_object('chainId', s.chain, 'tokenAddress', s.token),
        'assetCount', s.assets, 'launchCount', s.launches, 'interpretation', s.interpretation,
        'streamsInvalid', EXISTS (
          SELECT 1 FROM "CheckpointStream" t
          LEFT JOIN "ProcessingIdentity" p ON p.id=t."processingIdentityId"
          LEFT JOIN "IngestionRun" w ON w.id=t."writerRunId"
          WHERE t."sourceDeploymentId"=s.deployment AND (
            t."fromBlock"<0 OR t."toBlock"<t."fromBlock" OR t.mode::text<>'backfill'
            OR p."sourceDeploymentId" IS DISTINCT FROM t."sourceDeploymentId"
            OR (t."writerRunId" IS NULL)<>(t."leaseExpiresAt" IS NULL)
            OR (t."writerRunId" IS NOT NULL AND (
              t.status::text<>'active' OR octet_length(t."writerRunId") NOT BETWEEN 1 AND 128
              OR w.id IS NULL OR w.status::text<>'running' OR w.mode<>t.mode
              OR w."fromBlock"<>t."fromBlock" OR w."toBlock"<>t."toBlock"))
            OR (t."highestCommittedBlock" IS NULL)<>(t."highestCommittedHash" IS NULL)
            OR (t."highestCommittedBlock" IS NOT NULL AND (
              t."highestCommittedBlock"<t."fromBlock" OR t."highestCommittedBlock">t."toBlock"
              OR t."highestCommittedHash"!~'^0x[0-9a-f]{64}$'))
            OR (t."inProgressBlockNumber" IS NULL AND (
              t."inProgressBlockHash" IS NOT NULL OR t."inProgressLogIndex" IS NOT NULL
              OR t."inProgressRemainderJson" IS NOT NULL))
            OR (t."inProgressBlockNumber" IS NOT NULL AND (
              t."inProgressBlockNumber"<t."fromBlock" OR t."inProgressBlockNumber">t."toBlock"
              OR t."inProgressBlockNumber"::numeric <>
                COALESCE(t."highestCommittedBlock"::numeric + 1, t."fromBlock"::numeric)
              OR t."inProgressBlockHash" IS NULL OR t."inProgressBlockHash"!~'^0x[0-9a-f]{64}$'
              OR t."inProgressLogIndex" IS NULL OR t."inProgressLogIndex"<0
              OR t."inProgressRemainderJson" IS NULL
              OR octet_length(t."inProgressRemainderJson")>1048576))
          )),
        'blocked', EXISTS (SELECT 1 FROM "CheckpointStream" t WHERE
          t."sourceDeploymentId"=s.deployment AND t."processingIdentityId"=s.processing
          AND t.status::text='blocked' AND t."fromBlock"<=s.block AND t."toBlock">=s.block),
        'active', EXISTS (SELECT 1 FROM "CheckpointStream" t WHERE
          t."sourceDeploymentId"=s.deployment AND t."writerRunId" IS NOT NULL
          AND t."leaseExpiresAt">statement_timestamp())
      ) AS data FROM selected s
      UNION ALL
      SELECT 'state', CASE WHEN (COALESCE(octet_length(s."id"::text),0)::bigint+COALESCE(octet_length(s."assetId"::text),0)::bigint+COALESCE(octet_length(s."eligibilityOutcomeId"::text),0)::bigint+COALESCE(octet_length(s."capability"::text),0)::bigint+COALESCE(octet_length(s."assuranceId"::text),0)::bigint+COALESCE(octet_length(s."assurancePayload"::text),0)::bigint+COALESCE(octet_length(s."operationKey"::text),0)::bigint+COALESCE(octet_length(s."phase"::text),0)::bigint+COALESCE(octet_length(s."resolutionStatus"::text),0)::bigint+COALESCE(octet_length(s."acquisitionCount"::text),0)::bigint+COALESCE(octet_length(s."activeOrdinal"::text),0)::bigint+COALESCE(octet_length(s."pendingOrdinal"::text),0)::bigint+COALESCE(octet_length(s."ownerRunId"::text),0)::bigint+COALESCE(octet_length(s."generation"::text),0)::bigint+COALESCE(octet_length(s."revision"::text),0)::bigint+COALESCE(octet_length(s."leaseExpiresAt"::text),0)::bigint+COALESCE(octet_length(s."confirmedThroughOrdinal"::text),0)::bigint+COALESCE(octet_length(s."confirmingGeneration"::text),0)::bigint+COALESCE(octet_length(s."resolutionInputsJson"::text),0)::bigint+COALESCE(octet_length(s."holdCode"::text),0)::bigint+COALESCE(octet_length(s."holdContextJson"::text),0)::bigint+COALESCE(octet_length(s."heldAt"::text),0)::bigint+COALESCE(octet_length(s."cooldownUntil"::text),0)::bigint+COALESCE(octet_length(s."diagnosticsJson"::text),0)::bigint)<=131072
        THEN jsonb_build_object('id', s."id", 'assetId', s."assetId", 'eligibilityOutcomeId', s."eligibilityOutcomeId", 'capability', s."capability", 'assuranceId', s."assuranceId", 'assurancePayload', s."assurancePayload", 'operationKey', s."operationKey", 'phase', s."phase", 'resolutionStatus', s."resolutionStatus", 'acquisitionCount', s."acquisitionCount"::text, 'activeOrdinal', s."activeOrdinal"::text, 'pendingOrdinal', s."pendingOrdinal"::text, 'ownerRunId', s."ownerRunId", 'generation', s."generation"::text, 'revision', s."revision"::text, 'leaseExpiresAt', to_char(s."leaseExpiresAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'confirmedThroughOrdinal', s."confirmedThroughOrdinal"::text, 'confirmingGeneration', s."confirmingGeneration"::text, 'resolutionInputsJson', s."resolutionInputsJson", 'holdCode', s."holdCode", 'holdContextJson', s."holdContextJson", 'heldAt', to_char(s."heldAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'cooldownUntil', to_char(s."cooldownUntil" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'diagnosticsJson', s."diagnosticsJson")
        ELSE NULL END FROM state_set s WHERE (SELECT n FROM state_count)<=3
      UNION ALL
      SELECT 'snapshot', CASE WHEN (COALESCE(octet_length(n."id"::text),0)::bigint+COALESCE(octet_length(n."stateId"::text),0)::bigint+COALESCE(octet_length(n."acquisitionOrdinal"::text),0)::bigint+COALESCE(octet_length(n."producingRunId"::text),0)::bigint+COALESCE(octet_length(n."producingGeneration"::text),0)::bigint+COALESCE(octet_length(n."observationBlockNumber"::text),0)::bigint+COALESCE(octet_length(n."observationBlockHash"::text),0)::bigint+COALESCE(octet_length(n."startupHeadNumber"::text),0)::bigint+COALESCE(octet_length(n."confirmationDepth"::text),0)::bigint+COALESCE(octet_length(n."finalityPolicy"::text),0)::bigint+COALESCE(octet_length(n."observedRuntimeHash"::text),0)::bigint+COALESCE(octet_length(n."providerAlias"::text),0)::bigint+COALESCE(octet_length(n."payloadJson"::text),0)::bigint+COALESCE(octet_length(n."contentHash"::text),0)::bigint+COALESCE(octet_length(n."createdAt"::text),0)::bigint)<=140000
        THEN jsonb_build_object('id', n."id", 'stateId', n."stateId", 'acquisitionOrdinal', n."acquisitionOrdinal"::text, 'producingRunId', n."producingRunId", 'producingGeneration', n."producingGeneration"::text, 'observationBlockNumber', n."observationBlockNumber"::text, 'observationBlockHash', n."observationBlockHash", 'startupHeadNumber', n."startupHeadNumber"::text, 'confirmationDepth', n."confirmationDepth"::text, 'finalityPolicy', n."finalityPolicy", 'observedRuntimeHash', n."observedRuntimeHash", 'providerAlias', n."providerAlias", 'payloadJson', n."payloadJson", 'contentHash', n."contentHash", 'createdAt', to_char(n."createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
        ELSE NULL END FROM snapshot_set n
    ), sizes AS MATERIALIZED (

      SELECT COALESCE(sum(CASE tag
        WHEN 'asset' THEN octet_length((data-'interpretation')::text)::bigint
          + COALESCE(octet_length((data->'interpretation')::text),0)
        WHEN 'state' THEN octet_length((data-'assurancePayload')::text)::bigint
          + octet_length(data->>'assurancePayload')
        ELSE octet_length((data-'payloadJson')::text)::bigint + octet_length(data->>'payloadJson')
      END),0)+8192 AS bytes,
      bool_or(data IS NULL OR CASE tag
        WHEN 'asset' THEN octet_length((data-'interpretation')::text)>8192
          OR octet_length((data->'interpretation')::text)>65536
          OR (data->>'assetCount'='1' AND data->>'launchCount'='1'
            AND data->'interpretation'='null'::jsonb)
        WHEN 'state' THEN octet_length(data->>'assurancePayload')>65536
          OR octet_length((data-'assurancePayload')::text)>32768
        ELSE octet_length(data->>'payloadJson')>131072
          OR octet_length((data-'payloadJson')::text)>4096
      END) AS oversized FROM data_rows
    ), summary AS MATERIALIZED (
      SELECT f.overflow, (z.bytes>1740800 OR COALESCE(z.oversized,false)) AS oversized,
        z.bytes::text AS bytes,
        to_char(statement_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "databaseNow"
      FROM flags f CROSS JOIN sizes z
    )
    SELECT 'summary'::text AS tag, to_jsonb(s) AS data FROM summary s
    UNION ALL SELECT d.tag, d.data FROM data_rows d CROSS JOIN summary s
      WHERE NOT s.overflow AND NOT s.oversized
`;
    return owner.validate(() => {
      const checked = validateMetadataProjection(rows, requested);
      if (checked.kind !== "valid")
        return freezeContract({
          kind: "unavailable" as const,
          code: checked.code,
          authority: "preparation-only" as const,
          executionAuthorized: false as const,
          productionTrusted: false as const,
          publicationAuthorized: false as const,
        });
      return assessPersistedEligibility(checked.value, admitted.value);
    });
  });
}
