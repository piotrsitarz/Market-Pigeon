// Preparation is historical evidence, never a durable protocol receipt.
import type { TransactionOutcome } from "@market-pigeon/db/metadata-operator";
import {
  contract,
  freezeContract,
  requireContract,
  type MetadataContractCode,
} from "./metadataContracts.js";
import { requireAssurancePurpose, validateMetadataAssurance } from "./metadataAssurance.js";
import { readMetadataState, type MetadataState } from "./metadataTransitions.js";
import { resolveMetadataHistory, type MetadataHistory } from "./metadataResolution.js";
import {
  expectedPonsV2MetadataRuntimeHash,
  validatePonsV2AssuranceBinding,
  validatePonsV2LaunchInterpretation,
  type ValidatedLaunchInterpretation,
} from "./ponsV2MetadataEligibility.js";
import type { AssetIdentity, ValidatedMetadataProjection } from "./metadataProjection.js";

export type PreparationRequest = Readonly<{
  assets: readonly AssetIdentity[];
  purpose: "production" | "synthetic-test";
  priorMutation: "none" | "unresolved";
  incidentScope: "requested-assets-only" | "global-anchor" | "future-assurance" | "unknown";
}>;
const limits = Object.freeze({
  authority: "preparation-only" as const,
  executionAuthorized: false as const,
  productionTrusted: false as const,
  publicationAuthorized: false as const,
});
export type MetadataPreparation = Readonly<
  typeof limits & {
    kind:
      | "prepared"
      | "rejected_input"
      | "ambiguous"
      | "ineligible"
      | "excluded"
      | "deferred"
      | "unavailable";
    code: string;
    databaseNow?: string;
    projectedBytes?: string;
    observations?: readonly Readonly<{
      asset: AssetIdentity;
      launch: ValidatedLaunchInterpretation;
      statePresence: "observed" | "not-observed";
      states: readonly Readonly<{
        stateId: string;
        state: MetadataState;
        history: MetadataHistory;
      }>[];
    }>[];
  }
>;
export function unavailablePreparation(code: string): MetadataPreparation {
  // A stable internal code, never raw database/exception text.
  return freezeContract({
    ...limits,
    kind: "unavailable" as const,
    code: /^[A-Z][A-Z0-9_]{0,127}$/.test(code) ? code : "PREPARATION_UNAVAILABLE",
  });
}
/** Preserve the owner's outcome separately. Missing/uncertain values authorize nothing. */
export function preparationFromOutcome(
  outcome: TransactionOutcome<MetadataPreparation>,
): MetadataPreparation {
  if (outcome.outcome === "not_committed" && outcome.value?.kind === "rejected_input")
    return outcome.value;
  return outcome.outcome === "committed" && outcome.value
    ? outcome.value
    : unavailablePreparation(
        outcome.outcome === "committed" ? "PREPARATION_RESULT_ABSENT" : outcome.code,
      );
}

function category(code: MetadataContractCode): MetadataPreparation["kind"] {
  if (code === "LAUNCH_AMBIGUOUS") return "ambiguous";
  if (
    [
      "METADATA_HELD",
      "SOURCE_STREAM_BLOCKED",
      "PROVENANCE_INVALID",
      "RELATIONSHIP_CONTRADICTION",
      "ANCHOR_CONTRADICTION",
      "STATE_INVALID",
      "STATE_IDENTITY_MISMATCH",
    ].includes(code)
  )
    return "excluded";
  if (
    ["INGESTION_ACTIVE", "ASSURANCE_NOT_APPROVED", "INCIDENT_COVERAGE_UNAVAILABLE"].includes(code)
  )
    return "deferred";
  return "ineligible";
}

/** All supplied state is detached again. No approval argument or coverage issuer exists. */
export function assessPersistedEligibility(
  projection: ValidatedMetadataProjection,
  request: PreparationRequest,
): MetadataPreparation {
  if (projection.overflow || projection.oversized)
    return freezeContract({
      ...limits,
      kind: "deferred" as const,
      code: projection.overflow ? "PROJECTION_SCOPE_OVERFLOW" : "PROJECTION_TOO_LARGE",
    });
  if (request.incidentScope !== "requested-assets-only")
    return freezeContract({
      ...limits,
      kind: "deferred" as const,
      code: "INCIDENT_SCOPE_UNSUPPORTED",
    });
  if (request.priorMutation === "unresolved")
    return freezeContract({
      ...limits,
      kind: "deferred" as const,
      code: "PRIOR_MUTATION_UNSYNCHRONIZED",
    });
  const checked = contract(() => {
    const states = projection.states.map(readMetadataState);
    const snapshots = projection.snapshots;
    const stateIds = new Set(states.map((s) => s.id));
    requireContract(
      stateIds.size === states.length && snapshots.every((s) => stateIds.has(String(s.stateId))),
      "STATE_INVALID",
    );
    const seenStates = new Set<string>();
    const observations = projection.assets.map((entry) => {
      requireContract(entry.assetCount !== "2" && entry.launchCount !== "2", "LAUNCH_AMBIGUOUS");
      requireContract(entry.assetCount === "1" && entry.launchCount === "1", "ASSET_INELIGIBLE");
      const launch = validatePonsV2LaunchInterpretation(entry.interpretation);
      requireContract(
        launch.kind === "valid",
        launch.kind === "rejected" ? launch.code : "PROVENANCE_INVALID",
      );
      const r = launch.value.receipt;
      const asset = request.assets[Number(entry.request) - 1];
      requireContract(
        r.chainId === asset.chainId && r.tokenAddress === asset.tokenAddress,
        "RELATIONSHIP_CONTRADICTION",
      );
      requireContract(!entry.streamsInvalid, "STREAM_INVALID");
      requireContract(!entry.blocked, "SOURCE_STREAM_BLOCKED");
      requireContract(!entry.active, "INGESTION_ACTIVE");
      const expectedRuntimeHash = expectedPonsV2MetadataRuntimeHash(launch.value);
      const histories = states
        .filter((s) => s.assetId === r.assetId)
        .map((state) => {
          seenStates.add(state.id);
          requireContract(state.eligibilityOutcomeId === r.outcomeId, "STATE_IDENTITY_MISMATCH");
          requireContract(state.phase !== "blocked" && state.holdCode === null, "METADATA_HELD");
          const assurance = validateMetadataAssurance({
            assuranceId: state.assuranceId,
            payload: state.assurancePayload,
          });
          requireContract(assurance.kind === "valid", "ASSURANCE_INVALID");
          validatePonsV2AssuranceBinding(assurance.value);
          requireAssurancePurpose(assurance.value, request.purpose);
          const history = resolveMetadataHistory(
            state,
            snapshots.filter((s) => s.stateId === state.id),
            {
              purpose: request.purpose,
              stateId: state.id,
              assurance: assurance.value,
              launch: launch.value,
              expectedRuntimeHash,
            },
          );
          requireContract(
            history.kind === "valid",
            history.kind === "rejected" ? history.code : "SNAPSHOT_INVALID",
          );
          return { stateId: state.id, state, history: history.value };
        });
      return {
        asset,
        launch: launch.value,
        statePresence: histories.length ? ("observed" as const) : ("not-observed" as const),
        states: histories,
      };
    });
    requireContract(seenStates.size === states.length, "STATE_IDENTITY_MISMATCH");
    // No production assurance or complete incident coverage is delivered by A,
    // including when no state was observed in the statement snapshot.
    requireContract(request.purpose === "synthetic-test", "ASSURANCE_NOT_APPROVED");
    return observations;
  });
  if (checked.kind !== "valid")
    return freezeContract({ ...limits, kind: category(checked.code), code: checked.code });
  return freezeContract({
    ...limits,
    kind: "prepared" as const,
    code: "PREPARATION_ONLY",
    databaseNow: projection.databaseNow,
    projectedBytes: projection.projectedBytes,
    // Own a detached asset list even when a pure caller supplied a mutable request.
    observations: checked.value.map((o) => ({ ...o, asset: { ...o.asset } })),
  });
}
