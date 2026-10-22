import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { canonicalJson, METADATA_LIMITS } from "./metadataContracts.js";
import { fixtureRun, stateFixture, fixtureHash, valid } from "./metadataFixtures.test-support.js";
import {
  decideMetadataTransition,
  readMetadataParticipants,
  readMetadataState,
  stateFence,
} from "./metadataTransitions.js";

const now = "2026-10-22T12:00:00.000Z";
const reserve = { kind: "reserve", ownerRunId: fixtureRun, leaseMs: "1000" };
const hold = {
  kind: "invalidate" as const,
  holdCode: "state_conflict",
  holdContextJson: canonicalJson(
    { version: "metadata-hold-v1", code: "state_conflict", anchor: null, assuranceId: null },
    4096,
  ),
};

describe("B2B-C pure state-row contracts", () => {
  const initial = () => readMetadataState(stateFixture());
  const claimed = () =>
    valid(decideMetadataTransition(initial(), stateFence(initial(), "absent"), reserve, now)).next;
  it("reserves exactly one ordinal without establishing database authority", () => {
    expect(claimed()).toMatchObject({
      generation: "1",
      revision: "1",
      acquisitionCount: "1",
      activeOrdinal: "1",
      phase: "claimed",
      leaseExpiresAt: "2026-10-22T12:00:01.000Z",
    });
    const decision = valid(
      decideMetadataTransition(initial(), stateFence(initial(), "absent"), reserve, now),
    );
    expect(decision.authority).toBe("state-row-only");
    expect(Object.isFrozen(decision.next)).toBe(true);
  });
  it.each([
    "ownerRunId",
    "generation",
    "revision",
    "phase",
    "activeOrdinal",
    "pendingOrdinal",
    "acquisitionCount",
    "id",
    "assetId",
    "eligibilityOutcomeId",
    "capability",
    "assuranceId",
    "assurancePayload",
    "operationKey",
    "leaseExpiresAt",
  ])("rejects mismatched %s without executing a transition", (key) => {
    const row = claimed();
    expect(
      decideMetadataTransition(
        row,
        { ...stateFence(row, "live"), [key]: key.includes("Ordinal") ? "2" : "wrong" },
        hold,
        now,
      ).kind,
    ).toBe("rejected");
  });
  it("enforces live/expired/absent DB-clock lease expectations at the exact boundary", () => {
    const row = claimed();
    const at = row.leaseExpiresAt!;
    expect(decideMetadataTransition(row, stateFence(row, "live"), hold, at).kind).toBe("rejected");
    expect(decideMetadataTransition(row, stateFence(row, "expired"), hold, at).kind).toBe("valid");
    expect(decideMetadataTransition(row, stateFence(row, "absent"), hold, now).kind).toBe(
      "rejected",
    );
  });
  it.each([
    ["ownerRunId", "00000000-0000-4000-8000-000000000009", "STATE_OWNER_MISMATCH"],
    ["generation", "2", "STATE_GENERATION_MISMATCH"],
    ["revision", "2", "STATE_REVISION_MISMATCH"],
    ["phase", "observation_pending", "STATE_PHASE_MISMATCH"],
    ["activeOrdinal", "2", "STATE_ORDINAL_MISMATCH"],
    ["leaseExpiresAt", "2026-10-22T12:00:02.000Z", "STATE_LEASE_MISMATCH"],
    ["assetId", "other-asset", "STATE_IDENTITY_MISMATCH"],
  ])("returns an explicit stable rejection for stale %s", (key, value, code) => {
    const row = claimed();
    expect(
      decideMetadataTransition(row, { ...stateFence(row, "live"), [key]: value }, hold, now),
    ).toEqual({ kind: "rejected", code, retryable: false });
  });
  it("detaches participant data from subsequent caller mutations", () => {
    const row = initial();
    const supplied = structuredClone({ expected: stateFence(row, "absent"), create: row });
    const result = valid(readMetadataParticipants([supplied]));
    Object.assign(supplied.expected, { revision: "2" });
    Object.assign(supplied.create, { id: "changed-after-validation" });
    expect(result[0].expected.revision).toBe("0");
    expect(result[0].create?.id).toBe(row.id);
    expect(Object.isFrozen(result[0].expected)).toBe(true);
  });
  it.each(["observe", "confirm", "restore", "adopt", "release", "upsert"])(
    "rejects excluded %s operations",
    (kind) => {
      expect(
        decideMetadataTransition(initial(), stateFence(initial(), "absent"), { kind }, now).kind,
      ).toBe("rejected");
    },
  );
  it("cannot reserve active/pending or blocked rows, or overwrite a hold", () => {
    const row = claimed();
    expect(decideMetadataTransition(row, stateFence(row, "live"), reserve, now).kind).toBe(
      "rejected",
    );
    const pending = readMetadataState({
      ...row,
      phase: "observation_pending",
      pendingOrdinal: "1",
    });
    expect(decideMetadataTransition(pending, stateFence(pending, "live"), reserve, now).kind).toBe(
      "rejected",
    );
    const blocked = valid(decideMetadataTransition(row, stateFence(row, "live"), hold, now)).next;
    expect(blocked).toMatchObject({
      phase: "blocked",
      generation: "2",
      revision: "2",
      acquisitionCount: "1",
      ownerRunId: null,
      confirmingGeneration: null,
    });
    for (const command of [reserve, hold])
      expect(
        decideMetadataTransition(blocked, stateFence(blocked, "absent"), command, now),
      ).toMatchObject({ kind: "rejected", code: "METADATA_HELD" });
  });
  it("retains prior confirmed values/basis during reserve and does not destroy them at exhaustion", () => {
    const basis = canonicalJson(
      {
        version: "metadata-resolution-inputs-v1",
        fields: [
          {
            field: "name",
            snapshotId: "snap-1",
            acquisitionOrdinal: "1",
            contentHash: fixtureHash(),
            blockNumber: "100",
            blockHash: fixtureHash("b"),
            status: "valid",
          },
        ],
      },
      8192,
    );
    const previous = readMetadataState({
      ...initial(),
      acquisitionCount: "2",
      generation: "2",
      revision: "3",
      confirmedThroughOrdinal: "1",
      confirmingGeneration: "2",
      resolutionInputsJson: basis,
      resolutionStatus: "retryable_partial",
    });
    const next = valid(
      decideMetadataTransition(previous, stateFence(previous, "absent"), reserve, now),
    ).next;
    expect(next).toMatchObject({
      acquisitionCount: "3",
      confirmedThroughOrdinal: "1",
      confirmingGeneration: "2",
      resolutionInputsJson: basis,
      resolutionStatus: "retryable_partial",
    });
    const exhausted = readMetadataState({ ...previous, acquisitionCount: "3", generation: "3" });
    expect(
      decideMetadataTransition(exhausted, stateFence(exhausted, "absent"), reserve, now).kind,
    ).toBe("rejected");
    expect(exhausted.resolutionInputsJson).toBe(basis);
    const blocked = valid(decideMetadataTransition(next, stateFence(next, "live"), hold, now)).next;
    expect(blocked).toMatchObject({
      confirmedThroughOrdinal: "1",
      confirmingGeneration: null,
      resolutionInputsJson: basis,
      acquisitionCount: "3",
    });
  });
  it.each(["complete", "settled_partial"])("does not reserve %s work", (resolutionStatus) => {
    const row = readMetadataState({ ...initial(), resolutionStatus });
    expect(decideMetadataTransition(row, stateFence(row, "absent"), reserve, now).kind).toBe(
      "rejected",
    );
  });
  it("rejects cooldown, BIGINT overflow, excessive leases and executable/malformed inputs", () => {
    for (const row of [
      readMetadataState({
        ...initial(),
        generation: METADATA_LIMITS.bigint.toString(),
        revision: METADATA_LIMITS.bigint.toString(),
      }),
      readMetadataState({ ...initial(), cooldownUntil: "2026-10-22T12:00:01.000Z" }),
    ])
      expect(decideMetadataTransition(row, stateFence(row, "absent"), reserve, now).kind).toBe(
        "rejected",
      );
    for (const leaseMs of ["0", "215001", "-1", "1.5", 1000, 10n])
      expect(
        decideMetadataTransition(
          initial(),
          stateFence(initial(), "absent"),
          { ...reserve, leaseMs },
          now,
        ).kind,
      ).toBe("rejected");
    let invoked = false;
    const command = {
      get kind() {
        invoked = true;
        return "invalidate";
      },
    };
    expect(
      decideMetadataTransition(initial(), stateFence(initial(), "absent"), command, now).kind,
    ).toBe("rejected");
    expect(invoked).toBe(false);
    expect(
      decideMetadataTransition(
        initial(),
        stateFence(initial(), "absent"),
        { ...hold, id: "overwrite" },
        now,
      ).kind,
    ).toBe("rejected");
  });
  it("bounds, detaches and sorts the complete participant set; rejects duplicates and non-pristine creation", () => {
    const row = initial();
    const item = { expected: stateFence(row, "absent"), create: row };
    for (const input of [[], [item, item], Array(4).fill(item), [{ ...item, create: claimed() }]])
      expect(readMetadataParticipants(input).kind).toBe("rejected");
    const inputs = ["z", "a", "b"].map((id) => {
      const r = readMetadataState({ ...row, id, assetId: id });
      return { expected: stateFence(r, "absent"), create: r };
    });
    expect(valid(readMetadataParticipants(inputs)).map((p) => p.expected.id)).toEqual([
      "a",
      "b",
      "z",
    ]);
  });
  it("has no application/RPC caller or public metadata mutation export", () => {
    const source = new URL("./", import.meta.url);
    for (const filename of readdirSync(source).filter(
      (name) =>
        name.endsWith(".ts") && !name.includes("test") && name !== "metadataTransactions.ts",
    )) {
      const text = readFileSync(new URL(filename, source), "utf8");
      expect(text).not.toMatch(/from ["'].*metadataTransactions/);
    }
    const tx = readFileSync(new URL("metadataTransactions.ts", source), "utf8");
    expect(tx).not.toMatch(/\$\w+RawUnsafe|fetch\(|metadataRpc|createMetadataOperatorOwner/);
    const pkg = JSON.parse(
      readFileSync(new URL("../../../packages/db/package.json", source), "utf8"),
    );
    expect(Object.keys(pkg.exports).sort()).toEqual([".", "./metadata-operator"]);
  });
});
