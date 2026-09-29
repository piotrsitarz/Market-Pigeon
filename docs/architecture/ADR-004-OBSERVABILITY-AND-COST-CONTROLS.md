# ADR-004 — Observability and Cost Controls for Chain Ingestion

Status: ACCEPTED
Date: 2026-09-20
Scope: Market Pigeon indexer and source adapters
Decision type: Reliability, operations, and infrastructure cost

## Context

MP-002A proved a bounded, read-only Pons V2 verification path. Persistence adds
restart, duplicate-processing, provider-failure, reorg, and cost risks. Those
risks grow again when the indexer becomes continuous, concurrent, or able to
switch providers.

The first persistent slice must be safe without pretending to be the final
production indexer. Requiring every future distributed-systems control in the
first backfill would add code paths that MP-003A cannot exercise or validate.
Conversely, postponing all limits until production would permit loops, hangs,
unbounded responses, and unexpected provider cost.

## Decision

Chain ingestion is delivered in explicit maturity stages. Universal safety
invariants apply immediately; stage-specific controls become mandatory only
when the corresponding capability is enabled.

| Stage   | Capability                                | Required boundary                                                                                               |
| ------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| MP-003A | Manually started, finite Pons V2 backfill | One worker, one provider, hard per-run limits, durable checkpoint, no automatic reorg repair                    |
| MP-003B | Single-worker live ingestion              | Separate live cursor, persistent daily cap, scheduling/circuit breaking, automatic bounded reorg reconciliation |
| MP-003C | Production scale                          | Concurrent workers, provider fallback, shared multi-scope budgets, compression, and version handover            |

A task must identify its stage. Implementations must not enable a later-stage
capability merely because this ADR describes its future safety contract.

## Universal invariants

Every stage must:

- treat provider and chain data as untrusted input under ADR-003;
- use explicit work bounds and hard request, attempt, runtime, response-size,
  retry, log-range, and quarantine limits appropriate to that stage;
- give every in-flight request an active completion deadline no later than the
  request or run deadline;
- retry only explicitly transient failures and keep every retry inside the same
  run limits;
- emit structured, sanitized diagnostics with stable codes and bounded fields;
- preserve immutable source provenance and lossless integer values;
- write idempotently and advance a checkpoint only after the contiguous work is
  durably committed;
- fail closed on deployment, ABI, source-verification, or canonicality mismatch;
- avoid storing secrets, complete private RPC URLs, arbitrary provider bodies,
  or one telemetry row per request.

No stage may reset a counter on retry, silently learn a new deployment
fingerprint, guess an ABI, or turn a deterministic validation failure into an
unbounded provider retry.

## Diagnostics and durable state

Each run and material failure records, where applicable:

- timestamp, run ID, environment, and indexer version;
- source deployment, generation, adapter version, and processing identity;
- chain ID and a sanitized provider alias;
- mode and bounded block range;
- stage, stable error code, retryable flag, and attempt number;
- checkpoint, block/transaction/log identity, duration, and aggregate counts.

Free-form provider error text must be normalized or omitted. Logs have explicit
size, rate, and retention limits.

PostgreSQL may retain source deployments, immutable processing identities,
ingestion runs, checkpoints, bounded canonical block evidence, raw log evidence,
versioned outcomes, bounded quarantine dispositions, and normalized protocol
facts. Later stages may add reorg records and aggregated provider-budget state.
Metrics are aggregates; they do not duplicate the event store or raw RPC bodies.

Raw log evidence is identified by
`(chainId, blockHash, transactionHash, logIndex)`. Its canonical/orphaned status
is mutable state, not part of the identity. A re-included transaction can
therefore retain old orphaned evidence and new canonical evidence.

A processing identity stores every semantic input that can change persistence
or disposition: deployment-descriptor/runtime-fingerprint version, adapter
version, ABI fragment-set identity/version, verification/finality policy
version, and normalization/derivation schema version. Outcomes and quarantine
dispositions are unique on `(rawLogEvidenceId, processingIdentityId)`.
Semantics-changing versions create a new stream unless a separately reviewed,
proven-compatible migration is recorded.

## MP-003A — bounded backfill

### Runtime profile

MP-003A is an operator-invoked command with an explicit finite
`fromBlock`/`toBlock` range. It has exactly one worker, one configured provider,
and one active writer per checkpoint stream. It has no scheduler, live polling,
provider fallback, response compression, or unattended restart loop.

The command uses `Accept-Encoding: identity`. Any non-identity content encoding
fails before decompression or JSON parsing. Streamed wire bytes are counted
without trusting `Content-Length`, and the transport aborts before buffering a
body above the configured limit.

MP-003A uses hard per-run request, attempt, runtime, retry, response-count,
response-byte, log-range, and quarantine limits. These limits are sufficient for
a finite manual run; shared daily billing ledgers and threshold alerts are
required before unattended execution, not in MP-003A.

### Request deadlines and attempts

Before each network attempt, the single worker checks and consumes one slot from
the run's total-attempt counter. An initial call, retry, or deterministically
smaller replacement range is a new attempt. No request is sent after the run
attempt or request limit is exhausted.

After dispatch starts, the request completion deadline is:

`min(runDeadline, requestStartedAt + requestTotalTimeout)`

Reaching that deadline actively aborts the transport and response stream.
`RUN_DEADLINE_EXCEEDED` ends the run. A transient timeout or valid
`Retry-After` is retryable only when the bounded delay and a complete next
attempt fit before `runDeadline`.

MP-003A has no budget-window `dispatchBy` value. That value belongs to the
multi-window admission protocol in MP-003C.

### Single-writer persistence

Before RPC work, a run atomically claims its checkpoint stream with a database
lease or equivalent compare-and-swap using database time. No database
transaction or row lock is held during network I/O. Every mutation transaction
must prove that the same run still owns an unexpired claim; losing the claim
stops the run before mutation.

For each bounded batch, one transaction commits:

- immutable raw evidence for every accepted log;
- exactly one processing outcome per raw-evidence/processing-identity pair;
- verified normalized facts or a bounded quarantine disposition;
- canonical block evidence required by the checkpoint;
- the highest contiguous fully processed block.

If any part fails, the batch and checkpoint roll back together. The checkpoint
cannot advance past a matching log without a durable outcome.

Before constructing raw evidence, every `eth_getLogs` item must have a
well-formed, in-range block number, block hash, transaction hash, and log index.
Missing or conflicting provenance is a provider-response failure named
`RPC_LOG_PROVENANCE_INCOMPLETE`; it creates no evidence, quarantine, fact, or
checkpoint progress. Only an isolated invalid event with complete immutable
provenance can be quarantined.

### Canonicality boundary

MP-003A detects canonicality changes but does not repair them automatically.
At run start or resume it revalidates the stored checkpoint block hash. For each
batch it revalidates the canonical hashes for the batch end and every block that
contains a matching log immediately before commit. A mismatch returns
`CANONICALITY_MISMATCH`, records a bounded incident/run failure, blocks further
progress for that stream, and commits none of the current batch.

Automatic orphaning, rewinding, and replay are deliberately deferred. Operator
recovery must use a separately reviewed tool or a new bounded stream. MP-003A
data is not eligible for unattended live/public canonical projection after a
stream is blocked.

## MP-003B — single-worker live ingestion

MP-003B requires a separate task and review before live polling is enabled. It
must add:

- a live checkpoint isolated from every backfill checkpoint;
- exactly one active ingestion writer per source deployment across live and
  backfill modes; a backfill must pause live ingestion until MP-003C introduces
  reviewed concurrent coordination;
- an explicit confirmation/finality policy;
- a bounded scheduler, provider circuit breaker, restart policy, and persistent
  single-provider daily cap with alerts and hard stop;
- bounded lag and shutdown behavior;
- reviewed automatic bounded reorg reconciliation.

If automatic reconciliation is enabled, one database transaction must record
the reorg and common ancestor, mark affected raw evidence canonical/orphaned,
mark affected normalized outcomes/facts and quarantine dispositions orphaned,
replace canonical anchors, and rewind every affected checkpoint. The operation
must be deterministic and idempotent. If no ancestor exists inside the retained
lookback, it fails closed without partial mutation.

## MP-003C — production scale

MP-003C requires a separate task, threat/operations review, and load tests before
enabling concurrent workers, provider fallback, response compression, or shared
account budgets.

### Atomic dispatch admission

Every initial request, retry, and fallback attempt must atomically reserve a
per-run attempt slot, global project allowance, and provider/account allowance
before network I/O. Admission counts committed plus outstanding usage, uses one
documented lock order, and rolls back all scopes on partial failure. An uncertain
reservation is not released when the provider may have accepted or billed the
request. Fallback never resets an attempt or cost counter.

Global and provider billing windows may roll over independently. Reservations
persist both identities and boundaries and are revalidated immediately before
the first request byte. Ambiguous boundary attribution reserves every applicable
window until reconciled.

`dispatchBy` is the latest safe **start** time. The transport checks it
immediately before writing the first byte and refuses a late start. It is not an
in-flight abort deadline. Once dispatch begins, the request uses a separately
named completion deadline:

`min(runDeadline, requestStartedAt + requestTotalTimeout)`

Rollover safety margins must cover the full request timeout, clock skew, and
bounded attribution delay, or the request must conservatively reserve adjacent
windows.

### Compression and concurrency

Compression may be enabled only with independent streamed wire-byte and
decoded-byte caps enforced before complete allocation or JSON parsing.
Concurrent workers must use atomic stream claims/checkpoint CAS, shared attempt
admission, and coordinated canonicality reconciliation. Processing-identity
handover requires bounded replay and an atomic cutover that rejects superseded
writers before mutation.

## Failure classification

At minimum distinguish:

- configuration and wrong-chain failures;
- deployment/source verification and ABI/contract-state failures;
- incomplete provider provenance;
- rate limits, timeouts, and transient transport failures;
- response-size or content-encoding failures;
- run/attempt/budget exhaustion;
- checkpoint/processing-identity mismatch;
- canonicality mismatch and later-stage reorg failure;
- isolated poison-event quarantine.

Retryability is explicit per code. Wrapped exceptions do not change a
deterministic contract or decoding failure into a retryable transport failure.

## Consequences

### Positive

- MP-003A remains small enough to implement and test end to end.
- Every run is bounded even before production billing infrastructure exists.
- Live and distributed behavior cannot be enabled without its missing controls.
- `dispatchBy`, request completion, and reorg mutation have unambiguous roles.

### Negative

- MP-003A is not a production or continuously serving indexer.
- Automatic reorg recovery, shared daily budgets, fallback, and compression
  require later reviewed work.
- Some schema/versioning work is required before the first persisted launch.

## Rejected alternatives

### Implement all production controls in MP-003A

Rejected because dormant concurrency, fallback, live, and multi-window billing
paths cannot be meaningfully exercised by a one-worker finite backfill and make
the first slice harder to reason about.

### Defer all limits until production

Rejected because a manual backfill can still hang, loop, allocate an oversized
response, or consume unexpected RPC capacity.

### Treat `dispatchBy` as a request abort deadline

Rejected because a request authorized just before the safe start boundary would
be aborted immediately after dispatch and could create ambiguous billed retries.

### Rewind checkpoints without orphaning raw evidence

Rejected because old and re-included evidence could both remain marked
canonical. Automatic reconciliation must update raw evidence and every derived
state atomically.
