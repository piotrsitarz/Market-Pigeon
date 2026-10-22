import { describe, expect, it } from "vitest";
import { canonicalJson } from "./metadataContracts.js";
import { metadataFields } from "./metadataAssurance.js";
import { resolveMetadataHistory } from "./metadataResolution.js";
import { historyFixture, snapshotRow } from "./metadataProjection.test-support.js";
import { fixtureRun, seal, valid } from "./metadataFixtures.test-support.js";

function pending(h: ReturnType<typeof historyFixture>) {
  return {
    ...h.state,
    confirmedThroughOrdinal: null,
    confirmingGeneration: null,
    resolutionInputsJson: "{}",
    resolutionStatus: "pending",
    phase: "observation_pending",
    pendingOrdinal: h.state.acquisitionCount,
    activeOrdinal: h.state.acquisitionCount,
    ownerRunId: fixtureRun,
    leaseExpiresAt: "2026-10-22T10:00:00.000Z",
  };
}
function reseal(h: ReturnType<typeof historyFixture>) {
  h.fixtures.forEach((f, i) => {
    f.payload.acquisition.historicalContributors = h.fixtures.slice(0, i).map((prior) => ({
      snapshotId: prior.payload.snapshotId,
      acquisitionOrdinal: prior.payload.acquisitionOrdinal,
      contentHash: prior.contentHash,
      blockNumber: prior.payload.observation.blockNumber,
      blockHash: prior.payload.observation.blockHash,
    }));
    f.contentHash = seal("snapshot", f.payload);
  });
  h.snapshots = h.fixtures.map(snapshotRow);
}
function failName(h: ReturnType<typeof historyFixture>, index: number, retryable: boolean) {
  const p = h.fixtures[index].payload;
  const reason = retryable ? "transport_timeout" : "getter_reverted";
  Object.assign(p.getters.name, {
    status: "unavailable",
    returnHash: null,
    returnBytes: null,
    reason,
    retryable,
  });
  Object.assign(p.fields.name as object, {
    status: "unavailable",
    value: null,
    reason,
    retryable,
    rawHash: null,
    rawBytes: null,
    flags: null,
  });
}
describe("B2C-A pure resolution", () => {
  it("preserves successful and empty values with original snapshot and generation", () => {
    const h = historyFixture([1, 2, 3]);
    const value = valid(resolveMetadataHistory(h.state, [...h.snapshots].reverse(), h.context));
    expect(value.confirmedBasis.resolutionStatus).toBe("complete");
    expect(value.confirmedBasis.fields.find((f) => f.field === "twitter")?.disposition.status).toBe(
      "empty",
    );
    expect(
      value.confirmedBasis.fields.every(
        (f) => f.snapshotId === "snapshot-1" && f.producingGeneration === "1",
      ),
    ).toBe(true);
    expect(value.confirmedBasis.contributors).toHaveLength(3);
    expect(Object.isFrozen(value.confirmedBasis.fields[0].disposition)).toBe(true);
  });
  it("separates pending candidates from the confirmed basis", () => {
    const h = historyFixture([1], 0);
    const value = valid(resolveMetadataHistory(pending(h), h.snapshots, h.context));
    expect(value.confirmedBasis.fields).toHaveLength(0);
    expect(value.pendingCandidate!.fields).toHaveLength(9);
    expect(JSON.stringify(value)).not.toMatch(/"usable"|"confirmed"/);
  });
  it("resolves later retryable fields and retains failed contributors", () => {
    const h = historyFixture([1, 2]);
    failName(h, 0, true);
    reseal(h);
    // Both actual snapshots belong to the confirmed candidate set for this pure
    // check; derive its retained basis only after independently resolving it.
    const state = {
      ...h.state,
      confirmedThroughOrdinal: null,
      confirmingGeneration: null,
      resolutionStatus: "pending",
      resolutionInputsJson: "{}",
      phase: "observation_pending",
      activeOrdinal: "2",
      pendingOrdinal: "2",
      ownerRunId: fixtureRun,
      leaseExpiresAt: "2026-10-22T10:00:00.000Z",
    };
    // A watermark-less state cannot hide an older persisted observation.
    expect(resolveMetadataHistory(state, h.snapshots, h.context).kind).toBe("rejected");
    // Confirm pass 1's retryable basis while pass 2 remains pending.
    const first = h.fixtures[0];
    const basis = {
      version: "metadata-resolution-inputs-v1",
      fields: metadataFields.map((field) => ({
        field,
        snapshotId: first.payload.snapshotId,
        acquisitionOrdinal: "1",
        contentHash: first.contentHash,
        blockNumber: first.payload.observation.blockNumber,
        blockHash: first.payload.observation.blockHash,
        status: (first.payload.fields[field] as Record<string, unknown>).status,
      })),
    };
    const value = valid(
      resolveMetadataHistory(
        {
          ...state,
          confirmedThroughOrdinal: "1",
          confirmingGeneration: "1",
          resolutionStatus: "retryable_partial",
          resolutionInputsJson: canonicalJson(basis, 8192),
        },
        h.snapshots,
        h.context,
      ),
    );
    expect(value.confirmedBasis.fields.find((f) => f.field === "name")?.disposition.retryable).toBe(
      true,
    );
    expect(value.pendingCandidate!.fields.find((f) => f.field === "name")?.snapshotId).toBe(
      "snapshot-2",
    );
    expect(value.pendingCandidate!.contributors).toHaveLength(2);
  });
  it("retains terminal failures and genuine partial semantics at pass three", () => {
    const h = historyFixture([3], 0);
    failName(h, 0, false);
    reseal(h);
    const value = valid(resolveMetadataHistory(pending(h), h.snapshots, h.context));
    expect(value.pendingCandidate!.resolutionStatus).toBe("settled_partial");
    expect(value.pendingCandidate!.fields[0].disposition).toMatchObject({
      status: "unavailable",
      retryable: false,
    });
    expect(value.acquisitionLimitReached).toBe(true);
    failName(h, 0, true);
    reseal(h);
    expect(
      valid(resolveMetadataHistory(pending(h), h.snapshots, h.context)).pendingCandidate!
        .resolutionStatus,
    ).toBe("retryable_partial");
  });
  it("does not invent observations for ordinal holes", () => {
    const h = historyFixture([1, 3]);
    const value = valid(resolveMetadataHistory(h.state, h.snapshots, h.context));
    expect(
      value.confirmedBasis.contributors.map((s) => JSON.parse(s.payloadJson).acquisitionOrdinal),
    ).toEqual(["1", "3"]);
  });
  it.each(["contentHash", "producingGeneration", "stateId", "observationBlockHash"])(
    "rejects scalar/payload mismatch %s",
    (key) => {
      const h = historyFixture();
      expect(
        resolveMetadataHistory(h.state, [{ ...h.snapshots[0], [key]: "wrong" }], h.context).kind,
      ).toBe("rejected");
    },
  );
  it("rejects missing watermark contributors, duplicate ordinals, and basis mismatch", () => {
    const h = historyFixture([1, 2, 3]);
    expect(resolveMetadataHistory(h.state, h.snapshots.slice(0, 2), h.context).kind).toBe(
      "rejected",
    );
    expect(resolveMetadataHistory(h.state, [h.snapshots[0], h.snapshots[0]], h.context).kind).toBe(
      "rejected",
    );
    expect(
      resolveMetadataHistory({ ...h.state, resolutionStatus: "retryable" }, h.snapshots, h.context)
        .kind,
    ).toBe("rejected");
  });
  it("rejects conflicting settled successful values even with recomputed content hashes", () => {
    const h = historyFixture([1, 2]);
    (h.fixtures[1].payload.fields.name as Record<string, unknown>).value = "Conflict";
    reseal(h);
    expect(resolveMetadataHistory(h.state, h.snapshots, h.context).kind).toBe("rejected");
  });
  it("not-requested adds no observation and retains original terminal invalid contributors", () => {
    const h = historyFixture([1, 2]);
    const first = h.fixtures[0].payload;
    Object.assign(first.getters.name, {
      status: "invalid",
      reason: "abi_layout_invalid",
      retryable: false,
    });
    Object.assign(first.fields.name as object, {
      status: "invalid",
      value: null,
      reason: "abi_layout_invalid",
      retryable: false,
      rawHash: null,
      rawBytes: null,
      flags: null,
    });
    const second = h.fixtures[1].payload;
    Object.assign(second.getters.name, {
      status: "not_requested",
      reason: "plan",
      returnHash: null,
      returnBytes: null,
      blockNumber: null,
      targetAddress: null,
    });
    Object.assign(second.fields.name as object, {
      status: "not_requested",
      value: null,
      reason: "plan",
      retryable: false,
      rawHash: null,
      rawBytes: null,
      flags: null,
      provenance: null,
    });
    reseal(h);
    const fields = metadataFields.map((field) => ({
      field,
      snapshotId: first.snapshotId,
      acquisitionOrdinal: "1",
      contentHash: h.fixtures[0].contentHash,
      blockNumber: first.observation.blockNumber,
      blockHash: first.observation.blockHash,
      status: (first.fields[field] as Record<string, unknown>).status,
    }));
    const value = valid(
      resolveMetadataHistory(
        {
          ...h.state,
          resolutionStatus: "settled_partial",
          resolutionInputsJson: canonicalJson(
            { version: "metadata-resolution-inputs-v1", fields },
            8192,
          ),
        },
        h.snapshots,
        h.context,
      ),
    );
    expect(value.confirmedBasis.fields[0]).toMatchObject({
      snapshotId: "snapshot-1",
      disposition: { status: "invalid" },
    });
    expect(value.confirmedBasis.contributors).toHaveLength(2);
    expect(value.pendingCandidate).toBeNull();
  });
  it("preserves confirmed retryable partial values after the third pass without a pass-four admission", () => {
    const h = historyFixture([1]);
    failName(h, 0, true);
    reseal(h);
    const first = h.fixtures[0];
    const fields = metadataFields.map((field) => ({
      field,
      snapshotId: first.payload.snapshotId,
      acquisitionOrdinal: "1",
      contentHash: first.contentHash,
      blockNumber: first.payload.observation.blockNumber,
      blockHash: first.payload.observation.blockHash,
      status: (first.payload.fields[field] as Record<string, unknown>).status,
    }));
    const value = valid(
      resolveMetadataHistory(
        {
          ...h.state,
          acquisitionCount: "3",
          generation: "4",
          revision: "4",
          confirmingGeneration: "4",
          resolutionStatus: "retryable_partial",
          resolutionInputsJson: canonicalJson(
            { version: "metadata-resolution-inputs-v1", fields },
            8192,
          ),
        },
        h.snapshots,
        h.context,
      ),
    );
    expect(value.acquisitionLimitReached).toBe(true);
    expect(value.confirmedBasis.resolutionStatus).toBe("retryable_partial");
    expect(value.confirmedBasis.fields.find((f) => f.field === "symbol")).toMatchObject({
      snapshotId: "snapshot-1",
      producingGeneration: "1",
      disposition: { status: "valid" },
    });
    expect(value.confirmedBasis.contributors).toHaveLength(1);
  });
});
