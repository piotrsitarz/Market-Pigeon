# ADR-004 — Observability and Cost Controls for Chain Ingestion

Status: ACCEPTED
Date: 2026-09-20
Scope: Market Pigeon indexer and source adapters
Decision type: Reliability, operations, and infrastructure cost

## Context

MP-002A proved a bounded read-only Pons V2 verification path. A persistent
indexer introduces a different risk profile: unattended retries, repeated block
scans, provider outages, reorgs, large log responses, noisy diagnostics, and
uncontrolled RPC or storage cost.

A chain indexer must be diagnosable without exposing credentials or persisting
an unbounded copy of every provider response. It must also stop predictably
before a coding error or provider failure produces an infinite loop or an
unexpected bill.

## Decision

Every ingestion run is bounded, observable, restart-safe, and cost-aware.

The indexer must emit structured sanitized diagnostics, retain durable
operational state, expose aggregate metrics, and enforce hard execution and RPC
budgets. Retry policy is driven by stable failure codes and explicit
retryability rather than arbitrary exception text.

## Structured diagnostics

Each run and material failure should include, where applicable:

- timestamp and run ID;
- environment and indexer version;
- source, deployment generation, and adapter version;
- chain ID and sanitized provider alias;
- mode: `backfill`, `live`, or `verification`;
- stage and stable error code;
- retryable flag and attempt number;
- bounded block range and checkpoint;
- request count, duration, and result count;
- transaction/log identity or block hash when needed for diagnosis.

Logs must not contain API keys, credentials, complete private RPC URLs, raw
unbounded provider payloads, arbitrary metadata bodies, or unsanitized error
messages.

Log volume, payload size, frequency, and retention must be bounded.

## Metrics and durable operational state

Metrics are aggregate operational signals, not a second event database.
Examples include request count, latency, error count by stable code, retries,
blocks processed, logs decoded, checkpoint lag, reorg count, provider
availability, and estimated daily usage.

PostgreSQL may retain:

- ingestion run summaries;
- mode- and stream-scoped source checkpoints plus bounded retained canonical
  block-hash anchors;
- versioned quarantine dispositions with bounded diagnostic provenance and
  complete processing identity;
- detected reorg and reconciliation records;
- an atomic provider-budget ledger with bounded outstanding reservations and
  aggregated usage by billing window;
- normalized protocol facts with deployment, ABI, adapter,
  finality/confirmation, and derivation provenance.

Every normalized or projected fact must remain auditable after adapter, ABI, or
confirmation-policy changes. Persist the deployment/generation, adapter
version, ABI fragment provenance and verification status, confirmation/finality
policy version, canonical block evidence, and derivation method/version with
links to the source facts.

Raw log evidence uses immutable identity
`(chainId, blockHash, transactionHash, logIndex)`. Canonical/orphaned status is
mutable reconciliation state, not part of that evidence identity. Protocol-level
uniqueness is enforced separately so a re-included transaction can retain both
its old orphaned evidence and new canonical evidence.

Processing identity is an immutable version record containing every semantic
component defined below. It has a stable identifier derived with a versioned,
canonical, collision-resistant encoding, while the complete component values
remain stored as provenance rather than relying on the digest alone.

Every processing outcome or disposition is uniquely keyed by
`(rawLogEvidenceId, processingIdentityId)`. Within one processing identity an
item has exactly one durable disposition: verified normalized output or
quarantine. The same raw evidence may have separate outcomes under newer
processing identities. Canonical assets and immutable raw evidence are shared
across versions, but normalized observations, derived projections, and
quarantine dispositions must not overwrite or silently reuse results created
under incompatible semantics. Any current/superseded designation is explicit,
auditable state and never deletes historical outcomes.

PostgreSQL must not store one row per RPC attempt merely to duplicate logs, raw
RPC bodies by default, credentials, or unlimited stack traces.

## Execution and cost budgets

Before unattended continuous indexing, configuration must enforce:

- maximum RPC requests per run;
- maximum wall-clock duration per run with active cancellation at its deadline;
- bounded connect, time-to-first-byte, idle-read, and total request timeouts;
- concurrency limit;
- maximum retries per operation;
- exponential backoff with jitter;
- valid `Retry-After` handling;
- a provider circuit breaker;
- restart-safe checkpoints keyed by source deployment, mode, and immutable
  stream identity;
- separate backfill and live modes with isolated cursor state;
- maximum `eth_getLogs` block range and response count;
- separate maximum compressed-wire and decoded RPC response bytes enforced
  incrementally before complete buffering or JSON parsing;
- daily RPC request or credit budget;
- alerts at 50%, 75%, and 90% of the configured daily budget;
- a hard stop before the configured budget is exceeded;
- log size, rate, and retention limits;
- bounded provider fallback;
- one total attempt budget shared across concurrent workers, retries, and all
  fallback providers;
- one atomic dispatch admission that reserves a per-run attempt slot and both
  shared cost budgets before network I/O;
- maximum reorg lookback depth, anchor spacing, and anchor retention.

A provider switch must not reset the total attempt or cost budget.

## Request deadlines and per-run attempt admission

Every run persists one absolute run deadline for coordination and uses a
monotonic remaining-time calculation inside each process. Every request receives
bounded connect, time-to-first-byte, idle-read, and total timeouts. Its effective
abort deadline is the earliest of the run deadline, request total-timeout
deadline, and any earlier budget `dispatchBy` constraint. Reaching the run
deadline actively aborts all in-flight transports, response streams, and
decompressors; it is not merely checked before the next request.

A timeout after any request bytes may have been sent is an ambiguous provider
outcome and retains its conservative cost reservation. `RUN_DEADLINE_EXCEEDED`
ends the current run without retry. `RPC_TIMEOUT` may be retryable only when
the retry, backoff, and complete bounded request fit inside the remaining run
budget. A `Retry-After` value that does not fit ends the run or operation
without sleeping past its deadline.

Before each initial request, retry, or fallback attempt, atomically reserve one
slot from the shared per-run attempt counter. Concurrent workers calculate
admission from consumed plus outstanding slots. The same database transaction
must reserve the run slot, global-project budget, and provider/account budget
using one documented lock order; any failed scope rolls back the entire
admission and sends nothing. An unused pre-dispatch slot may be released
atomically. Once dispatch may have occurred, the slot becomes consumed and is
never refunded. Finalized counters are aggregated; no permanent row per RPC
attempt is required.

Tests must cover concurrent workers racing for the final run slot, an in-flight
stall aborted by the run deadline, each request-timeout phase, and
`Retry-After` exceeding the remaining run budget.

## Shared RPC budget reservation

The hard daily limit is shared infrastructure state, not a per-process counter.
Admission has two scopes: a global Market Pigeon budget window and the provider
billing account or API credential alias plus its explicit billing window. A
request must reserve both atomically. Provider-specific credits are not silently
treated as comparable across providers; the global budget uses a configured
request or monetary ceiling with a conservative versioned estimator.

Before every request dispatch, including retries and fallback attempts, create
an idempotent admission using the single transaction described above. It
reserves the per-run attempt slot and both budget scopes; the global-project
and provider billing-window identities, starts, and ends; and one `dispatchBy`
deadline derived from the earlier safe deadline across both scopes after their
configured rollover margins. Admission succeeds only when both scopes satisfy:

`committed usage + outstanding reservations + conservative request cost <= hard limit`

Alerts and admission decisions use committed plus reserved usage. If a safe
upper cost bound cannot be calculated, unattended execution must use a stricter
request-count budget or remain disabled.

Immediately before network dispatch, atomically authorize only a reservation
that is undispatched, unexpired, and belongs to both the current global-project
window and the current provider billing window. Revalidate both persisted window
identities and boundaries in the same admission transaction. The transport
receives the immutable `dispatchBy` deadline and must refuse to write the first
request byte after it. Each safety margin covers the maximum total request
timeout, clock skew, and bounded attribution delay for its scope.

If either window changed or `dispatchBy` expired before any bytes were sent,
atomically cancel the unused reservation and reserve both scopes against their
new current windows. Do not dispatch unless the complete replacement succeeds.
Mark the reservation as possibly dispatched before network I/O, commit that
state, and hold no database lock while waiting for the provider. If execution
resumes after `dispatchBy`, the transport sends nothing and the unused
reservation is reconciled before retrying.

If attribution rules cannot prove which adjacent window receives a
boundary-crossing charge in either budget scope, reserve the conservative cost
in both adjacent windows for that scope before dispatch and release the unused
side only after attribution is known. Global and provider windows may roll over
at different times; validating one never substitutes for validating the other.

After a response, atomically reconcile billed or conservatively estimated cost
and release only a proven-unused difference. Finalized reservations are
compacted into aggregate counters and removed after bounded retention.

A timeout, disconnect, process crash, rollover after possible dispatch, or
ambiguous provider outcome must not refund a reservation that may have been
billed. Only bounded outstanding or ambiguous reservations remain individually
recorded until reconciliation confirms their status.

If reservation or required re-reservation fails, emit
`RPC_BUDGET_EXHAUSTED` and send nothing. Tests must cover concurrent near-limit
admission, independent rollover of either the global or provider window while
the other remains unchanged, ambiguous dual-window attribution, and transport
refusal after `dispatchBy`. Fallback providers use their own provider/account
ledger while also sharing the global project ledger and the run's total-attempt
budget.

## RPC response-size enforcement

A post-parse item-count check is insufficient because memory can already be
exhausted while downloading, buffering, or deserializing one response.

MP-003A sends `Accept-Encoding: identity` and rejects any non-identity
`Content-Encoding` as `RPC_CONTENT_ENCODING_UNSUPPORTED` before decoding.
It never trusts `Content-Length` as enforcement and counts streamed wire bytes,
including chunked responses.

A future transport may enable gzip or Brotli only with incremental
decompression. It must enforce a compressed-wire cap and independently count
decoded bytes as they are produced, aborting before the decoded body is fully
allocated, buffered, or parsed. Crossing either cap returns
`RPC_RESPONSE_TOO_LARGE`.

In both modes the transport must:

- abort the request, response stream, and decoder;
- emit only the stable bounded failure code;
- record only bounded sanitized metadata;
- never log or persist the rejected response body;
- leave facts and checkpoints unchanged.

Repeating the same oversized request is non-retryable. A bounded
`eth_getLogs` operation may create a new attempt with a deterministically
smaller range, but it remains subject to the original run, request, time, and
total-attempt budgets.

## Retry classification

Retry only failures classified as transient, such as bounded timeouts, rate
limits, temporary transport failures, and explicitly retryable canonicality
changes.

Do not retry deterministic configuration, chain ID, ABI decoding, contract
revert, missing interface, invalid address, provenance, or contract-state
mismatch failures without a new deployment or adapter decision.

Backoff must be capped by the remaining run deadline. Exhausted retries, an
open circuit, an exhausted attempt/cost budget, or insufficient time for the
next complete attempt ends the run with a stable failure status and preserves
its checkpoint.

## Quarantine and checkpoint progress

Before disposition, the source-ingress gate requires a valid block number,
block hash, transaction hash, and log index for every returned log. Coordinates
must be well-formed, fall inside the requested confirmed range, and be
internally consistent. Identical duplicate identities may be deduplicated only
when their complete bounded log contents agree; conflicting duplicates are a
provider-response failure.

An item that fails this gate has no safe `rawLogEvidenceId`. It must not be
quarantined, assigned synthetic coordinates, persisted as raw evidence, or
advanced past. Return stable `RPC_LOG_PROVENANCE_INCOMPLETE`, preserve only
bounded sanitized run diagnostics, retry the provider within existing budgets,
and leave facts, dispositions, anchors, and checkpoint unchanged. Exhausted
retry requires explicit provider/operator recovery. This failure is distinct
from a poison event, which has complete immutable provenance but fails later
decoding or protocol validation.

A finite processed range is complete only when every source item in its
contiguous prefix has one durable disposition for the stream's complete
processing identity:

- a verified normalized fact was committed; or
- bounded failure evidence was committed to quarantine.

An isolated malformed event or token-specific state mismatch must not poison the
stream forever. Persist an idempotent quarantine record and checkpoint progress
in the same transaction. A block-level checkpoint advances only after every
matching log in that block has a durable disposition. If any write fails, the
transaction is rolled back. A rerun under the same processing identity must
find its existing disposition rather than create a duplicate.

Quarantine uniqueness is
`(rawLogEvidenceId, processingIdentityId)`, using the same immutable processing
identity as the checkpoint stream and normalized outcome. The record stores the
processing-identity reference and complete provenance plus only bounded
evidence: stable code and stage, source deployment and ABI provenance, canonical
block/log coordinates, payload hash, bounded diagnostic fields, and
resolution/replay status. A replay under a different processing identity creates
a distinct disposition and cannot collide with or reuse the old quarantine. The
record must not contain an unbounded event, provider body, or arbitrary error
text.

Quarantine count, bytes per record, total bytes per run, and retention are
bounded. Exhausting a quarantine limit stops at the last committed checkpoint;
it does not silently discard evidence or skip input.

Deployment-wide verification failures—such as wrong chain, missing factory
code, unsupported deployment generation, or a required factory interface
mismatch—fail closed for the run and do not become per-event quarantine entries.
Transient provider failures follow bounded retry policy and are not
misclassified as malformed chain data.

## Backfill and live modes

Backfill and live ingestion have separate schedules, concurrency, log ranges,
budgets, and checkpoint streams.

Checkpoint identity includes source deployment, ingestion mode, and an immutable
processing identity. The processing identity pins every semantic input that can
change persistence or disposition: deployment-descriptor/runtime-fingerprint
version, adapter version, ABI fragment-set identity/version, source-verification
and confirmation/finality policy versions, and normalization/derivation schema
version.

The live stream has a reserved live role, but its concrete identity includes the
complete processing identity. Each backfill stream identifier is derived
deterministically from that same processing identity plus its explicit finite
range. Those parameters cannot change after creation. A backfill may update only
its own checkpoint and must never read, reset, or advance a live cursor. A
checkpoint is the highest contiguous block durably processed, not merely the
highest block observed.

Only one writer may advance a checkpoint stream at a time. Use a database lock,
lease, or compare-and-swap so overlapping executions cannot reorder progress.
This stream-level guard is necessary but not sufficient: every transaction that
mutates facts, anchors, or checkpoints must also participate in the
deployment-level canonicality protocol described below. Overlapping backfill
and live streams may share canonical assets and immutable raw evidence. Their
normalized outcomes and dispositions converge only when their complete
processing identities match; otherwise they remain separately versioned. Their
cursors always remain independent.

Backfill commits its normalized facts and checkpoint only after the
corresponding finite-range work is durable. Resuming with any range or processing
identity component that does not exactly match the stored stream fails closed as
`CHECKPOINT_STREAM_MISMATCH`.

A semantics-changing deployment, adapter, ABI, verification/finality, or
normalization/derivation version creates a new stream identity. It must not reuse
progress, normalized outcomes, derived projections, or quarantine dispositions
from the previous semantics. An explicit
checkpoint migration is allowed only when separately reviewed, recorded with
provenance, and proven semantically compatible; otherwise perform a bounded
replay into the new stream while retaining the old stream for audit.

Live ingestion starts from its own versioned durable checkpoint and applies the
configured confirmation policy. Exactly one live processing identity may be
active per source deployment, enforced by a database uniqueness constraint or
equivalent atomic invariant. A replacement live stream progresses through
`preparing -> replaying -> active`; the prior stream becomes `retired`.

Changing the live processing identity requires a reviewed handover and a
canonical bounded replay through an explicit cutover block. After replay is
durable, one transaction under deployment-level canonicality coordination
verifies the expected epoch and both stream generations, retires the old live
stream, activates the replacement, and advances a monotonically increasing live
activation generation. Every live mutation must compare-and-swap both the
canonicality epoch and active live stream/generation. A superseded writer fails
before mutation as `LIVE_STREAM_SUPERSEDED`. No database lock is held during
the replay's RPC calls.

Neither mode may silently scan from genesis, skip an uncommitted gap, or
repeatedly rescan completed ranges.

## Bounded reorg reconciliation

Each source deployment stores a monotonically increasing canonicality epoch.
An ingestion operation snapshots that epoch before chain verification. Its
mutation transaction must then acquire the deployment's shared canonicality
lock or perform an equivalent compare-and-swap requiring both the expected
epoch and expected stream version.

Reconciliation acquires the deployment's exclusive canonicality lock and
changes the epoch in the same transaction as orphaning facts, replacing anchors,
and rewinding affected checkpoints. A writer validated against an older epoch
must fail as `CANONICALITY_EPOCH_CHANGED` before any mutation and restart from
its committed stream checkpoint within the original run and attempt budgets.
No ordinary ingestion path may bypass this deployment-level coordination.

No database lock is held during RPC calls. Mutation transactions always acquire
the deployment canonicality guard before the stream checkpoint guard; all
writers and reconciliation use this lock order to avoid deadlocks.

If an ordinary writer acquired the shared lock first, reconciliation waits for
that transaction and subsequently includes its writes in the atomic rewind. If
reconciliation acquired the exclusive lock first, stale writers unblock only
after the epoch changed and therefore fail their epoch check.

Retain canonical block-hash anchors at configured intervals across a maximum
reorg lookback window. Anchor spacing and retention must guarantee that the
complete configured window remains searchable. Retention must not evict an
incomplete stream's current checkpoint anchor or the anchors it needs for that
window.

When a prior checkpoint exists, compare its retained anchors with the provider
before changing canonical facts or advancing it, and search backward only within
that maximum window. A new stream with no prior checkpoint establishes its first
anchors in the same transaction as its first durable facts and checkpoint.

If a common canonical ancestor is found, acquire a source/deployment
reconciliation lock. In one transaction:

- record the reorg and common ancestor;
- mark canonical facts and quarantined log dispositions above the ancestor as
  orphaned;
- rewind every affected checkpoint above the ancestor;
- replace affected anchors only with newly verified canonical evidence.

If no common ancestor exists within the retained window, stop with stable code
`REORG_ANCESTOR_NOT_FOUND`. This outcome is non-retryable without explicit
operator recovery and must leave facts, anchors, and checkpoints unchanged.
Reconciliation must be deterministic and idempotent.

## Alerts

Alert on conditions that require action rather than every failed request.
Initial alert categories include:

- repeated run failure;
- growing checkpoint lag;
- circuit breaker open;
- daily budget thresholds;
- unexpected reorg depth;
- quarantine growth;
- source-verification mismatch;
- no progress despite successful RPC responses.

Alert destinations are selected when deployment infrastructure is chosen.

## Consequences

### Positive

- provider failures and adapter mismatches remain distinguishable;
- runaway retries and scans stop before exceeding configured budgets;
- checkpoints make restarts predictable and limit duplicate work;
- operators can diagnose failures without exposing secrets;
- PostgreSQL remains focused on durable product and run state.

### Negative

- persistent ingestion requires additional state, metrics, and configuration;
- budget enforcement may intentionally pause ingestion;
- thresholds require tuning from measured provider behavior;
- observability infrastructure adds maintenance and storage cost.

## Rejected alternatives

### Store every log and RPC response in PostgreSQL

Rejected because it duplicates operational telemetry, increases cost, and may
persist secrets or adversarial payloads.

### Retry every error

Rejected because deterministic ABI, contract, and validation failures cannot be
fixed by repetition and can create loops and cost spikes.

### Unlimited provider failover

Rejected because cycling providers can multiply cost while hiding a broken
adapter or deployment assumption.

### Add limits only after production traffic

Rejected because the persistent indexer is an unattended cost-producing system;
budgets and hard stops are prerequisites, not later optimizations.
