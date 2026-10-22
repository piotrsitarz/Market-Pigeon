// Internal composition only. No package/CLI/application export and no durable claim API.
import type {
  MetadataOperatorOwner,
  TransactionOutcome,
} from "@market-pigeon/db/metadata-operator";
import {
  canonicalInput,
  freezeContract,
  list,
  record,
  requireContract,
} from "./metadataContracts.js";
import {
  checkMetadataFence,
  decideMetadataTransition,
  readMetadataParticipants,
  readMetadataState,
  type MetadataState,
} from "./metadataTransitions.js";

type Transaction = Parameters<Parameters<MetadataOperatorOwner["transaction"]>[1]>[0];
type StoredState = Awaited<ReturnType<Transaction["metadataEnrichmentState"]["findFirstOrThrow"]>>;
export type StateRowReceipt = Readonly<{
  authority: "state-row-only";
  rows: readonly Readonly<{ id: string; generation: string; revision: string }>[];
}>;
export type Invalidation = Readonly<{
  id: string;
  kind: "invalidate";
  holdCode: string;
  holdContextJson: string;
}>;

function rowShape(row: StoredState): MetadataState {
  const values = Object.fromEntries(
    Object.entries(row).filter(([key]) => key !== "createdAt" && key !== "updatedAt"),
  );
  return readMetadataState({
    ...values,
    acquisitionCount: String(row.acquisitionCount),
    generation: String(row.generation),
    revision: String(row.revision),
    activeOrdinal: row.activeOrdinal === null ? null : String(row.activeOrdinal),
    pendingOrdinal: row.pendingOrdinal === null ? null : String(row.pendingOrdinal),
    confirmedThroughOrdinal:
      row.confirmedThroughOrdinal === null ? null : String(row.confirmedThroughOrdinal),
    confirmingGeneration:
      row.confirmingGeneration === null ? null : String(row.confirmingGeneration),
    leaseExpiresAt: row.leaseExpiresAt?.toISOString() ?? null,
    heldAt: row.heldAt?.toISOString() ?? null,
    cooldownUntil: row.cooldownUntil?.toISOString() ?? null,
  });
}

/**
 * Finite state-only invalidation batch. Callback gets detached locked projections,
 * never the transaction client. Claims, observations, confirmations and recovery
 * cannot be dispatched by this composer. It does not attest metadata authority.
 */
export async function withMetadataStateRows(
  owner: MetadataOperatorOwner,
  planIndex: number,
  input: unknown,
  body: (states: readonly MetadataState[]) => Promise<readonly Invalidation[]>,
): Promise<TransactionOutcome<StateRowReceipt>> {
  const participants = owner.validate(() => {
    const result = readMetadataParticipants(input);
    requireContract(result.kind === "valid", "STATE_INVALID");
    requireContract(Number.isSafeInteger(planIndex) && planIndex >= 0);
    return result.value;
  });
  return owner.transaction(planIndex, async (tx) => {
    // Lazy insertion is the only pre-lock DML exception. Never overwrite a winner.
    for (const { create: row } of participants) {
      if (!row) continue;
      const inserted = await tx.$executeRaw`
        INSERT INTO "MetadataEnrichmentState"
          ("id", "assetId", "eligibilityOutcomeId", "capability", "assuranceId",
           "assurancePayload", "operationKey", "updatedAt")
        VALUES (${row.id}, ${row.assetId}, ${row.eligibilityOutcomeId}, ${row.capability},
          ${row.assuranceId}, ${row.assurancePayload}, ${row.operationKey}, clock_timestamp())
        ON CONFLICT ("assetId", "eligibilityOutcomeId", "assuranceId", "operationKey") DO NOTHING`;
      requireContract(inserted === 0 || inserted === 1, "STATE_INVALID");
    }
    // Resolve unique-key winners before locking the COMPLETE set by actual row ID.
    const winners: Array<{ id: string; participant: (typeof participants)[number] }> = [];
    for (const participant of participants) {
      const p = participant.expected;
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "MetadataEnrichmentState"
        WHERE "assetId"=${p.assetId} AND "eligibilityOutcomeId"=${p.eligibilityOutcomeId}
          AND "assuranceId"=${p.assuranceId} AND "operationKey"=${p.operationKey}
          AND octet_length("id") BETWEEN 1 AND 128`;
      requireContract(rows.length === 1, "STATE_INVALID");
      winners.push({ id: rows[0].id, participant });
    }
    winners.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const lockedRows: StoredState[] = [];
    for (const winner of winners) {
      const rows = await tx.$queryRaw<StoredState[]>`
        SELECT * FROM "MetadataEnrichmentState" WHERE "id"=${winner.id} FOR UPDATE`;
      requireContract(rows.length === 1, "STATE_INVALID");
      lockedRows.push(rows[0]);
    }
    // FOR UPDATE reloads each row under its lock; those versions cannot change
    // while the remaining locks are acquired. Validate only after the full set.
    const states = owner.validate(() => lockedRows.map(rowShape));
    // Separate statement AFTER every lock wait; transaction-start time is forbidden.
    const clock = (
      await tx.$queryRaw<Array<{ now: Date }>>`SELECT clock_timestamp() AS now`
    )[0].now.toISOString();
    owner.validate(() => {
      for (let i = 0; i < states.length; i++)
        checkMetadataFence(states[i], winners[i].participant.expected, clock);
    });
    const proposed = await body(freezeContract(states));
    const decisions = owner.validate(() => {
      const items = list(canonicalInput(proposed, 16_384).value, 3);
      requireContract(items.length === states.length, "STATE_INVALID");
      const byId = new Map<string, unknown>();
      for (const item of items) {
        const p = record(item, ["id", "kind", "holdCode", "holdContextJson"]);
        requireContract(
          typeof p.id === "string" && !byId.has(p.id) && p.kind === "invalidate",
          "STATE_INVALID",
        );
        byId.set(p.id, { kind: p.kind, holdCode: p.holdCode, holdContextJson: p.holdContextJson });
      }
      return states.map((state, i) => {
        const result = decideMetadataTransition(
          state,
          winners[i].participant.expected,
          byId.get(state.id),
          clock,
        );
        requireContract(result.kind === "valid", "STATE_INVALID");
        return result.value;
      });
    });
    for (let i = 0; i < decisions.length; i++) {
      const { before: b, next: n } = decisions[i];
      const lease = winners[i].participant.expected.lease;
      const affected = await tx.$executeRaw`
        UPDATE "MetadataEnrichmentState" SET "phase"='blocked', "ownerRunId"=NULL,
          "leaseExpiresAt"=NULL, "activeOrdinal"=NULL, "pendingOrdinal"=NULL,
          "generation"=${BigInt(n.generation)}, "revision"=${BigInt(n.revision)},
          "confirmingGeneration"=NULL, "holdCode"=${n.holdCode}::"MetadataHoldCode",
          "holdContextJson"=${n.holdContextJson}, "heldAt"=${n.heldAt}::timestamptz,
          "updatedAt"=clock_timestamp()
        WHERE "id"=${b.id} AND "assetId"=${b.assetId} AND "eligibilityOutcomeId"=${b.eligibilityOutcomeId}
          AND "capability"=${b.capability} AND "assuranceId"=${b.assuranceId}
          AND "assurancePayload"=${b.assurancePayload} AND "operationKey"=${b.operationKey}
          AND "ownerRunId" IS NOT DISTINCT FROM ${b.ownerRunId}::uuid
          AND "generation"=${BigInt(b.generation)} AND "revision"=${BigInt(b.revision)}
          AND "phase"::text=${b.phase} AND "acquisitionCount"=${Number(b.acquisitionCount)}::int
          AND "activeOrdinal" IS NOT DISTINCT FROM ${b.activeOrdinal === null ? null : Number(b.activeOrdinal)}::int
          AND "pendingOrdinal" IS NOT DISTINCT FROM ${b.pendingOrdinal === null ? null : Number(b.pendingOrdinal)}::int
          AND "leaseExpiresAt" IS NOT DISTINCT FROM ${b.leaseExpiresAt}::timestamptz
          AND ((${lease}='absent' AND "leaseExpiresAt" IS NULL)
            OR (${lease}='live' AND "leaseExpiresAt">clock_timestamp())
            OR (${lease}='expired' AND "leaseExpiresAt"<=clock_timestamp()))`;
      requireContract(affected === 1, "STATE_INVALID");
    }
    return freezeContract({
      authority: "state-row-only" as const,
      rows: decisions.map(({ next }) => ({
        id: next.id,
        generation: next.generation,
        revision: next.revision,
      })),
    });
  });
}
