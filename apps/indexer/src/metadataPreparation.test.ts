import { describe, expect, it, vi } from "vitest";
import { assessPersistedEligibility, preparationFromOutcome } from "./metadataPreparation.js";
import { validateMetadataProjection } from "./metadataProjection.js";
import {
  preparationRequest,
  projectionRows,
  historyFixture,
} from "./metadataProjection.test-support.js";
import { changed, fixtureHash, stateFixture, valid } from "./metadataFixtures.test-support.js";

const assess = (rows = projectionRows(), request = preparationRequest()) =>
  assessPersistedEligibility(valid(validateMetadataProjection(rows, request.assets)), request);
describe("B2C-A preparation authority", () => {
  it("observes absence without granting any authority or incident receipt", () => {
    const value = assess();
    expect(value).toMatchObject({
      kind: "prepared",
      authority: "preparation-only",
      executionAuthorized: false,
      productionTrusted: false,
      publicationAuthorized: false,
      observations: [{ statePresence: "not-observed" }],
    });
    expect(JSON.stringify(value)).not.toMatch(/coverageComplete|coverageAuthority|usable/);
  });
  it.each(["global-anchor", "future-assurance", "unknown"] as const)(
    "defers unsupported %s scope",
    (incidentScope) => {
      expect(assess(undefined, { ...preparationRequest(), incidentScope })).toMatchObject({
        kind: "deferred",
        code: "INCIDENT_SCOPE_UNSUPPORTED",
      });
    },
  );
  it("labels unresolved prior claim absence unsynchronized", () => {
    expect(
      assess(undefined, { ...preparationRequest(), priorMutation: "unresolved" }),
    ).toMatchObject({ kind: "deferred", code: "PRIOR_MUTATION_UNSYNCHRONIZED" });
  });
  it("never weakens the production assurance gate, including absent rows", () => {
    expect(assess(undefined, { ...preparationRequest(), purpose: "production" })).toMatchObject({
      kind: "deferred",
      code: "ASSURANCE_NOT_APPROVED",
    });
    expect(
      assess(projectionRows([stateFixture()]), { ...preparationRequest(), purpose: "production" }),
    ).toMatchObject({ kind: "deferred", code: "ASSURANCE_NOT_APPROVED" });
  });
  it.each([
    ["assetCount", "2", "ambiguous"],
    ["launchCount", "2", "ambiguous"],
    ["assetCount", "0", "ineligible"],
    ["launchCount", "0", "ineligible"],
    ["blocked", true, "excluded"],
    ["active", true, "deferred"],
    ["streamsInvalid", true, "ineligible"],
    ["interpretation.evidence.canonicalStatus", "orphaned", "excluded"],
    ["interpretation.source.runtimeHash", fixtureHash(), "ineligible"],
    ["interpretation.fact.tokenAssetId", "wrong", "excluded"],
  ])("classifies persisted %s failure", (path, value, kind) => {
    expect(assess(changed(projectionRows(), `1.data.${path}`, value)).kind).toBe(kind);
  });
  it("revalidates complete history and original producing generation", () => {
    const h = historyFixture([1, 2, 3]);
    const result = assess(projectionRows([h.state], h.snapshots));
    expect(result.kind).toBe("prepared");
    const history = result.observations![0].states[0].history;
    expect(history.acquisitionLimitReached).toBe(true);
    expect(history.confirmedBasis.fields[0]).toMatchObject({
      snapshotId: "snapshot-1",
      producingGeneration: "1",
    });
  });
  it.each(["committed", "aborted", "not_committed", "unknown"] as const)(
    "does not invent a result for %s without callback value",
    (outcome) => {
      expect(preparationFromOutcome({ outcome, code: "MP_DB_TRANSACTION_FAILED" }).kind).toBe(
        "unavailable",
      );
    },
  );
  it("ignores a candidate callback value on noncommitted/unknown outcomes", () => {
    for (const outcome of ["aborted", "not_committed", "unknown"] as const)
      expect(
        preparationFromOutcome({ outcome, code: "MP_DB_COMMIT_UNKNOWN", value: assess() }).kind,
      ).toBe("unavailable");
  });
  it("has no RPC, ambient DB access or production-policy injection", () => {
    const fetch = vi.fn(() => {
      throw new Error("forbidden");
    });
    vi.stubGlobal("fetch", fetch);
    try {
      expect(assess().kind).toBe("prepared");
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("does not hide alternate operation identities or mismatched assurance bytes", () => {
    expect(assess(projectionRows([{ ...stateFixture(), operationKey: "audit" }])).kind).toBe(
      "excluded",
    );
    expect(
      assess(
        projectionRows([
          { ...stateFixture(), assurancePayload: stateFixture().assurancePayload + " " },
        ]),
      ).kind,
    ).toBe("excluded");
  });
});
