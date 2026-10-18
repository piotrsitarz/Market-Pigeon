import { describe, expect, it } from "vitest";
import { zeroAddress } from "viem";
import { MP003A_PROCESSING, processingFingerprint } from "./backfill.js";
import { canonicalJson, METADATA_HOLD_CODES, METADATA_LIMITS } from "./metadataContracts.js";
import { resolveMetadataEligibility, validateIncidentCoverage } from "./metadataEligibility.js";
import {
  ponsV2MetadataIngestionContract,
  ponsV2MetadataProcessingFingerprint,
  validatePonsV2LaunchInterpretation,
} from "./ponsV2MetadataEligibility.js";
import {
  changed,
  eligibilityFixture,
  fixtureAddress,
  fixtureHash,
  interpretationFixture,
  seal,
  streamFixture,
  valid,
} from "./metadataFixtures.test-support.js";

describe("Pons adapter persisted eligibility", () => {
  it("pins actual ingestion identities without changing or importing its runtime into validators", () => {
    expect(ponsV2MetadataIngestionContract).toEqual(MP003A_PROCESSING);
    expect(ponsV2MetadataProcessingFingerprint).toBe(processingFingerprint());
  });

  it("preserves independent relationships, native sentinel and immutable coordinates", () => {
    const result = valid(validatePonsV2LaunchInterpretation(interpretationFixture()));
    expect(result.receipt).toMatchObject({
      deployer: fixtureAddress("2"),
      curve: fixtureAddress("3"),
      quote: { kind: "native", rawPairToken: zeroAddress },
    });
    expect(result.authority).toBe("supplied-content-only");
    expect(result.receipt.processingFingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(Object.isFrozen(result.receipt)).toBe(true);
  });

  const source = interpretationFixture().source;
  it.each(
    Object.keys(source)
      .filter((key) => key !== "id")
      .map((key) => [
        key,
        (source as Record<string, unknown>)[key] === null ? fixtureAddress() : "conflicting",
      ]),
  )("rejects source descriptor mismatch %s", (key, value) => {
    expect(
      validatePonsV2LaunchInterpretation(changed(interpretationFixture(), `source.${key}`, value))
        .kind,
    ).toBe("rejected");
  });

  it.each(Object.keys(interpretationFixture().processing).filter((key) => key !== "id"))(
    "rejects processing identity mismatch %s",
    (key) => {
      expect(
        validatePonsV2LaunchInterpretation(
          changed(interpretationFixture(), `processing.${key}`, "conflicting"),
        ),
      ).toMatchObject({ code: "PROCESSING_IDENTITY_MISMATCH" });
    },
  );

  it.each(Object.keys(interpretationFixture().abi).filter((key) => key !== "id"))(
    "rejects ABI content/provenance mismatch %s",
    (key) => {
      expect(
        validatePonsV2LaunchInterpretation(
          changed(
            interpretationFixture(),
            `abi.${key}`,
            key === "liveVerified" ? false : "conflicting",
          ),
        ),
      ).toMatchObject({ code: "ABI_IDENTITY_MISMATCH" });
    },
  );

  it.each([
    ["fact.processingOutcomeId", "other"],
    ["fact.tokenAssetId", "other"],
    ["fact.sourceDeploymentId", "other"],
    ["fact.deployerAddress", zeroAddress],
    ["fact.curveAddress", zeroAddress],
    ["fact.adapterVersion", "mp-003a-1"],
    ["fact.abiVersion", "other"],
    ["fact.finalityPolicy", "other"],
    ["fact.derivationVersion", "other"],
    ["fact.launchConfigId", "-1"],
    ["fact.graduationThreshold", (1n << 256n).toString()],
    ["outcome.disposition", "quarantined"],
    ["outcome.quarantineCode", "unexpected"],
    ["outcome.quarantineJson", "{}"],
    ["outcome.rawLogEvidenceId", "other"],
    ["outcome.processingIdentityId", "other"],
    ["evidence.blockHash", null],
    ["evidence.transactionHash", "0x00"],
    ["evidence.blockNumber", "-1"],
    ["evidence.blockNumber", "9223372036854775808"],
    ["evidence.blockNumber", 67363698],
    ["evidence.logIndex", "2147483648"],
    ["evidence.logIndex", "1.1"],
    ["evidence.logIndex", "01"],
    ["evidence.chainId", "1"],
    ["evidence.canonicalStatus", "orphaned"],
    ["evidence.contentHash", "incomplete"],
    ["evidence.emitterAddress", fixtureAddress()],
    ["evidence.emitterAddress", zeroAddress],
    ["asset.chainId", "1"],
    ["asset.tokenAddress", zeroAddress],
    ["fact.rawPairToken", fixtureAddress("4")],
    ["fact.quoteAssetId", "quote"],
    ["fact.quoteKind", "unknown"],
    ["quoteAsset", { id: "quote", chainId: "4663", tokenAddress: zeroAddress }],
  ])("rejects malformed/missing/conflicting evidence %s", (path, value) => {
    expect(
      validatePonsV2LaunchInterpretation(changed(interpretationFixture(), path as string, value))
        .kind,
    ).toBe("rejected");
  });

  it("accepts lossless numeric maxima and a correctly related ERC-20 quote", () => {
    let input = changed(interpretationFixture(), "evidence.blockNumber", "9223372036854775807");
    input = changed(input, "evidence.logIndex", "2147483647");
    expect(validatePonsV2LaunchInterpretation(input).kind).toBe("valid");
    input = changed(interpretationFixture(), "fact.quoteKind", "erc20");
    input = changed(input, "fact.rawPairToken", fixtureAddress("4"));
    input = changed(input, "fact.quoteAssetId", "quote");
    input = changed(input, "quoteAsset", {
      id: "quote",
      chainId: "4663",
      tokenAddress: fixtureAddress("4"),
    });
    expect(valid(validatePonsV2LaunchInterpretation(input)).receipt.quote.kind).toBe("erc20");
    for (const [path, value] of [
      ["quoteAsset.chainId", "1"],
      ["quoteAsset.tokenAddress", zeroAddress],
      ["quoteAsset.tokenAddress", fixtureAddress("5")],
      ["fact.quoteAssetId", "different"],
    ]) {
      expect(validatePonsV2LaunchInterpretation(changed(input, path, value)).kind).toBe("rejected");
    }
  });
});

describe("bounded metadata eligibility decisions", () => {
  it.each([0, 1, 2, 3, 4, 33])(
    "classifies %i launch interpretations before the projection cap",
    (count) => {
      const fixture = eligibilityFixture();
      // Equal valid interpretations still conflict. Keep the 33-row case compact
      // enough to exercise cardinality inside the unchanged overall envelope.
      const interpretations = Array.from({ length: count }, (_, index) =>
        count === 33 && index > 0 ? null : structuredClone(fixture.interpretations[0]),
      );
      const input = { ...fixture, interpretations };
      expect(
        Buffer.byteLength(canonicalJson(input, METADATA_LIMITS.snapshotBytes)),
      ).toBeLessThanOrEqual(METADATA_LIMITS.snapshotBytes);
      expect(resolveMetadataEligibility(input)).toMatchObject(
        count === 0
          ? { kind: "ineligible", code: "ASSET_INELIGIBLE" }
          : count === 1
            ? { kind: "eligible_projection", executionAuthorized: false }
            : { kind: "ambiguous", code: "LAUNCH_AMBIGUOUS" },
      );
    },
  );

  it.each([0, 1, 2, 3, 4, 33])(
    "classifies %i case-equivalent assets before the projection cap",
    (count) => {
      const fixture = eligibilityFixture();
      fixture.requestedAsset.tokenAddress = fixtureAddress("a");
      fixture.assets[0].tokenAddress = fixtureAddress("a");
      fixture.interpretations[0].asset.tokenAddress = fixtureAddress("a");
      const assets = Array.from({ length: count }, (_, index) => ({
        ...fixture.assets[0],
        id: index === 0 ? fixture.assets[0].id : `asset-${index + 1}`,
        tokenAddress: index % 2 ? `0x${"A".repeat(40)}` : fixtureAddress("a"),
      }));
      const input = { ...fixture, assets };
      expect(
        Buffer.byteLength(canonicalJson(input, METADATA_LIMITS.snapshotBytes)),
      ).toBeLessThanOrEqual(METADATA_LIMITS.snapshotBytes);
      expect(resolveMetadataEligibility(input)).toMatchObject(
        count === 0
          ? { kind: "ineligible", code: "ASSET_INELIGIBLE" }
          : count === 1
            ? { kind: "eligible_projection", executionAuthorized: false }
            : { kind: "ambiguous", code: "LAUNCH_AMBIGUOUS" },
      );
    },
  );

  it.each(["assets", "interpretations"])(
    "keeps multiple %s ambiguous even with a malformed alternative",
    (path) => {
      const fixture = eligibilityFixture();
      const first = fixture[path as "assets" | "interpretations"][0];
      expect(
        resolveMetadataEligibility(changed(fixture, path, [first, { malformed: true }])),
      ).toMatchObject({
        kind: "ambiguous",
        code: "LAUNCH_AMBIGUOUS",
      });
    },
  );

  it.each(["assets", "interpretations"])("rejects non-array %s projections", (path) => {
    for (const value of [null, {}, "not-an-array", true]) {
      expect(resolveMetadataEligibility(changed(eligibilityFixture(), path, value))).toMatchObject({
        kind: "ineligible",
        code: "INPUT_INVALID",
      });
    }
  });

  it.each(["assets", "interpretations"])(
    "preserves overall resource limits before %s ambiguity",
    (path) => {
      const fixture = changed(eligibilityFixture(), path, [null, null]);
      expect(
        resolveMetadataEligibility(
          changed(fixture, "databaseNow", "x".repeat(METADATA_LIMITS.snapshotBytes)),
        ),
      ).toMatchObject({
        kind: "ineligible",
        code: "INPUT_TOO_LARGE",
      });
      expect(
        resolveMetadataEligibility(
          changed(fixture, path, Array(METADATA_LIMITS.entries).fill(null)),
        ),
      ).toMatchObject({
        kind: "ineligible",
        code: "INPUT_TOO_LARGE",
      });
      let nested: unknown = null;
      for (let depth = 0; depth < METADATA_LIMITS.depth; depth++) nested = { nested };
      expect(resolveMetadataEligibility(changed(fixture, path, [null, nested]))).toMatchObject({
        kind: "ineligible",
        code: "INPUT_TOO_LARGE",
      });
    },
  );

  it("preserves unrelated array-cap classifications", () => {
    for (const path of ["streams", "holds", "revokedAssuranceIds", "anchors"]) {
      expect(
        resolveMetadataEligibility(changed(eligibilityFixture(), path, Array(33).fill(null))),
      ).toMatchObject({
        kind: "ineligible",
        code: "INPUT_INVALID",
      });
    }
  });

  it("validates synthetic content without granting execution or reuse authority", () => {
    const result = resolveMetadataEligibility(eligibilityFixture());
    expect(result).toMatchObject({
      kind: "eligible_projection",
      executionAuthorized: false,
      coverageAuthority: "synthetic-test-only",
    });
    const fixture = eligibilityFixture();
    const token = `0x${"aB".repeat(20)}` as `0x${string}`;
    fixture.requestedAsset.tokenAddress = token;
    fixture.assets[0].tokenAddress = token as `0x${string}`;
    fixture.interpretations[0].asset.tokenAddress = token.toLowerCase() as `0x${string}`;
    expect(resolveMetadataEligibility(fixture).kind).toBe("eligible_projection");
  });

  it("rejects zero/multiple/case-equivalent interpretations before metadata work state", () => {
    for (const path of ["assets", "interpretations"]) {
      expect(resolveMetadataEligibility(changed(eligibilityFixture(), path, [])).kind).toBe(
        "ineligible",
      );
      const fixture = eligibilityFixture();
      const rows = fixture[path as "assets" | "interpretations"];
      expect(
        resolveMetadataEligibility(changed(fixture, path, [...rows, structuredClone(rows[0])])),
      ).toMatchObject({ kind: "ambiguous" });
    }
    const fixture = eligibilityFixture();
    fixture.requestedAsset.tokenAddress = fixtureAddress("a");
    fixture.assets[0].tokenAddress = fixtureAddress("a");
    fixture.interpretations[0].asset.tokenAddress = fixtureAddress("a");
    fixture.assets.push({
      ...fixture.assets[0],
      id: "asset-case-variant",
      tokenAddress: fixture.assets[0].tokenAddress
        .toUpperCase()
        .replace("0X", "0x") as `0x${string}`,
    });
    expect(resolveMetadataEligibility(fixture).kind).toBe("ambiguous");
    expect(
      resolveMetadataEligibility({ ...eligibilityFixture(), completion: "complete" }).kind,
    ).toBe("ineligible");
    const multiple = changed(eligibilityFixture(), "interpretations", [
      interpretationFixture(),
      changed(interpretationFixture(), "fact.curveAddress", "bad"),
    ]);
    expect(resolveMetadataEligibility(multiple).kind).toBe("ambiguous");
  });

  it("bounds arrays and rejects extra or incomplete projection shapes", () => {
    for (const path of [
      "assets",
      "interpretations",
      "streams",
      "holds",
      "revokedAssuranceIds",
      "anchors",
    ]) {
      expect(
        resolveMetadataEligibility(changed(eligibilityFixture(), path, Array(33).fill(null))).kind,
      ).not.toBe("eligible_projection");
    }
    expect(
      resolveMetadataEligibility(changed(eligibilityFixture(), "coverage", null)),
    ).toMatchObject({ code: "INCIDENT_COVERAGE_UNAVAILABLE" });
    expect(
      resolveMetadataEligibility(changed(eligibilityFixture(), "assets.0.id", "different")).kind,
    ).toBe("ineligible");
  });

  it("rejects inclusive covering blocked streams but preserves unrelated streams", () => {
    const fixture = eligibilityFixture();
    const blocked = { ...streamFixture(), status: "blocked" };
    fixture.streams = [blocked];
    expect(resolveMetadataEligibility(fixture)).toMatchObject({ code: "SOURCE_STREAM_BLOCKED" });
    for (const override of [{ fromBlock: "67363697" }, { toBlock: "67363699" }]) {
      expect(
        resolveMetadataEligibility({ ...fixture, streams: [{ ...blocked, ...override }] }),
      ).toMatchObject({ code: "SOURCE_STREAM_BLOCKED" });
    }
    for (const override of [
      { sourceDeploymentId: "other" },
      { processingIdentityId: "other" },
      { fromBlock: "67363699", toBlock: "67363700" },
      { toBlock: "67363697", fromBlock: "67363696" },
    ]) {
      expect(
        resolveMetadataEligibility({ ...fixture, streams: [{ ...blocked, ...override }] }).kind,
      ).toBe("eligible_projection");
    }
    expect(
      resolveMetadataEligibility({ ...fixture, streams: [{ ...blocked, fromBlock: "67363700" }] }),
    ).toMatchObject({ code: "STREAM_INVALID" });
  });

  it("defers deployment-wide active ingestion even outside the selected processing/range", () => {
    const fixture = eligibilityFixture();
    const active = {
      ...streamFixture(),
      processingIdentityId: "other",
      fromBlock: "1",
      toBlock: "2",
      status: "active",
      writerRunId: "writer",
      leaseExpiresAt: "2026-10-18T10:00:01.000Z",
    };
    expect(resolveMetadataEligibility({ ...fixture, streams: [active] })).toMatchObject({
      kind: "deferred",
      code: "INGESTION_ACTIVE",
    });
    expect(
      resolveMetadataEligibility({
        ...fixture,
        streams: [{ ...active, leaseExpiresAt: fixture.databaseNow }],
      }).kind,
    ).toBe("eligible_projection");
    expect(
      resolveMetadataEligibility({
        ...fixture,
        streams: [{ ...active, sourceDeploymentId: "other" }],
      }).kind,
    ).toBe("eligible_projection");
    expect(
      resolveMetadataEligibility({ ...fixture, streams: [{ ...active, leaseExpiresAt: null }] }),
    ).toMatchObject({ code: "STREAM_INVALID" });
  });

  it.each(METADATA_HOLD_CODES)("rejects persisted hold %s", (code) => {
    const fixture = eligibilityFixture();
    fixture.holds = [
      {
        stateId: "state",
        assetId: "asset-1",
        eligibilityOutcomeId: "outcome-1",
        assuranceId: fixture.assurance.assuranceId,
        code,
      },
    ];
    expect(resolveMetadataEligibility(fixture)).toMatchObject({ code: "METADATA_HELD" });
  });

  it("rejects revocations and known conflicting/orphaned anchors", () => {
    const fixture = eligibilityFixture();
    expect(
      resolveMetadataEligibility({
        ...fixture,
        revokedAssuranceIds: [fixture.assurance.assuranceId],
      }),
    ).toMatchObject({ code: "ASSURANCE_REVOKED" });
    const launch = fixture.coverage.anchors[0];
    for (const anchor of [
      { ...launch, status: "invalidated" },
      { ...launch, blockHash: fixtureHash("b"), status: "recorded_observation" },
    ]) {
      expect(resolveMetadataEligibility({ ...fixture, anchors: [anchor] })).toMatchObject({
        code: "ANCHOR_CONTRADICTION",
      });
    }
  });

  it("fails closed for missing, partial, unverified or unsupported incident coverage", () => {
    for (const coverage of [
      null,
      {},
      { coverageComplete: true },
      { ...eligibilityFixture().coverage, scope: "global" },
      { ...eligibilityFixture().coverage, authority: "unverified" },
      { ...eligibilityFixture().coverage, anchors: [] },
      { ...eligibilityFixture().coverage, affectedStateIds: ["state"], heldStateIds: [] },
    ]) {
      expect(resolveMetadataEligibility({ ...eligibilityFixture(), coverage })).toMatchObject({
        kind: "deferred",
        code: "INCIDENT_COVERAGE_UNAVAILABLE",
      });
    }
    expect(valid(validateIncidentCoverage(eligibilityFixture().coverage))).toMatchObject({
      authority: "unverified",
      productionTrusted: false,
    });
  });

  it("rejects synthetic or merely relabelled assurance for production even with complete-looking coverage", () => {
    expect(
      resolveMetadataEligibility({ ...eligibilityFixture(), purpose: "production" }),
    ).toMatchObject({ code: "ASSURANCE_NOT_APPROVED" });
    const fixture = eligibilityFixture();
    fixture.assurance.payload.purpose = "reviewed-acquisition";
    fixture.assurance.assuranceId = seal("assurance", fixture.assurance.payload);
    fixture.coverage.assuranceId = fixture.assurance.assuranceId;
    expect(resolveMetadataEligibility({ ...fixture, purpose: "production" })).toMatchObject({
      code: "ASSURANCE_NOT_APPROVED",
    });
    expect(resolveMetadataEligibility(fixture)).toMatchObject({ code: "ASSURANCE_NOT_APPROVED" });
  });

  it.each([
    ["runtime.id", "other-family"],
    ["runtime.fingerprint", fixtureHash()],
    ["runtime.matcherVersion", "other-matcher"],
    ["metadataAbi.id", "other-abi"],
    ["metadataAbi.fingerprint", fixtureHash()],
    [
      "metadataAbi.signatures",
      [...eligibilityFixture().assurance.payload.metadataAbi.signatures].reverse(),
    ],
  ])("rejects a correctly hashed but unreviewed B1 binding %s", (path, value) => {
    const fixture = changed(eligibilityFixture(), `assurance.payload.${path}`, value);
    fixture.assurance.assuranceId = seal("assurance", fixture.assurance.payload);
    fixture.coverage.assuranceId = fixture.assurance.assuranceId;
    expect(resolveMetadataEligibility(fixture)).toMatchObject({ code: "ASSURANCE_INVALID" });
  });
});
