# MP-OPT-001 — Data freshness and RPC cost policy

Status: DRAFT planning; offline policy foundation implemented, no execution GO.

Date: 2026-10-17. Scope: Market Pigeon across sources; Pons V2 is the first adapter.

This reviews the supplied **Data Freshness, Prioritization & RPC Budget v0.1**
against [ADR-003](ADR-003-UNTRUSTED-ONCHAIN-DATA.md),
[ADR-004](ADR-004-OBSERVABILITY-AND-COST-CONTROLS.md),
[MP-003](../../tasks/MP-003.md), [MP-007](../../tasks/MP-007.md), the existing
Prisma schema, metadata proof and Pons V2 adapter. Accepted ADRs take precedence.
The implementation is three pure functions in
`apps/indexer/src/freshnessPolicy.ts`, API `mp-opt-001-v1`, with synthetic offline
tests. It is deliberately unconnected to workers, persistence and UI.

## Dependency map (current and proposed)

```mermaid
flowchart TD
  A[Reviewed source deployment and adapter] --> B[MP-003A finite canonical backfill: existing]
  B --> C[Canonical asset, evidence, facts and checkpoints: existing]
  C --> D[Server-only query and DTO boundary: existing]
  D --> E[Discovery and X-Ray: persisted reads only]
  F[Future reviewed activity adapter and coverage: undefined] -.-> G[Pure tier recommendation: offline]
  H[Caller clock and versioned thresholds] --> G
  C -.-> I[Canonical eligibility input]
  J[Capability authorization, runtime and field mutability assurance] --> K[Pure read decision: offline]
  I --> K
  L[Snapshot, source freshness and retry state] --> K
  M[Pure resource estimate plus supplied remaining budget] --> K
  G -.-> N[Future bounded candidate ordering]
  N -.-> K
  K -.-> O[Future separately approved executor and actual admission]
  O -.-> P[Future enrichment observations and durable dedupe state]
  P -.-> D
  Q[MP-003B separate gates: live cursor, writer, daily cap, reorgs] -.-> B
  R[MP-003C deferred: shared budgets and fallback] -.-> O
```

Dashed edges are proposals, not implemented integrations. There is no edge from
page views to RPC. Canonical launch processing bypasses tier prioritization;
the offline `canonical_not_tier_gated` decision delegates to existing ingestion
verification/admission and has a zero incremental enrichment estimate.

## Independent tier and freshness decisions

Asset identity stays `(chainId, normalizedTokenAddress)`; the policy operates on
one already-normalized asset at a time. Source deployment/processing provenance,
verification, lifecycle, risk and tier remain independent. Tier is resource
priority, never reputation or an unexplained safety score.

`recommendTier` takes supplied milliseconds, a versioned caller policy and at
most 32 windows of at most 128 signals each. There are no built-in market
thresholds. Signal attestations retain evidence/source IDs, reviewed independence
groups, interpretation version and observation time. Future adapters must retain
the underlying chain/block/hash/finality or external-source provenance and prove
coverage; the policy does not verify raw feeds or manufacture independent sources.
Signal values represent reviewed window aggregates, not arbitrary point samples.

- HOT requires all injected positive rules, recent reviewed activity evidence,
  and at least two reviewed independent groups. Copied feeds, page views and
  social/user claims cannot supply that support. Promotion is immediate.
- COLD requires every injected low-activity rule in consecutive, complete,
  contiguous windows of the reviewed duration. Each required metric must be
  covered and have an end-of-window observation; an absent signal is not zero.
  The injected hysteresis count must be at least two. The latest window must
  still be fresh; historical windows establish the reviewed lookback.
- WARM with `unknown_coverage` or `insufficient_activity_evidence` means
  **unknown/unassessed**, not moderate measured activity. Age alone has no effect.
  Invalid/stale evidence cannot establish HOT or COLD.
- A still-valid prior HOT assessment under the same policy can be retained
  through incomplete demotion evidence, explicitly `retained_prior`, with its
  evidence IDs and original expiry. It never extends that expiry. After expiry,
  WARM is an uncertainty fallback, not an observed activity demotion.

Results preserve API/policy version, reason, assessment, coverage, evidence IDs,
decision time and reassessment time. COLD reassessment is the earlier of the
injected recheck delay and evidence expiry. Unknown WARM returns the supplied
time as an advisory reassessment point; this must not create a polling loop.
No scheduler or cheap reactivation source exists here. Until a reviewed signal
source and thresholds exist, callers can only supply unknown coverage and obtain
WARM. Synthetic tests are not claims about current Robinhood activity.

`decideCapabilityRead` accepts an explicit capability (individual metadata fields,
market price/liquidity/volume, lifecycle or canonical launch). Future capability
names confer no execution approval. Enrichment decisions use canonical eligibility,
separate capability GO/NO-GO, runtime assurance/version, field mutability,
canonical snapshot/policy/runtime provenance, source-observation validity, retry state,
a finite call plan and remaining authorized resources. Tier is absent from that
input: it can eventually order candidates but cannot override these gates.

- `eligible`: a complete offline plan fits; **no RPC is authorized or reserved**.
- `defer`: missing assurance/coverage, NO-GO, ambiguous provenance, cooldown,
  exhausted resources or retry allowance; optional next eligibility time.
- `skip`: page view, orphaned canonical input, unsupported runtime, deterministic
  failure, existing initial snapshot, or proven immutable snapshot.

Every result has `admittedRpc: 0`. Canonical launch advice cannot bypass existing
MP-003A checks. Metadata first acquisition is distinct from refresh; it needs
independent authorization and assured runtime even when mutability is unknown.
A successful canonical snapshot of a proven immutable field receives no routine
refresh. Unknown mutability stays unknown: refresh requires explicit finite
approval, permission for unproven mutability, a capability-specific age and an
authorization expiry. Mutable fields also require a reviewed refresh policy.
Older snapshots remain observations, never assertions of current values.

Retry eligibility is deterministic from supplied `nextEligibleAtMs` and attempt
counters. Deterministic failures skip until separately reviewed/reset after a
policy/source correction. Transient failures become eligible only after cooldown
and when the full bounded remaining plan fits; the policy schedules no retries,
computes no random jitter and never resets counters. The future transport must
apply bounded backoff/Retry-After inside the original deadlines and caps.

## Resource estimates and eventual storage (proposals)

`estimateResources` uses safe nonnegative integer arithmetic and rejects overflow:

- logical calls = explicit finite plan count, including all control/header reads;
- physical attempts = calls × (1 + per-call retry ceiling);
- response-byte bound = attempts × per-attempt response cap;
- serial runtime bound = attempts × timeout + calls × retries × maximum delay;
- optional CU = attempts × configured units/attempt, with an explicit rate version.

This simple estimate assumes one serial retry layer. Nested logical retries must
be expanded into the plan before use; batches with different costs can use a
conservative maximum per attempt. CU is a configurable estimate, not billing
truth. CU-budget comparison requires a matching estimate/version. The model does
not include persistence/CPU reserves; a future executor must deduct them first,
enforce streamed response/request completion limits, actively abort by the earlier
request/run deadline and recheck admission immediately before every attempt.
`remaining` is a supplied snapshot, not an atomic ledger or persistent daily cap.
No existing backfill admission model is replaced.

Proposed persistence is separate from `PonsV2LaunchFact`: per-asset/capability
versioned enrichment state; append-only meaningful snapshots with field status,
content hash, runtime/ABI assurance and block provenance; eventual derived tier
state only when market inputs exist. Dedupe must include asset, capability,
complete processing/assurance identity and observation requirements. Equal content
may share payload storage but must retain distinct reorg/block provenance.
Completion must be idempotent and guarded by the active claim/canonicality checks;
no transaction spans RPC. Previous valid observations survive enrichment failure.
None of these models, migrations, claims, counters or queries is implemented.
Future diagnostics use ADR-004's sanitized context and aggregate calls/attempts,
bytes/time, failures and estimated versus observed costs, never a row per RPC.

## Draft corrections and stage gates

The supplied design's broad unknown-mutability stale-aware polling is narrowed
to explicit expiring approval. Its proposed getter set and possible token-code
read remain research candidates: no ABI/runtime policy or live call set is adopted.
MP-007A sample/masked hashes are not an all-token allowlist; matching sample values
do not establish immutability. Its proof request count is not a production cost
model. A positive policy result is only advice, not admission. The draft's lease,
snapshot and heat tables remain proposals rather than current schema capabilities.

- MP-003A already provides finite manual single-worker/provider backfill and
  detection-only canonicality handling. Its behavior and MP-007A are unchanged.
- **MP-007B remains NO-GO**, pending runtime/source assurance, field mutability
  policy, security review and explicit enrichment authorization. MP-007C is deferred.
- **MP-003B remains deferred**: isolated live cursor, one deployment-wide ingestion
  writer across live/backfill, persistent daily provider cap/alerts/hard stop,
  circuit breaker and reviewed bounded atomic reorg reconciliation are mandatory.
  Optional enrichment cannot block canonical ingestion or run unattended without
  a separately reviewed coordinating budget policy.
- **MP-003C remains deferred/unselected**: concurrency, fallback, compression,
  cross-worker shared budgets and processing handover require separate atomic,
  load-tested coordination. This slice adds no dormant distributed execution.

Recommended next PR: **MP-007A.1 research**, reviewing exact token runtime/source
correspondence and mutation/storage semantics by field, with an explicit GO or
NO-GO. A finite manual metadata worker is a later conditional slice. Market data
source/coverage, HOT/COLD thresholds, reactivation cadence and routine provider
CU measurements remain unresolved. MP-003B research may proceed separately.
