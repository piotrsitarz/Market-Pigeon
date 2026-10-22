// Internal state-row algebra. A valid decision is never database/eligibility authority.
import {
  canonicalInput,
  canonicalJson,
  contract,
  decimal,
  freezeContract,
  identifier,
  list,
  METADATA_LIMITS,
  record,
  requireContract,
  timestamp,
  uuid,
} from "./metadataContracts.js";
import { validateMetadataStateShape } from "./metadataState.js";
import { validateMetadataAssurance } from "./metadataAssurance.js";

export type MetadataState = Readonly<{
  id: string;
  assetId: string;
  eligibilityOutcomeId: string;
  capability: "token-metadata";
  assuranceId: string;
  assurancePayload: string;
  operationKey: "initial-v1";
  phase: "idle" | "claimed" | "observation_pending" | "blocked";
  resolutionStatus: "pending" | "complete" | "settled_partial" | "retryable_partial" | "retryable";
  acquisitionCount: string;
  activeOrdinal: string | null;
  pendingOrdinal: string | null;
  ownerRunId: string | null;
  generation: string;
  revision: string;
  leaseExpiresAt: string | null;
  confirmedThroughOrdinal: string | null;
  confirmingGeneration: string | null;
  resolutionInputsJson: string;
  holdCode: string | null;
  holdContextJson: string | null;
  heldAt: string | null;
  cooldownUntil: string | null;
  diagnosticsJson: string;
}>;
export const identityFields = Object.freeze([
  "id",
  "assetId",
  "eligibilityOutcomeId",
  "capability",
  "assuranceId",
  "assurancePayload",
  "operationKey",
] as const);
export const fenceFields = Object.freeze([
  ...identityFields,
  "ownerRunId",
  "generation",
  "revision",
  "phase",
  "acquisitionCount",
  "activeOrdinal",
  "pendingOrdinal",
  "leaseExpiresAt",
] as const);
export type MetadataFence = Pick<MetadataState, (typeof fenceFields)[number]> &
  Readonly<{ lease: "live" | "expired" | "absent" }>;
export type StateTransition =
  | Readonly<{ kind: "reserve"; ownerRunId: string; leaseMs: string }>
  | Readonly<{ kind: "invalidate"; holdCode: string; holdContextJson: string }>;

export function readMetadataState(input: unknown): MetadataState {
  const detached = canonicalInput(input, METADATA_LIMITS.snapshotBytes).value;
  requireContract(validateMetadataStateShape(detached).kind === "valid", "STATE_INVALID");
  return freezeContract(detached as MetadataState);
}
export function stateFence(state: MetadataState, lease: MetadataFence["lease"]): MetadataFence {
  return freezeContract(
    Object.fromEntries([
      ...fenceFields.map((key) => [key, state[key]]),
      ["lease", lease],
    ]) as MetadataFence,
  );
}
export function readMetadataFence(input: unknown): MetadataFence {
  const p = record(canonicalInput(input, METADATA_LIMITS.snapshotBytes).value, [
    ...fenceFields,
    "lease",
  ]);
  for (const key of ["id", "assetId", "eligibilityOutcomeId"] as const) identifier(p[key]);
  requireContract(
    p.capability === "token-metadata" && p.operationKey === "initial-v1",
    "STATE_INVALID",
  );
  requireContract(
    validateMetadataAssurance({ assuranceId: p.assuranceId, payload: p.assurancePayload }).kind ===
      "valid",
    "ASSURANCE_INVALID",
  );
  // Validate the complete identity/phase/ordinal shape through the existing B2A validator
  // when it is compared with a real state below, rather than creating another row validator.
  decimal(p.generation);
  decimal(p.revision);
  decimal(p.acquisitionCount, 3n);
  for (const key of ["activeOrdinal", "pendingOrdinal"] as const)
    if (p[key] !== null) requireContract(decimal(p[key], 3n) > 0n, "STATE_INVALID");
  if (p.ownerRunId !== null) uuid(p.ownerRunId);
  if (p.leaseExpiresAt !== null) timestamp(p.leaseExpiresAt);
  requireContract(["live", "expired", "absent"].includes(String(p.lease)), "STATE_INVALID");
  requireContract(
    ["idle", "claimed", "observation_pending", "blocked"].includes(String(p.phase)),
    "STATE_INVALID",
  );
  return freezeContract(p as MetadataFence);
}

export function checkMetadataFence(
  state: MetadataState,
  fence: MetadataFence,
  dbNow: string,
): void {
  timestamp(dbNow);
  for (const key of identityFields)
    requireContract(state[key] === fence[key], "STATE_IDENTITY_MISMATCH");
  requireContract(state.ownerRunId === fence.ownerRunId, "STATE_OWNER_MISMATCH");
  requireContract(state.generation === fence.generation, "STATE_GENERATION_MISMATCH");
  requireContract(state.revision === fence.revision, "STATE_REVISION_MISMATCH");
  requireContract(state.phase === fence.phase, "STATE_PHASE_MISMATCH");
  requireContract(
    state.acquisitionCount === fence.acquisitionCount &&
      state.activeOrdinal === fence.activeOrdinal &&
      state.pendingOrdinal === fence.pendingOrdinal,
    "STATE_ORDINAL_MISMATCH",
  );
  requireContract(state.leaseExpiresAt === fence.leaseExpiresAt, "STATE_LEASE_MISMATCH");
  const now = Date.parse(dbNow);
  requireContract(
    fence.lease === "absent"
      ? state.leaseExpiresAt === null
      : state.leaseExpiresAt !== null &&
          (fence.lease === "live"
            ? Date.parse(state.leaseExpiresAt) > now
            : Date.parse(state.leaseExpiresAt) <= now),
    "STATE_LEASE_PRECONDITION",
  );
}

/** At most three participants, detached before any asynchronous transaction admission. */
export function readMetadataParticipants(input: unknown) {
  return contract(() => {
    const values = list(input, 3);
    requireContract(values.length > 0);
    const participants = values.map((value) => {
      const p = record(value, ["expected", "create"]);
      const expected = readMetadataFence(p.expected);
      const create = p.create === null ? null : readMetadataState(p.create);
      if (create) {
        requireContract(
          create.phase === "idle" &&
            create.generation === "0" &&
            create.revision === "0" &&
            create.acquisitionCount === "0" &&
            create.confirmedThroughOrdinal === null &&
            create.confirmingGeneration === null &&
            create.resolutionStatus === "pending" &&
            create.resolutionInputsJson === "{}" &&
            create.cooldownUntil === null &&
            create.diagnosticsJson === "{}",
          "STATE_INVALID",
        );
        checkMetadataFence(create, expected, "2000-01-01T00:00:00.000Z");
      }
      return freezeContract({ expected, create });
    });
    requireContract(new Set(participants.map((p) => p.expected.id)).size === participants.length);
    requireContract(
      new Set(
        participants.map((p) =>
          canonicalJson(
            [
              p.expected.assetId,
              p.expected.eligibilityOutcomeId,
              p.expected.assuranceId,
              p.expected.operationKey,
            ],
            1024,
          ),
        ),
      ).size === participants.length,
    );
    // ASCII identifiers; no locale-dependent collation. All writers use exactly this order.
    return freezeContract(participants.sort((a, b) => (a.expected.id < b.expected.id ? -1 : 1)));
  });
}

/** Reserve is a pure contract only; its durable workflow is explicitly outside B2B-C. */
export function decideMetadataTransition(
  input: unknown,
  expected: unknown,
  command: unknown,
  dbNow: string,
) {
  return contract(() => {
    const before = readMetadataState(input);
    const fence = readMetadataFence(expected);
    checkMetadataFence(before, fence, dbNow);
    const c = canonicalInput(command, 8192).value;
    requireContract(c !== null && typeof c === "object" && "kind" in c);
    requireContract(before.phase !== "blocked", "METADATA_HELD");
    const next = { ...before, revision: (decimal(before.revision) + 1n).toString() };
    if (c.kind === "reserve") {
      const p = record(c, ["kind", "ownerRunId", "leaseMs"]);
      uuid(p.ownerRunId);
      requireContract(typeof p.leaseMs === "string");
      const ms = decimal(p.leaseMs, 215_000n);
      requireContract(
        ms > 0n &&
          before.phase === "idle" &&
          fence.lease === "absent" &&
          !["complete", "settled_partial"].includes(before.resolutionStatus) &&
          (before.confirmedThroughOrdinal === null
            ? before.confirmingGeneration === null
            : before.confirmingGeneration === before.generation) &&
          (before.cooldownUntil === null || Date.parse(before.cooldownUntil) <= Date.parse(dbNow)),
        "STATE_INVALID",
      );
      requireContract(decimal(before.acquisitionCount, 3n) < 3n, "STATE_ORDINAL_EXHAUSTED");
      next.generation = (decimal(before.generation) + 1n).toString();
      next.acquisitionCount = (decimal(before.acquisitionCount) + 1n).toString();
      next.activeOrdinal = next.acquisitionCount;
      next.phase = "claimed";
      next.ownerRunId = p.ownerRunId as string;
      next.leaseExpiresAt = new Date(Date.parse(dbNow) + Number(ms)).toISOString();
      // All prior confirmation columns and semantic status remain byte-for-byte unchanged.
    } else {
      const p = record(c, ["kind", "holdCode", "holdContextJson"]);
      requireContract(p.kind === "invalidate", "STATE_TRANSITION_FORBIDDEN");
      next.generation = (decimal(before.generation) + 1n).toString();
      next.phase = "blocked";
      next.ownerRunId = null;
      next.leaseExpiresAt = null;
      next.activeOrdinal = null;
      next.pendingOrdinal = null;
      next.confirmingGeneration = null;
      next.holdCode = p.holdCode as string;
      next.holdContextJson = p.holdContextJson as string;
      next.heldAt = dbNow;
    }
    // Existing representability validation also rejects BIGINT overflow and malformed holds.
    return freezeContract({
      authority: "state-row-only" as const,
      before,
      next: readMetadataState(next),
    });
  });
}
