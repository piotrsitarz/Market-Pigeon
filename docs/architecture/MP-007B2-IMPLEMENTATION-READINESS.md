# MP-007B2 — Implementation readiness and proposed PR sequence

Date: 2026-10-18. **Planning only. MP-007B1 COMPLETE; MP-007B2/B3/C NO-GO.**

Baseline: latest fetched `origin/main`,
`f2326b84a34d85eb413aa969764ed63d14f483f6` (PR #22). No implementation,
schema/migration change, database query, RPC or staging execution was performed.
No architectural deviation is adopted. Proposed names and implementation choices
below require review; this document does not amend the B0 contract or accepted ADRs.

Current-status pointer (2026-10-21): this is the retained 2026-10-18 assessment,
not a description of today's repository. B1, B2A and B2B-A are now merged; see
[MP-007 current delivery status](../../tasks/MP-007.md#current-delivery-status--2026-10-21).
B2B-B and later implementation still require separate approval. The proposed PR
sequence and architecture decisions below remain historical and unchanged.

## Readiness conclusion

B2 has sufficient research and an accepted B1 dependency to prepare its first
small implementation PR after explicit authorization. It is **not execution-ready**.
The remaining work is the persisted eligibility boundary and a complete, tested
historical-observation protocol. PostgreSQL ordering, actual Prisma connection
ownership, unknown outcomes and statement/resource bounds need isolated validation.
Local PostgreSQL success would not authorize a migration or prove Neon capabilities.

Recommend first: **additive schema and pure eligibility/assurance contracts only**,
with no callable acquisition, snapshot mutation, promotion or product integration.
Do not select a worker, add RPC, or modify MP-003A ingestion identities/checkpoints.

Read for this assessment: `AGENTS.md`, `PRODUCT.md`, `ROADMAP.md`,
`tasks/MP-007.md`, `tasks/MP-003.md`, ADR-003/004,
[B0 sections 2–9 and 12–13](MP-007B-READ-ONCE-DESIGN.md),
[MP-007A.1 and its retained evidence](../research/MP-007A.1-RUNTIME-FAMILY-AND-METADATA.md),
[MP-OPT-001](MP-OPT-001-DATA-FRESHNESS.md),
[staging runbook](../operations/STAGING.md), all six existing migrations,
Prisma schema/client/config, MP-003A persistence/tests, Discovery query/mapper/tests,
B1 descriptor/matcher/tests, package/lockfile versions, CI and optional local DB profile.

## Repository findings and implementation implications

| Existing implementation                                                                                                                | B2 implication / mismatch with a naive reuse                                                                                                                                                                                                                                                              |
| -------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1 exact runtime matcher and frozen descriptor, final fingerprint `0x29f2f9d6ade7aa9c38b22225c47f468277e9f5973a5721804fbf3e272d197016` | Reuse unchanged. Expected deployer/curve/factory must come from independently eligible persisted evidence. Runtime match alone supplies neither launch eligibility nor current canonicality.                                                                                                              |
| `apps/web/lib/discovery/discovery.server.ts` joins facts/outcomes/evidence/source/processing/ABI, with ambiguity before pagination     | Reuse semantics and negative fixtures, not the Next.js `server-only` module or a page DTO. B2 additionally needs full descriptor/content equality, processing fingerprint, blocked covering streams and active ingestion checks. Existing SQL does not check all those inputs.                            |
| `Asset` has case-sensitive text uniqueness on `(chainId, tokenAddress)`                                                                | Normalize with viem; detect case-equivalent duplicate asset rows before work-state selection. Do not silently merge, repair or add a case-folding migration/index.                                                                                                                                        |
| `ProcessingOutcome` has no owning ingestion run or stream; launch fact is unique per outcome                                           | Bind metadata to the eligible outcome, not an invented outcome-to-stream FK. Derive incident vetoes from covering deployment/processing streams.                                                                                                                                                          |
| `CanonicalBlockEvidence` permits multiple hashes at one height and has no canonical-status column                                      | Row existence is not canonical authority or an incident registry. Preserve observation anchors in immutable snapshots; use explicit persisted holds and existing source/evidence vetoes.                                                                                                                  |
| No metadata state/snapshot, metadata-anchor incident or assurance-revocation registry exists                                           | Add the two B0 models. Define exactly where each known veto is persisted/read before exposing confirmation. Do not pretend an absent registry already enforces revocation.                                                                                                                                |
| `backfill.ts` compares immutable descriptors/payloads, uses parameterized SQL, DB-time leases, transaction-local timeout and final CAS | Reuse these techniques. Its transactions do not explicitly select SERIALIZABLE and its lease/cursor protocol is not the B2 generation/revision/ordinal or Tobs/Tconfirm protocol. Do not copy it as a correctness proof or change canonical ingestion.                                                    |
| Source adapter is `mp-002a-1`; ingestion pipeline is `mp-003a-1`                                                                       | Compare each in its actual field. The historical source-provenance migration selects `descriptorVersion = mp-003a-1`, whereas current source descriptors use `mp-002a-1`. This historical SQL does not establish today's database contents. Reject mismatched rows; any repair is separate operator work. |
| Prisma/client/adapter are pinned to 7.10.0; lockfile resolves `pg` to 8.23.0                                                           | Use those installed APIs. Current unversioned Prisma documentation also describes a different `db.transaction` API; it is not evidence to migrate this repository or discard its generated `$transaction` options.                                                                                        |
| `packages/db/src/client.ts` constructs a singleton `PrismaPg` pool from ambient `DATABASE_URL`                                         | It exposes no checked-out session for a worker-wide lock. Add a narrowly scoped injected operator/test connection owner later; keep the web singleton and pooled Netlify connection intact.                                                                                                               |
| MP-003A Vitest transaction tests use mocks; Discovery uses PGlite 0.5.8 with checked-in migration replay                               | Reuse fixtures, parameterization checks and migration replay. PGlite/mocks do not prove multiple backend sessions, Prisma/pg behavior, PostgreSQL 16 lock ordering or durable crash recovery. MP-003A's historical isolated-PG smoke is not an automated B2 harness.                                      |
| CI has lint/typecheck/test/build, no PostgreSQL service; Turbo caches `test`                                                           | Add a dedicated uncached PostgreSQL 16 integration job when separately authorized. A green cached unit suite cannot satisfy the ordering gate.                                                                                                                                                            |

The approved design anticipates these additions; no contradiction requiring a new
architecture was found. The incident representation, exact schema, serialized
payloads and measured SQL envelope are still implementation decisions, not completed
capabilities. The original research/proof and B0 authorization language are dated
records; current B1 closure is in [MP-007](../../tasks/MP-007.md#current-b1-closure--2026-10-18).

## Persisted eligibility and additive storage

Accept 1–3 distinct canonical asset inputs. Resolve case-equivalent asset identity
and all supported eligible launch interpretations before looking at metadata state,
completion, operation key or preferred processing version. Zero interpretations is
ineligible; more than one is ambiguous even with equal values. Return bounded
diagnostics rather than unbounded rows; ambiguity must fail closed before truncation.

The eligibility projection needs asset/fact/outcome/raw-evidence/source/processing/
ABI IDs and bounded fields. Verify chain 4663; nonzero token, deployer, curve and
factory; complete lossless block/hash/transaction/log/emitter provenance; verified
disposition and canonical-at-verification status; consistent FK joins; native-zero
versus ERC-20 quote semantics; exact reviewed source/runtime/proxy provenance,
ABI payload/provenance and every processing version/fingerprint input. Do not
select full raw-log JSON, contract source or metadata. Reject a blocked stream for
the selected deployment/processing identity whose finite range covers the launch.
Active ingestion leases cause deferral for acquisition/persistence under the B0
operator window; they are not a new shared ingestion lock.

Build an immutable eligibility receipt from those fields, with independently expected
relationships for B1. Re-evaluate the same content/incident predicates inside every
mutation transaction and the persisted read boundary. The receipt is not an authority
token that can override later database state. Do not replay factory/curve/log RPC to
repair an ineligible record. Keep Pons comparisons in an indexer adapter boundary;
the storage/domain observation contract remains source-agnostic.

Proposed storage follows B0 section 6:

- `MetadataEnrichmentState`: real restrictive FKs to asset and eligibility outcome;
  immutable complete assurance ID/payload, fixed capability and operation key;
  acquisition count, active/pending ordinals, phase and semantic resolution;
  owner UUID, lossless generation/revision, DB-clock lease; retained confirmed-through
  ordinal/confirming generation; monotonic hold/revocation context, cooldown,
  bounded diagnostics and timestamps. Unique
  `(assetId, eligibilityOutcomeId, assuranceId, operationKey)`.
- `TokenMetadataSnapshot`: restrictive state FK; unique
  `(stateId, acquisitionOrdinal)`; original producing run/generation, observation
  B/hash, startup H/finality, header/acquisition receipts, original full runtime
  hash, three getter records, nine field dispositions/provenance, content hash
  and static provider alias. No synthetic single-block merge of partial histories.
- State identity and snapshot content are immutable. Inserts/replays compare the
  complete versioned payload, not just a supplied hash; conflict is
  `METADATA_SNAPSHOT_CONFLICT`. No update/delete snapshot API. Unique keys and FKs
  alone do not enforce append-only content; repository enforcement assumes only
  participating writers, as B0 states. Direct administrative edits remain outside
  that contract. DB CHECKs should enforce representable scalar/pointer/size bounds;
  cross-row fencing and full JSON semantics belong to the transaction boundary.
- Use bounded BIGINT/BigInt heights and monotonic generation/revision; bounded Int
  ordinals 1–3, normalized hashes and fixed versioned JSON shapes. A String payload
  fits existing repository conventions; select its exact canonical serialization,
  byte/hash rules and allowed fields before migration review. Caps remain 131,072
  bytes per serialized snapshot and 65,536 per assurance descriptor. Reject unsafe
  text rather than inserting NUL or invalid bytes into PostgreSQL text.
- Only the B0 state identity, snapshot slot uniqueness and `(assetId, assuranceId)`
  history lookup are contemplated. Measure actual predicates before proposing any
  further index. No queue scan, projection, Redis or per-RPC telemetry table.

The complete metadata assurance identity must bind B1's accepted fingerprint and
metadata ABI plus matcher/decoder, field/trust, finality/canonicality, historical
reuse/reconciliation and schema policies, including B0 section 13 restoration.
It is separate from ingestion `ProcessingIdentity`. B1's descriptor is not this
complete identity. B2 can define/validate the persistence input contract using
synthetic fixtures; B3 must implement the reviewed strict decoder before real
acquisition can supply it. Do not bless proof decoder output or placeholders as
production observations, and do not silently change a deployed assurance payload.

For the initial two-model scope, prefer monotonic per-state holds for explicitly
identified affected states, joined with raw-evidence orphan status, blocked covering
streams and the bundled approved assurance set. Before PR 1 approval, map every B0
veto to a concrete predicate input, including anchor incidents and assurance
revocation. If an incident is recorded outside those inputs, its affected states
must be excluded too; an operator-memory flag or partly applied fan-out is
insufficient. A broader durable registry or larger incident fan-out requires a
reviewed scope decision rather than an implicit third model.

## Transaction and recovery contract to preserve

Every mutation uses a short explicit SERIALIZABLE transaction and the same state-row
`FOR UPDATE` lock before snapshot/state DML. New-state insertion is the necessary
unique-key creation exception: create lazily, then lock the winning row; a concurrent
serialization/uniqueness conflict defers rather than merging interpretations.
Lock batch state IDs in deterministic order. After lock acquisition, validate
owner, generation, revision, phase, ordinal and applicable DB-clock lease; repeat
those predicates on final conditional DML. Increment revision on each transition
and generation on new ownership/invalidation. Zero affected rows rolls everything
back. No automatic SQL retry, stale save, blind completion upsert or lease renewal loop.

| Transition                                  | Required behavior                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claim/reserve                               | Establish unique eligibility, no hold/pending uncertainty, finite admission and cooldown. Consume ordinal durably before acquisition; preserve prior confirmed basis while claimed phase hides it. At most three passes including crashes; RPC waits for known reservation outcome.                                         |
| Tobs                                        | Outside-RPC transaction receives the validated acquisition receipt. Check closing-receipt age at admission, after pool acquisition and before final DML dispatch using monotonic time; DB lease checks use `clock_timestamp()`. Insert snapshot and `observation_pending` atomically. Do not advance confirmation.          |
| Tconfirm                                    | Separate transaction only after Tobs persistence is known. Reload exact persisted snapshots/contributors, all assurance/eligibility/known-veto inputs and live claim. Atomically advance confirmed-through, set current confirming generation and idle resolution, clear owner/lease. No fresh RPC or five-second age rule. |
| Unknown claim/Tobs/Tconfirm                 | Stop acquisition and mutation dispatch. A later explicit invocation gets one bounded locked reconciliation, not a retry loop or new ordinal by default. An unlocked missing row never proves rollback.                                                                                                                      |
| Pending snapshot recovery                   | Validate exact persisted payload, historical receipts and vetoes. If permissible, adopt expired ownership under a new generation with the original pending ordinal; no new pass/RPC and no relabelling producing provenance. Known adoption outcome precedes Tconfirm.                                                      |
| Already confirmed after lost acknowledgment | Fresh authoritative state with matching confirmation and ordinal establishes the committed result. Return it; do not promote again, refund a slot or reread getters.                                                                                                                                                        |
| Abandoned empty slot                        | Under the same lock establish absence, fence the old slot and revalidate the retained confirmed set. Atomically advance generation/revision, keep count and prior watermark, restore idle resolution and matching confirming generation, clear ownership/pointers. No snapshot at the abandoned ordinal.                    |
| No valid prior confirmation                 | Proven absence can consume/fence a slot but cannot manufacture confirmation. Missing prior set stays unconfirmed; known orphan/revocation/ambiguity blocks. Failed synchronization or unknown reconciliation outcome authorizes no restoration.                                                                             |
| Invalidate/revoke/supersede                 | Same lock/fences; increment generation/revision, block and clear reuse authority. Preserve snapshots. Generic claim/recovery cannot reactivate excluded history.                                                                                                                                                            |

An old Tobs holding the row serializes first; recovery must boundedly wait/defer
and inspect its committed effect, or encounter serialization failure. Recovery
locking first fences delayed old insertion/confirmation. Nominal lease expiry
during an already dispatched COMMIT changes neither ordering nor immutable history.
Late valid Tobs is pending historical evidence; it is not reusable success.
Unknown restoration acknowledgment also requires fresh exact reconciliation, not
another generation increment. All eight B0 section 6 empty-slot scenarios remain
mandatory, particularly recovery after pass three and stale writers in both orders.

Resolve at most three snapshots and retain provenance for every contributing
valid, empty, terminal-invalid, terminal-unavailable and retryable disposition.
`not_requested` adds no independent observation. Acquisition count exhaustion is
an admission reason, never a reuse veto or fabricated terminal field result.
Future acquisition must revalidate all contributing anchors in the existing two
header phases, within B0's R ≤ 2; B2 adds no header phase or RPC acquisition.

The reusable-field query must use one fresh statement/consistent database snapshot:
exactly one eligible interpretation; approved complete assurance; idle/unowned state;
matching confirming/current generation; correct confirmed-through contributors and
immutable receipts; appropriate resolution/status; and no committed source, orphan,
anchor, policy, relationship or generation veto. Claimed, pending, blocked,
superseded and unconfirmed state is excluded. Partial fields keep their original
snapshot/B/hash; invalid/unavailable is attributable absence, not a successful value.
This internal predicate is needed with the first usable confirmation; public DTO/UI
integration remains MP-007C. No cached `usable` boolean, replica or page-triggered RPC.

## PostgreSQL and Prisma evidence versus verification still required

PostgreSQL 16 holds row locks to transaction end; under SERIALIZABLE a changed
snapshot can abort instead of returning a newly committed row. Missing-row absence
therefore needs the synchronized protocol, not a generic select-and-retry. These
primitives support ordering, not a physical COMMIT deadline.
[PostgreSQL row/advisory locks](https://www.postgresql.org/docs/16/explicit-locking.html),
[isolation](https://www.postgresql.org/docs/16/transaction-iso.html).

Use `clock_timestamp()` after waiting for the lock: `now()` is transaction-start
time. Statement/lock timeouts constrain interruptible work/waiting; client timeout
or cancellation is not proof that COMMIT aborted. Do not rely on PostgreSQL 17+
`transaction_timeout` for a PostgreSQL 16 target.
[Clock semantics](https://www.postgresql.org/docs/16/functions-datetime.html#FUNCTIONS-DATETIME-CURRENT),
[PostgreSQL 16 timeouts](https://www.postgresql.org/docs/16/runtime-config-client.html#GUC-STATEMENT-TIMEOUT).

Installed adapter 7.10.0 checks out one pool client in `startTransaction`, issues
BEGIN and optional isolation SQL, and uses that client for transaction queries.
Its commit/rollback adapter methods release the client; they are not the entire
Prisma engine COMMIT path. Generated client types expose `isolationLevel`, `maxWait`
and `timeout`. Source inspection supports feasibility, not measured end-to-end
timeout, release or unknown-outcome behavior.
[Version-pinned Prisma adapter source](https://github.com/prisma/orm/blob/7.10.0/packages/adapter-pg/src/pg.ts).

Recommend one explicitly owned `pg.Client` (or held `PoolClient`) for the direct
session advisory lock, plus a bounded operator-owned Prisma pool for short
transactions. Holding the lock through arbitrary pool queries is unsafe; direct
hostname alone does not pin a client. Do not hold an interactive transaction over
RPC or assume Prisma can adopt an arbitrary checked-out `pg.Client`.
[node-postgres pool ownership](https://node-postgres.com/features/pooling).
Neon transaction pooling does not support session advisory locks; preserve pooled
Netlify reads and use direct operator connections only after separate authorization.
[Neon pooling limitations](https://neon.com/docs/connect/connection-pooling).

Synchronous durability settings matter; asynchronous success can lose acknowledged
transactions after a crash. PostgreSQL defaults are not proof of target configuration.
[PostgreSQL WAL/durability](https://www.postgresql.org/docs/16/runtime-config-wal.html#GUC-SYNCHRONOUS-COMMIT).
Neon's quorum-based storage differs from local filesystem durability; its published
architecture does not verify this project's server/role/session settings.
[Neon durability architecture](https://neon.com/docs/introduction/architecture-overview).

| Assumption requiring a future isolated test or separately authorized target check | Required evidence / stop condition                                                                                                                                                                                                                                     |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Target is the intended PostgreSQL primary with supported version/permissions      | Explicit isolated test URL, loopback host and dedicated test database; no fallback to root `.env`. Later Neon endpoint/role/build verification is separate. Reject unknown target.                                                                                     |
| SERIALIZABLE and same-backend transaction ownership                               | Verify effective isolation and backend identity within transaction; simultaneous clients exercise both lock orders and changed-snapshot aborts. Never use stale post-wait state.                                                                                       |
| Dedicated advisory session lifetime                                               | Stable backend across transaction boundaries, second invocation excluded, rollback does not release session lock, explicit unlock/disconnect does. Connection error/loss stops new dispatch; row fences still protect in-flight SQL.                                   |
| Bounded acquisition/cleanup with pg adapter                                       | Saturate pool, exceed wait/transaction bounds, disconnect before/after dispatch; detect late checkout, cleanup leaks and transaction survival. A Promise timeout alone is insufficient.                                                                                |
| Error classification                                                              | Observe actual 7.10.0 serialization/deadlock/timeout and connection/COMMIT errors, including wrapped SQLSTATE/cause; do not assume one error code means every failure rolled back. No same-run automatic retry.                                                        |
| Actual durability                                                                 | Local test settings retain synchronous commit and safe WAL settings; later verify effective Neon role/session/provider guarantees. No disabling durability to meet timing. Local restart tests prove only tested local settings, not Neon quorum behavior.             |
| Statement/resource envelope                                                       | Count driver BEGIN/isolation/setup/DML/COMMIT/ROLLBACK/cleanup, including implicit Prisma queries. Six transaction attempts and 96 SQL dispatches, shared 20,000 ms ordinary/5,000 ms terminal reserves; no reset or hidden replay. Defer if actual plan does not fit. |
| Known-veto coverage and read consistency                                          | Concrete persisted source for every veto; confirmation/restoration and fresh reads exclude affected contributors, including failures. No replica or cache shortcut.                                                                                                    |

Use a test-only driver-boundary fault injector to delay acknowledgment **after** a
real commit and to withhold COMMIT before forwarding, plus real competing sessions
and rollback/connection-loss tests. Assertions inspect committed state, not only a
mock callback result. Suppressed acknowledgment is not a physical WAL-stall proof;
crash/durability checks require the isolated local server and appropriate control.
No paid proxy, hosted fault service or production failure injection is required.

## Proposed independently reviewable PRs

All four are **NO-GO now**. Each needs explicit scope authorization and its exit
criteria; approving one does not approve the next, staging or B3/C. Paths below are
proposed where new. Migrations may be authored/replayed only under the later
approved scope; none is authored or run by this assessment.

### PR 1 — Schema and pure eligibility/assurance contracts

- **Scope/files:** additive models/relations in `packages/db/prisma/schema.prisma`,
  one additive migration in `packages/db/prisma/migrations/<approved-id>/migration.sql`;
  `apps/indexer/src/metadataEligibility.ts` and `.test.ts`,
  `metadataAssurance.ts` and `.test.ts`. Update active task status only as needed.
  Pure receipt validation, fixed operation/capability, content identity, source
  comparisons and payload shapes; no database mutation API or executable acquisition.
- **Dependencies:** B1 accepted; explicit PR 1 GO; review complete model fields,
  pointer/ordinal constraints, veto representation and decoder/persistence contract.
  Isolated database migration testing needs its own explicit included scope.
- **Acceptance/tests:** zero/multiple/case-duplicate interpretations, every descriptor/
  ABI/fingerprint/version mismatch, orphan/missing provenance, covering blocked
  streams, native sentinel and quote contradictions; lossless boundary numbers,
  JSON/status/size/hash rules. Fresh migration replay plus populated MP-003A fixture
  upgrade verifies uniqueness, restrictive FKs/CHECKs and unchanged canonical data.
  Use existing migration-fixture ideas; do not run live proof or query staging.
- **Risk/cost/gate:** incomplete schema/assurance decisions are the main risk.
  Local test storage/CPU only, zero RPC and no new paid service. Exit requires
  schema/security review and appropriate lint/typecheck/tests/build/format checks.
  If only offline implementation is authorized, DB gates remain unverified rather
  than silently waived. No authority to proceed to PR 2.

### PR 2 — Transaction fencing and connection verification foundation

- **Scope/files:** narrowly scoped operator/test connection factory in
  `packages/db/src/metadataPersistence.ts` with explicit exports in `src/index.ts`;
  `apps/indexer/src/metadataTransactions.ts`, `metadataTransitions.ts` and unit tests;
  isolated harness/tests under `packages/db/test/`; dedicated test script/config
  and `.github/workflows/ci.yml` PostgreSQL 16 job as authorized. Use existing
  Prisma/pg dependencies; add no transaction framework or generic repository layer.
- **Dependencies:** PR 1 accepted; explicit PR 2 GO including the isolated local/CI
  database target. No root `.env` discovery. Docker remains optional locally;
  GitHub's service container does not make Docker a developer prerequisite.
- **Acceptance/tests:** explicit SERIALIZABLE, transaction-local timeouts, deterministic
  locks, final CAS, all transition preconditions as pure decisions, one reserve
  split between pool wait/execution, session lock acquire/loss/cleanup. Real PG16
  backend/isolation tests, both lock orders, stale snapshot/lease, zero-row rollback,
  pool saturation and query-count instrumentation. Reuse parameterized query patterns.
- **Safety boundary:** no exported durable claim/reserve/Tobs/Tconfirm/recovery API
  and no CLI/worker caller in this PR. Pure transition decisions and internal lock
  infrastructure cannot produce reusable metadata. If meaningful review would
  require exposing incomplete mutators, combine that part with PR 3 instead.
- **Risk/cost/gate:** adapter cancellation/cleanup and actual statement overhead may
  invalidate the budget. One direct lock connection plus one bounded transactional
  worker connection is the proposed runtime footprint; competing sessions are
  test-only. Local CPU/DB and bounded CI minutes, zero RPC/new hosted service.
  Exit only after measured ownership/fencing/budget evidence; otherwise NO-GO.

### PR 3 — Complete historical persistence, confirmation and recovery

- **Scope/files:** `apps/indexer/src/metadataRepository.ts`,
  `metadataResolution.ts`, internal `metadataReadPredicate.ts` and corresponding
  tests, plus `metadataPersistence.postgres.test.ts` using PR 2's harness.
  Add the actual bounded eligibility query at the operator boundary. Deliver
  claim/reserve, Tobs, Tconfirm, every reconciliation branch, invalidation and
  minimum safe read predicate **together**. No RPC getter/decoder implementation,
  executable worker or public read export.
- **Dependencies:** PRs 1–2 accepted; explicit PR 3 GO; proven connection behavior,
  final assurance payload and incident predicates. Mutation entry points must
  consume validated bounded historical receipts, with no production acquisition
  producer until separately reviewed B3. Test producers are synthetic only.
- **Acceptance/tests:** equal replay/conflict, lazy-state races, ordinal/generation/
  revision monotonicity, pending atomicity, whole-batch rollback, stale receipt,
  expiry before DML versus during COMMIT, lost claim/Tobs/Tconfirm acknowledgment,
  adoption, known-veto races and three-pass ceiling. All eight B0 empty-slot tests,
  both old/new lock orders, confirmed watermark holes, delayed old writers,
  orphaned terminal/retryable contributors, revoked assurance, restoration ack loss,
  no prior set and a later invalidation defeating an old recovery receipt.
  Assert exact unchanged snapshot identities/hash/B/producing generation and zero RPC.
- **Risk/cost/gate:** highest correctness risk; do not split this invariant set to
  reduce PR size. Essential concurrency/failure/read-exclusion tests land here,
  not in a later testing PR. Bound all PG tests with barriers/deadlines; no timing-only
  race assertions. Same local/CI footprint and zero RPC; failure of any B0 ordering,
  resource or immutable-evidence case keeps callable persistence NO-GO.

### PR 4 — Persisted resolver and complete B2 integration acceptance

- **Scope/files:** finish/export the operator-only persisted resolver and dedupe/
  skip decisions around `metadataReadPredicate.ts`; `metadataRead.postgres.test.ts`
  and integrated repository scenarios; test scripts/job if necessary; current B2
  task/acceptance record. No Discovery/X-Ray DTO, route or presentation change.
- **Dependencies:** PR 3 accepted; explicit PR 4 GO. Reuse its already enforced
  predicate; no weaker parallel read implementation or duplicate validity flag.
- **Acceptance/tests:** one-statement freshness and full source/assurance joins;
  ambiguity before work-state filters; confirmed partial provenance across blocks;
  complete/settled dedupe skips with zero RPC and no new operation key;
  claimed/pending/blocked/superseded exclusion; post-commit invalidation and read
  ordering; known confirmed result after lost acknowledgment; three-pass recovery
  preserving reusable earlier fields. Exercise full reserve→pending→confirm→read
  and restart/recovery with real Prisma/pg. Measure bounded query plans on local
  fixtures before any additional index; assert no root-env/staging or RPC access.
- **Risk/cost/gate:** predicate drift and cached/replica reads are the main risks.
  Small local/CI cost, zero RPC; no SLA or USD estimate is established. Exit is
  **B2 acceptance review only** after all prior tests plus lint/typecheck/build and
  affected formatting. B3/C and migration/staging execution remain separately NO-GO.

## Open decisions and recommended authorization boundary

Before PR 1: settle the concrete veto mapping, exact assurance/receipt serialization,
state constraints and enforcement boundary for immutability. Preserve B0 semantics;
if these require additional models or changed policy, document the deviation before
implementation. B3's decoder implementation is still absent and cannot be replaced
by B1 runtime equality or the historical all-or-nothing proof decoder.

Before PR 2/3: explicitly authorize an isolated PostgreSQL 16 database and CI test
job; confirm how it is supplied without requiring Docker or paid infrastructure.
Prisma/pg timeouts, session liveness detection, error mapping, pool teardown,
six-transaction/96-statement feasibility and local crash-test permissions are
verification gates. Generic retry advice from library documentation must not
override B0's no automatic same-run transaction retry rule.

Before any staging execution: separately verify sanitized active direct target,
Neon version/role/primary/durability, reviewed migration/recovery plan and quiescent
operator window. These are unverified, not blockers to pure PR 1 preparation.
The Netlify pooled runtime and staging's manual ingestion remain unchanged.

**Recommended first authorization request:** PR 1's additive schema/migration
authoring and pure eligibility/assurance contracts with offline tests only; include
isolated migration replay explicitly if desired. No callable persistence protocol,
RPC, decoder/worker, staging migration or metadata UI. This assessment requests no
automatic approval and begins none of that implementation. Wait for user review.

## Validation and documentation change report

Fresh offline check on merged main:
`pnpm.cmd --filter @market-pigeon/indexer exec vitest run src/ponsV2RuntimeMatcher.test.ts src/metadataProof.test.ts src/freshnessPolicy.test.ts`
passed **276 tests** (92/142/42), including the exact manifest/evidence hashes,
five specimens, fingerprint tampering and 16,240 rejected runtime mutations.
PR #22's final head `dfc44f7037e4480106b1645241dada363866a68b` passed
[CI run 172](https://github.com/piotrsitarz/Market-Pigeon/actions/runs/39115301582)
and [final Codex Review](https://github.com/piotrsitarz/Market-Pigeon/pull/22#issuecomment-6248255257).
The CI configuration checks lint/typecheck/tests/build, not root Prettier.
No full application suite/build is claimed rerun by this documentation-only task;
no PostgreSQL/PGlite queries or ordering/durability tests were executed.
Affected-file Prettier, 28 local links/four heading anchors, unchanged historical
MP-007 implementation/research text and `git diff --check` were also verified.

| Exact path                                               | Change type                                  | What changed and why                                                                                                               |
| -------------------------------------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `tasks/MP-007.md`                                        | Modified current status; added dated closure | Record merged/reviewed B1, approved fingerprint, integrity/verification and limits; preserve historical decisions and later NO-GO. |
| `tasks/NEXT.md`                                          | Modified current status/next action          | Replace pending B1 review with closure and separately gated B2 planning.                                                           |
| `docs/architecture/README.md`                            | Modified current index/status                | Distinguish completed offline B1 from unimplemented B2/B3/C and index this assessment.                                             |
| `docs/architecture/MP-007B2-IMPLEMENTATION-READINESS.md` | Added                                        | Retain repository gaps, transaction/driver assumptions, PR scopes/tests/costs/gates and recommended first scope for user review.   |

B0 design, accepted ADRs, research, retained evidence/manifests, Skills and repository
instructions are unchanged. No commit, push, PR creation or PR merge was performed;
local main was fast-forwarded to the existing remote merge before this work.
