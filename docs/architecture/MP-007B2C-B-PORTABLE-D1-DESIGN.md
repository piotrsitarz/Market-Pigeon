# MP-007 B2C-B — Proposed portable D1 design closure

Date: 2026-10-24. **PROPOSED ARCHITECTURAL REVISION; NOT AN ACCEPTED ADR.**
**Design assessment only. D1 operational clearance and B2C-B implementation remain
NO-GO. D5 feasibility remains unmeasured.** No code, schema, database experiment,
RPC, staging, deployment or PR change is authorized by this document.

Recommend one permanent PostgreSQL execution-control row with bounded durable
intent, mandatory transaction guards and atomic checkpoints. Retain the complete
three-participant scope. A proposed combination of setup/guard and post-lock
clock/projection statements reserves **94 SQL dispatches** for three-participant
ACQUIRE, with **71 delegated on C/O/F success**. These are specification arithmetic,
not an executable implementation or a measured feasibility result.

This revision supplies **logical write fencing**, not physical worker termination.
It does not meet the earlier literal producer/backend-exclusion D1 by implication.
That contract must be explicitly superseded through the review described below.

## 1. Verified baseline, historical evidence and implementation gaps

Initial design-assessment baseline: `git fetch origin main` succeeded on
2026-10-24. Fetched `origin/main` and
`FETCH_HEAD` equal `fdd2d5e8345629f531d503b91f9e9e9ec1b1aad4` (merged PR #35).
Checkout remains `docs/mp-007b2c-b-d1-proof-execution` at
`fa47e6e32cb562d3ce235a4f638c40ad497e4bef`; it was clean before this assessment.
No branch switch, reset, commit, push or PR mutation was performed. Fetch used a
per-command safe-directory exception and sandbox escalation for Git metadata.

Read [PRODUCT](../../PRODUCT.md), [ROADMAP](../../ROADMAP.md),
[MP-007](../../tasks/MP-007.md), [NEXT](../../tasks/NEXT.md),
[B0](MP-007B-READ-ONCE-DESIGN.md), accepted [ADR-001](ADR-001-STACK.md),
[ADR-002](ADR-002-SOURCE-ADAPTERS.md), [ADR-003](ADR-003-UNTRUSTED-ONCHAIN-DATA.md),
[ADR-004](ADR-004-OBSERVABILITY-AND-COST-CONTROLS.md),
[persistence design](MP-007B2C-B-PERSISTENCE-DESIGN.md),
[closure and corrections](MP-007B2C-B-DESIGN-CLOSURE.md),
[feasibility plan](MP-007B2C-B-FEASIBILITY-PROOF.md),
[Windows proof proposal at its unmerged historical commit](https://github.com/piotrsitarz/Market-Pigeon/blob/fa47e6e32cb562d3ce235a4f638c40ad497e4bef/docs/architecture/MP-007B2C-B-D1-PROOF-EXECUTION.md),
[connection ownership](MP-007B2B-B-CONNECTION-OWNERSHIP.md) and
[state fencing](MP-007B2B-C-STATE-FENCING.md). Earlier documents are unchanged.
Canonical asset identity remains `(chainId, tokenAddress)`; Pons V2 is the first
adapter, not the product boundary. The scope key below is protocol independent.

GitHub inspection of [PR #36](https://github.com/piotrsitarz/Market-Pigeon/pull/36)
found it open, non-Draft and unmerged, with unchanged head `fa47e6e` and one file.
The [namespace P1](https://github.com/piotrsitarz/Market-Pigeon/pull/36#discussion_r4366389643)
is now marked resolved by the user. That UI resolution is not evidence of an
implementation/specification fix: the inspected head still contains the original
named-Job candidate. The finding remains valid historical reasoning: equal names
in different Windows session namespaces need not identify the same Job.
[Microsoft namespace documentation](https://learn.microsoft.com/en-us/windows/win32/termserv/kernel-object-namespaces).
This document neither edits that proposal nor changes the review thread.

| Actual implementation inspected                           | Existing guarantee / missing mechanism                                                                                                                                                                                                                                 |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/db/src/metadataOperator.ts`                     | Dedicated advisory session, separate Prisma transaction pool, permanent stop and four outcomes. No durable admission, control row, split admission/worker roles or portable startup authority. Failed acquisition cleanup can inherit an expired acquisition deadline. |
| `packages/db/src/metadataOperatorDriver.ts`               | Fixed identity/health controls, strict direct target, one busy query, pool max 1 / maxUses 1, guarded delegation. Owner connection cannot run the proposed admission transaction; pool object is currently created before clearance.                                   |
| `packages/db/src/metadataOperatorBudget.ts`               | One-control baseline, six attempts, 96 dispatches and phase limits. No admission slot, complete shared processing meter, corrected teardown ledger or branch skip.                                                                                                     |
| `apps/indexer/src/metadataTransactions.ts`                | Unique-key lazy insertion, winner resolution, sorted state locks and state-only invalidation CAS. No durable claim, C/O/F or execution gate; separate post-lock clock; lock projection currently uses SELECT star.                                                     |
| `apps/indexer/src/metadataProjection.ts`                  | Bounded preparation projection, including statement_timestamp in its summary. It is not a mutation-time clock_timestamp or authoritative reuse path; do not relabel it as one.                                                                                         |
| `packages/db/prisma/schema.prisma` and metadata migration | State/snapshot models, uniqueness, restrictive references and row checks. No execution-control model, mandatory execution guards or admission privilege boundary.                                                                                                      |
| `packages/db/test/postgresHarness.ts`, `runPostgres.ts`   | Inspected disposable PostgreSQL 16 target, explicit connection injection and bounded lifecycle. Current worker credentials are bootstrap credentials; new restricted-role fixtures are necessary.                                                                      |

## 2. Proposed authority and bounded control schema

One new logical model, provisionally `MetadataExecutionControl`, has exactly one
pre-created row per database, fixed key `metadata-execution-v1`. Neither worker,
adapter, processing-version, requested asset nor caller chooses another scope.
Creation is an operator-controlled migration/cutover action, never a lazy INSERT
at startup. Missing, duplicate, unsupported or corrupt control state fails closed.

The following is a proposed schema contract, not Prisma/DDL implementation:

| Field                                                | Type / bound / invariant                                                                                                                                                                                                                                                                |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scopeId`                                            | Text with CHECK equality to the fixed literal; primary key. No runtime DELETE, INSERT or key change.                                                                                                                                                                                    |
| `schemaVersion`                                      | Small integer, exactly 1. Unsupported version denies.                                                                                                                                                                                                                                   |
| `executionGeneration`, `revision`                    | Signed BIGINT, 0 through 9,223,372,036,854,775,807. Generation advances on each acknowledged-or-unknown admission transaction that actually commits; revision advances on every control mutation. Never reset/refund/wrap. Reserve 64 revision increments of headroom before admission. |
| `authorityRunId`, `authorityProfile`                 | UUID and enum ACQUIRE/RECOVER/REUSE/HOLD; nullable only for bootstrap CLOSED. Bound to one finite invocation.                                                                                                                                                                           |
| `authoritySecret`                                    | Exactly 32 random bytes, nullable only at bootstrap. Private database credential: not a run ID, payload hash, log field or public receipt. Supplied by the trusted admission actor, unavailable through worker SELECTs/functions.                                                       |
| `admittedAt`, `authorityExpiresAt`                   | timestamptz(3), expiry no later than admission DB time +210,000 ms. No renewal. Admission deadline is not a physical COMMIT deadline.                                                                                                                                                   |
| `intentId`, `intentOriginRunId`, `intentProfile`     | UUID, UUID, ACQUIRE/HOLD/REUSE; original intent survives recovery ownership changes. RECOVER takes ownership of that intent, not a fresh acquisition.                                                                                                                                   |
| `status`                                             | CLOSED, INTENT, CLAIMED, OBSERVED, RECOVERING, READ_ONLY or DEFERRED. Terminal disposition separately explains CLOSED.                                                                                                                                                                  |
| `manifestJson`                                       | Canonical versioned JSON <=4,096 UTF-8 bytes: <=3 normalized requested `(4663,address)` identities, <=3 complete participating natural identities and row IDs once resolved. No URL, metadata payload, credential or unlimited history.                                                 |
| `checkpointJson`                                     | Canonical JSON <=2,048 bytes: phase/disposition and <=3 bounded state fence/ordinal references plus last phase transaction identity. Actual state/snapshot rows remain evidence; a hash or checkpoint alone is not semantic authority.                                                  |
| `openPhase`, `openTransactionId`, `phaseContextJson` | Nullable C/O/F/R/H and xid8; JSON <=1,024 bytes holding <=3 touched state IDs, counters and expected checkpoint transition. Open fields must be cleared by a successful checkpoint before COMMIT.                                                                                       |
| `updatedAt`, `terminalCode`                          | timestamptz(3), nullable fixed enum code <=64 ASCII bytes. No free-form diagnostics in control state.                                                                                                                                                                                   |

Manifest member strings use existing reviewed field bounds: IDs 1–128 UTF-8 bytes,
capability <=32, operation key <=64, assurance ID exactly 66 ASCII characters and
normalized token address exactly 42 ASCII characters. Requests are <=96 bytes each;
members <=1,152 bytes each, plus bounded envelope, all still subject to 4,096.
Checkpoint entries contain pointers/fences, not full snapshot/assurance payloads.
The other scalar serialization, including encoded private secret, is <=1,024 bytes;
total logical serialized control state is <=8,192 bytes. Validate before database
delegation and with database checks/functions; overflow rejects, never truncates.
This is a semantic byte bound, not a claim about wire bytes or peak memory.

Admission records provisional requested identities. Authoritative discovery may
find incident companions later in C/H. The complete <=3 participant manifest must
be sealed in the **same transaction as the first committed domain effects**.
Before that COMMIT, the permanent control lock prevents takeover from interpreting
invisible effects. On rollback, neither effects nor sealed manifest/checkpoint
exists. No complete incident set may be inferred merely from touched rows.

There is one bounded current intent, not an append-only invocation journal or
global incident registry. Preserve it through DEFERRED/recovery; replace it only
after conclusive closure. This does not promise arbitrary historical invocation
lookup. Existing state/snapshot history and provenance are not deleted or relabelled.

## 3. Enforceable roles and database boundary

| Actor / role             | Permitted authority                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Migration owner          | NOLOGIN object/function owner. Creates schema, guards and grants; no ordinary worker membership or SET ROLE path. Break-glass administration is outside the participating-writer contract and requires maintenance.                                                                                                                                                                           |
| Admission actor          | Separately trusted finite operator/launcher with EXECUTE only on fixed admission read/rotate functions, CONNECT and required advisory/catalog operations. Functions also require the calling backend to hold the fixed advisory key. No arbitrary control-table DML or metadata mutation authority.                                                                                           |
| Phase worker             | NOSUPERUSER/NOCREATEDB/NOCREATEROLE/NOREPLICATION/NOBYPASSRLS. Minimal metadata SELECT, state INSERT/UPDATE and snapshot INSERT grants under mandatory guards; EXECUTE only fixed setup/guard/checkpoint/read-authority functions. No admission EXECUTE, control SELECT/DML, snapshot UPDATE/DELETE, DELETE/TRUNCATE, owner membership, DDL, trigger control or session_replication_role SET. |
| Observer / fixture admin | Separate test-only identities. Observation permissions and prepared/signaling powers never flow into the phase worker.                                                                                                                                                                                                                                                                        |

The admission actor is not an ordinary worker that can remint its authority after
failure. Never place its credential in the phase-worker environment or pool.
A finite cross-platform launcher can retain the dedicated advisory session and
perform counted health checks while an ordinary worker owns phase connections.
It is not a new hosted supervisor service or physical-exclusion proof. All its
SQL/IPC time belongs to the same logical invocation ledger. A compromised privileged
admission actor can disrupt ownership; protecting that credential is a trust root,
not something a generation number solves.

The present owner has one target/user and cannot implement this role split
unchanged. Future integration must explicitly distinguish the direct admission
session from the max-one, disposable worker pool, pin both to the same verified
database/server and validate each role. No ambient URL, role fallback or pooling
provider may substitute a different session. Netlify's pooled connection remains
unchanged and receives no admission credentials.

Database enforcement proposed for every protected DML path:

1. `setup_guard` is a fixed VOLATILE SECURITY DEFINER function: set bounded local
   timeouts first, verify worker session identity/primary/durability/SERIALIZABLE,
   then conditionally UPDATE the permanent row using generation, secret, run,
   profile, expiry and expected checkpoint. Require exactly one row. Increment
   revision, open one phase bound to the current xid8, and install LOCAL context.
   Reject a second phase opening in the same xid8, including after checkpoint;
   last checkpoint transaction identity is part of this check.
   It must finish before discovery, lazy INSERT or state locks. It returns only
   bounded non-secret controls; validate its result before continuing.
2. Statement-level BEFORE guards on state INSERT/UPDATE and snapshot INSERT
   validate actual private control state and the transaction-bound context,
   conditionally touching the control row. Caller-set GUCs alone prove nothing.
   Row checks reject wrong field bounds/identities; AFTER-row tracking records
   only actual affected state IDs, max three. ON CONFLICT DO NOTHING must not
   count a rejected candidate as an inserted participant. Disallowed mutations
   have no grants and explicit rejecting guards where appropriate.
   Enforce phase counters of <=6 protected DML statements and <=6 affected rows
   for C/O, <=3/3 for F/R/H; a fourth distinct state always rejects. Read-only
   companion decisions still participate in full domain validation.
3. After all required per-state decisions, `checkpoint` verifies expected control
   revision/phase/xid, bounded complete manifest and actual participant identities,
   then CAS-updates intent/checkpoint and clears open phase state. The established
   domain predicates/CAS remain mandatory; checkpoint JSON is not a substitute.
   The existing final-authority SELECT returns the private guard's non-secret
   revision under the same snapshot. After it, derive the expected revision by
   adding2 per acknowledged single-row final DML (statement guard plus row tracker),
   zero for an unchanged-companion SELECT. Any unexpected count rejects; no extra
   revision lookup is hidden. Deferred completion also requires a sealed manifest
   covering actual touched identities and the appropriate phase transition.
4. A deferred control-row constraint trigger is queued on the transition from no
   open transaction to an open transaction, once per phase. At COMMIT/PREPARE it
   reads the **current** control row and requires the matching completed checkpoint
   and closed phase. It must not reject based on the earlier queued NEW tuple.
   Missing checkpoint rejects the transaction. Making constraints immediate early
   rejects an unfinished phase; it does not bypass validation. DML after checkpoint
   is denied because the phase is closed.

Functions use fixed parameterized SQL, schema-qualified objects, trusted search
paths ending in pg_temp, revoked PUBLIC EXECUTE and no dynamic SQL or broad
exception swallowing. A guard must not release its lock through savepoint/exception
recovery and then continue writing. Ordinary application paths use no savepoints.
Trigger disabling, replica-mode bypass, COPY, writable views, partitions, foreign
keys, side-effect functions and future tables must be reviewed as additional write
paths; an unguarded path blocks release. The current two nonpartitioned metadata
tables are the proposed initial scope.

These guards enforce execution authority and bounded phase closure, not every
C/O/F business predicate. A malicious worker holding the current private capability
is a compromised authorized principal; its semantic correctness is not established
by fencing. Trusted phase composition must still validate all untrusted inputs,
complete incident coverage and exact domain CAS before producing any receipt.

PostgreSQL documents [function security](https://www.postgresql.org/docs/16/sql-createfunction.html),
[privileges](https://www.postgresql.org/docs/16/ddl-priv.html),
[trigger execution](https://www.postgresql.org/docs/16/trigger-definition.html),
[deferred constraints](https://www.postgresql.org/docs/16/sql-createtrigger.html)
and [replica-mode trigger suppression](https://www.postgresql.org/docs/16/runtime-config-client.html#GUC-SESSION-REPLICATION-ROLE).
These support the design argument, not implementation verification.

## 4. Safety invariant, ordering and limitations

For protected effect transaction W carrying execution generation g, and successful
takeover T installing g'>g, require:

```text
ProtectedEffect(W) => W owns the fixed control-row lock through transaction end,
                     validates its private authority, and atomically changes
                     control revision/checkpoint with its protected effects.

Commit(T,g') => every old guarded effect that obtained that lock finished first;
               later attempts with old authority cannot commit protected effects.
```

If W gets the control lock first, T blocks until W commits, aborts or its prepared
transaction is resolved. A bounded wait can fail; T does not declare W aborted.
If T commits first, old guarded UPDATE returns no row or SERIALIZABLE rejects the
conflicting snapshot. W cannot use an old snapshot's generation comparison alone.
No missing state-row lock is needed to protect first insertion: the permanent row
exists and is locked before that INSERT.

A transaction begun before takeover **can commit after the replacement process
starts**. It can also commit later without protected effects. What cannot happen
under the invariant is an old-authority protected effect committing after T's
successful generation-changing COMMIT. T cannot overtake a protected lock holder.
This is lock/commit ordering, not forced rollback, exactly-once execution, physical
COMMIT deadlines or instantaneous process/callback/RPC cancellation.

Every protected committing phase changes control revision, including direct-DML
paths through mandatory guards. Consequently, an admission/phase SERIALIZABLE
snapshot established before a competing protected commit cannot silently use a
later control tuple with earlier domain facts: it must abort on the conflicting
control update. A fresh later invocation obtains its own snapshot. No same-run
retry or snapshot refresh is introduced. Lock order is control first, then the
complete sorted state set; unauthorized readers taking locks out of order can
cause bounded denial/deadlock, not justify skipping a guard.

Prepared protected transactions retain the control lock even after their backend
exits. They block takeover, including unknown admission COMMIT situations. No
per-role PREPARE revocation is assumed; normal driver policy excludes PREPARE,
while the safety proof covers an externally prepared guarded transaction. Never
automatically resolve prepared work. Source basis:
[locking](https://www.postgresql.org/docs/16/explicit-locking.html),
[isolation](https://www.postgresql.org/docs/16/transaction-iso.html),
[prepared transactions](https://www.postgresql.org/docs/16/sql-prepare-transaction.html).

Old workers can survive/reconnect outside any supervisor, but lack new secrets and
admission privilege. Old/forged context is rejected by the database. Workers must
not learn current secrets via control reads, errors, query literals, stats grants,
logs, pooled context or environment inheritance. Use bind parameters and sanitized
codes. Malicious owner/superuser credentials can bypass the boundary and are not
claimed fenced. Stale workers may still consume resources or hold read locks;
physical containment remains an optional separate cost/availability control.

The argument assumes one authoritative durable writable PostgreSQL primary and
verified cutover. It does not cover two writable primaries, restoring an old
database while old credentials remain active, or legacy unguarded transactions.
Canonical ingestion/direct fact edits remain subject to B0's manual quiescent
window; metadata guards do not silently coordinate those writers.

## 5. Intent/checkpoint and recovery semantics

| Current condition / operation                   | Atomic next state or denial                                                                                                                                                                         |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Verified bootstrap CLOSED / new ACQUIRE or HOLD | Admission S records fresh bounded INTENT, owner/profile, secret and incremented execution generation. No domain mutation or acquisition in S.                                                       |
| INTENT / acknowledged C                         | Complete discovery/locks/claim and checkpoint commit together; seal actual participant manifest, mark CLAIMED. Only known C plus valid callback authorizes later acquisition.                       |
| CLAIMED / acknowledged O                        | Snapshot/pending state and checkpoint commit together, mark OBSERVED. It remains non-usable until separate F.                                                                                       |
| OBSERVED / acknowledged F                       | Full contributor validation/confirmation, cooldown and checkpoint commit together, mark CLOSED. No fabricated original receipt.                                                                     |
| Any live successful semantic boundary / H       | Only reviewed D4 transition, complete finite incident scope and one pre-reserved H; atomically hold all companions and close intent. No H after error/unknown.                                      |
| Unresolved prior intent / new S                 | Advance execution authority but preserve original intent, manifest and checkpoint; select RECOVERING only. Reject an ACQUIRE/REUSE/HOLD request that would overwrite unresolved intent.             |
| RECOVERING / R then possibly F                  | Existing bounded B0 adoption/restoration/interpretation, full scope and atomic checkpoint. Preserve original producer/ordinal/provenance and cooldown; enforce state-lease rules. No new claim/RPC. |
| Blocked, incomplete or inconsistent evidence    | DEFERRED or unchanged unresolved intent; stop. An unknown transaction cannot reliably persist its own failure marker, so correctness never depends on writing DEFERRED after that failure.          |
| Settled prior intent / REUSE S                  | Bind READ_ONLY authority. U does not mutate metadata/control. A later S may revoke that authority without claiming the earlier read returned; no write outcome needs U completion journaling.       |

Admission and all write phases require known COMMIT **and** validated callback
before onward admission. Unknown S COMMIT stops before any worker phase; do not
replay S with the same token or infer rollback. The next explicitly started
controller repeats target/advisory verification, locks current control state and
rotates to a new generation/secret. It may find S committed with no domain work,
an old phase committed, or an unresolved lock holder. Memory is not an oracle.

No previous claim versus abort is classified only after synchronization. Absent
claim with provisional intent and no C checkpoint establishes no committed C
effect once old guarded work is excluded. It cannot prove whether C was never
dispatched or rolled back. Call that NO_COMMITTED_C_EFFECT, not a fabricated abort.
Explicit rollback evidence may justify ABORTED. Committed claim/pending/confirmed
facts with matching content establish their durable effect despite lost delivery.
Conflicts, inaccessible evidence or an unresolved lock remain DEFERRED.

Control updates and all required domain effects share one transaction per phase.
Recovery cannot clear an intent/checkpoint independently of its required restoration,
holds or state CAS. An unrelated new batch cannot erase unfinished old context.
No executed acquisition pass is refunded, fourth pass created, snapshot relabelled,
or closed ordinal backfilled. R+ACQUIRE stays a separate-invocation decision.

For U, retain READ COMMITTED + READ ONLY and one full domain SELECT at B_read.
Include a fixed STABLE read-authority function in that same SELECT, validating
generation/secret/run/profile and expiry against the same statement snapshot.
Use statement_timestamp() at B_read for that expiry predicate, not a changing
clock_timestamp() inside a function promised STABLE.
It returns only bounded validity controls, never the secret or general control row.
A newer authority committed before B_read vetoes; a takeover after B_read does
not retroactively change the historical read. Never introduce a separate earlier
authority SELECT or VOLATILE authority lookup with a different command snapshot.
[Function snapshot rules](https://www.postgresql.org/docs/16/xfunc-volatility.html),
[transaction modes](https://www.postgresql.org/docs/16/sql-set-transaction.html).

## 6. Proposed B0 and ADR decision changes

Propose a new ADR provisionally titled **Portable metadata execution fencing and
bounded recovery intent**. Its number/path is assigned only during separately
authorized ADR authoring; no ADR file is created or marked accepted here.

| Exact controlling location                                                                                          | Proposed change requiring approval                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/architecture/MP-007B-READ-ONCE-DESIGN.md`, section 6, Ownership, lock ordering and admission                  | Add permanent execution guard before lazy insertion/state locks, independent execution generation and privileged admission transaction. Retain dedicated advisory coordination, per-state fencing and no transaction spanning RPC.            |
| Same file, section 6, Unknown outcomes, bounded reconciliation and restart; section 13 restoration                  | Add durable bounded intent/checkpoint ownership and mandatory synchronization before absence interpretation; preserve all eight recovery scenarios, separate confirmation, lease/adoption predicates and original provenance.                 |
| Same file, section 7, Full RPC plan, admission and limits                                                           | Count S as a transaction attempt and replace one-G arithmetic with explicit new immutable profiles and revised fixed statements. Preserve 96/six and every time/byte/processing ceiling. No acquisition RPC change.                           |
| `docs/architecture/MP-007B2C-B-PERSISTENCE-DESIGN.md`, section 4 restart admission; closure D1; feasibility plan D1 | Explicitly replace physical producer/backend exclusion plus G with logical protected-effect exclusion plus durable admission. No zero-peer census requirement for already migrated guarded writers. Initial legacy cutover remains mandatory. |
| Persistence design section 10 and closure D5                                                                        | Review the 94/66/17/28 proposal and its functions/clock fusion, rather than silently amending 87/59/10/21 or accepting two participants. All figures remain unmeasured.                                                                       |
| Closure D7 and proposed U                                                                                           | Admit that startup now writes control state; retain read-only U and single-statement authority/projection semantics.                                                                                                                          |
| ADR-001                                                                                                             | Stack remains TypeScript/Prisma/PostgreSQL. New ADR must explicitly approve narrowly scoped control/guard functions and triggers as database invariants; no ORM replacement or service dependency.                                            |
| ADR-002 / ADR-003                                                                                                   | No relaxation: scope remains source agnostic, `(chainId,address)` canonical, parameterized untrusted inputs and provenance/fail-closed rules retained. No text changes are required merely for this proposal.                                 |
| ADR-004                                                                                                             | Universal bounds/accounting remain unchanged. New ADR documents bounded control state/server work, trusted admission credentials and no automatic restart/scheduler. No later ingestion stage or per-RPC database telemetry.                  |

B0's historical-observation policy is preserved; the stronger physical-exclusion
D1 introduced by later proposed designs is not an already implemented portable
guarantee. If that physical contract remains mandatory, this proposal is not a
replacement. Use separately proved supervisor/maintenance exclusion in addition
to database fencing, with platform-specific deployment controls. No accepted
decision is changed by the existence or publication of this assessment.

## 7. SQL plans and exact reservation arithmetic

All counts below are maximum-size **proposed statement plans**, not measurements.
Count each pg delegation, including implicit BEGIN/SET/COMMIT, separately from
server-internal function/trigger work. No semicolon batching, retries, refunds,
provider rotation or extra metadata attempt is hidden.

### Baseline and conservative portable plan

Historical write productive count: `P = 8 + 3N + K + 2S`, where N<=3 is the complete
participant set, K<=N lazy C creations and S<=N new O snapshots. At N=3:
C20, O23, F/R/H17, U6. Add one health and reserve one rollback per attempt.
Old profiles add two startup controls, identity and G: ACQUIRE87 / RECOVER59 /
REUSE10 / HOLD21, with success delegated 65 / 38 / 9 / 20 respectively.

New admission S has these six productive dispatches, on the direct admission
session: BEGIN; SERIALIZABLE SET; timeout/identity setup; fixed control lock/read
function; conditional rotate/intent function; COMMIT. Add health1 and rollback1:
**S reserves8, delegates7 on success, consumes1 transaction attempt.** Invocation
identity/advisory acquisition I remains a separate dispatch: startup reserves9,
delegates8. No worker pool is created before acknowledged S.

The conservative plan adds a separate phase guard and a checkpoint to each write
slot: `P+2`, health1, rollback1. Thus:

```text
ACQUIRE: 1+8+(20+2+2)+(23+2+2)+(17+2+2)+(17+2+2) = 102 reserved
         1+7+(20+2+1)+(23+2+1)+(17+2+1) = 77 delegated, C/O/F
RECOVER: 1+8+3*(17+2+2) = 72 reserved; 1+7+2*(17+2+1) = 48 delegated, R/F
REUSE:   1+8+(6+2) = 17 reserved; 1+7+(6+1) = 15 delegated
HOLD:    1+8+(17+2+2) = 30 reserved; 1+7+(17+2+1) = 28 delegated
```

**102 is NO-GO.** No two-participant cap or increased ceiling is adopted.

### Recommended two statement combinations, preserving all three participants

SG and CP below name statement combinations, not the historical startup census G.

**SG: setup plus guard.** Replace the existing timeout/identity SELECT and added
guard SELECT with one fixed `setup_guard` call. Its ordered function body must set
timeouts before waiting, validate identity, perform the guarded control UPDATE and
install LOCAL context. It is mandatory, VOLATILE, non-inlined and fully awaited;
never rely on SELECT-list evaluation order or an unconsumed expression. Body
discovery cannot start before bounded controls are checked. Saves1 per write slot.

**CP: post-lock clock plus projection.** After awaiting **all** deterministic state
locks, dispatch one bounded authoritative projection returning a clock_timestamp
control and all original source/history/exclusion results. Always return a summary,
including overflow/empty/denial cases. Both operations occur after all locks; their
relative SELECT-expression order is not an authority prerequisite. Retain final
DB-clock CAS predicates. Do not substitute the preparation projection's earlier
statement_timestamp. Existing batch-control bytes must include the clock scalar;
there is no new result-size allowance. Saves1 per write slot.

Recommended order: BEGIN, isolation, setup_guard, discovery, K lazy inserts,
N winner resolutions, N sorted locks, combined clock/projection, 2S snapshot
insert/comparison statements, final authority SELECT, N per-state decisions,
checkpoint, COMMIT. The constant is again8: **P stays `8+3N+K+2S`**, now including
the execution guard and checkpoint. No state lock, winner check, snapshot comparison,
final predicate or companion decision is removed.

| Three-participant candidate                                                           | ACQUIRE reserved / C-O-F delegated | RECOVER reserved / R-F delegated | REUSE reserved / delegated | HOLD reserved / delegated |
| ------------------------------------------------------------------------------------- | ---------------------------------: | -------------------------------: | -------------------------: | ------------------------: |
| Historical identity+G proposal, no portable control                                   |                            87 / 65 |                          59 / 38 |                     10 / 9 |                   21 / 20 |
| Conservative separate guard/checkpoint                                                |                           102 / 77 |                          72 / 48 |                    17 / 15 |                   30 / 28 |
| SG only                                                                               |                            98 / 74 |                          69 / 46 |                    17 / 15 |                   29 / 27 |
| CP only                                                                               |                            98 / 74 |                          69 / 46 |                    17 / 15 |                   29 / 27 |
| **SG+CP recommended for proof**                                                       |                        **94 / 71** |                      **66 / 44** |                **17 / 15** |               **28 / 26** |
| Checkpoint combined with last CAS only, conditional alternative                       |                            98 / 74 |                          69 / 46 |                    17 / 15 |                   29 / 27 |
| SG plus last-CAS/checkpoint capsule, conditional alternative                          |                            94 / 71 |                          66 / 44 |                    17 / 15 |                   28 / 26 |
| Set-based final decisions replacing three calls by one, conditional alternative       |                            94 / 71 |                          66 / 44 |                    17 / 15 |                   28 / 26 |
| Admission folded into first write, hypothetical shared-boundary count; rejected below |                            96 / 72 |                          66 / 43 |                    17 / 15 |                   24 / 23 |

The first four and SG+CP rows have identical domain scope and transaction boundaries.
For the conditional last-CAS capsule, a fixed function must perform the last exact
CAS/unchanged decision and checkpoint sequentially, require its result and preserve
the previous two decisions and all final predicates. Set-based decisions must
account for every changed **and unchanged** companion with exact per-member results;
aggregate rowcount or partial success is insufficient. Neither alternative is
selected: they move more domain semantics into new SQL than SG+CP does.

The hypothetical folded-admission row removes four duplicated productive commands
(BEGIN/isolation/setup/COMMIT), one health and one rollback reservation: subtract6
reserved and5 delegated from the conservative profile's first write. It loses
separate durable preclaim intent and mixes admission/worker session and credential
boundaries. The present dedicated-owner/transaction-PID distinction also prevents
assuming that merge is available. **Its apparent 96 is not an admissible plan**;
no privilege or durability change is approved to obtain it. Merging O/F is also
rejected: B0 requires separate pending persistence and confirmation, so there is
no valid combined O/F plan to budget under B0.

Other alleged redundancies are not proven redundant. A pre-lock discovery is not
a winner resolution; a snapshot hash is not exact bytes; a state CAS is not complete
incident authority. Keep these statements unless an independently reviewed fixed
replacement preserves their exact guarantees. No blanket batch function hides
an unbounded protocol or permits arbitrary SQL.

### Selected fixed profiles, branches and scope splitting

```text
S: productive6 + health1 + rollback1 = 8; I = 1
C: productive20 + health1 + rollback1 = 22
O: productive23 + health1 + rollback1 = 25
F/R/H: productive17 + health1 + rollback1 = 19
U: productive6 + health1 + rollback1 = 8

ACQUIRE = I1+S8+C22+O25+F19+H19 = 94; attempts5
RECOVER = I1+S8+R19+F19+H19     = 66; attempts4
REUSE   = I1+S8+U8              = 17; attempts2
HOLD    = I1+S8+H19             = 28; attempts2
```

These proposed profiles reserve startup rollback, terminal H and every planned
attempt before connecting. No unused slot is a retry. With successful S, I+S
delegates8; C/O/F/R/H delegate21/24/18/18/18; U delegates7.

| Successful selected branch                            |  Exact delegated SQL |
| ----------------------------------------------------- | -------------------: |
| C/O/F                                                 |      8+21+24+18 = 71 |
| C/H                                                   |         8+21+18 = 47 |
| C/O/H                                                 |      8+21+24+18 = 71 |
| C/O/F/H, only independently justified active incident |   8+21+24+18+18 = 89 |
| R only                                                |            8+18 = 26 |
| R/F or R/H                                            |         8+18+18 = 44 |
| R/F/H, only independently justified active incident   |      8+18+18+18 = 62 |
| U / standalone H                                      | 8+7 = 15 / 8+18 = 26 |

Failure delegates the actual prefix only, plus at most the permitted reserved
rollback; log attempted/denied/delegated/acknowledged/rejected/unresolved separately.
Unknown S may delegate at most I1+health1+productive6=8 before stopping; its
rollback reservation is not another productive chance. A stopped owner never
enters H. Count guard/constraint rejection and COMMIT uncertainty without refunds.

Old combined recovery/acquisition106 remains forbidden. Under SG+CP its analogue
is `1+8+19+22+25+19+19=113`, attempts6: SQL still forbids it. Adding U to selected
ACQUIRE gives102 and also violates the shared claim allocation. No combined path.

Separate **independent** requests only if complete incident coverage proves their
atomic participant sets are disjoint and independently authoritative. At general N,
selected ACQUIRE reserves `49+15N`, delegates `35+12N`: N1=64/47, N2=79/59, N3=94/71.
Three separate N1 invocations total192/141, not a cheaper three-state operation;
N1+N2 totals143/106. Each needs its own explicit invocation authorization and bounds.
An atomic three-member companion set always remains one N3 transaction. No new
two-member product limit, silent task splitting or unattended scheduling is proposed.

## 8. Server work, time, bytes and measurement gates

A client function call is one dispatch, not zero work. The selected plan must
publish both its fixed client trace and bounded internal SQL/trigger plan:

| New server work                | Proposed upper-bound specimen, to verify                                                                                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| setup_guard                    | Four internal commands: timeout config; identity checks; guarded control UPDATE/open phase; LOCAL context. No loop over database scope.                                        |
| Statement DML guard            | One private guarded UPDATE per protected DML statement. Max6 DML statements in C/O, max3 in F/R/H at N3.                                                                       |
| AFTER-row tracking             | One bounded control UPDATE per affected domain row. Max6 in C/O, max3 in F/R/H; no event for a DO NOTHING non-insertion. Max3 distinct state IDs, overflow rejects.            |
| checkpoint                     | One bounded participant-identity SELECT (<=3 states, no payload history) and one CAS UPDATE. Full domain/incident validation stays in the counted projection/final predicates. |
| Deferred completion constraint | One queued opening event and one current-control SELECT per phase. Guard/row touches must not queue another event. Missing/wrong checkpoint rejects COMMIT/PREPARE.            |
| Admission functions            | One control lock/read and one conditional control UPDATE, with fixed advisory/role predicates. No unbounded run-history scan or hidden domain recovery.                        |

Also count one internal SELECT for the non-secret revision function within the
final-authority SELECT, and one private SELECT for U's STABLE read-authority check.
These do not add client dispatches and are not omitted server work.

Thus incremental worker-side internal commands are bounded by `4+D+E+2+1+1`,
D/E<=6 for C/O (<=20), <=3 for F/R/H (<=14). Control UPDATEs per phase are
`1+D+E+1`: <=14 for C/O, <=8 for F/R/H. Worst reserved ACQUIRE C/O/F/H plus admission
is45 increments; RECOVER25, HOLD9, REUSE1. The 64-increment admission headroom
includes these cases without changing domain generations/counters. Actual trigger
plans, FK work, tuple churn, WAL, lock waits and constraint dispatch must be traced
or measured; additional work invalidates these specimens until re-accounted.

Keep original byte caps, <=3 states / <=9 snapshots and projection charge
1,740,800 bytes; control/clock fields must fit existing control allowance, not an
added envelope. Worker read functions return no raw private control state.

Keep SQL96, attempts6, ordinary20,000 ms, terminal5,000 ms, claim3,000 ms,
O/F/R4,000 ms, setup+cleanup2,000 ms, shared processing3,000 ms, pool ceilings and
controller210,000 ms. S belongs to setup: <=1,500 ms with >=500 ms teardown retained;
propose its blocking control operation <=500 ms inside that setup, never an extra
window. Its six statements, health, connection and validation must all fit.
Every phase includes health, checkout, functions, locks, domain SQL, COMMIT and
disposal. No CPU/time grant arises from dispatch savings.

The existing corrected teardown/shared processing requirements remain mandatory.
Charge setup once, retain cumulative cleanup capacity after expired setup, and
meter all mapping/parsing/validation/receipt/result work across phases. For the
selected profiles, conservative ordinary sums remain16,000/13,000/8,000/5,000 ms;
S occupies the existing setup allocation, not a second R/claim window. Client
processing is elapsed synchronous allocation; PostgreSQL CPU is measured separately
and its wait/execution is included in phase time. No timeout promises physical
COMMIT cancellation. Bounds exhaustion means safe stop and honest overrun reporting.

**Three-participant verdict:** arithmetic fits at94 with only2 SQL slots spare.
This is not D1/D5 operational feasibility. Uncounted init/reset/checkpoint SQL,
another required phase query or measured latency/processing failure can invalidate
the candidate. No runtime borrowing or cap increase is authorized to rescue it.

## 9. Legacy cutover and operational failure boundary

Before any production use, separately approve an operator cutover that establishes
no old unguarded transaction or prepared effect remains, changes legacy grants,
creates the fixed row and installs guards/privileges transactionally. Already
delegated unfenced effects cannot be retroactively protected by a new trigger.
Inventory canonical/metadata/admin tools, Prisma Studio, scheduled jobs and every
credential route; no unknown ordinary writer is accepted. Preserve a database
identity/version record outside worker choice; do not infer isolation from a name.

Use existing migrations only on a newly inspected disposable fixture for proof.
A future real migration must preserve all domain records, checks and indexes.
Post-install checks must prove the private row and roles, all protected paths,
denied old credentials and prepared-work disposition before first admission.
Do not auto-create a missing control row, reset generations on restore, disable
guards to roll back, or let a pooled runtime connection become the direct owner.
If recovery or rollback cannot preserve enforcement, leave metadata disabled.

Prepared cleanup, backend signaling and operator termination are exceptional
privileges, never a normal startup fallback. No perpetual lock poll or scheduler.
Logical fencing protects committed effects; a supervisor may additionally contain
CPU/RPC spend. If physical exclusion is retained as policy, its independent
cross-platform maintenance proof is another gate, not a property of this row.

## 10. Minimal portable proof proposal

Only after separate approval: add one fixture control table, one probe table,
private role/function/guard specimens and a test-only finite controller. Initially
exercise one participant, then all three and maximum bounded payloads. No production
C/O/F implementation, receipt issuer, source acquisition, schema migration or
product export belongs in the proof. Probe success is never full protocol success.

Proposed files, not created here: `packages/db/test/metadataPortableD1Support.ts`,
`metadataPortableD1.unit.test.ts`, `metadataPortableD1.safe.d1.ts`,
`metadataPortableD1.process.d1.ts`, `metadataPortableD1.prepared.d1.ts`,
`metadataPortableD1Child.ts`, `runMetadataPortableD1.ts`, and
`packages/db/vitest.portable-d1.config.ts`. Private fixture SQL belongs in support;
no new production SQL/function exports. Use a separate explicit launcher and group
selection, outside current `*.postgres.test.ts` discovery. Do not modify default CI
to run disruptive cases automatically.

Reuse pinned image/container inspection, unique tmpfs database and sanitized
explicit connections from the existing provider. Workers receive restricted roles,
not its bootstrap user. Run identical database schedules from Windows and Linux,
then from Docker workers; Docker is an optional test dependency, not required
product development infrastructure. An alternative native target requires equally
strong ownership/isolation checks. Never accept an arbitrary DATABASE_URL.

All cases need IPC/server-state barriers, exact statement IDs and finite limits;
no arbitrary sleep or probabilistic race proves ordering. Default <=3 s and20
observations per barrier, <=10 s per case, <=120 s work /240 s launcher, <=8 actors /
connections, <=256 fixture dispatches per case including64 reserved cleanup, <=1
prepared transaction and <=1 MiB evidence per selected batch. Split test batches,
not atomic participant sets. Product-style summaries retain existing byte/event
limits. Actively end owned requests on deadlines; record failure before cleanup.

| Proof ID | Deterministic schedule / required evidence                                                                                                                                                                                                        |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PD1-01   | Old guarded transaction holds control then invisible INSERT; independent observer confirms invisibility and lock. Replacement cannot finish S until old completion, or safely times out.                                                          |
| PD1-02   | Takeover commits first; release an old worker paused before its guard, including stale reconnect. Its guarded mutation affects no metadata and aborts/denies.                                                                                     |
| PD1-03   | Real claim-like probe COMMIT completes, delivery withheld; discard memory. New generation reads exact committed probe/checkpoint, never reinserts or reconstructs a semantic receipt.                                                             |
| PD1-04   | Lose admission COMMIT delivery before any worker handoff; zero phase SQL. Restart reads current intent under lock and rotates authority without replaying S or claiming an abort.                                                                 |
| PD1-05   | Old process survives outside launcher, closes/reopens its SQL connection and submits direct bound DML. Wrong generation/secret, missing context and forged GUCs all deny. Admission functions are privilege-denied.                               |
| PD1-06   | Wrong target/run/profile/phase, guessed current generation, stale/private-secret mismatch and cross-intent reuse fail. Verify secrets absent from logs/errors/public projections.                                                                 |
| PD1-07   | SERIALIZABLE snapshot established before competing control/domain commit. Lock/update must return40001 or deny; no stale projection, auto-retry or partial checkpoint. Include a phase that would otherwise only lock an unchanged control tuple. |
| PD1-08   | Real guarded PREPARE with checkpoint complete retains control lock after backend exit; S defers. Resolve only exact owned GID under separate authorization, then fresh admission. Missing support is INCONCLUSIVE, not PASS.                      |
| PD1-09   | Three participants, last CAS fails: all domain changes, sealed manifest, tracking and checkpoint roll back. Success commits complete scope atomically. A fourth companion causes denial, never splitting/truncation.                              |
| PD1-10   | Skip checkpoint, attempt DML afterward, manipulate constraint timing/savepoints or retain dirty pooled context. Commit/guard denies; socket disposal and backend completion remain separate observations.                                         |
| PD1-11   | Verify SG function's actual ordered timeout/identity/guard trace and CP's clock after all state locks. Delay lock/projection across expiry; final DB-clock CAS denies as required. No SELECT-list-order assumption.                               |
| PD1-12   | Exact selected I/S/C/O/F/H and R/F/H specimen dispatch totals; 97th dispatch, seventh attempt, duplicate setup/phase and hidden SQL fail. Dummy SQL does not stand in for missing predicates.                                                     |
| PD1-13   | Exhaust setup, cleanup, cumulative processing, byte bounds and phase/controller deadlines. Late S/phase callback cannot reopen; unknown COMMIT retains charges.                                                                                   |
| PD1-14   | U authority and projection at one B_read: takeover committed before SELECT vetoes; takeover after snapshot does not alter its historical basis. U emits no control/domain DML or forged completion checkpoint.                                    |
| PD1-15   | Three finite fresh processes lose all invocation memory at different boundaries on the same target. Intent/provenance survives; no epoch/ordinal refund or acquisition in RECOVER. Process faults require separate approval.                      |
| PD1-16   | Legacy raw credential, trigger disable/replica mode, role inheritance, schema shadow, COPY and alternate write path probes deny. Unknown privileged bypass blocks release.                                                                        |
| PD1-17   | Missing/corrupt row, unsupported schema, numeric headroom exhaustion, unavailable permissions or prepared census needed for cutover fail closed. Never create a replacement scope.                                                                |
| PD1-18   | Primitive maximum internal command/trigger-event counts, row bytes, WAL/CPU/latency and cleanup reconcile with section8; no dormant loop or additional per-RPC record.                                                                            |

The existing Windows D1-01–D1-12 matrix is preserved in its historical file; these
portable cases replace its proposed authority oracle only after approval. All
earlier A01–A30/E01–E08 obligations remain. Real PostgreSQL semantics, fake-clock
boundary checks, process faults, prepared work and full-protocol evidence must be
reported separately. Full-protocol feasibility cannot pass on probe SQL alone.

PASS requires every applicable invariant, deterministic schedule, exact trace,
restriction and unchanged limit. Observed false admission/partial atomicity/bypass
is FAIL. Missing server barrier/permissions/platform support, ambiguous cleanup or
incomplete evidence is INCONCLUSIVE. A budget overrun is a failed candidate gate,
not permission to increase the cap. Both FAIL and INCONCLUSIVE block onward D1/D5.

## 11. PR disposition, approval register and verdict

Recommend a separately authorized action to return PR #36 to Draft and supersede
its primary Windows authority with a reviewed portable ADR/design and proof plan.
Preserve its original matrix, three-dispatch discrepancy and namespace finding as
historical evidence; do not claim the resolved thread verifies exclusion. No PR
update, comment, resolution change, merge or replacement PR was made by the initial
assessment. The later documentation-only publication authorization is recorded in
section 13.

| Approval gate                                                                                      | Current assessment                                                                            |
| -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Revised physical-versus-logical D1 contract and new ADR                                            | Proposed only; existing physical contract remains until explicitly superseded.                |
| Exact control schema, role split, trusted admission credential lifecycle and guard/constraint code | Proposed, not implemented or security verified.                                               |
| SG+CP fixed statements, complete predicates and profiles94/66/17/28                                | Arithmetic GO for focused review/proof design; no approved executable plan or measurement.    |
| Full three-participant incident/atomic scope                                                       | Retained. No two-participant cap or split of companions accepted.                             |
| Portable isolated proof implementation                                                             | Separate explicit authorization needed. No production C/O/F or owner/driver changes inferred. |
| Disposable writes / process faults / prepared work / signaling or server faults                    | Separate execution permissions; none granted here.                                            |
| Legacy deployment cutover and hosted role/migration permissions                                    | Separate operator plan and approval; Neon/staging untouched.                                  |
| D2/D3/D4/D7, production assurance and D5 full-protocol acceptance                                  | Unchanged unresolved gates.                                                                   |

**GO:** review this proposed portable revision and the 94-dispatch full-scope proof
candidate. **NO-GO:** operational D1, B2C-B implementation, code/schema edits,
database/fault execution, staging, RPC, deployment or publication under the initial
assessment. Section 13 authorizes only subsequent documentation delivery.
If either statement combination fails its proof or time/resource measurement, do
not silently revert to102, reduce scope or change limits; return to design review.

## 12. Documentation change report and validation scope

| Exact path                                            | Change type | What changed and why                                                                                                                                                                                                                                                                                                |
| ----------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/architecture/MP-007B2C-B-PORTABLE-D1-DESIGN.md` | Added       | Proposed portable control schema/authority/recovery proof, explicit B0/ADR amendments, full-scope SQL alternatives and94/66/17/28 arithmetic, internal resource ledger, cutover/proof/approval gates and historical PR status, to close design questions for review without implementing or approving the protocol. |

At the initial assessment, only this Markdown document was added, uncommitted.
Previous documents, accepted
ADRs, tasks, repository instructions, Skills, source, schema/migrations and PR #36
are unchanged. Validation is documentation formatting, local links/fragments,
independent arithmetic, required-case coverage, whitespace and scope/historical
consistency only. Application lint/typecheck/test/build and database/fault tests
are not run under this design-only authorization. Results are reported separately;
documentation checks do not verify D1 or measure D5.

Initial assessment validation passed: changed-file Prettier; all15 local links (no
fragment links); PD1-01 through PD1-18 exactly once; independent arithmetic for
all9 candidate rows, selected branches, rejected combinations, bounded scope
splitting, internal command/revision counts and the8,192-byte control bound;
20 required safety-topic assertions; whitespace and one-file scope checks.
Tracked/index diff is empty, HEAD is unchanged, and the prior D1-01–D1-12 matrix
remains intact. These are offline specification checks, not runtime measurements.

## 13. Documentation-only design review delivery — 2026-10-25

Subsequent user authorization permits committing and pushing only this document
and opening a Draft PR targeting main. It does not approve the architecture or
permit implementation, schema changes, database/fault tests, staging access or
merge. The initial assessment history above remains a record of that earlier pass.

Fetched `origin/main` again on 2026-10-25; it remains
`fdd2d5e8345629f531d503b91f9e9e9ec1b1aad4`. The publication branch
`docs/mp-007b2c-b-portable-d1-design` starts at that verified commit and preserves
the existing local proposal. PR #36 remains open, non-Draft and unmerged at
`fa47e6e32cb562d3ce235a4f638c40ad497e4bef`. Its Windows-based primary authority
proposal is superseded by this portable candidate **pending architecture approval**;
the controlling physical D1 contract is not yet superseded. PR #36 is unchanged.
Its original twelve-case matrix, three-dispatch discrepancy and namespace finding
remain historical evidence. The Windows proposal link is pinned to its commit
because that file is absent from main and is outside this PR's scope.

The two combinations were checked statically against the actual source boundaries:

| Combination       | Existing implementation boundary                                                                                                                                                                                            | Design-review conclusion                                                                                                                                                                                                                                                                              |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SG                | `packages/db/src/metadataOperator.ts` awaits its timeout/identity SELECT inside the Prisma SERIALIZABLE callback, after implicit BEGIN/isolation and before `body(tx)`.                                                     | A fixed ordered setup/guard function can occupy that same position before discovery, insertion or locks. Preserve timeout-before-wait ordering and validate its returned controls before the body. The function and role split do not exist yet.                                                      |
| CP                | `apps/indexer/src/metadataTransactions.ts` awaits every sorted `FOR UPDATE` before a separate `clock_timestamp()` SELECT. `metadataProjection.ts` supplies an earlier preparation projection using `statement_timestamp()`. | A new complete authoritative projection may carry the post-lock clock at that awaited boundary. The preparation projection cannot be reused unchanged or counted as proof that the full C/O/F projection exists. Preserve final database-clock CAS checks.                                            |
| Driver accounting | `packages/db/src/metadataOperatorDriver.ts` accounts for each delegation, rejects semicolon batching and concurrent busy-session queries, and distinguishes the dedicated control session from transaction sessions.        | Each proposed combination is one parameterized SELECT, not concurrent statements or SQL batching. Admission still needs explicit future owner/driver support; its BEGIN/SET/COMMIT, health and rollback remain counted. Internal function/trigger commands remain charged separately under section 8. |

This validates placement and accounting assumptions for design review, not an
executable SQL plan, database security proof or measured feasibility. The exact
functions, projections, mandatory guards, deferred constraint and restricted roles
still require separate approval and proof. All 18 portable adversarial cases are
preserved without content changes. The four selected reserved/delegated profiles
remain **unmeasured estimates: ACQUIRE 94/71, RECOVER 66/44, REUSE 17/15, HOLD 28/26**.
Full three-participant atomicity and all existing ceilings remain mandatory.
**D1 operational clearance and B2C-B implementation remain NO-GO; D5 is unmeasured.**

The documentation change report in section 12 still describes the sole added file.
Delivery validation covers changed-file formatting, links on the main-based branch,
independent arithmetic, all 18 unchanged cases, historical consistency and exact
single-file scope. The initial 15-link count included the branch-local Windows
proposal; the publication has 14 local links and that pinned external link.
No application or database tests are part of this documentation-only delivery.

Delivery checks passed: changed-file Prettier, all 14 local links, no fragment
links, the unchanged content hash of all 18 portable cases, independent arithmetic
for all nine candidate rows and selected branches, internal-work/revision/byte
bounds, static SG/CP source boundaries and historical consistency. The rejected
folded-admission HOLD delegated count is corrected from 22 to 23: its conservative
28 minus five saved delegations equals 23. This does not alter the selected
profiles or make folded admission admissible. Scope checks confirm only this
Markdown file is proposed against verified main; accepted ADRs and PR #36 remain
unchanged. These checks establish documentation consistency, not operational proof.
