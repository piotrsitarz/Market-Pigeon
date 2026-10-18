import {
  canonicalJson,
  canonicalInput,
  contract,
  decimal,
  hashValue,
  identifier,
  METADATA_HOLD_CODES,
  METADATA_LIMITS,
  list,
  parseCanonicalJson,
  record,
  requireContract,
  timestamp,
  uuid,
  type ContractResult,
} from "./metadataContracts.js";
import { metadataFields, validateMetadataAssurance } from "./metadataAssurance.js";

/** Row representability only. No transition, fencing, confirmation or reuse API. */
export function validateMetadataStateShape(
  input: unknown,
): ContractResult<Readonly<{ authority: "row-shape-only" }>> {
  return contract(() => {
    const p = record(canonicalInput(input, METADATA_LIMITS.snapshotBytes).value, [
      "id",
      "assetId",
      "eligibilityOutcomeId",
      "capability",
      "assuranceId",
      "assurancePayload",
      "operationKey",
      "phase",
      "resolutionStatus",
      "acquisitionCount",
      "activeOrdinal",
      "pendingOrdinal",
      "ownerRunId",
      "generation",
      "revision",
      "leaseExpiresAt",
      "confirmedThroughOrdinal",
      "confirmingGeneration",
      "resolutionInputsJson",
      "holdCode",
      "holdContextJson",
      "heldAt",
      "cooldownUntil",
      "diagnosticsJson",
    ]);
    identifier(p.id);
    identifier(p.assetId);
    identifier(p.eligibilityOutcomeId);
    hashValue(p.assuranceId);
    requireContract(
      p.capability === "token-metadata" && p.operationKey === "initial-v1",
      "STATE_INVALID",
    );
    const assurance = validateMetadataAssurance({
      assuranceId: p.assuranceId,
      payload: p.assurancePayload,
    });
    requireContract(assurance.kind === "valid", "ASSURANCE_INVALID");
    const count = decimal(p.acquisitionCount, 3n);
    const gen = decimal(p.generation);
    const rev = decimal(p.revision);
    requireContract(rev >= gen && gen >= count, "STATE_INVALID");
    const nullable = (value: unknown): bigint | null =>
      value === null ? null : decimal(value, count);
    const active = nullable(p.activeOrdinal);
    const pending = nullable(p.pendingOrdinal);
    const confirmed = nullable(p.confirmedThroughOrdinal);
    requireContract(
      [active, pending, confirmed].every((x) => x === null || x > 0n),
      "STATE_INVALID",
    );
    const confirming =
      p.confirmingGeneration === null ? null : decimal(p.confirmingGeneration, gen);
    requireContract(
      confirming === null || (confirmed !== null && confirming >= confirmed),
      "STATE_INVALID",
    );
    requireContract(active === null || confirmed === null || confirmed < active, "STATE_INVALID");
    requireContract(
      ["pending", "complete", "settled_partial", "retryable_partial", "retryable"].includes(
        String(p.resolutionStatus),
      ),
      "STATE_INVALID",
    );
    if (p.phase === "idle" || p.phase === "blocked")
      requireContract(
        p.ownerRunId === null && p.leaseExpiresAt === null && active === null && pending === null,
        "STATE_INVALID",
      );
    else {
      uuid(p.ownerRunId);
      timestamp(p.leaseExpiresAt);
      requireContract(
        gen > 0n &&
          active !== null &&
          active === count &&
          (p.phase === "claimed"
            ? pending === null
            : p.phase === "observation_pending" && pending === active),
        "STATE_INVALID",
      );
    }
    if (p.holdCode === null)
      requireContract(
        p.holdContextJson === null && p.heldAt === null && p.phase !== "blocked",
        "STATE_INVALID",
      );
    else {
      requireContract(
        METADATA_HOLD_CODES.includes(p.holdCode as never) &&
          p.phase === "blocked" &&
          confirming === null,
        "STATE_INVALID",
      );
      timestamp(p.heldAt);
      const hold = record(parseCanonicalJson(p.holdContextJson, 4096), [
        "version",
        "code",
        "anchor",
        "assuranceId",
      ]);
      requireContract(
        hold.version === "metadata-hold-v1" && hold.code === p.holdCode,
        "STATE_INVALID",
      );
      if (hold.anchor !== null) {
        const anchor = record(hold.anchor, ["chainId", "blockNumber", "blockHash"]);
        decimal(anchor.chainId);
        decimal(anchor.blockNumber);
        hashValue(anchor.blockHash);
      }
      if (hold.assuranceId !== null) hashValue(hold.assuranceId);
      if (["canonicality_mismatch", "anchor_invalidated"].includes(String(p.holdCode)))
        requireContract(hold.anchor !== null, "STATE_INVALID");
      if (p.holdCode === "assurance_revoked")
        requireContract(hold.assuranceId === p.assuranceId, "STATE_INVALID");
    }
    if (p.cooldownUntil !== null) timestamp(p.cooldownUntil);
    const basis = parseCanonicalJson(p.resolutionInputsJson, 8192);
    if (canonicalJson(basis, 8192) === "{}") requireContract(confirmed === null, "STATE_INVALID");
    else {
      const resolution = record(basis, ["version", "fields"]);
      requireContract(
        resolution.version === "metadata-resolution-inputs-v1" && confirmed !== null,
        "STATE_INVALID",
      );
      const fields = list(resolution.fields, 9);
      requireContract(fields.length > 0, "STATE_INVALID");
      const seen = new Set<string>();
      for (const value of fields) {
        const f = record(value, [
          "field",
          "snapshotId",
          "acquisitionOrdinal",
          "contentHash",
          "blockNumber",
          "blockHash",
          "status",
        ]);
        requireContract(
          metadataFields.includes(f.field as never) &&
            !seen.has(String(f.field)) &&
            ["valid", "empty", "invalid", "unavailable"].includes(String(f.status)),
          "STATE_INVALID",
        );
        seen.add(String(f.field));
        identifier(f.snapshotId);
        hashValue(f.contentHash);
        hashValue(f.blockHash);
        decimal(f.blockNumber);
        requireContract(decimal(f.acquisitionOrdinal, confirmed) > 0n, "STATE_INVALID");
      }
      // Existence, full disposition equality and completeness of this retained
      // basis require B2C/D joins; a shape-valid basis is never reusable authority.
    }
    const diagnostics = parseCanonicalJson(p.diagnosticsJson, 4096);
    if (canonicalJson(diagnostics, 4096) !== "{}") {
      const d = record(diagnostics, ["version", "code", "runId"]);
      requireContract(d.version === "metadata-diagnostics-v1", "STATE_INVALID");
      if (d.code !== null) identifier(d.code, 64);
      if (d.runId !== null) uuid(d.runId);
    }
    return { authority: "row-shape-only" as const };
  });
}
