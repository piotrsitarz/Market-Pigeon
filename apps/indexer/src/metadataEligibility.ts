import {
  addressValue,
  canonicalJson,
  canonicalInput,
  contract,
  decimal,
  freezeContract,
  hashValue,
  identifier,
  list,
  METADATA_HOLD_CODES,
  METADATA_LIMITS,
  record,
  requireContract,
  timestamp,
  type ContractResult,
  type MetadataContractCode,
} from "./metadataContracts.js";
import {
  requireAssurancePurpose,
  validateMetadataAssurance,
  type CanonicalMetadataAssurance,
} from "./metadataAssurance.js";
import {
  validateAssetProjection,
  validatePonsV2AssuranceBinding,
  validatePonsV2LaunchInterpretation,
  type ValidatedLaunchInterpretation,
} from "./ponsV2MetadataEligibility.js";

export type MetadataEligibilityDecision =
  | Readonly<{
      kind: "eligible_projection";
      launch: ValidatedLaunchInterpretation;
      assurance: CanonicalMetadataAssurance;
      coverageAuthority: "synthetic-test-only";
      executionAuthorized: false;
    }>
  | Readonly<{
      kind: "ineligible" | "ambiguous" | "deferred";
      code: MetadataContractCode;
      retryable: false;
    }>;

/**
 * A coverage receipt is untrusted content, never a database authority token.
 * B2A deliberately has no issuer/verifier for authoritative production coverage.
 * Before B2C can trust one, its own fenced SERIALIZABLE boundary must establish:
 * - a fresh primary snapshot and exhaustive ambiguity/asset selection;
 * - complete source/orphan/blocked-stream/policy joins, without truncation;
 * - every retained success AND failure contributor and original anchor;
 * - the whole finite affected-state set, including alternate operations/assurances;
 * - atomic holds under ordered state locks, with generation/revision fencing;
 * - no future-state/anchor/policy scope outside this two-model representation;
 * - receipt scope/content equality rechecked on every mutation and fresh read.
 * A caller boolean, hash, UUID, receipt shape or isolated state list proves none
 * of this. Global incidents remain unsupported; incomplete coverage fails closed.
 */
export function validateIncidentCoverage(input: unknown): ContractResult<
  Readonly<{
    receiptJson: string;
    authority: "unverified";
    productionTrusted: false;
  }>
> {
  return contract(() => {
    const p = record(canonicalInput(input, 8192).value, [
      "version",
      "authority",
      "scope",
      "assetId",
      "eligibilityOutcomeId",
      "assuranceId",
      "anchors",
      "affectedStateIds",
      "heldStateIds",
    ]);
    requireContract(
      p.version === "metadata-coverage-receipt-v1" &&
        ["synthetic-test", "unverified"].includes(String(p.authority)) &&
        p.scope === "finite-state-set",
      "INCIDENT_COVERAGE_UNAVAILABLE",
    );
    identifier(p.assetId);
    identifier(p.eligibilityOutcomeId);
    hashValue(p.assuranceId);
    const states = list(p.affectedStateIds, 3).map((id) => identifier(id));
    const held = list(p.heldStateIds, 3).map((id) => identifier(id));
    requireContract(
      new Set(states).size === states.length &&
        new Set(held).size === held.length &&
        held.every((id) => states.includes(id)),
      "INCIDENT_COVERAGE_UNAVAILABLE",
    );
    const anchors = list(p.anchors, 3);
    for (const anchor of anchors) {
      const a = record(anchor, ["chainId", "blockNumber", "blockHash"]);
      decimal(a.chainId);
      decimal(a.blockNumber);
      hashValue(a.blockHash);
    }
    return freezeContract({
      receiptJson: canonicalJson(p, 8192),
      authority: "unverified" as const,
      productionTrusted: false as const,
    });
  });
}

/** Bounded supplied projections only: no query, mutation, production approval or IO. */
export function resolveMetadataEligibility(input: unknown): MetadataEligibilityDecision {
  const checked = contract(() => {
    const bounded = canonicalJson(input, METADATA_LIMITS.snapshotBytes);
    const p = record(JSON.parse(bounded), [
      "purpose",
      "requestedAsset",
      "assets",
      "interpretations",
      "streams",
      "databaseNow",
      "assurance",
      "holds",
      "revokedAssuranceIds",
      "anchors",
      "coverage",
    ]);
    requireContract(p.purpose === "synthetic-test" || p.purpose === "production");
    const requested = record(p.requestedAsset, ["chainId", "tokenAddress"]);
    requireContract(requested.chainId === "4663", "ASSET_INELIGIBLE");
    const token = addressValue(requested.tokenAddress);
    // Overall serialization limits already bound this projection. Classify
    // multiplicity before the per-row cap or validation can conceal ambiguity.
    requireContract(Array.isArray(p.assets));
    requireContract(p.assets.length > 0, "ASSET_INELIGIBLE");
    requireContract(p.assets.length === 1, "LAUNCH_AMBIGUOUS");
    const assets = list(p.assets, 3).map(validateAssetProjection);
    requireContract(
      assets.every((a) => a.chainId === requested.chainId && a.tokenAddress === token),
      "ASSET_INELIGIBLE",
    );

    // No metadata completion/operation/version filter is accepted by this API.
    // Preserve multiplicity before detailed validation: a malformed alternative
    // cannot be silently discarded to manufacture one valid interpretation.
    requireContract(Array.isArray(p.interpretations));
    requireContract(p.interpretations.length > 0, "ASSET_INELIGIBLE");
    requireContract(p.interpretations.length === 1, "LAUNCH_AMBIGUOUS");
    const interpretations = list(p.interpretations, 3);
    const validated = validatePonsV2LaunchInterpretation(interpretations[0]);
    requireContract(
      validated.kind === "valid",
      validated.kind === "rejected" ? validated.code : "PROVENANCE_INVALID",
    );
    const launch = validated.value;
    const r = launch.receipt;
    requireContract(
      r.assetId === assets[0].id && r.tokenAddress === token,
      "RELATIONSHIP_CONTRADICTION",
    );

    const databaseNow = timestamp(p.databaseNow);
    let active = false;
    for (const value of list(p.streams, 32)) {
      const s = record(value, [
        "id",
        "sourceDeploymentId",
        "processingIdentityId",
        "mode",
        "fromBlock",
        "toBlock",
        "status",
        "writerRunId",
        "leaseExpiresAt",
      ]);
      identifier(s.id);
      identifier(s.sourceDeploymentId);
      identifier(s.processingIdentityId);
      requireContract(
        s.mode === "backfill" && ["active", "completed", "blocked"].includes(String(s.status)),
        "STREAM_INVALID",
      );
      const from = decimal(s.fromBlock);
      const to = decimal(s.toBlock);
      requireContract(
        from <= to && (s.writerRunId === null) === (s.leaseExpiresAt === null),
        "STREAM_INVALID",
      );
      if (s.writerRunId !== null) {
        identifier(s.writerRunId);
        const expires = timestamp(s.leaseExpiresAt);
        requireContract(s.status === "active", "STREAM_INVALID");
        if (s.sourceDeploymentId === r.sourceDeploymentId && expires > databaseNow) active = true;
      }
      requireContract(
        !(
          s.status === "blocked" &&
          s.sourceDeploymentId === r.sourceDeploymentId &&
          s.processingIdentityId === r.processingIdentityId &&
          from <= BigInt(r.blockNumber) &&
          to >= BigInt(r.blockNumber)
        ),
        "SOURCE_STREAM_BLOCKED",
      );
    }

    const assuranceResult = validateMetadataAssurance(p.assurance);
    requireContract(
      assuranceResult.kind === "valid",
      assuranceResult.kind === "rejected" ? assuranceResult.code : "ASSURANCE_INVALID",
    );
    const assurance = assuranceResult.value;
    validatePonsV2AssuranceBinding(assurance);
    for (const hold of list(p.holds, 3)) {
      const h = record(hold, ["stateId", "assetId", "eligibilityOutcomeId", "assuranceId", "code"]);
      identifier(h.stateId);
      requireContract(
        h.assetId === r.assetId &&
          h.eligibilityOutcomeId === r.outcomeId &&
          h.assuranceId === assurance.assuranceId &&
          METADATA_HOLD_CODES.includes(h.code as never),
        "INPUT_INVALID",
      );
      requireContract(false, "METADATA_HELD");
    }
    const revocations = list(p.revokedAssuranceIds, 32).map(hashValue);
    requireContract(
      !revocations.includes(assurance.assuranceId as `0x${string}`),
      "ASSURANCE_REVOKED",
    );

    const expectedAnchors = new Map<string, string>([
      [`${r.chainId}:${r.blockNumber}`, r.blockHash],
    ]);
    const anchors = list(p.anchors, 3);
    for (const anchor of anchors) {
      const a = record(anchor, ["chainId", "blockNumber", "blockHash", "status"]);
      requireContract(a.chainId === r.chainId, "ANCHOR_CONTRADICTION");
      decimal(a.blockNumber);
      const hash = hashValue(a.blockHash);
      const key = `${a.chainId}:${a.blockNumber}`;
      requireContract(
        a.status === "recorded_observation" &&
          (!expectedAnchors.has(key) || expectedAnchors.get(key) === hash),
        "ANCHOR_CONTRADICTION",
      );
      expectedAnchors.set(key, hash);
    }
    const coverage = validateIncidentCoverage(p.coverage);
    requireContract(coverage.kind === "valid", "INCIDENT_COVERAGE_UNAVAILABLE");
    const c = JSON.parse(coverage.value.receiptJson) as Record<string, unknown>;
    requireContract(
      c.assetId === r.assetId &&
        c.eligibilityOutcomeId === r.outcomeId &&
        c.assuranceId === assurance.assuranceId,
      "INCIDENT_COVERAGE_UNAVAILABLE",
    );
    const covered = c.anchors as Array<{ chainId: string; blockNumber: string; blockHash: string }>;
    requireContract(
      covered.length === expectedAnchors.size &&
        new Set(covered.map((a) => `${a.chainId}:${a.blockNumber}`)).size === covered.length &&
        covered.every(
          (a) => expectedAnchors.get(`${a.chainId}:${a.blockNumber}`) === a.blockHash,
        ) &&
        (c.affectedStateIds as string[]).length === (c.heldStateIds as string[]).length,
      "INCIDENT_COVERAGE_UNAVAILABLE",
    );
    // Even a correctly shaped receipt remains unverified. Production has no
    // coverage authority implementation AND no approved complete assurance.
    requireAssurancePurpose(assurance, p.purpose);
    requireContract(
      p.purpose === "synthetic-test" && c.authority === "synthetic-test",
      "INCIDENT_COVERAGE_UNAVAILABLE",
    );
    requireContract(!active, "INGESTION_ACTIVE");
    return freezeContract({
      kind: "eligible_projection" as const,
      launch,
      assurance,
      coverageAuthority: "synthetic-test-only" as const,
      executionAuthorized: false as const,
    });
  });
  if (checked.kind === "valid") return checked.value;
  const code = checked.code;
  return {
    kind:
      code === "LAUNCH_AMBIGUOUS"
        ? "ambiguous"
        : ["INGESTION_ACTIVE", "INCIDENT_COVERAGE_UNAVAILABLE"].includes(code)
          ? "deferred"
          : "ineligible",
    code,
    retryable: false,
  };
}
