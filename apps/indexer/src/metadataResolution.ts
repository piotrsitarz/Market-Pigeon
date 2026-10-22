// Internal historical content only. No publication, acquisition or mutation authority.
import {
  canonicalJson,
  canonicalInput,
  contract,
  decimal,
  freezeContract,
  list,
  parseCanonicalJson,
  record,
  requireContract,
  type ContractResult,
} from "./metadataContracts.js";
import { metadataFields, type MetadataField } from "./metadataAssurance.js";
import { readMetadataState, type MetadataState } from "./metadataTransitions.js";
import {
  validateMetadataSnapshotProjection,
  type CanonicalMetadataSnapshot,
  type SnapshotValidationContext,
} from "./metadataSnapshot.js";

export type HistoryContext = Omit<
  SnapshotValidationContext,
  "acquisitionOrdinal" | "producingRunId" | "producingGeneration" | "historicalSnapshots"
>;
export type FieldObservation = Readonly<{
  field: MetadataField;
  disposition: Readonly<Record<string, unknown>>;
  snapshotId: string;
  acquisitionOrdinal: string;
  contentHash: string;
  blockNumber: string;
  blockHash: string;
  producingRunId: string;
  producingGeneration: string;
}>;
export type HistoryBasis = Readonly<{
  fields: readonly FieldObservation[];
  contributors: readonly CanonicalMetadataSnapshot[];
  resolutionStatus: MetadataState["resolutionStatus"];
}>;
export type MetadataHistory = Readonly<{
  authority: "historical-content-only";
  confirmedBasis: HistoryBasis;
  pendingCandidate: HistoryBasis | null;
  acquisitionLimitReached: boolean;
}>;

function basis(snapshots: readonly CanonicalMetadataSnapshot[]): HistoryBasis {
  const fields = new Map<MetadataField, FieldObservation>();
  for (const snapshot of snapshots) {
    const p = JSON.parse(snapshot.payloadJson);
    for (const field of metadataFields) {
      const disposition = p.fields[field] as Record<string, unknown>;
      if (disposition.status === "not_requested") continue;
      const previous = fields.get(field);
      if (previous && previous.disposition.retryable === false) {
        // A later transient failure cannot erase settled content. Two settled
        // observations must agree, including empty/terminal dispositions.
        if (disposition.retryable === false)
          requireContract(
            previous.disposition.status === disposition.status &&
              previous.disposition.value === disposition.value &&
              previous.disposition.reason === disposition.reason &&
              previous.disposition.rawHash === disposition.rawHash,
            "RELATIONSHIP_CONTRADICTION",
          );
        continue;
      }
      fields.set(field, {
        field,
        disposition,
        snapshotId: p.snapshotId,
        acquisitionOrdinal: p.acquisitionOrdinal,
        contentHash: snapshot.contentHash,
        blockNumber: p.observation.blockNumber,
        blockHash: p.observation.blockHash,
        producingRunId: p.producingRunId,
        producingGeneration: p.producingGeneration,
      });
    }
  }
  const values = metadataFields.flatMap((field) => (fields.has(field) ? [fields.get(field)!] : []));
  const successes = values.filter((f) =>
    ["valid", "empty"].includes(String(f.disposition.status)),
  ).length;
  const unresolved = values.length < 9 || values.some((f) => f.disposition.retryable === true);
  const resolutionStatus =
    snapshots.length === 0
      ? "pending"
      : successes === 9
        ? "complete"
        : !unresolved
          ? "settled_partial"
          : successes > 0
            ? "retryable_partial"
            : "retryable";
  return { fields: values, contributors: [...snapshots], resolutionStatus };
}

/** Revalidate actual persisted observations; holes remain holes, never observations. */
export function resolveMetadataHistory(
  stateInput: unknown,
  snapshotRows: unknown,
  context: HistoryContext,
): ContractResult<MetadataHistory> {
  return contract(() => {
    const state = readMetadataState(stateInput);
    requireContract(
      state.id === context.stateId &&
        state.assuranceId === context.assurance.assuranceId &&
        state.assurancePayload === context.assurance.payloadJson &&
        state.assetId === context.launch.receipt.assetId &&
        state.eligibilityOutcomeId === context.launch.receipt.outcomeId,
      "STATE_IDENTITY_MISMATCH",
    );
    // Bound/detach each document separately: a batch is not one B2A document.
    const rows = list(snapshotRows, 3).map(
      (row) => canonicalInput(row, 1_740_800).value as Record<string, unknown>,
    );
    rows.sort((a, b) =>
      Number(decimal(a.acquisitionOrdinal, 3n) - decimal(b.acquisitionOrdinal, 3n)),
    );
    const snapshots: CanonicalMetadataSnapshot[] = [];
    const ids = new Set<string>();
    let ordinal = 0n;
    let generation = 0n;
    for (const row of rows) {
      const nextOrdinal = decimal(row.acquisitionOrdinal, 3n);
      const nextGeneration = decimal(row.producingGeneration);
      requireContract(
        nextOrdinal > ordinal &&
          nextOrdinal <= BigInt(state.acquisitionCount) &&
          nextGeneration > generation &&
          nextGeneration <= BigInt(state.generation) &&
          typeof row.id === "string" &&
          !ids.has(row.id),
        "SNAPSHOT_INVALID",
      );
      const checked = validateMetadataSnapshotProjection(row, {
        ...context,
        acquisitionOrdinal: String(nextOrdinal),
        producingRunId: row.producingRunId as string,
        producingGeneration: String(nextGeneration),
        historicalSnapshots: snapshots,
      });
      requireContract(
        checked.kind === "valid",
        checked.kind === "rejected" ? checked.code : "SNAPSHOT_INVALID",
      );
      ids.add(row.id);
      ordinal = nextOrdinal;
      generation = nextGeneration;
      snapshots.push(checked.value);
    }
    const watermark =
      state.confirmedThroughOrdinal === null ? 0n : BigInt(state.confirmedThroughOrdinal);
    const historical = snapshots.filter(
      (s) => BigInt(JSON.parse(s.payloadJson).acquisitionOrdinal) <= watermark,
    );
    requireContract(
      watermark === 0n ||
        historical.some((s) => JSON.parse(s.payloadJson).acquisitionOrdinal === String(watermark)),
      "PROVENANCE_INVALID",
    );
    if (historical.length > 0) {
      requireContract(state.confirmingGeneration !== null, "PROVENANCE_INVALID");
      const confirmingGeneration = BigInt(state.confirmingGeneration);
      requireContract(
        historical.every(
          (s) => BigInt(JSON.parse(s.payloadJson).producingGeneration) <= confirmingGeneration,
        ),
        "PROVENANCE_INVALID",
      );
    }
    const confirmedBasis = basis(historical);
    const candidateBasis = basis(snapshots);
    const stored = parseCanonicalJson(state.resolutionInputsJson, 8192);
    if (watermark > 0n) {
      const p = record(stored, ["version", "fields"]);
      const expected = confirmedBasis.fields.map((f) => ({
        field: f.field,
        snapshotId: f.snapshotId,
        acquisitionOrdinal: f.acquisitionOrdinal,
        contentHash: f.contentHash,
        blockNumber: f.blockNumber,
        blockHash: f.blockHash,
        status: f.disposition.status,
      }));
      const actual = list(p.fields, 9);
      requireContract(
        actual.length === expected.length &&
          expected.every((f) =>
            actual.some((a) => canonicalJson(a, 1024) === canonicalJson(f, 1024)),
          ) &&
          state.resolutionStatus === confirmedBasis.resolutionStatus,
        "PROVENANCE_INVALID",
      );
    }
    const candidates = snapshots.filter(
      (s) => BigInt(JSON.parse(s.payloadJson).acquisitionOrdinal) > watermark,
    );
    requireContract(
      candidates.length <= 1 &&
        candidates.every((s) => {
          const p = JSON.parse(s.payloadJson);
          return (
            state.phase === "observation_pending" &&
            p.acquisitionOrdinal === state.pendingOrdinal &&
            BigInt(p.producingGeneration) <= BigInt(state.generation)
          );
        }),
      "STATE_INVALID",
    );
    requireContract(
      state.phase !== "observation_pending" || candidates.length === 1,
      "PROVENANCE_INVALID",
    );
    // candidate fields are a separate proposed composite, never promoted here.
    return freezeContract({
      authority: "historical-content-only" as const,
      confirmedBasis,
      pendingCandidate: candidates.length ? candidateBasis : null,
      acquisitionLimitReached: state.acquisitionCount === "3",
    });
  });
}
