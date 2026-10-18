import { describe, expect, it } from "vitest";
import { keccak256, toHex, zeroAddress } from "viem";
import { canonicalJson, METADATA_HOLD_CODES } from "./metadataContracts.js";
import { metadataFieldPolicies, metadataFields, type MetadataField } from "./metadataAssurance.js";
import {
  compareMetadataSnapshot,
  validateMetadataSnapshot,
  validateMetadataSnapshotProjection,
} from "./metadataSnapshot.js";
import { validateMetadataStateShape } from "./metadataState.js";
import {
  changed,
  fixtureAddress,
  fixtureHash,
  fixtureRun,
  seal,
  snapshotContext,
  snapshotFixture,
  stateFixture,
  valid,
} from "./metadataFixtures.test-support.js";

type Fixture = ReturnType<typeof snapshotFixture>;
function withText(input: Fixture, field: MetadataField, text: string): Fixture {
  // The envelope path is explicit to make field changes preserve all other proof.
  let result = structuredClone(input);
  const old = result.payload.fields[field] as Record<string, unknown>;
  result.payload.fields[field] = {
    ...old,
    value: text,
    status: text.length ? "valid" : "empty",
    rawBytes: Buffer.byteLength(text).toString(),
    rawHash: keccak256(toHex(text)),
    flags: {
      nfcDiffers: text.normalize("NFC") !== text,
      invisible: /\p{Cf}/u.test(text),
      nonAscii: /[^\u0000-\u007f]/u.test(text),
    },
  };
  result = changed(
    result,
    `payload.getters.${field === "name" || field === "symbol" ? field : "getTokenInfo"}.returnBytes`,
    "16384",
  );
  result.contentHash = seal("snapshot", result.payload);
  return result;
}

function failedGetter(
  input: Fixture,
  getter: "name" | "symbol" | "getTokenInfo",
  status: "invalid" | "unavailable" | "not_requested",
  reason: string,
  retryable: boolean,
): Fixture {
  const result = changed(input, `payload.getters.${getter}`, {
    ...input.payload.getters[getter],
    blockNumber: status === "not_requested" ? null : input.payload.observation.blockNumber,
    targetAddress:
      status === "not_requested" ? null : snapshotContext().launch.receipt.tokenAddress,
    status,
    reason,
    retryable,
    returnHash: null,
    returnBytes: null,
    tokenDeployer: null,
  });
  for (const field of metadataFields) {
    const previous = result.payload.fields[field] as Record<string, unknown>;
    if (previous.getter !== getter) continue;
    result.payload.fields[field] = {
      ...previous,
      status,
      reason,
      retryable,
      value: null,
      rawHash: null,
      rawBytes: null,
      flags: null,
      provenance: status === "not_requested" ? null : previous.provenance,
    };
  }
  result.contentHash = seal("snapshot", result.payload);
  return result;
}

describe("immutable bounded metadata snapshot", () => {
  it.each([zeroAddress, fixtureAddress("9")])(
    "rejects deployer %s as a whole-token relationship contradiction",
    (deployer) => {
      const context = snapshotContext();
      const fixture = changed(
        snapshotFixture(context),
        "payload.getters.getTokenInfo.tokenDeployer",
        deployer,
      );
      fixture.contentHash = seal("snapshot", fixture.payload);
      const unchanged = structuredClone(fixture);
      expect(fixture.payload.fields.name).toMatchObject({ status: "valid", value: "Pigeon" });
      expect(fixture.payload.fields.symbol).toMatchObject({ status: "valid", value: "PGN" });
      // No partial result may leak independently valid name/symbol on contradiction.
      expect(validateMetadataSnapshot(fixture, context)).toEqual({
        kind: "rejected",
        code: "RELATIONSHIP_CONTRADICTION",
        retryable: false,
      });
      expect(fixture).toEqual(unchanged);
    },
  );

  it("accepts the independently expected nonzero deployer", () => {
    const context = snapshotContext();
    const fixture = snapshotFixture(context);
    expect(fixture.payload.getters.getTokenInfo.tokenDeployer).toBe(
      context.launch.receipt.deployer,
    );
    expect(fixture.payload.getters.getTokenInfo.tokenDeployer).not.toBe(zeroAddress);
    expect(validateMetadataSnapshot(fixture, context)).toMatchObject({ kind: "valid" });
  });

  it.each([
    null,
    "bad",
    "0x",
    `0x${"0".repeat(39)}`,
    `0x${"0".repeat(64)}`,
    `0x${"1".repeat(24)}${"2".repeat(40)}`,
  ])("rejects malformed deployer encoding %s without proving a contradiction", (deployer) => {
    const fixture = changed(
      snapshotFixture(),
      "payload.getters.getTokenInfo.tokenDeployer",
      deployer,
    );
    fixture.contentHash = seal("snapshot", fixture.payload);
    expect(validateMetadataSnapshot(fixture, snapshotContext())).toEqual({
      kind: "rejected",
      code: "ADDRESS_INVALID",
      retryable: false,
    });
  });

  it("validates all three getters and nine fields without interpreting inert references", () => {
    const context = snapshotContext();
    const fixture = snapshotFixture(context);
    const accepted = valid(validateMetadataSnapshot(fixture, context));
    expect(accepted.authority).toBe("supplied-content-only");
    expect(accepted.contentHash).toBe(
      "0xe679dc5b9241591a849536cd64f71c1275cdabc9f345db0d608d9117838d85f0",
    );
    expect(
      validateMetadataSnapshot(
        { contentHash: fixture.contentHash, payload: accepted.payloadJson },
        context,
      ),
    ).toEqual({ kind: "valid", value: accepted });
    expect(accepted.payloadJson).toContain("javascript:inert");
    expect(accepted.payloadJson).toContain("127.0.0.1");
  });

  it.each([
    ["payload.version", "v2"],
    ["payload.stateId", "wrong"],
    ["payload.assetId", "wrong"],
    ["payload.eligibilityOutcomeId", "wrong"],
    ["payload.assuranceId", fixtureHash()],
    ["payload.eligibilityReceiptHash", fixtureHash()],
    ["payload.acquisitionOrdinal", "0"],
    ["payload.acquisitionOrdinal", "4"],
    ["payload.acquisitionOrdinal", "01"],
    ["payload.producingRunId", "not-a-uuid"],
    ["payload.producingGeneration", "0"],
    ["payload.producingGeneration", "9223372036854775808"],
    ["payload.observation.chainId", "1"],
    ["payload.observation.blockHash", "0x00"],
    ["payload.observation.blockNumber", "-1"],
    ["payload.observation.blockNumber", "1"],
    ["payload.observation.startupHeadNumber", "67363719"],
    ["payload.observation.confirmationDepth", "19"],
    ["payload.observation.finalityPolicy", "other"],
    ["payload.observation.observedRuntimeHash", fixtureHash()],
    ["payload.observation.providerAlias", "https://private/key"],
    ["payload.acquisition.closingAgeAtAdmissionMs", "5001"],
    ["payload.acquisition.closingStartedAt", "2026-10-18T09:59:00.000Z"],
    ["payload.acquisition.finishedAt", "2026-10-18T10:04:00.000Z"],
    ["payload.acquisition.runtimeFamilyId", "other"],
    ["payload.acquisition.runtimeDescriptorFingerprint", fixtureHash()],
    ["payload.acquisition.headers", []],
    ["payload.acquisition.headers.0.closing.blockHash", fixtureHash()],
    ["payload.acquisition.headers.0.opening.blockNumber", "1"],
    ["payload.acquisition.headers.0.opening.stateRoot", "bad"],
    ["payload.acquisition.headers.0.closing.parentHash", fixtureHash()],
    ["payload.getters.name.returnHash", null],
    ["payload.getters.name.blockNumber", "latest"],
    ["payload.getters.symbol.blockNumber", "67363698"],
    ["payload.getters.getTokenInfo.targetAddress", fixtureAddress("9")],
    ["payload.getters.name.signature", "function logo() view returns (string)"],
    ["payload.getters.name.returnBytes", "16385"],
    ["payload.getters.name.returnBytes", "0"],
    ["payload.getters.name.tokenDeployer", fixtureAddress()],
    ["payload.getters.getTokenInfo.tokenDeployer", zeroAddress],
    ["payload.getters.getTokenInfo.tokenDeployer", fixtureAddress()],
    ["payload.fields.name.status", "unavailable"],
    ["payload.fields.name.status", "empty"],
    ["payload.fields.name.rawBytes", "100"],
    ["payload.fields.name.rawHash", fixtureHash()],
    ["payload.fields.name.flags.nfcDiffers", true],
    ["payload.fields.name.retryable", true],
    ["payload.fields.name.provenance.blockHash", fixtureHash()],
    ["payload.fields.description.provenance.snapshotId", "prior"],
    ["payload.fields.name.provenance.acquisitionOrdinal", "2"],
    ["payload.fields.name.provenance", null],
  ])("rejects snapshot identity/status/receipt contradiction %s", (path, value) => {
    expect(
      validateMetadataSnapshot(changed(snapshotFixture(), path as string, value), snapshotContext())
        .kind,
    ).toBe("rejected");
  });

  it.each(metadataFields)(
    "enforces %s UTF-8 byte cap without normalizing accepted Unicode",
    (field) => {
      const cap = Number(metadataFieldPolicies[field].maxBytes);
      const text = "é".repeat(cap / 2);
      expect(
        validateMetadataSnapshot(withText(snapshotFixture(), field, text), snapshotContext()).kind,
      ).toBe("valid");
      expect(
        validateMetadataSnapshot(withText(snapshotFixture(), field, text + "é"), snapshotContext())
          .kind,
      ).toBe("rejected");
    },
  );

  it.each(["\u0001", "\u0080", "\u202e", "\u2066", "\n", "\t"])(
    "rejects prohibited name text %j",
    (text) => {
      expect(
        validateMetadataSnapshot(withText(snapshotFixture(), "name", text), snapshotContext()).kind,
      ).toBe("rejected");
    },
  );

  it("preserves BOM, non-NFC text and permitted description LF/TAB", () => {
    for (const [field, text] of [
      ["name", "\ufeffe\u0301"],
      ["description", "a\nb\tc"],
    ] as const) {
      const fixture = withText(snapshotFixture(), field, text);
      const result = valid(validateMetadataSnapshot(fixture, snapshotContext()));
      expect((JSON.parse(result.payloadJson).fields[field] as { value: string }).value).toBe(text);
    }
    expect(
      validateMetadataSnapshot(
        changed(snapshotFixture(), "payload.fields.name.value", "\0"),
        snapshotContext(),
      ).kind,
    ).toBe("rejected");
    expect(
      validateMetadataSnapshot(
        changed(snapshotFixture(), "payload.fields.name.value", "\ud800"),
        snapshotContext(),
      ).kind,
    ).toBe("rejected");
  });

  it("isolates combined structural failure and preserves independent name/symbol", () => {
    const fixture = failedGetter(
      snapshotFixture(),
      "getTokenInfo",
      "invalid",
      "abi_layout_invalid",
      false,
    );
    const result = valid(validateMetadataSnapshot(fixture, snapshotContext()));
    const fields = JSON.parse(result.payloadJson).fields;
    expect(fields.name.status).toBe("valid");
    expect(fields.description.status).toBe("invalid");
    expect(
      validateMetadataSnapshot(
        changed(fixture, "payload.fields.twitter.status", "valid"),
        snapshotContext(),
      ).kind,
    ).toBe("rejected");
  });

  it("isolates a field failure only after a valid combined relationship", () => {
    const fixture = changed(snapshotFixture(), "payload.fields.description", {
      getter: "getTokenInfo",
      status: "invalid",
      value: null,
      reason: "field_utf8_invalid",
      retryable: false,
      rawHash: fixtureHash("d"),
      rawBytes: "2",
      flags: null,
      provenance: (snapshotFixture().payload.fields.description as Record<string, unknown>)
        .provenance,
    });
    fixture.contentHash = seal("snapshot", fixture.payload);
    expect(validateMetadataSnapshot(fixture, snapshotContext()).kind).toBe("valid");
    expect(
      validateMetadataSnapshot(
        changed(fixture, "payload.getters.getTokenInfo.tokenDeployer", zeroAddress),
        snapshotContext(),
      ).kind,
    ).toBe("rejected");
  });

  it.each([
    ["getter_reverted", false],
    ["transport_timeout", true],
    ["transport_rate_limited", true],
    ["transport_unavailable", true],
  ] as const)("preserves unavailable disposition %s and original anchor", (reason, retryable) => {
    const fixture = failedGetter(snapshotFixture(), "symbol", "unavailable", reason, retryable);
    expect(validateMetadataSnapshot(fixture, snapshotContext()).kind).toBe("valid");
    expect(
      validateMetadataSnapshot(
        changed(fixture, "payload.fields.symbol.retryable", !retryable),
        snapshotContext(),
      ).kind,
    ).toBe("rejected");
    expect(
      validateMetadataSnapshot(
        changed(fixture, "payload.getters.symbol.returnHash", fixtureHash()),
        snapshotContext(),
      ).kind,
    ).toBe("rejected");
  });

  it("retains immutable contributor identities, forbids orphaned failure anchors and write-once contradictions", () => {
    const previousFixture = failedGetter(
      snapshotFixture(),
      "getTokenInfo",
      "invalid",
      "abi_layout_invalid",
      false,
    );
    const previous = valid(validateMetadataSnapshot(previousFixture, snapshotContext()));
    const context = {
      ...snapshotContext(),
      acquisitionOrdinal: "2",
      producingGeneration: "3",
      historicalSnapshots: [previous],
    };
    let fixture = snapshotFixture(context);
    fixture.payload.acquisition.historicalContributors = [
      {
        snapshotId: "snapshot-1",
        acquisitionOrdinal: "1",
        contentHash: previous.contentHash,
        blockNumber: "67363700",
        blockHash: fixtureHash("b"),
      },
    ];
    // A later snapshot has its own identity, while fields retain their own pass.
    fixture = changed(fixture, "payload.snapshotId", "snapshot-2");
    for (const field of metadataFields)
      fixture = changed(fixture, `payload.fields.${field}.provenance.snapshotId`, "snapshot-2");
    fixture = failedGetter(fixture, "name", "not_requested", "prior_success", false);
    expect(validateMetadataSnapshot(fixture, context).kind).toBe("valid");
    expect(
      validateMetadataSnapshot(
        changed(fixture, "payload.acquisition.historicalContributors.0.blockHash", fixtureHash()),
        context,
      ),
    ).toMatchObject({ code: "ANCHOR_CONTRADICTION" });
    expect(
      validateMetadataSnapshot(
        changed(fixture, "payload.acquisition.historicalContributors", []),
        context,
      ),
    ).toMatchObject({ code: "PROVENANCE_INVALID" });
    expect(
      validateMetadataSnapshot(
        changed(fixture, "payload.acquisition.historicalContributors.0.contentHash", fixtureHash()),
        context,
      ).kind,
    ).toBe("rejected");
    // symbol was already valid in the old immutable observation.
    expect(validateMetadataSnapshot(withText(fixture, "symbol", "CHANGED"), context)).toMatchObject(
      { code: "RELATIONSHIP_CONTRADICTION" },
    );
    expect(
      validateMetadataSnapshot(fixture, {
        ...context,
        historicalSnapshots: [{ ...previous, payloadJson: "{}" }],
      }).kind,
    ).toBe("rejected");
    const retainedHistory = structuredClone(context.historicalSnapshots);
    const contradictory = changed(
      fixture,
      "payload.getters.getTokenInfo.tokenDeployer",
      zeroAddress,
    );
    contradictory.contentHash = seal("snapshot", contradictory.payload);
    expect(validateMetadataSnapshot(contradictory, context)).toEqual({
      kind: "rejected",
      code: "RELATIONSHIP_CONTRADICTION",
      retryable: false,
    });
    expect(context.historicalSnapshots).toEqual(retainedHistory);
  });

  it("never fabricates previous success, production approval, return hashes or a usable not-requested value", () => {
    expect(
      validateMetadataSnapshot(
        failedGetter(snapshotFixture(), "name", "not_requested", "prior_success", false),
        snapshotContext(),
      ).kind,
    ).toBe("rejected");
    const context = { ...snapshotContext(), acquisitionOrdinal: "2", producingGeneration: "2" };
    expect(
      validateMetadataSnapshot(
        failedGetter(snapshotFixture(context), "name", "not_requested", "prior_success", false),
        context,
      ),
    ).toMatchObject({ code: "PROVENANCE_INVALID" });
    expect(
      validateMetadataSnapshot(snapshotFixture(), { ...snapshotContext(), purpose: "production" }),
    ).toMatchObject({ code: "ASSURANCE_NOT_APPROVED" });
  });

  it("rejects missing/extra fields, unknown JSON keys and oversize envelopes", () => {
    const fixture = snapshotFixture();
    delete fixture.payload.fields.farcaster;
    expect(validateMetadataSnapshot(fixture, snapshotContext()).kind).toBe("rejected");
    expect(
      validateMetadataSnapshot(
        changed(snapshotFixture(), "payload.fields.extra", null),
        snapshotContext(),
      ).kind,
    ).toBe("rejected");
    expect(
      validateMetadataSnapshot(
        { contentHash: fixtureHash(), payload: "é".repeat(65537) },
        snapshotContext(),
      ),
    ).toMatchObject({ code: "INPUT_TOO_LARGE" });
  });

  it("distinguishes exact replay, stale hash and valid conflicting immutable payload", () => {
    const fixture = snapshotFixture();
    const context = snapshotContext();
    const accepted = valid(validateMetadataSnapshot(fixture, context));
    expect(compareMetadataSnapshot(fixture, accepted, context).kind).toBe("valid");
    expect(
      validateMetadataSnapshot({ ...fixture, contentHash: fixtureHash() }, context),
    ).toMatchObject({ code: "SNAPSHOT_HASH_MISMATCH" });
    const conflict = changed(fixture, "payload.observation.providerAlias", "other-reviewed-alias");
    expect(compareMetadataSnapshot(conflict, accepted, context)).toMatchObject({
      code: "METADATA_SNAPSHOT_CONFLICT",
    });
    conflict.contentHash = seal("snapshot", conflict.payload);
    expect(compareMetadataSnapshot(conflict, accepted, context)).toMatchObject({
      code: "METADATA_SNAPSHOT_CONFLICT",
    });
    expect(
      compareMetadataSnapshot(fixture, { ...accepted, payloadJson: "{}" }, context),
    ).toMatchObject({ code: "METADATA_SNAPSHOT_CONFLICT" });
  });

  it("requires exact scalar-column equality with the immutable envelope", () => {
    const fixture = snapshotFixture();
    const p = fixture.payload;
    const o = p.observation;
    const row = {
      id: p.snapshotId,
      stateId: p.stateId,
      acquisitionOrdinal: p.acquisitionOrdinal,
      producingRunId: p.producingRunId,
      producingGeneration: p.producingGeneration,
      observationBlockNumber: o.blockNumber,
      observationBlockHash: o.blockHash,
      startupHeadNumber: o.startupHeadNumber,
      confirmationDepth: o.confirmationDepth,
      finalityPolicy: o.finalityPolicy,
      observedRuntimeHash: o.observedRuntimeHash,
      providerAlias: o.providerAlias,
      payloadJson: canonicalJson(p, 131072),
      contentHash: fixture.contentHash,
      createdAt: "2026-10-18T10:00:03.000Z",
    };
    expect(validateMetadataSnapshotProjection(row, snapshotContext()).kind).toBe("valid");
    for (const column of Object.keys(row).filter(
      (key) => !["createdAt", "payloadJson", "contentHash"].includes(key),
    )) {
      expect(
        validateMetadataSnapshotProjection(changed(row, column, "conflict"), snapshotContext()),
      ).toMatchObject({ code: "PROVENANCE_INVALID" });
    }
    expect(
      validateMetadataSnapshotProjection({ ...row, acquisitionOrdinal: 1 }, snapshotContext()).kind,
    ).toBe("rejected");
    // Database insertion time is deliberately outside the observation content hash.
    expect(
      validateMetadataSnapshotProjection(
        { ...row, createdAt: "2026-10-18T10:01:00.000Z" },
        snapshotContext(),
      ).kind,
    ).toBe("valid");
  });
});

describe("metadata state row representability, never transitions", () => {
  it("accepts initial and pending shapes but grants only row-shape authority", () => {
    expect(validateMetadataStateShape(stateFixture())).toEqual({
      kind: "valid",
      value: { authority: "row-shape-only" },
    });
    const claimed = {
      ...stateFixture(),
      phase: "claimed",
      acquisitionCount: "1",
      generation: "1",
      revision: "1",
      activeOrdinal: "1",
      ownerRunId: fixtureRun,
      leaseExpiresAt: "2026-10-18T10:00:00.000Z",
    };
    expect(validateMetadataStateShape(claimed).kind).toBe("valid");
    expect(
      validateMetadataStateShape({ ...claimed, phase: "observation_pending", pendingOrdinal: "1" })
        .kind,
    ).toBe("valid");
  });

  it.each([
    ["operationKey", "initial-v2"],
    ["capability", "other"],
    ["acquisitionCount", "4"],
    ["acquisitionCount", "-1"],
    ["generation", "9223372036854775808"],
    ["generation", "1"],
    ["revision", "-1"],
    ["acquisitionCount", "1"],
    ["phase", "outcome_unknown"],
    ["phase", "blocked"],
    ["phase", "claimed"],
    ["resolutionStatus", "safety-score"],
    ["activeOrdinal", "1"],
    ["pendingOrdinal", "1"],
    ["confirmingGeneration", "1"],
    ["confirmedThroughOrdinal", "1"],
    ["ownerRunId", fixtureRun],
    ["leaseExpiresAt", "2026-10-18T10:00:00.000Z"],
    ["holdCode", "assurance_revoked"],
    ["holdContextJson", "{}"],
    ["heldAt", "2026-10-18T10:00:00.000Z"],
    ["diagnosticsJson", '{"secret":"not-allowed"}'],
    ["resolutionInputsJson", '{"fields":[]}'],
  ])("rejects inconsistent state scalar/pointer %s", (path, value) => {
    expect(validateMetadataStateShape(changed(stateFixture(), path as string, value)).kind).toBe(
      "rejected",
    );
  });

  it.each(METADATA_HOLD_CODES)("represents monotonic hold %s without a global registry", (code) => {
    const fixture = {
      ...stateFixture(),
      phase: "blocked",
      holdCode: code,
      heldAt: "2026-10-18T10:00:00.000Z",
      generation: "1",
      revision: "1",
      holdContextJson: canonicalJson(
        {
          version: "metadata-hold-v1",
          code,
          anchor: { chainId: "4663", blockNumber: "67363700", blockHash: fixtureHash() },
          assuranceId: stateFixture().assuranceId,
        },
        4096,
      ),
    };
    expect(validateMetadataStateShape(fixture).kind).toBe("valid");
    expect(validateMetadataStateShape({ ...fixture, phase: "idle" }).kind).toBe("rejected");
  });

  it("represents stale confirmation basis while claimed, and retained confirmation at the three-pass ceiling", () => {
    const basis = canonicalJson(
      {
        version: "metadata-resolution-inputs-v1",
        fields: [
          {
            field: "name",
            snapshotId: "snapshot-1",
            acquisitionOrdinal: "1",
            contentHash: fixtureHash(),
            blockNumber: "67363700",
            blockHash: fixtureHash(),
            status: "valid",
          },
        ],
      },
      8192,
    );
    const confirmed = {
      ...stateFixture(),
      generation: "4",
      revision: "7",
      acquisitionCount: "3",
      resolutionStatus: "retryable_partial",
      confirmedThroughOrdinal: "1",
      confirmingGeneration: "4",
      resolutionInputsJson: basis,
    };
    expect(validateMetadataStateShape(confirmed).kind).toBe("valid");
    expect(
      validateMetadataStateShape({
        ...confirmed,
        phase: "claimed",
        generation: "5",
        revision: "8",
        activeOrdinal: "3",
        ownerRunId: fixtureRun,
        leaseExpiresAt: "2026-10-18T10:00:00.000Z",
      }).kind,
    ).toBe("valid");
    expect(validateMetadataStateShape({ ...confirmed, resolutionInputsJson: "{}" }).kind).toBe(
      "rejected",
    );
    expect(validateMetadataStateShape({ ...confirmed, confirmingGeneration: "5" }).kind).toBe(
      "rejected",
    );
  });
});
