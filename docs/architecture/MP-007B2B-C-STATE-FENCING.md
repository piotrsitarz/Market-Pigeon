# MP-007B2B-C — Internal state-row fencing

## Merged delivery status — 2026-10-22

**COMPLETE — merged and verified.** GitHub confirms
[PR #29](https://github.com/piotrsitarz/Market-Pigeon/pull/29) was merged into
`main` on 2026-10-22 as `083d0ff3e962b2ab9b7c47f6fbc2bcf1b1a45859`.
Before this documentation branch was created, local `main` was clean and matched
both fetched `origin/main` and GitHub's `main` at that exact SHA.

Review and CI evidence are separate:

- The [Codex Review receipt](https://github.com/piotrsitarz/Market-Pigeon/pull/29#issuecomment-6338262445)
  reported no major issues on `fa73c17ca5e11ab0f6bc113ebc3496dfefe47c01`.
  The later one-line fixture-build correction is
  `ff6954f06e42927a84918c6b31dbf8fb8a7ee1f5`; no separate review receipt for
  that correction or independent security audit is claimed.
- Final PR-head [CI run 39771999783](https://github.com/piotrsitarz/Market-Pigeon/actions/runs/39771999783)
  passed `quality` and `postgres-verification` on `ff6954f`. The standalone
  PostgreSQL suite ran all 88 tests, including all 34 B2B-C cases, after explicitly
  building its chain-fixture dependency. The earlier failed run is preserved in
  the correction history below and does not describe the final head.
- Post-merge `main` [CI run 39772800181](https://github.com/piotrsitarz/Market-Pigeon/actions/runs/39772800181)
  passed both `quality` and `postgres-verification` on merge commit `083d0ff`.

Delivered guarantees remain internal: bounded pure reserve/invalidation decisions,
deterministic complete-set row locks, lazy unique-key creation/winner checks,
immutable identity and owner/generation/revision/phase/ordinal/DB-clock lease
fences, exact-count conditional invalidation DML and whole-batch rollback. The
existing owner, immutable plans, SQL/time ceilings, cleanup and four outcomes are
preserved. A committed outcome without a callback result supplies no valid receipt;
unknown outcomes stop execution and are never replayed.

These are state-row primitives with no application caller. Reservation remains
pure; durable claims, Tobs/Tconfirm, snapshot/state atomicity for those workflows,
reconciliation, reusable metadata and public reads are not delivered. Complete
eligibility/assurance/incident-coverage authority and full B2C/B2D SQL/time
feasibility remain open. The measurements below do not prove the complete protocol
fits. Crash/restart faults, physical COMMIT cancellation, immediate detection of
remote advisory loss and blocked-event-loop behavior remain unverified; B0's
historical transaction-ordering contract is unchanged. No schema/migration,
staging metadata migration, RPC, worker or live indexing was introduced by B2B-C.

**Next action: B2C planning and readiness verification only.** Map the complete B0
persistence/confirmation/recovery and read-exclusion obligations to the merged
foundation, identify missing authoritative predicates and test evidence, and
evaluate the actual full finite SQL/time plan within existing ceilings. Produce a
scoped GO/NO-GO assessment; B2C/B2D implementation, B3, public presentation and
staging execution each still require their separate explicit authorization.

This section supersedes earlier local-only, uncommitted, pending-review and
not-yet-run-CI statements as current status. The implementation and CI-correction
records below retain their original decisions, measurements and limitations.
This synchronization changes documentation only and introduces no B0 policy or
architecture change. Application tests/builds and database/RPC commands were not
rerun locally for this documentation change; the cited hosted checks are verified
results for the implementation and merge commits.

## Historical implementation record

Date: 2026-10-22. Local implementation on
`feat/mp-007b2b-c-state-fencing`, baseline `95aa2d980ac54824e188b73d11bcc35b3aa6d4b8`.
The user explicitly authorized B2B-C only. No B0 policy deviation is intended.

## Boundary

Pure reserve/invalidation decisions reuse B2A canonical input and state validators.
They have `state-row-only` authority: no decision proves eligibility, incident
coverage, historical contributor validity, acquisition or usable metadata.
Reserve is pure only. Durable claims, Tobs/Tconfirm and recovery remain excluded.
The internal transaction composer exercises invalidation CAS only; a later slice
must supply its separately reviewed companion predicates before extending writes.
There is no application caller, public package export, singleton, CLI or RPC path.

## Transition contracts

Identity includes the row ID, asset, eligibility outcome, capability, assurance
ID and exact payload, and operation key. Expected owner, generation, revision,
phase, count, active/pending ordinal and exact lease must match. Every change
increments revision; reserve and invalidation increment generation. Arithmetic
must remain within B2A signed BIGINT bounds. Reserve consumes one of three ordinals,
preserves the entire prior confirmation basis/status, and respects cooldown and
settled work. It cannot take over an active row. Invalidation clears ownership,
active/pending pointers and confirming generation while retaining historical
watermark/basis/count/status. A blocked row cannot be reactivated or overwritten.

## Transaction and locking contract

One existing B2B-B owner and one explicitly selected preplanned transaction slot
own the complete SERIALIZABLE transaction. At most three detached participants
are admitted before dispatch. Duplicate IDs and natural identities are rejected.
The complete set is locked in ASCII row-ID order before callback or update.
Lazy pristine idle creation is the unique-key insertion exception, in the same
order. `ON CONFLICT` never overwrites. An incompatible winner is locked and
rejected, never silently adopted. Serialization failures are not retried.
Creation uses candidate-ID order; subsequent locks use resolved winner-ID order.
An insertion race can produce a SERIALIZABLE failure and abort, rather than
silently retrying or merging identities. Winner IDs are byte-bounded in SQL before
materialization. The callback receives frozen projections and returns exactly one
invalidation per participant; it receives no raw transaction client. It remains
trusted finite internal code, subject to B2B-B's watchdog, and must perform no RPC
or external I/O. Test barriers are the only asynchronous work currently supplied.

Each `FOR UPDATE` reloads its row under lock; those versions remain stable while
the remaining locks are acquired. After the full set is locked, row validation
and a separate DB clock read check leases with `clock_timestamp()`. Each final CAS repeats immutable identity,
all fences and applicable DB-clock lease predicates and requires exactly one row.
Any mandatory failure rolls back the complete transaction, including lazy rows.
Statements use bound parameters; no untrusted SQL fragment is assembled.
Pre-admission validation throws a sanitized owner error without consuming a
transaction slot. Validation during an admitted transaction can close the owner
and dispose its connection rather than dispatch ROLLBACK. A failed CAS requires
rollback; no callback result authorizes a partial batch. Cleanup and transaction
outcome remain separate reports.

## Outcomes and resources

The existing owner retains admission, dispatch accounting, deadlines, connection
disposal and classification. All four transaction outcomes survive composition.
A committed outcome without a callback result has no available state-row receipt.
Unknown outcomes stop the owner and are never replayed. Valid guarded DML may
commit after nominal lease expiry; B0 promises ordering, not a physical COMMIT
deadline. This slice has no acquisition receipt and makes no receipt-expiry change.

The six-attempt/96-dispatch, 20-second ordinary/5-second terminal and all existing
phase/pool/setup/validation ceilings remain unchanged. The successful productive
envelope is `5 + 3N + K`, for N state rows and K lazy insertions: BEGIN, isolation,
settings, N identity resolutions, N locks, one post-lock clock, N conditional
updates and COMMIT. Add one owner-acquisition dispatch per invocation, one health
probe per attempt and a reserved rollback per attempt. Primitive costs do not
prove B2C feasibility; no whole-protocol reservation subdivision is adopted.

Measured by the real B2B-B dispatch guard during the final PostgreSQL run:

| Primitive                                        | Delegated | Reserved | Result                                                |
| ------------------------------------------------ | --------: | -------: | ----------------------------------------------------- |
| Three existing rows                              |        16 |       17 | All acknowledged                                      |
| One lazy row                                     |        11 |       12 | All acknowledged                                      |
| Three lazy rows                                  |        19 |       20 | All acknowledged                                      |
| Two rows, second conditional UPDATE returns zero |        13 |       27 | All acknowledged, complete rollback                   |
| One existing row, undersized seven-SQL slot      |         9 |       10 | Ten attempted, one denied COMMIT, connection disposal |

Reservations reflect each test's explicit plan, including unused rollback
capacity; failure tests may intentionally reserve more than they consume. The
three-row existing case took 132.57 ms in the claim window, 20.86 ms validation
and 16.78 ms setup before close. The one-row lazy case took 30.79 ms, 5.17 ms
and 11.25 ms respectively; three lazy rows took 52.05 ms, 15.27 ms and 9.98 ms.
These are local samples, not latency promises.

## Verification record

Offline verification passed:

- 42 new pure/composition contract cases; all 872 indexer tests passed.
- All workspace offline suites: 1,157 tests (65 DB, 58 chain, one domain,
  161 web and 872 indexer); config has no tests.
- All workspace strict types and the separate DB test TypeScript check.
- All workspace lint and builds, including Next.js production build. Six existing
  unrelated lint warnings remain; none are introduced here.
- Prisma generation used the existing schema; no migration was run against a
  development or hosted database. Build/check processes used an explicit unused
  loopback DATABASE_URL. Generation/build/typecheck were serialized after a
  concurrent Prisma generation collision; no lifecycle code was changed.

Final disposable PostgreSQL **16.11: 88/88 tests passed** (34 B2B-C cases plus 54
existing B2B-A/B regressions), through
`pnpm --filter @market-pigeon/db test:postgres`. Suite time was 17.40 seconds;
complete launcher time was 22.02 seconds. All six isolated databases were removed
with clean sessions, the owned process tree was clean and the disposable
container was removed. Its after-suite memory sample was 101.2 MiB of 512 MiB,
not a peak measurement. The unchanged six-attempt and exact-96-dispatch tests also
passed. There was no increase in resource ceilings.

A Docker interruption temporarily prevented a rerun and yielded an uncertain
cleanup report. After the user restarted Docker, the existing ownership-checked
cleanup helper positively confirmed that exact prior fixture
`mp-b2ba-42a69e11651d44118d5740716ea14030` was absent. The subsequent final run
included all code corrections and completed cleanup. No development container or
infrastructure configuration was changed to work around the interruption.
The denied-COMMIT accounting assertion pins the measured nine delegated and one
denied dispatch; connection disposal does not imply another SQL ROLLBACK.

**GO for opening a B2B-C PR for review.** This is not merge acceptance or
authorization for B2C/B2D, any public capability or staging execution. The changes
remain uncommitted; no PR is opened automatically.

Direct new cases cover both row-lock orders (one guarded owner and independent
fixture competitors), three-row complete-set locks with independent NOWAIT
observations, owner/generation/revision/phase/ordinal/identity fences, expired
leases and expiry during lock wait/before final DML, valid delayed COMMIT, lazy
creation/winner races, whole-batch and lazy-row rollback, zero-row DML, real
SERIALIZABLE/lock-timeout/deferred-COMMIT errors, cancellation/shutdown/observed
advisory loss, late callbacks, lost acknowledgment, SQLSTATE lookalikes, bounded
dispatch accounting, malformed command batches and parameterization. New advisory
loss uses an injected session-error signal; the unchanged B2B-B suite also checks
actual advisory-backend loss, late checkout, saturation and uncertain cleanup.
No process-termination fault was added. The four no-callback-result outcome
contract cases are offline composition tests, not a new real cleanup-fault proof.

## Integration and verification limits

B2C/B2D must add persisted eligibility/veto checks, companion snapshot atomicity,
complete confirmation contributor validation, receipt-age dispatch enforcement
where applicable, bounded reconciliation and public reuse predicates under their
own authorization. No production assurance or incident coverage issuer is added.
Physical WAL stalls, crash/restart fault testing, blocked event loops and immediate
detection of remote advisory loss are not established here. No destructive process
termination, staging mutation, schema change or migration is authorized.

## Review focus and changed files

Review the intentionally narrow invalidation-only durable composer, exact retained
confirmation fields, candidate-versus-winner lock ordering, CAS null/enum/lease
predicates, transaction-result optionality and measured cost assumptions. Pure
reserve decisions must never be used as durable claim or reuse authority. Later
slices must extend the protocol together with their companion checks and tests.
Hosted CI has not run on these uncommitted changes.

Added code/tests: `apps/indexer/src/metadataTransitions.ts`,
`apps/indexer/src/metadataTransitions.test.ts`,
`apps/indexer/src/metadataTransactions.ts`,
`apps/indexer/src/metadataTransactions.test.ts`,
`packages/db/test/metadataState.postgres.test.ts`, and
`packages/db/test/metadataStateTestSupport.ts`.
Modified `apps/indexer/src/metadataContracts.ts` only to add stable fence/transition
rejection codes; `packages/db/test/metadataOperatorTestSupport.ts` to expose bound
parameters to test-only query hooks; `packages/db/tsconfig.test.json` to resolve the
internal operator's source types consistently with its source-imported tests,
avoiding source-versus-bundled Prisma generic type conflicts. The operator,
driver, budgets, package exports, schema and migrations are unchanged.

Every documentation change in this slice:

| Exact path                                       | Change type | What and why                                                                                                                                                              |
| ------------------------------------------------ | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/architecture/MP-007B2B-C-STATE-FENCING.md` | Added       | Record internal architecture, transitions, locking/fences, failures, costs, verification limits and later integration gates for review.                                   |
| `tasks/MP-007.md`                                | Modified    | Record explicit B2B-C authorization and local implementation, final verification gate and unchanged exclusions; retain the previous status anchor and historical records. |
| `tasks/NEXT.md`                                  | Modified    | Replace the obsolete B2B-C authorization gate with local verification/review and preserve later-stage gates.                                                              |

No other Markdown, ADR, task, Skill or repository-instruction file was changed.
No commit, push, PR, merge, RPC, live ingestion or staging operation was performed.

## PR #29 standalone PostgreSQL CI correction — 2026-10-22

This follow-up supersedes the initial local-only delivery status above. The user
reports positive Codex Review for `fa73c17ca5e11ab0f6bc113ebc3496dfefe47c01` in
[PR #29](https://github.com/piotrsitarz/Market-Pigeon/pull/29), and authorizes a
verified correction commit/push to that same branch, without merging.

[CI run 39761139891, job 119765312514](https://github.com/piotrsitarz/Market-Pigeon/actions/runs/39761139891/job/119765312514)
failed in `PostgreSQL 16 driver verification (uncached)`. Vite could not collect
`metadataState.postgres.test.ts` because
`apps/indexer/src/metadataFixtures.test-support.ts:3` imports
`@market-pigeon/chain`, whose runtime export is `dist/index.js`. The standalone
job installed dependencies and generated Prisma, but never built that package.
The chain package's type export points to source, so verification TypeScript
passed despite the missing runtime entry. The 54 older PostgreSQL tests passed;
all 34 B2B-C cases were unavailable because their suite failed collection.

This is a missing test-command build prerequisite introduced by the B2B-C fixture
dependency, exposed by a fresh independent job. It is not evidence of a database,
migration, transaction-ordering or timing failure. CI used Ubuntu 24.04.5, Node
24.21.0 and pnpm 11.27.0; local verification used Windows, Node 24.15.0 and the same
pnpm. Both use the pinned PostgreSQL 16.11 image, seven migrations, identical
durability checks and the same SQL/time/resource ceilings. Earlier local runs had
compiled chain output left by workspace validation; jobs do not share those build
artifacts. Removing only the generated runtime entry locally reproduced the exact
Vite failure while `typecheck:test` still passed; the entry was restored afterward.

`packages/db/package.json` now builds `@market-pigeon/chain` before starting the
existing PostgreSQL launcher, following the indexer test command's existing
pattern. The build must succeed before verification starts. This fixes every
caller of the documented test command, including the unchanged CI job, without
depending on cached build output or introducing a source alias. The workflow,
test discovery, assertions, operator/driver/transition code, schema, migrations
and resource ceilings are unchanged. No architectural deviation is introduced.

Follow-up local verification passed with the chain runtime entry absent before
the CI-equivalent preparation and still absent immediately before `test:postgres`:

- Prisma generation through `prisma.test.config.ts` and `typecheck:test` passed.
- All 65 offline database/harness tests passed.
- The corrected command built the missing entry and all 88 PostgreSQL tests
  passed, including all 34 B2B-C cases and unchanged budget/uncertainty cases.
  Suite time was 17.78 seconds; the original bounded launcher completed in
  22.42 seconds. All six fixture databases, sessions, the owned process tree and
  disposable container were cleaned up. No ambient DB/RPC connection was used.
- All 58 chain tests and 42 transition/composition contract tests passed.
- The chain ESM/declaration build, database lint, affected formatting and
  `git diff --check` passed. No test assertion, limit or workflow was changed.

The correction is ready for its authorized commit/push to the existing PR branch.
Hosted confirmation must come from the new commit's actual Ubuntu workflow run;
local Windows verification alone is not a hosted-CI result. No staging/RPC
operation or merge is authorized.

Documentation change in this follow-up: modified
`docs/architecture/MP-007B2B-C-STATE-FENCING.md` to record the exact failed job,
environment comparison, reproduced cause, narrow correction and validation.
No other Markdown, ADR, task, Skill or repository-instruction file is changed.
