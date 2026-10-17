/** Offline planning only. No result reserves budget or authorizes network dispatch. */
export const FRESHNESS_POLICY_API = "mp-opt-001-v1" as const;
export type Tier = "HOT" | "WARM" | "COLD";

export interface ActivitySignal {
  evidenceId: string;
  sourceId: string;
  /** Reviewed independence, not merely different URLs/providers for the same feed. */
  independenceGroup: string;
  interpretationVersion: string;
  reviewed: boolean;
  kind: "activity" | "page_view" | "social_claim";
  metric: string;
  value: number;
  observedAtMs: number;
}

export interface ActivityWindow {
  windowId: string;
  startMs: number;
  endMs: number;
  coverage: "unknown" | "partial" | "complete";
  coveredMetrics: readonly string[];
  signals: readonly ActivitySignal[];
}

export interface TierPolicy {
  version: string;
  interpretationVersion: string;
  maxEvidenceAgeMs: number;
  windowMs: number;
  hot: { minimumIndependentGroups: number; rules: readonly { metric: string; min: number }[] };
  cold: {
    rules: readonly { metric: string; max: number }[];
    consecutiveWindows: number;
    recheckAfterMs: number;
  };
}

export type TierReason =
  | "unknown_coverage"
  | "insufficient_activity_evidence"
  | "invalid_policy"
  | "invalid_evidence"
  | "stale_evidence"
  | "supported_strong_activity"
  | "complete_low_activity"
  | "hysteresis_hold"
  | "prior_evidence_expired";

export interface TierRecommendation {
  apiVersion: typeof FRESHNESS_POLICY_API;
  policyVersion: string;
  tier: Tier;
  reason: TierReason;
  assessment: "observed" | "unknown_unassessed" | "retained_prior";
  coverage: ActivityWindow["coverage"];
  evidenceIds: readonly string[];
  decidedAtMs: number;
  reassessAtMs: number;
}

const natural = (value: number) => Number.isSafeInteger(value) && value >= 0;
const positive = (value: number) => natural(value) && value > 0;
const label = (value: string) => value.length > 0 && value.length <= 128;
const unique = (values: readonly string[]) => new Set(values).size === values.length;

function validTierPolicy(policy: TierPolicy): boolean {
  if (policy.hot.rules.length + policy.cold.rules.length > 32) return false;
  const rules = [...policy.hot.rules, ...policy.cold.rules];
  return (
    label(policy.version) &&
    label(policy.interpretationVersion) &&
    positive(policy.maxEvidenceAgeMs) &&
    positive(policy.windowMs) &&
    positive(policy.cold.recheckAfterMs) &&
    natural(policy.hot.minimumIndependentGroups) &&
    policy.hot.minimumIndependentGroups >= 2 &&
    natural(policy.cold.consecutiveWindows) &&
    policy.cold.consecutiveWindows >= 2 &&
    policy.cold.consecutiveWindows <= 32 &&
    policy.hot.rules.length > 0 &&
    policy.cold.rules.length > 0 &&
    unique(policy.hot.rules.map((rule) => rule.metric)) &&
    unique(policy.cold.rules.map((rule) => rule.metric)) &&
    rules.every((rule) => label(rule.metric)) &&
    policy.hot.rules.every((rule) => Number.isFinite(rule.min) && rule.min > 0) &&
    policy.cold.rules.every((rule) => Number.isFinite(rule.max) && rule.max >= 0) &&
    policy.hot.rules.every((hot) =>
      policy.cold.rules.every((cold) => cold.metric !== hot.metric || cold.max < hot.min),
    )
  );
}

/** Inputs are bounded, normalized attestations from a future reviewed adapter, not raw feed data. */
export function recommendTier(input: {
  nowMs: number;
  policy: TierPolicy;
  windows: readonly ActivityWindow[];
  previous?: {
    tier: Tier;
    policyVersion: string;
    validUntilMs: number;
    evidenceIds: readonly string[];
  };
}): TierRecommendation {
  const { nowMs, policy, previous } = input;
  const result = (
    tier: Tier,
    reason: TierReason,
    assessment: TierRecommendation["assessment"],
    coverage: ActivityWindow["coverage"] = "unknown",
    evidenceIds: readonly string[] = [],
    reassessAtMs = nowMs,
  ): TierRecommendation => ({
    apiVersion: FRESHNESS_POLICY_API,
    policyVersion: policy.version,
    tier,
    reason,
    assessment,
    coverage,
    evidenceIds,
    decidedAtMs: nowMs,
    reassessAtMs,
  });
  if (
    !natural(nowMs) ||
    !validTierPolicy(policy) ||
    !natural(nowMs + policy.maxEvidenceAgeMs) ||
    !natural(nowMs + policy.cold.recheckAfterMs)
  )
    return result("WARM", "invalid_policy", "unknown_unassessed");
  if (
    input.windows.length > 32 ||
    input.windows.some((window) => window.signals.length > 128 || window.coveredMetrics.length > 32)
  )
    return result("WARM", "invalid_evidence", "unknown_unassessed");
  const windows = [...input.windows].sort((a, b) => b.endMs - a.endMs);
  if (
    !unique(windows.map((window) => window.windowId)) ||
    !unique(windows.flatMap((window) => window.signals.map((signal) => signal.evidenceId))) ||
    windows.some(
      (window, index) =>
        !label(window.windowId) ||
        !natural(window.startMs) ||
        !natural(window.endMs) ||
        window.startMs >= window.endMs ||
        window.endMs > nowMs ||
        (index > 0 && window.endMs > windows[index - 1].startMs) ||
        window.signals.some(
          (signal) =>
            !label(signal.evidenceId) ||
            !label(signal.sourceId) ||
            !label(signal.independenceGroup) ||
            !label(signal.metric) ||
            !natural(signal.observedAtMs) ||
            signal.observedAtMs < window.startMs ||
            signal.observedAtMs > window.endMs ||
            !Number.isFinite(signal.value) ||
            signal.value < 0,
        ),
    )
  )
    return result("WARM", "invalid_evidence", "unknown_unassessed");
  const latest = windows[0];
  const reviewed = (window: ActivityWindow) =>
    window.signals.filter(
      (signal) =>
        signal.reviewed &&
        signal.kind === "activity" &&
        signal.interpretationVersion === policy.interpretationVersion,
    );
  const recent = (time: number) => nowMs - time < policy.maxEvidenceAgeMs;
  const fresh = latest ? reviewed(latest).filter((signal) => recent(signal.observedAtMs)) : [];
  const strong = fresh.filter((signal) =>
    policy.hot.rules.some((rule) => signal.metric === rule.metric && signal.value >= rule.min),
  );
  if (
    policy.hot.rules.every((rule) => strong.some((signal) => signal.metric === rule.metric)) &&
    new Set(strong.map((signal) => signal.independenceGroup)).size >=
      policy.hot.minimumIndependentGroups
  )
    return result(
      "HOT",
      "supported_strong_activity",
      "observed",
      latest.coverage,
      strong.map((signal) => signal.evidenceId),
      Math.min(...strong.map((signal) => signal.observedAtMs + policy.maxEvidenceAgeMs)),
    );
  const lowWindows = windows.slice(0, policy.cold.consecutiveWindows);
  const low = (window: ActivityWindow) => {
    const signals = reviewed(window);
    return (
      window.coverage === "complete" &&
      window.endMs - window.startMs === policy.windowMs &&
      policy.cold.rules.every((rule) => {
        const matching = signals.filter((signal) => signal.metric === rule.metric);
        return (
          window.coveredMetrics.includes(rule.metric) &&
          matching.length > 0 &&
          matching.every(
            (signal) => signal.observedAtMs === window.endMs && signal.value <= rule.max,
          )
        );
      })
    );
  };
  if (
    latest &&
    recent(latest.endMs) &&
    lowWindows.length === policy.cold.consecutiveWindows &&
    lowWindows.every(
      (window, index) =>
        low(window) && (index === 0 || window.endMs === lowWindows[index - 1].startMs),
    )
  )
    return result(
      "COLD",
      "complete_low_activity",
      "observed",
      "complete",
      lowWindows.flatMap((window) => reviewed(window).map((signal) => signal.evidenceId)),
      Math.min(nowMs + policy.cold.recheckAfterMs, latest.endMs + policy.maxEvidenceAgeMs),
    );
  if (
    previous?.tier === "HOT" &&
    previous.policyVersion === policy.version &&
    natural(previous.validUntilMs) &&
    previous.validUntilMs > nowMs &&
    previous.validUntilMs <= nowMs + policy.maxEvidenceAgeMs &&
    previous.evidenceIds.length > 0 &&
    previous.evidenceIds.length <= 128 &&
    previous.evidenceIds.every(label) &&
    unique(previous.evidenceIds)
  )
    return result(
      "HOT",
      "hysteresis_hold",
      "retained_prior",
      latest?.coverage,
      [...previous.evidenceIds],
      previous.validUntilMs,
    );
  const reason: TierReason =
    !latest || latest.coverage !== "complete"
      ? "unknown_coverage"
      : previous?.tier === "HOT" && previous.validUntilMs <= nowMs
        ? "prior_evidence_expired"
        : !recent(latest.endMs) || (reviewed(latest).length > 0 && fresh.length === 0)
          ? "stale_evidence"
          : "insufficient_activity_evidence";
  return result("WARM", reason, "unknown_unassessed", latest?.coverage);
}

export interface ResourcePlan {
  logicalCalls: number;
  maxRetriesPerCall: number;
  maxResponseBytesPerAttempt: number;
  requestTimeoutMs: number;
  maxRetryDelayMs: number;
  /** Optional explicit estimate, never provider billing truth. */
  providerCu?: { rateVersion: string; unitsPerAttempt: number };
}

export interface ResourceEstimate {
  logicalCalls: number;
  physicalAttempts: number;
  responseBytes: number;
  serialRuntimeMs: number;
  providerCu: { rateVersion: string; estimatedUnits: number } | null;
}

export function estimateResources(plan: ResourcePlan): ResourceEstimate {
  if (
    !positive(plan.logicalCalls) ||
    !natural(plan.maxRetriesPerCall) ||
    !positive(plan.maxResponseBytesPerAttempt) ||
    !positive(plan.requestTimeoutMs) ||
    !natural(plan.maxRetryDelayMs) ||
    (plan.providerCu &&
      (!label(plan.providerCu.rateVersion) || !natural(plan.providerCu.unitsPerAttempt)))
  )
    throw new Error("INVALID_RESOURCE_PLAN");
  const physicalAttempts = plan.logicalCalls * (1 + plan.maxRetriesPerCall);
  const responseBytes = physicalAttempts * plan.maxResponseBytesPerAttempt;
  const serialRuntimeMs =
    physicalAttempts * plan.requestTimeoutMs +
    plan.logicalCalls * plan.maxRetriesPerCall * plan.maxRetryDelayMs;
  const providerCu = plan.providerCu
    ? {
        rateVersion: plan.providerCu.rateVersion,
        estimatedUnits: physicalAttempts * plan.providerCu.unitsPerAttempt,
      }
    : null;
  if (
    ![physicalAttempts, responseBytes, serialRuntimeMs, providerCu?.estimatedUnits ?? 0].every(
      natural,
    )
  )
    throw new Error("INVALID_RESOURCE_PLAN");
  return {
    logicalCalls: plan.logicalCalls,
    physicalAttempts,
    responseBytes,
    serialRuntimeMs,
    providerCu,
  };
}

export interface RemainingBudget {
  logicalCalls: number;
  physicalAttempts: number;
  responseBytes: number;
  runtimeMs: number;
  providerCu: { rateVersion: string; units: number } | null;
}

export type Capability =
  | "canonical_launch"
  | "metadata.name"
  | "metadata.symbol"
  | "metadata.description"
  | "market.price"
  | "market.liquidity"
  | "market.volume"
  | "lifecycle";
export type ReadReason =
  | "canonical_not_tier_gated"
  | "page_view_no_rpc"
  | "canonical_unresolved"
  | "canonical_orphaned"
  | "capability_no_go"
  | "unsupported_runtime"
  | "runtime_unassured"
  | "source_observation_stale"
  | "snapshot_unresolved"
  | "snapshot_present"
  | "immutable_snapshot"
  | "initial_snapshot_missing"
  | "refresh_not_authorized"
  | "snapshot_fresh"
  | "deterministic_failure"
  | "retry_limit"
  | "retry_cooldown"
  | "budget_exhausted"
  | "invalid_input"
  | "initial_snapshot"
  | "refresh_due";
type DecisionContext = {
  apiVersion: typeof FRESHNESS_POLICY_API;
  capability: Capability;
  policyVersion: string;
  /** All results are offline advice; admission and counters belong to a future executor. */
  admittedRpc: 0;
};
export type ReadDecision = DecisionContext &
  (
    | { status: "eligible"; reason: ReadReason; estimate: ResourceEstimate }
    | { status: "defer"; reason: ReadReason; nextEligibleAtMs: number | null }
    | { status: "skip"; reason: ReadReason }
  );

export interface CapabilityReadInput {
  capability: Exclude<Capability, "canonical_launch">;
  policyVersion: string;
  nowMs: number;
  trigger: "operator" | "policy" | "page_view";
  purpose: "initial" | "refresh";
  canonical: "eligible" | "unknown" | "ambiguous" | "orphaned";
  authorization: "approved" | "no_go";
  runtime: { status: "assured" | "unknown" | "unsupported"; assuranceVersion: string };
  mutability: "proven_immutable" | "mutable" | "unproven";
  snapshot: null | {
    observedAtMs: number;
    policyVersion: string;
    runtimeAssuranceVersion: string;
    canonical: "canonical" | "ambiguous" | "orphaned";
  };
  sourceObservation: { observedAtMs: number; validUntilMs: number } | null;
  /** Per field/capability; no global TTL. Unknown mutability requires explicit bounded approval. */
  refresh: null | { maxAgeMs: number; allowUnprovenMutability: boolean; authorizedUntilMs: number };
  retry: {
    failure: "none" | "transient" | "deterministic";
    nextEligibleAtMs: number;
    attemptsUsed: number;
    maxAttempts: number;
  };
  plan: ResourcePlan;
  remaining: RemainingBudget;
}

export function decideCapabilityRead(
  input:
    | CapabilityReadInput
    | {
        capability: "canonical_launch";
        policyVersion: string;
        tier: Tier;
      },
): ReadDecision {
  const context: DecisionContext = {
    apiVersion: FRESHNESS_POLICY_API,
    capability: input.capability,
    policyVersion: input.policyVersion,
    admittedRpc: 0,
  };
  const defer = (reason: ReadReason, nextEligibleAtMs: number | null = null): ReadDecision => ({
    ...context,
    status: "defer",
    reason,
    nextEligibleAtMs,
  });
  const skip = (reason: ReadReason): ReadDecision => ({ ...context, status: "skip", reason });
  if (input.capability === "canonical_launch")
    return {
      ...context,
      status: "eligible",
      reason: "canonical_not_tier_gated",
      estimate: {
        logicalCalls: 0,
        physicalAttempts: 0,
        responseBytes: 0,
        serialRuntimeMs: 0,
        providerCu: null,
      },
    };
  if (input.trigger === "page_view") return skip("page_view_no_rpc");
  if (!natural(input.nowMs) || !label(input.policyVersion)) return defer("invalid_input");
  if (input.canonical === "orphaned") return skip("canonical_orphaned");
  if (input.canonical !== "eligible") return defer("canonical_unresolved");
  if (input.authorization !== "approved") return defer("capability_no_go");
  if (input.runtime.status === "unsupported") return skip("unsupported_runtime");
  if (input.runtime.status !== "assured" || !label(input.runtime.assuranceVersion))
    return defer("runtime_unassured");
  const { snapshot, nowMs, retry, remaining } = input;
  if (
    snapshot &&
    (snapshot.canonical !== "canonical" ||
      snapshot.policyVersion !== input.policyVersion ||
      snapshot.runtimeAssuranceVersion !== input.runtime.assuranceVersion ||
      !natural(snapshot.observedAtMs) ||
      snapshot.observedAtMs > nowMs)
  )
    return defer("snapshot_unresolved");
  if (snapshot && input.mutability === "proven_immutable") return skip("immutable_snapshot");
  if (snapshot && input.purpose === "initial") return skip("snapshot_present");
  if (input.purpose === "refresh") {
    if (!snapshot) return defer("initial_snapshot_missing");
    const refresh = input.refresh;
    if (
      !refresh ||
      !positive(refresh.maxAgeMs) ||
      !natural(refresh.authorizedUntilMs) ||
      refresh.authorizedUntilMs <= nowMs ||
      (input.mutability === "unproven" && !refresh.allowUnprovenMutability)
    )
      return defer("refresh_not_authorized");
    const dueAt = snapshot.observedAtMs + refresh.maxAgeMs;
    if (!natural(dueAt)) return defer("invalid_input");
    if (dueAt > nowMs) return defer("snapshot_fresh", dueAt);
  }
  const observation = input.sourceObservation;
  if (
    !observation ||
    !natural(observation.observedAtMs) ||
    !natural(observation.validUntilMs) ||
    observation.observedAtMs > nowMs ||
    observation.validUntilMs <= nowMs
  )
    return defer("source_observation_stale");
  if (
    !natural(retry.attemptsUsed) ||
    !positive(retry.maxAttempts) ||
    !natural(retry.nextEligibleAtMs)
  )
    return defer("invalid_input");
  if (retry.failure === "deterministic") return skip("deterministic_failure");
  if (retry.attemptsUsed >= retry.maxAttempts) return defer("retry_limit");
  if (retry.nextEligibleAtMs > nowMs) return defer("retry_cooldown", retry.nextEligibleAtMs);
  let estimate: ResourceEstimate;
  try {
    estimate = estimateResources(input.plan);
  } catch {
    return defer("invalid_input");
  }
  if (estimate.physicalAttempts > retry.maxAttempts - retry.attemptsUsed)
    return defer("retry_limit");
  if (
    ![
      remaining.logicalCalls,
      remaining.physicalAttempts,
      remaining.responseBytes,
      remaining.runtimeMs,
      remaining.providerCu?.units ?? 0,
    ].every(natural)
  )
    return defer("invalid_input");
  if (
    estimate.logicalCalls > remaining.logicalCalls ||
    estimate.physicalAttempts > remaining.physicalAttempts ||
    estimate.responseBytes > remaining.responseBytes ||
    estimate.serialRuntimeMs > remaining.runtimeMs ||
    (remaining.providerCu !== null &&
      (estimate.providerCu === null ||
        estimate.providerCu.rateVersion !== remaining.providerCu.rateVersion ||
        estimate.providerCu.estimatedUnits > remaining.providerCu.units))
  )
    return defer("budget_exhausted");
  return {
    ...context,
    status: "eligible",
    reason: input.purpose === "initial" ? "initial_snapshot" : "refresh_due",
    estimate,
  };
}
