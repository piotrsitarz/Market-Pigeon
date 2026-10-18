import { afterEach, describe, expect, it, vi } from "vitest";
import {
  eligibilityFixture,
  snapshotContext,
  snapshotFixture,
  stateFixture,
} from "./metadataFixtures.test-support.js";
import { validateIncidentCoverage } from "./metadataEligibility.js";
import { validateMetadataStateShape } from "./metadataState.js";

vi.mock("@market-pigeon/db", () => {
  throw new Error("Database access forbidden in B2A contract tests");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("B2A capability boundary", () => {
  it("rejects executable coercions in supplied state and coverage projections", () => {
    let calls = 0;
    const malicious = {
      toString() {
        calls++;
        return "complete";
      },
    };
    expect(
      validateMetadataStateShape({ ...stateFixture(), resolutionStatus: malicious }).kind,
    ).toBe("rejected");
    expect(
      validateIncidentCoverage({ ...eligibilityFixture().coverage, authority: malicious }).kind,
    ).toBe("rejected");
    expect(calls).toBe(0);
  });
  it("loads and validates with unavailable DB/RPC and never dispatches fetch", async () => {
    const fetch = vi.fn(() => {
      throw new Error("Network forbidden");
    });
    vi.stubGlobal("fetch", fetch);
    vi.stubEnv("DATABASE_URL", "not-a-database-connection");
    vi.stubEnv("ROBINHOOD_RPC_URL", "not-an-rpc-connection");
    const eligibility = await import("./metadataEligibility.js");
    const snapshots = await import("./metadataSnapshot.js");
    expect(eligibility.resolveMetadataEligibility(eligibilityFixture())).toMatchObject({
      kind: "eligible_projection",
      executionAuthorized: false,
    });
    const context = snapshotContext();
    expect(snapshots.validateMetadataSnapshot(snapshotFixture(context), context).kind).toBe(
      "valid",
    );
    expect(fetch).not.toHaveBeenCalled();
    expect(Object.keys(eligibility).sort()).toEqual([
      "resolveMetadataEligibility",
      "validateIncidentCoverage",
    ]);
    expect(Object.keys(snapshots).sort()).toEqual([
      "compareMetadataSnapshot",
      "validateMetadataSnapshot",
      "validateMetadataSnapshotProjection",
    ]);
  });
});
