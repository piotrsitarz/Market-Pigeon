import { describe, expect, it, vi } from "vitest";
import {
  decideCapabilityRead,
  estimateResources,
  recommendTier,
  type ActivitySignal,
  type ActivityWindow,
  type CapabilityReadInput,
  type ResourcePlan,
  type Tier,
  type TierPolicy,
} from "./freshnessPolicy.js";

// Synthetic units/windows only. These are NOT Robinhood measurements or reviewed thresholds.
const nowMs = 10_000;
const policy: TierPolicy = {
  version: "synthetic-tier-v1",
  interpretationVersion: "synthetic-aggregate-v1",
  maxEvidenceAgeMs: 500,
  windowMs: 1_000,
  hot: { minimumIndependentGroups: 2, rules: [{ metric: "synthetic_activity", min: 10 }] },
  cold: {
    rules: [{ metric: "synthetic_activity", max: 1 }],
    consecutiveWindows: 2,
    recheckAfterMs: 200,
  },
};
function signal(id: string, value: number, observedAtMs = nowMs): ActivitySignal {
  return {
    evidenceId: id,
    sourceId: `source-${id}`,
    independenceGroup: `independent-${id}`,
    interpretationVersion: policy.interpretationVersion,
    reviewed: true,
    kind: "activity",
    metric: "synthetic_activity",
    value,
    observedAtMs,
  };
}
function window(endMs = nowMs, signals = [signal(`low-${endMs}`, 0, endMs)]): ActivityWindow {
  return {
    windowId: `window-${endMs}`,
    startMs: endMs - 1_000,
    endMs,
    coverage: "complete",
    coveredMetrics: ["synthetic_activity"],
    signals,
  };
}
const strongWindow = () => window(nowMs, [signal("a", 20), signal("b", 20)]);
const priorHot = {
  tier: "HOT" as const,
  policyVersion: policy.version,
  validUntilMs: nowMs + 100,
  evidenceIds: ["prior-a", "prior-b"],
};
const recommend = (
  windows: readonly ActivityWindow[],
  overrides: Partial<Parameters<typeof recommendTier>[0]> = {},
) => recommendTier({ nowMs, policy, windows, ...overrides });

describe("offline tier recommendations (synthetic evidence)", () => {
  it("falls back to unknown WARM with no observations", () => {
    expect(recommend([])).toMatchObject({
      tier: "WARM",
      reason: "unknown_coverage",
      assessment: "unknown_unassessed",
      coverage: "unknown",
      evidenceIds: [],
    });
  });
  it("recommends COLD only across complete consecutive low-activity windows", () => {
    expect(recommend([window(nowMs - 1_000), window()])).toMatchObject({
      tier: "COLD",
      reason: "complete_low_activity",
      assessment: "observed",
      coverage: "complete",
      reassessAtMs: nowMs + 200,
      evidenceIds: [`low-${nowMs}`, `low-${nowMs - 1_000}`],
    });
  });
  it.each(["unknown", "partial"] as const)(
    "does not infer inactivity from %s coverage",
    (coverage) => {
      expect(recommend([{ ...window(), coverage }, window(nowMs - 1_000)])).toMatchObject({
        tier: "WARM",
        reason: "unknown_coverage",
        assessment: "unknown_unassessed",
      });
    },
  );
  it("requires actual low signals for every required metric, not merely complete headers", () => {
    for (const latest of [
      { ...window(), signals: [] },
      { ...window(), coveredMetrics: [] },
      window(nowMs, [signal("high", 5)]),
      window(nowMs, [signal("early", 0, nowMs - 500)]),
    ]) {
      expect(recommend([latest, window(nowMs - 1_000)]).tier).toBe("WARM");
    }
  });
  it("requires consecutive, full-length windows and reviewed interpretations for COLD", () => {
    const cases = [
      [window()],
      [window(), window(nowMs - 2_000)],
      [{ ...window(), startMs: nowMs - 999 }, window(nowMs - 1_000)],
      [window(nowMs, [{ ...signal("unreviewed", 0), reviewed: false }]), window(nowMs - 1_000)],
      [
        window(nowMs, [{ ...signal("wrong-version", 0), interpretationVersion: "other" }]),
        window(nowMs - 1_000),
      ],
    ];
    for (const windows of cases) expect(recommend(windows).tier).toBe("WARM");
  });
  it("promotes immediately on recent independently supported strong evidence", () => {
    expect(recommend([strongWindow()])).toMatchObject({
      tier: "HOT",
      reason: "supported_strong_activity",
      assessment: "observed",
      evidenceIds: ["a", "b"],
      reassessAtMs: nowMs + policy.maxEvidenceAgeMs,
    });
    expect(recommend([strongWindow()], { previous: { ...priorHot, tier: "COLD" } }).tier).toBe(
      "HOT",
    );
  });
  it("does not mistake two providers of the same signal for independent support", () => {
    expect(
      recommend([
        window(nowMs, [
          signal("a", 20),
          { ...signal("b", 20), independenceGroup: "independent-a" },
        ]),
      ]).tier,
    ).toBe("WARM");
  });
  it.each(["page_view", "social_claim"] as const)("cannot become HOT from %s evidence", (kind) => {
    expect(
      recommend([
        window(
          nowMs,
          strongWindow().signals.map((s) => ({ ...s, kind })),
        ),
      ]).tier,
    ).toBe("WARM");
  });
  it("rejects unreviewed, stale, wrong-version, invalid and future HOT evidence", () => {
    for (const signals of [
      strongWindow().signals.map((s) => ({ ...s, reviewed: false })),
      strongWindow().signals.map((s) => ({ ...s, observedAtMs: nowMs - 500 })),
      strongWindow().signals.map((s) => ({ ...s, interpretationVersion: "other" })),
      strongWindow().signals.map((s) => ({ ...s, value: NaN })),
      strongWindow().signals.map((s) => ({ ...s, observedAtMs: nowMs + 1 })),
      [signal("duplicate", 20), signal("duplicate", 20)],
    ])
      expect(recommend([window(nowMs, signals)]).tier).toBe("WARM");
    expect(recommend([window(nowMs - 500)]).reason).toBe("stale_evidence");
  });
  it("holds a still-valid prior HOT decision through one low window, then demotes on reviewed hysteresis", () => {
    expect(recommend([window()], { previous: priorHot })).toMatchObject({
      tier: "HOT",
      reason: "hysteresis_hold",
      assessment: "retained_prior",
      evidenceIds: priorHot.evidenceIds,
      reassessAtMs: priorHot.validUntilMs,
    });
    expect(recommend([window(), window(nowMs - 1_000)], { previous: priorHot }).tier).toBe("COLD");
  });
  it("never extends expired evidence or carries HOT across policy versions", () => {
    expect(recommend([window()], { previous: { ...priorHot, validUntilMs: nowMs } })).toMatchObject(
      { tier: "WARM", reason: "prior_evidence_expired", assessment: "unknown_unassessed" },
    );
    expect(
      recommend([window()], { previous: { ...priorHot, policyVersion: "old-policy" } }).tier,
    ).toBe("WARM");
    expect(recommend([], { previous: { ...priorHot, tier: "COLD" } }).tier).toBe("WARM");
  });
  it("uses every injected HOT rule and validates contradictory/unsafe policy", () => {
    const additional = {
      ...policy,
      hot: { ...policy.hot, rules: [...policy.hot.rules, { metric: "another_metric", min: 5 }] },
    };
    expect(recommend([strongWindow()], { policy: additional }).tier).toBe("WARM");
    for (const invalid of [
      { ...policy, version: "" },
      { ...policy, maxEvidenceAgeMs: Infinity },
      { ...policy, hot: { ...policy.hot, minimumIndependentGroups: 1 } },
      { ...policy, cold: { ...policy.cold, consecutiveWindows: 1 } },
      { ...policy, cold: { ...policy.cold, rules: [{ metric: "synthetic_activity", max: 10 }] } },
    ])
      expect(recommend([], { policy: invalid }).reason).toBe("invalid_policy");
  });
  it("bounds malformed, duplicate, overlapping and oversized observation sets", () => {
    for (const windows of [
      [window(), window()],
      [window(), window(nowMs - 1)],
      [{ ...window(), signals: Array.from({ length: 129 }, (_, i) => signal(String(i), 0)) }],
      Array.from({ length: 33 }, (_, i) => window(nowMs - i * 1_000)),
    ])
      expect(recommend(windows).reason).toBe("invalid_evidence");
  });
});

const plan: ResourcePlan = {
  logicalCalls: 3,
  maxRetriesPerCall: 1,
  maxResponseBytesPerAttempt: 1_024,
  requestTimeoutMs: 100,
  maxRetryDelayMs: 50,
};
function readInput(overrides: Partial<CapabilityReadInput> = {}): CapabilityReadInput {
  return {
    capability: "metadata.name",
    policyVersion: "synthetic-read-v1",
    nowMs,
    trigger: "operator",
    purpose: "initial",
    canonical: "eligible",
    authorization: "approved",
    runtime: { status: "assured", assuranceVersion: "synthetic-assurance-v1" },
    mutability: "unproven",
    snapshot: null,
    sourceObservation: { observedAtMs: nowMs - 10, validUntilMs: nowMs + 100 },
    refresh: null,
    retry: { failure: "none", nextEligibleAtMs: 0, attemptsUsed: 0, maxAttempts: 6 },
    plan,
    remaining: {
      logicalCalls: 3,
      physicalAttempts: 6,
      responseBytes: 6_144,
      runtimeMs: 750,
      providerCu: null,
    },
    ...overrides,
  };
}
const snapshot = {
  observedAtMs: nowMs - 500,
  policyVersion: "synthetic-read-v1",
  runtimeAssuranceVersion: "synthetic-assurance-v1",
  canonical: "canonical" as const,
};
const refresh = { maxAgeMs: 100, allowUnprovenMutability: false, authorizedUntilMs: nowMs + 100 };

describe("per-capability offline read decisions", () => {
  it.each<Tier>(["HOT", "WARM", "COLD"])("never tier-gates canonical launches for %s", (tier) => {
    expect(
      decideCapabilityRead({
        capability: "canonical_launch",
        policyVersion: "existing-ingestion",
        tier,
      }),
    ).toMatchObject({
      status: "eligible",
      reason: "canonical_not_tier_gated",
      admittedRpc: 0,
      estimate: { physicalAttempts: 0 },
    });
  });
  it("allows an independently authorized and runtime-assured first snapshot with unknown mutability", () => {
    expect(decideCapabilityRead(readInput())).toMatchObject({
      status: "eligible",
      reason: "initial_snapshot",
      admittedRpc: 0,
      estimate: { logicalCalls: 3, physicalAttempts: 6 },
    });
  });
  it.each([
    [{ canonical: "unknown" }, "defer", "canonical_unresolved"],
    [{ canonical: "ambiguous" }, "defer", "canonical_unresolved"],
    [{ canonical: "orphaned" }, "skip", "canonical_orphaned"],
    [{ authorization: "no_go" }, "defer", "capability_no_go"],
    [{ runtime: { status: "unknown", assuranceVersion: "" } }, "defer", "runtime_unassured"],
    [{ runtime: { status: "unsupported", assuranceVersion: "v1" } }, "skip", "unsupported_runtime"],
    [{ sourceObservation: null }, "defer", "source_observation_stale"],
    [
      { sourceObservation: { observedAtMs: nowMs - 1, validUntilMs: nowMs } },
      "defer",
      "source_observation_stale",
    ],
    [{ trigger: "page_view" }, "skip", "page_view_no_rpc"],
  ] satisfies [Partial<CapabilityReadInput>, string, string][])(
    "fails closed for %j",
    (overrides, status, reason) => {
      expect(decideCapabilityRead(readInput(overrides))).toMatchObject({
        status,
        reason,
        admittedRpc: 0,
      });
    },
  );
  it("deduplicates initial acquisition and preserves ambiguous/orphaned or incompatible snapshots", () => {
    expect(decideCapabilityRead(readInput({ snapshot }))).toMatchObject({
      status: "skip",
      reason: "snapshot_present",
    });
    for (const bad of [
      { ...snapshot, canonical: "ambiguous" as const },
      { ...snapshot, canonical: "orphaned" as const },
      { ...snapshot, runtimeAssuranceVersion: "old-runtime" },
      { ...snapshot, policyVersion: "old-policy" },
    ]) {
      expect(decideCapabilityRead(readInput({ snapshot: bad }))).toMatchObject({
        status: "defer",
        reason: "snapshot_unresolved",
        admittedRpc: 0,
      });
    }
  });
  it("never routinely refreshes proven immutable metadata; tier is absent from the read API", () => {
    expect(
      decideCapabilityRead(
        readInput({ purpose: "refresh", snapshot, mutability: "proven_immutable", refresh }),
      ),
    ).toMatchObject({ status: "skip", reason: "immutable_snapshot", admittedRpc: 0 });
    expect(decideCapabilityRead(readInput({ mutability: "proven_immutable" })).status).toBe(
      "eligible",
    );
  });
  it("requires explicit finite approval for unproven mutability refresh", () => {
    for (const rule of [
      null,
      refresh,
      { ...refresh, allowUnprovenMutability: true, authorizedUntilMs: nowMs },
    ])
      expect(
        decideCapabilityRead(readInput({ purpose: "refresh", snapshot, refresh: rule })),
      ).toMatchObject({ status: "defer", reason: "refresh_not_authorized", admittedRpc: 0 });
    expect(
      decideCapabilityRead(
        readInput({
          purpose: "refresh",
          snapshot,
          refresh: { ...refresh, allowUnprovenMutability: true },
        }),
      ),
    ).toMatchObject({ status: "eligible", reason: "refresh_due" });
  });
  it("keeps initial acquisition separate and freshness specific to the capability", () => {
    expect(decideCapabilityRead(readInput({ purpose: "refresh", refresh }))).toMatchObject({
      status: "defer",
      reason: "initial_snapshot_missing",
    });
    const base = readInput({ purpose: "refresh", snapshot, mutability: "mutable", refresh });
    expect(decideCapabilityRead(base).status).toBe("eligible");
    expect(
      decideCapabilityRead({
        ...base,
        capability: "market.price",
        refresh: { ...refresh, maxAgeMs: 1_000 },
      }),
    ).toMatchObject({
      status: "defer",
      reason: "snapshot_fresh",
      nextEligibleAtMs: nowMs + 500,
    });
  });
  it("does not retry deterministic failures; observes cooldown and terminal attempt ceilings", () => {
    const base = readInput();
    for (const [retry, status, reason] of [
      [{ ...base.retry, failure: "deterministic" }, "skip", "deterministic_failure"],
      [
        { ...base.retry, failure: "transient", nextEligibleAtMs: nowMs + 20 },
        "defer",
        "retry_cooldown",
      ],
      [{ ...base.retry, attemptsUsed: 6 }, "defer", "retry_limit"],
      [{ ...base.retry, attemptsUsed: 1 }, "defer", "retry_limit"],
    ] satisfies [CapabilityReadInput["retry"], string, string][])
      expect(decideCapabilityRead({ ...base, retry })).toMatchObject({
        status,
        reason,
        admittedRpc: 0,
      });
    expect(
      decideCapabilityRead({
        ...base,
        retry: { ...base.retry, failure: "transient", nextEligibleAtMs: nowMs },
      }).status,
    ).toBe("eligible");
  });
  it.each(["logicalCalls", "physicalAttempts", "responseBytes", "runtimeMs"] as const)(
    "defers when %s cannot fit the full bounded plan",
    (field) => {
      const base = readInput();
      expect(
        decideCapabilityRead({
          ...base,
          remaining: { ...base.remaining, [field]: base.remaining[field] - 1 },
        }),
      ).toMatchObject({ status: "defer", reason: "budget_exhausted", admittedRpc: 0 });
    },
  );
  it("requires an explicit matching CU estimate when authorized budget uses CU", () => {
    const base = readInput();
    const remaining = {
      ...base.remaining,
      providerCu: { rateVersion: "synthetic-cu-v1", units: 12 },
    };
    expect(decideCapabilityRead({ ...base, remaining }).reason).toBe("budget_exhausted");
    const cuPlan = { ...plan, providerCu: { rateVersion: "synthetic-cu-v1", unitsPerAttempt: 2 } };
    expect(decideCapabilityRead({ ...base, remaining, plan: cuPlan }).status).toBe("eligible");
    expect(
      decideCapabilityRead({
        ...base,
        remaining,
        plan: { ...cuPlan, providerCu: { rateVersion: "different", unitsPerAttempt: 2 } },
      }).reason,
    ).toBe("budget_exhausted");
    expect(
      decideCapabilityRead({
        ...base,
        remaining: { ...remaining, providerCu: { rateVersion: "synthetic-cu-v1", units: 11 } },
        plan: cuPlan,
      }).reason,
    ).toBe("budget_exhausted");
  });
  it("rejects malformed clocks, plans, counters and future snapshots", () => {
    for (const overrides of [
      { nowMs: NaN },
      { snapshot: { ...snapshot, observedAtMs: nowMs + 1 } },
      { plan: { ...plan, maxRetriesPerCall: -1 } },
      { remaining: { ...readInput().remaining, runtimeMs: Infinity } },
    ])
      expect(decideCapabilityRead(readInput(overrides)).status).toBe("defer");
  });
});

describe("resource projections and determinism", () => {
  it("counts bounded retry attempts, response bytes, timeouts and retry delays", () => {
    expect(estimateResources(plan)).toEqual({
      logicalCalls: 3,
      physicalAttempts: 6,
      responseBytes: 6_144,
      serialRuntimeMs: 750,
      providerCu: null,
    });
    expect(estimateResources({ ...plan, maxRetriesPerCall: 0 })).toMatchObject({
      physicalAttempts: 3,
      responseBytes: 3_072,
      serialRuntimeMs: 300,
    });
    expect(
      estimateResources({
        ...plan,
        providerCu: { rateVersion: "estimate-only", unitsPerAttempt: 2 },
      }).providerCu,
    ).toEqual({ rateVersion: "estimate-only", estimatedUnits: 12 });
  });
  it("rejects negative, fractional, nonfinite and overflowing resource projections", () => {
    for (const bad of [
      { ...plan, logicalCalls: -1 },
      { ...plan, maxRetriesPerCall: 0.5 },
      { ...plan, requestTimeoutMs: Infinity },
      { ...plan, logicalCalls: Number.MAX_SAFE_INTEGER },
    ])
      expect(() => estimateResources(bad)).toThrow("INVALID_RESOURCE_PLAN");
  });
  it("uses supplied time only, is repeatable and does not mutate caller inputs", () => {
    const clock = vi.spyOn(Date, "now").mockImplementation(() => {
      throw new Error("hidden clock");
    });
    const network = vi.spyOn(globalThis, "fetch").mockImplementation(() => {
      throw new Error("unexpected network");
    });
    const timeout = vi.spyOn(globalThis, "setTimeout").mockImplementation(() => {
      throw new Error("unexpected timer");
    });
    const interval = vi.spyOn(globalThis, "setInterval").mockImplementation(() => {
      throw new Error("unexpected scheduler");
    });
    try {
      const tierInput = { nowMs, policy, windows: [window(nowMs - 1_000), window()] };
      const capabilityInput = readInput();
      const before = JSON.stringify({ tierInput, capabilityInput });
      expect(recommendTier(tierInput)).toEqual(recommendTier(tierInput));
      expect(decideCapabilityRead(capabilityInput)).toEqual(decideCapabilityRead(capabilityInput));
      expect(estimateResources(plan)).toEqual(estimateResources(plan));
      expect(JSON.stringify({ tierInput, capabilityInput })).toBe(before);
      expect(clock).not.toHaveBeenCalled();
      expect(network).not.toHaveBeenCalled();
      expect(timeout).not.toHaveBeenCalled();
      expect(interval).not.toHaveBeenCalled();
    } finally {
      clock.mockRestore();
      network.mockRestore();
      timeout.mockRestore();
      interval.mockRestore();
    }
  });
});
