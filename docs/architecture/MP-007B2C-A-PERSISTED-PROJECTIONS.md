# MP-007B2C-A — Bounded persisted projections and preparation

Date: 2026-10-22. **COMPLETE — MERGED / VERIFIED. B2C-A only.**

## Merged delivery status — 2026-10-22

[PR #31](https://github.com/piotrsitarz/Market-Pigeon/pull/31) merged on
**2026-10-22 at 18:03:07 UTC** as squash commit
[`ba1d218ad34d74c44fc93a594d6adf3d7c7d7c6c`](https://github.com/piotrsitarz/Market-Pigeon/commit/ba1d218ad34d74c44fc93a594d6adf3d7c7d7c6c).
Final implementation head:
[`2252822397013d5170497013d9a4cf25550996b9`](https://github.com/piotrsitarz/Market-Pigeon/commit/2252822397013d5170497013d9a4cf25550996b9).
Fetched `origin/main` and safely fast-forwarded local `main` to the merge commit;
its tree is identical to that final head. This synchronization changes documentation only.

The [final Codex re-review receipt](https://github.com/piotrsitarz/Market-Pigeon/pull/31#issuecomment-6347655744)
reported **no major issues** on the final head, at 18:01:02 UTC. The
[review summary](https://github.com/piotrsitarz/Market-Pigeon/pull/31#issuecomment-6347336373)
records completed code review with no findings or unresolved findings. Both P2
threads are resolved, and their code and regression corrections are present on
that reviewed head:

- [Checkpoint ordering](https://github.com/piotrsitarz/Market-Pigeon/pull/31#discussion_r4351633316):
  a present cursor equals the next uncommitted block, including null-checkpoint
  semantics and overflow-safe maximum-BIGINT boundaries; exhaustive stream checks remain.
- [Confirmation chronology](https://github.com/piotrsitarz/Market-Pigeon/pull/31#discussion_r4351633330):
  every confirmed contributor requires a non-null confirming generation no earlier
  than its producing generation, even with matching hashes. Later claim/adoption
  generations, separate pending candidates and original provenance remain valid.

No unresolved material findings remain in the fetched PR review record. The
receipt is a pre-merge code review of the final implementation head, not a
separate post-merge review or security audit.

| Evidence scope                          | Verified result                                                                                                                                                                                                                                         |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Final-head hosted CI                    | [Run #199](https://github.com/piotrsitarz/Market-Pigeon/actions/runs/39827415155), **success**; both `quality` and `postgres-verification` jobs passed.                                                                                                 |
| Hosted `quality` job logs               | 1,225 offline tests (DB 65, chain 58, domain 1, web 161, indexer 940); strict application types, lint and builds passed. Six existing lint warnings remain.                                                                                             |
| Hosted `postgres-verification` job logs | DB test types, 65 offline harness tests and 191 PostgreSQL tests passed; PostgreSQL suite 25.65 s. The 65 harness tests repeat DB coverage, not 65 additional unique offline cases.                                                                     |
| Retained final-head local evidence      | 1,225 offline, 191 PostgreSQL and 68 focused tests passed; strict application/test types, lint, builds, changed-file formatting and diff checks passed. PostgreSQL suite 32.00 s / complete launcher 36.33 s; fixture/process/container cleanup passed. |
| Formatting scope                        | Changed implementation files passed locally; hosted CI has no formatting step. Repository-wide format checking previously reported 28 unrelated baseline files, retained without reformatting.                                                          |
| Post-merge scope                        | No separate post-merge review, application test rerun or push-triggered CI result is asserted here. The connector enumerates PR-triggered CI only; the verified hosted result above is for the final PR head.                                           |

The local counts and measurements above were retained from implementation
verification, not rerun or invented for this documentation-only change. Hosted
job logs were independently inspected during synchronization. Successful SQL
accounting remains **8 reserved / 7 delegated and acknowledged**, one projection
SELECT, one attempt, zero denied/unresolved, with projected byte charges
13,124 / 109,299 / 184,269. Hosted logs confirm those counts and charges; historical
local timing samples and their limits remain preserved below.

B2C-A delivers a bounded persisted projection SELECT, preparation-only eligibility
assessment, pure metadata history resolution, exhaustive persisted exclusion
checks within the supported scope, provenance preservation and fail-closed
behavior. It remains **internal and read-only**. It does not deliver durable
metadata claim/reservation, Tobs/Tconfirm, recovery/reconciliation mutations,
production assurance, complete global incident coverage, public reusable metadata,
RPC acquisition, workers, public API/UI or production/staging metadata execution.
B0 architecture, schema, transaction ownership and resource ceilings are unchanged.

The unchanged acknowledgment-withholding test passed locally and in hosted CI.
Its **500 ms admission-window flakiness risk remains** under runner load. Neither
pass eliminates that risk. No physical COMMIT/WAL deadline, crash/restart recovery,
immediate advisory-loss detection, blocked-event-loop preemption, Neon behavior,
peak memory or complete B2C-B protocol feasibility guarantee is added.

**Next: MP-007 B2C-B — Persistence Protocol Readiness and Design Closure**, planning
only. The [twelve-point readiness scope](../../tasks/MP-007.md#current-delivery-status--2026-10-22)
includes claims, Tobs/Tconfirm atomicity/provenance, pending adoption, all eight B0
empty-slot recovery scenarios, unknown outcomes, finite incidents/companion holds,
safe reuse/read exclusions, dispatch guards, exact SQL/time budgets, crash/restart
testing and production-assurance restrictions.
**B2C-B implementation remains NO-GO pending separate design approval.** B2D, B3,
public metadata, staging execution and unattended indexing are not authorized.

The remaining sections preserve the initial implementation, Design Closure,
measurements and P2 correction history. Their local-only/pending-review statements
describe when those records were written; this merged-delivery section is current.

## Initial implementation record (historical)

Baseline: clean fetched `main`, `dec3d4b8c9eca502bd1ef51401ba9341a895e17e`.
GitHub and local ancestry confirm merged PRs #29 (`083d0ff`) and #30 (`dec3d4b`).
Branch: `feat/mp-007b2c-a-persisted-projections`.
The user explicitly authorized implementation, isolated PostgreSQL verification
and local review artifacts, with no automatic commit, push, PR or merge.

## Approved decisions and authority

The user reproduced the completed B2C readiness assessment and B2C-A Design Closure
in this session because those earlier planning sessions were not committed.
This document records those decisions alongside the resulting implementation.
[B0](MP-007B-READ-ONCE-DESIGN.md), ADR-003/004 and the merged B1/B2A/B2B foundations
remain authoritative. No B0 policy change is adopted.

B2C-A consists of one bounded persisted projection, preparation-only eligibility
assessment and pure history resolution. Every preparation result carries:

```text
authority: preparation-only
executionAuthorized: false
productionTrusted: false
publicationAuthorized: false
```

Its data describes one historical primary database snapshot. It cannot become a
durable claim, mutation fence, acquisition receipt, confirmation, incident-coverage
receipt or publication authority. No `coverageComplete`, `usable` or authoritative
`confirmed` boolean is produced. Synthetic fixtures retain synthetic purpose;
the existing production assurance gate remains closed, including absent-state
preparations. Pons V2 is the first adapter; canonical asset identity and history
contracts remain independent of a protocol-specific token name or symbol.

Full B2C remains NO-GO. B2C-B must deliver authoritative eligibility, claims,
snapshot/state atomicity, Tobs/Tconfirm, adoption, empty-slot restoration,
reconciliation, incident holds and minimum safe internal reuse together.
B2D provides later operator integration and full acceptance; B3 supplies real
acquisition/strict decoding; MP-007C supplies public presentation. None is enabled.

## Query and contract architecture

`readMetadataPreparation(owner, planIndex, input)` uses an already acquired,
explicitly configured existing owner. `METADATA_PREPARATION_PLAN` declares the
isolated claim slot: five productive SQL dispatches, 3,000 ms, 500 ms pool wait.
Callers select this immutable slot before owner construction; the wrapper does
not create an owner or expose arbitrary SQL/transaction callbacks. The existing
owner independently checks primary/database/role/durability and SERIALIZABLE
isolation and supplies all dispatch, deadline and cleanup enforcement. Its API
does not expose a slot's configuration for reinspection by this composer.

Input is a bounded exact-key object: one to three distinct identities with chain
`"4663"` and normalized nonzero token addresses; explicit production/synthetic
purpose, prior-mutation context and incident scope. Duplicate byte identities,
including mixed casing, are rejected before transaction admission. No approval
flag, operation selector, assurance allowlist or caller-supplied SQL is accepted.

The body contains exactly one fixed parameterized `$queryRaw` SELECT. Only the
validated identity array is a SQL parameter. The statement has these CTE stages:

1. Requested identities and bounded case-equivalent Asset probes. Two matches
   prove ambiguity even when an alternative has no launch fact.
2. Launch-fact probes before metadata or supported-version filtering. Two facts
   prove ambiguity; a broken/unsupported alternative cannot disappear in joins.
3. LEFT-joined asset/fact/outcome/evidence/deployment/processing/ABI/quote documents
   and exhaustive stream predicates. The first candidate is materialized only
   after cardinality establishes uniqueness; no preferred-valid-row selection.
4. All states for all case-equivalent requested assets, across assurance,
   operation and phase, with a fourth-state overflow probe.
5. At most four snapshot probes per state to detect a prohibited fourth, with
   global nine-snapshot and per-state three-snapshot checks.
6. Tagged asset/state/snapshot rows, byte accounting and one summary. Overflow or
   oversized data suppresses every data row and returns only bounded controls.

There is no DML, row lock, lazy insertion, RPC, external URL access, application
caller or new singleton. This read does not alter canonical ingestion.
The state and snapshots come from the same SERIALIZABLE primary snapshot; the
statement captures `statement_timestamp()` once for stream lease comparisons and
the reported database clock. Concurrent commits cannot mix versions inside it.
After the statement/transaction, the result remains historical evidence only.

`validateMetadataProjection` detaches, bounds and freezes tagged SQL content,
checks controls/cardinality/identity and independently checks document sizes and
a lower bound on the SQL byte charge. `assessPersistedEligibility` then applies
the complete existing Pons launch, state, assurance and snapshot validators.
The final preparation retains the validated launch receipt, detached state rows
and resolved history, including deployment/processing/ABI/evidence provenance.
The Pons adapter reconstructs the expected B1 runtime hash from independently
validated launch relationships and the reviewed frozen template. It performs no
runtime observation, code fetch, baseline learning or approval.

## Eligibility, exclusions and uncertainty

The B2A Pons validator checks every pinned source/version/runtime/proxy/block
evidence field, processing fingerprint/policies, ABI signatures/provenance/date,
verified outcome/null quarantine, canonical-at-verification evidence/emitter,
immutable coordinates and all required relationships. Native quotes preserve the
zero sentinel without constructing an ERC-20 asset; ERC-20 quotes require exact
nonzero address/chain/FK identity. Broken joins and orphaned launch evidence fail.

Blocked-stream detection is an exhaustive EXISTS over the selected deployment,
processing identity and inclusive launch-block range. Active ingestion checks
every stream of that deployment, across processing identities and range overlap,
against the captured database clock. There is no 32-stream truncation. SQL also
rejects malformed ownership pairing, writer/run/deployment relationships, ranges,
paired committed coordinates and partial/inconsistent cursor coordinates. The
existing 1,048,576-byte ingestion remainder ceiling is inspected in SQL without
returning the remainder; metadata does not interpret or mutate that cursor.

The state census includes alternate assurances/operations and blocked/pending/
claimed states. Unsupported operation identity, conflicting immutable identity,
bad assurance bytes/hashes, invalid pointers/basis or missing contributors cannot
produce successful preparation. Holds/revocations/supersession veto the batch.
Claimed history can be inspected as historical content without authorizing reuse;
pending candidates remain separate. A fourth affected state defers the batch.

The two metadata models represent per-state holds, not a global incident registry.
Global metadata-anchor scope, future-state assurance revocation, unknown scope,
external/uncommitted incidents and unknown reorganization/provider dishonesty
are not covered. Declared unsupported scope defers; no requested-scope census
claims their absence or issues complete coverage. All production trust stays false.

An unresolved prior mutation always returns `PRIOR_MUTATION_UNSYNCHRONIZED`,
whether a row is visible or absent. No lock, polling, transaction-status query,
restoration, counter adjustment, insertion or new acquisition follows. With no
unresolved prior work, `not-observed` means only absent from this snapshot.
It does not establish rollback or exclude an in-flight insertion.

| Category                   | Meaning                                                                                               |
| -------------------------- | ----------------------------------------------------------------------------------------------------- |
| `rejected_input`           | Malformed, duplicate or oversized request before admission                                            |
| `ambiguous` / `ineligible` | Asset/launch cardinality, unsupported identity or validation failure                                  |
| `excluded`                 | Persisted source/evidence/state veto or contradictory state/provenance                                |
| `deferred`                 | Active ingestion, unsupported scope, overflow, production assurance gate or unresolved prior mutation |
| `unavailable`              | Database/deadline/transaction failure, malformed result or missing callback result                    |
| `prepared`                 | Valid synthetic historical preparation, with every authority limit still false                        |

The wrapper preserves the owner's four transaction outcomes and optional callback
value. `preparationFromOutcome` supplies unavailable classification when no valid
committed callback value exists. A known committed transaction without a value
is not a preparation receipt. Unknown outcomes stop the owner; no replay occurs.
Caller misuse of a historical result cannot create a valid B0 mutation fence.

## Pure resolution semantics

`resolveMetadataHistory` reuses state/assurance/snapshot projection validators and
their Unicode, canonical JSON, hash, depth, entry, numeric and receipt limits.
It sorts actual snapshots by ordinal, validates unique IDs/slots, original
producing generations/runs, scalar-to-payload equality, historical contributors,
runtime/relationship/finality guards and anchors. It does not invent missing
ordinals or observations for `not_requested` fields.

The earliest settled successful/empty/terminal field keeps its original snapshot,
ordinal, content hash, block/hash and producing identity. Later observations can
resolve retryable/unobserved fields; later transient failures cannot erase settled
content. Conflicting settled observations reject resolution. All actual snapshot
contributors remain, including original failures and subsequently resolved failures.

The confirmed basis uses only actual snapshots at/below the retained watermark and
must exactly reproduce stored field inputs/status. It is historical content,
including when an active claim hides it from any future reuse. A pending candidate
is a separate proposed composite, returned only for a real pending snapshot with
the matching pointer; no candidate is promoted here. Producing generations never
become the later confirming generation. Holes remain consumed/absent, not fabricated.

B0 status is recomputed: all nine valid/empty fields are complete; terminal-only
remaining failures yield settled partial; retryable/unobserved work yields retryable
partial with successes or retryable without successes. Pass three changes only
the acquisition-limit description. It does not terminalize transient failures,
erase earlier confirmed partial values, clear confirmation or manufacture pass four.
This resolver has no acquisition-admission or public DTO output.

## Cardinality and exact byte accounting

| Projected component       | Count | UTF-8 bound each |
| ------------------------- | ----: | ---------------: |
| Launch document           |     3 |           65,536 |
| Asset controls            |     3 |            8,192 |
| Assurance payload         |     3 |           65,536 |
| Other state data          |     3 |           32,768 |
| Snapshot payload          |     9 |          131,072 |
| Snapshot scalars          |     9 |            4,096 |
| Batch control reservation |     1 |            8,192 |

`3*(65536+8192) + 3*(65536+32768) + 9*(131072+4096) + 8192 = 1,740,800`.
At most 16 tagged rows are returned: one summary, three assets, three states and
nine snapshots. Each snapshot has exactly nine B2A-validated field dispositions.

The schema already caps assurance/snapshot documents at 65,536/131,072 bytes and
state basis/diagnostics/hold context at 8,192/4,096/4,096. IDs and several source
fields are PostgreSQL TEXT, so the schema alone does not establish the projection
bound. SQL checks scalar/document sizes before transfer and uses bounded raw-field
checks before constructing potentially oversized state/launch JSON documents.
It then charges `octet_length` of each document/control component, with assurance
and snapshot payload text charged as original text, and reserves 8,192 for the
summary. PostgreSQL-rendered JSONB document/control syntax is charged too. The
application repeats per-document limits and checks that its canonical minimum
does not exceed the SQL charge. No successful truncation is possible.

`projectedBytes` is this measured data charge, including the batch reservation.
It is not wire size, resolved-output size or peak memory: PostgreSQL JSONB and
driver/envelope escaping, detached objects and recursive validation allocate
additional memory. Maximum semantic field tests use actual permitted UTF-8
strings, hashes and flags. Padding does not become valid metadata, and the
1,740,800-byte conservative planning envelope is not claimed semantically reachable.

## Verification and measurements

The unchanged isolated harness verifies PostgreSQL 16.11, the pinned local image,
loopback credentials, seven migrations and synchronous durability. Ambient
DATABASE_URL was explicitly replaced with an unused loopback URL for checks;
the PostgreSQL launcher clears DB/RPC environment and provisions its own fixture.
No development, Neon staging or production database was selected or mutated.

The first PostgreSQL run passed 157/160 cases; three new malformed-cursor fixture
updates were rejected by the existing schema CHECK before reaching preparation.
Those fixtures were corrected to retain the whole required cursor and corrupt a
semantic coordinate. No constraint, assertion or production validator was weakened.
The final verification record follows after all code and fixture corrections.
An expanded run passed all 83 B2C-A cases but timed out in one unchanged B2B-B
acknowledgment barrier while workspace checks ran concurrently. The unchanged
complete PostgreSQL suite then passed on a standalone rerun. No timeout,
assertion, owner, driver, budget or harness setting was changed to obtain that pass.

| Final check               | Result                                                                                                                                                           |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workspace offline tests   | 1,219 passed: DB 65, chain 58, domain 1, web 161, indexer 934; 62 new B2C-A contract cases. Unchanged dependencies may use Turbo cache.                          |
| Isolated PostgreSQL 16.11 | 171/171 passed: 83 B2C-A plus 88 unchanged regressions; 29.92 s suite, 34.51 s complete launcher.                                                                |
| Cleanup                   | Seven fixture databases removed with clean sessions; owned process tree clean; disposable container removed. After-suite memory 100.3 MiB / 512 MiB, not a peak. |
| Strict types              | Workspace application checks and separate DB test TypeScript check passed.                                                                                       |
| Lint/build                | Workspace lint and builds passed; six existing unrelated warnings. Changed-file lint has no warnings.                                                            |
| Formatting                | All 13 changed files and diff checks passed. Repository-wide format check reports 28 unchanged baseline files; they were not reformatted in this slice.          |
| Boundaries                | One SELECT, no DML/row locks/RPC/application imports, production gate preserved, exact dispatch denial and unchanged six-attempt/96-dispatch tests passed.       |

Measured successful isolated invocation: eight SQL dispatches reserved, seven
delegated/acknowledged, one attempt, zero denied and zero unresolved. The body
executes one SELECT. Control/BEGIN/isolation/settings/COMMIT and reserved rollback
are included; no existing ceiling is increased. The denied-COMMIT test delegates
six and denies one, discards the callback result and disposes the connection.

| Local profile                                  | Projected byte charge | Claim window ms | Validation CPU ms | Combined setup/cleanup ms |
| ---------------------------------------------- | --------------------: | --------------: | ----------------: | ------------------------: |
| No observed state                              |                13,124 |          144.62 |             19.82 |                     26.62 |
| Three states / nine snapshots                  |               109,299 |          139.79 |            106.12 |                     13.84 |
| Maximum semantic UTF-8 fields / nine snapshots |               184,269 |          198.66 |            159.60 |                     15.43 |

These are local samples, not latency guarantees. Claim time includes the measured
validation work; the two columns must not be added as independent elapsed periods.
The byte charge includes the 8,192-byte batch reservation. The production operator's
3,000 ms claim/CPU caps, 2,000 ms combined setup/cleanup, six attempts, 96 dispatches
and 20,000/5,000 ms ordinary/terminal allocations remain unchanged.

Tests cover all pinned source/processing/ABI values, ambiguity before filtering,
broken LEFT joins, orphan/quote relationships, inclusive/33rd blocked streams,
alternate-processing live/expired leases and malformed stream state. History tests
cover three states/nine snapshots, alternate assurances/operations, holds, pending
separation, watermark mismatch, original producing identities, all field outcomes,
ordinal holes and confirmed partial values at pass three. Bounds include the
16-row result, real maximum semantic UTF-8 fields, one-byte-over schema document
limits and SQL suppression of oversized source data. No padded document is treated
as approved content. Concurrent fixture writes demonstrate consistent retained
state/history and fresh exclusions; unknown lazy insertion remains unsynchronized
after either commit or abort. Lost COMMIT acknowledgment, cancellation, real
statement/lock deadlines and dispatch denial supply no preparation authority.
Unchanged owner/state suites additionally exercise genuine serialization failures,
all four outcomes, exact 96-dispatch accounting and six-attempt limits.

## Limits, future dependencies and review recommendation

No production-approved metadata assurance, authoritative global incident coverage,
durable claim, Tobs/Tconfirm, recovery, reconciler, runtime acquisition, worker,
public metadata or staging migration is implemented. Physical WAL/COMMIT stalls,
crash/restart behavior, immediate remote advisory-loss detection, blocked-event-loop
preemption, Neon behavior, general load scaling and peak-memory bounds remain
unverified. A table-lock deadline test establishes bounded failure, not physical
COMMIT cancellation. Fault-injected acknowledgment loss is not a network-partition
or WAL-stall proof. Hosted CI and independent review have not run on this local work.

The approved B2C readiness estimates remain estimates: acquisition 77 reserved SQL;
existing-row recovery/confirmation 52; recovery plus acquisition/confirmation 94;
an extra authority/history query 99; an extra read transaction 101; conservative
missing-row recovery/lazy synchronization 98. These do not prove a complete protocol
fits 96. Later acquisition and recovery invocations should be separated before
admission. Recovery must not silently acquire; unknown claims still need durable
interpretation or deferral. B2C-B must revalidate within its own fresh fenced
transactions, never append this isolated read to a plan without re-budgeting.

There is no intentional deviation from Design Closure. Signatures are adapted to
the existing separate state/snapshot/context validators; resolution receives those
three inputs. The isolated plan is explicit, and the supplied owner remains the
sole authority for actual slot admission. Pons-specific expected runtime derivation
is kept in the adapter. JSONB document syntax is conservatively charged as described.
**GO for opening a B2C-A PR for review after final checks; NO-GO for B2C-B and later
capabilities.** No automatic delivery action is performed.

## Exact file inventory and documentation report

| Exact path                                               | Change   | What and why                                                                                                                      |
| -------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `apps/indexer/src/metadataProjection.ts`                 | Added    | Fixed SQL, bounded request/result contracts and existing-owner composition                                                        |
| `apps/indexer/src/metadataPreparation.ts`                | Added    | Internal classifications, authority limits, complete content validation and outcome handling                                      |
| `apps/indexer/src/metadataResolution.ts`                 | Added    | Pure ordinal history, provenance and separate retained/pending bases                                                              |
| `apps/indexer/src/ponsV2MetadataEligibility.ts`          | Modified | Pure expected B1 runtime derivation from independently validated relationships, inside the adapter                                |
| `apps/indexer/src/metadataProjection.test.ts`            | Added    | Request/result caps, detachment, SQL/application boundary checks                                                                  |
| `apps/indexer/src/metadataPreparation.test.ts`           | Added    | Eligibility failures, unsupported authority/scope and transaction result semantics                                                |
| `apps/indexer/src/metadataResolution.test.ts`            | Added    | Field history, failures, holes, pending separation and third-pass semantics                                                       |
| `apps/indexer/src/metadataProjection.test-support.ts`    | Added    | Shared complete synthetic documents, never production approval                                                                    |
| `packages/db/test/metadataProjection.postgres.test.ts`   | Added    | Real query, concurrency, bounds, outcomes and dispatch measurements                                                               |
| `packages/db/test/metadataProjectionTestSupport.ts`      | Added    | Fixtures confined to verified disposable harness databases                                                                        |
| `docs/architecture/MP-007B2C-A-PERSISTED-PROJECTIONS.md` | Added    | Record approved Design Closure, implemented boundaries, measurements and remaining gates for review                               |
| `tasks/MP-007.md`                                        | Modified | Update only current delivery status with explicit B2C-A authorization/local delivery and later gates; preserve historical records |
| `tasks/NEXT.md`                                          | Modified | Update current Now actions from planning to B2C-A review and retain B2C-B/later exclusions                                        |

No other Markdown, ADR, task, Skill or repository-instruction file is changed.
Schema, migrations, operator, driver, budgets, exports and canonical ingestion are
unchanged. Build-generated changes to `apps/web/next-env.d.ts` were restored.

## PR #31 P2 corrections

The [checkpoint-order finding](https://github.com/piotrsitarz/Market-Pigeon/pull/31#discussion_r4351633316)
identified that range and cursor-shape validation did not enforce the ordering
already required by `apps/indexer/src/backfill.ts`. A non-null cursor must equal
`fromBlock` when `highestCommittedBlock` is null, and otherwise must equal
`highestCommittedBlock + 1`. The projection's existing exhaustive malformed-stream
predicate now checks that relationship and retains every prior check. Arithmetic
widens to PostgreSQL `numeric` before addition, so a completed maximum-BIGINT range
with a cursor is rejected as `STREAM_INVALID` rather than overflowing. Null cursors
remain permitted for pristine, between-block and completed checkpoints.

The [confirmation-chronology finding](https://github.com/piotrsitarz/Market-Pigeon/pull/31#discussion_r4351633330)
identified that matching payload, scalar, content-hash and retained-basis identities
could still describe a snapshot produced after its purported confirmation. The
resolver now requires a non-null valid `confirmingGeneration` whenever historical
confirmed contributors exist, and checks every such contributor's original
`producingGeneration <= confirmingGeneration`. This includes contributors whose
fields are superseded or redundant. Contradictions use the existing
`PROVENANCE_INVALID` contract error. Current state generations may still advance
through claim/adoption; pending candidates remain separate and retain their
original producing identities and hashes. No B2A row contract or durable transition
is changed.

Six offline cases cover null/older confirming generations with genuinely resealed
matching hashes, redundant/failure contributors, later claimed generations and
later adoption with pending/confirmed separation. Twenty PostgreSQL cases cover
sixteen cursor boundary combinations (including zero and maximum BIGINT), a
misordered thirty-third deployment stream outside the launch range, and three
matching-hash confirmation generations. Schema CHECKs remain enabled. Before the
production fixes, four new offline cases and ten new PostgreSQL cases failed by
accepting contradictory state; all pass after the fixes.

Verification of the corrected implementation:

- Focused offline: 68 passed; full offline: 1,225 passed (indexer 940, DB 65,
  chain 58, domain 1, web 161). Unchanged dependencies may use Turbo cache.
- Full isolated PostgreSQL 16.11: 191/191 passed (103 B2C-A and 88 unchanged
  regressions), 32.00 s suite / 36.33 s complete launcher. Seven fixture databases,
  sessions, owned process tree and container cleaned up successfully.
- Strict workspace types, separate DB test types, lint, build and changed-file
  formatting passed. Lint retains six unrelated pre-existing warnings.
- Successful projection measurements remain eight SQL dispatches reserved,
  seven delegated/acknowledged, one SELECT, one attempt, zero denied/unresolved.
  Projected charges remain 13,124 / 109,299 / 184,269 bytes for absent-state,
  three-state/nine-snapshot and maximum semantic UTF-8 profiles. Local claim /
  validation CPU / setup-cleanup times were respectively 40.64 / 3.08 / 19.65 ms,
  219.75 / 173.98 / 17.48 ms and 220.99 / 183.36 / 18.93 ms. These are samples,
  not latency guarantees; validation is included in claim time.

The unchanged acknowledgment-withholding timing test passed in this standalone
full suite (524 ms). Its 500 ms admission window can still expire before the
barrier on a heavily loaded runner; a local pass does not eliminate that existing
CI flakiness risk. No test timeout, owner, driver or budget was relaxed.

This follow-up modifies only the projection predicate, pure resolver, their
offline/PostgreSQL regressions and PostgreSQL test support, plus this document.
This document is modified to record the two corrections, reproduction evidence,
verification and remaining risk. No schema, migration, owner, driver, SQL budget,
RPC, staging or public metadata behavior changes; B2C-B and B2D remain excluded.
