# MP-007 B2C-B — Operational feasibility proof plan D1/D5

Date: 2026-10-23. **PROPOSED PLAN — ASSESSMENT ONLY; EXECUTION NOT AUTHORIZED.**

**Verdict: D1 operational clearance is NO-GO on the current infrastructure. D5
separate profiles fit arithmetic only; operational SQL/time/processing feasibility
is unproved. B2C-B implementation remains NO-GO.** Recommend reviewing a D1-first,
test-only falsification proof. Do not start D5 implementation if D1 fails.

No architectural deviation is adopted. This plan implements no controller,
library change, schema change or experiment.
The permission for this pass covers inspection, Markdown and documentation checks.
Implementation, isolated database tests and disruptive tests need separate explicit
authorization. No accepted ADR or historical delivery record is amended.

## 1. Verified baseline and controlling evidence

`git fetch origin main` succeeded on 2026-10-23. Local `main`, fetched `origin/main`
and HEAD equal `bf452387907bd796999cd7bcbb6a7991714ccb72`, the supplied PR #34 merge.
The checkout was clean before this assessment. A per-command Git safe-directory
exception was used; global configuration was not changed. Fetch required sandbox
escalation to write `.git/FETCH_HEAD` and succeeded without approval rejection.
The GitHub connector independently confirmed:

| PR                                                                              | Merged at UTC       | Merge SHA                                  |
| ------------------------------------------------------------------------------- | ------------------- | ------------------------------------------ |
| [#33: persistence design](https://github.com/piotrsitarz/Market-Pigeon/pull/33) | 2026-10-23 16:59:32 | `c6978ae615f7b1bb28dd5d4f4b0f1aa157c4fddc` |
| [#34: design closure](https://github.com/piotrsitarz/Market-Pigeon/pull/34)     | 2026-10-23 18:14:08 | `bf452387907bd796999cd7bcbb6a7991714ccb72` |

Merge is documentation delivery, not approval of the pending D1–D7 decisions.
Market Pigeon remains memecoin-first and Robinhood-Chain-wide; Pons V2 is its first
source adapter. Canonical asset identity remains `(chainId, tokenAddress)`; synthetic
proof fixtures use chain 4663. There is no real acquisition RPC in this plan.

Controlling repository references inspected:

- [PRODUCT](../../PRODUCT.md), [ROADMAP](../../ROADMAP.md),
  [MP-007](../../tasks/MP-007.md), [NEXT](../../tasks/NEXT.md),
  [ADR-001](ADR-001-STACK.md), [ADR-002](ADR-002-SOURCE-ADAPTERS.md),
  [ADR-003](ADR-003-UNTRUSTED-ONCHAIN-DATA.md),
  [ADR-004](ADR-004-OBSERVABILITY-AND-COST-CONTROLS.md).
- [B0](MP-007B-READ-ONCE-DESIGN.md),
  [B2 readiness](MP-007B2-IMPLEMENTATION-READINESS.md),
  [B2B-B ownership](MP-007B2B-B-CONNECTION-OWNERSHIP.md),
  [B2B-C fencing](MP-007B2B-C-STATE-FENCING.md),
  [B2C-A projections](MP-007B2C-A-PERSISTED-PROJECTIONS.md),
  [persistence proposal](MP-007B2C-B-PERSISTENCE-DESIGN.md),
  [D1–D7 closure and corrections](MP-007B2C-B-DESIGN-CLOSURE.md),
  [runtime research](../research/MP-007A.1-RUNTIME-FAMILY-AND-METADATA.md),
  [staging runbook](../operations/STAGING.md).

The closure's invariants, A01–A30, E01–E08 and four-finding corrections remain
required for eventual protocol acceptance. The focused cases below supplement them.
No scoped result below can discharge a broader acceptance group.

## 2. Actual implementation and measurement limits

| Evidence                                                                                                                                                                                                           | Implemented behavior                                                                                                                        | Missing for this proof/protocol                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Owner](../../packages/db/src/metadataOperator.ts)                                                                                                                                                                 | Dedicated advisory session, transaction health check, irreversible stop, separate transaction outcome and local cleanup, SERIALIZABLE setup | No supervisor capability, G, U, semantic receipts or terminal skip. Startup failure cleanup can inherit an expired acquisition deadline. `validate()` covers only explicit synchronous callbacks.                             |
| [Driver](../../packages/db/src/metadataOperatorDriver.ts)                                                                                                                                                          | Public pg checkout/query guards, busy rejection, pipeline disabled, max-one pool, maxUses=1, bounded trace and disposal                     | Pool constructed immediately. Only identity/health controls and SERIALIZABLE SET accepted. Body classification is broad; no immutable statement/receipt policy or read-only automaton.                                        |
| [Budget](../../packages/db/src/metadataOperatorBudget.ts)                                                                                                                                                          | Frozen sequential plans; six attempts/96 SQL; phase accounting and one startup control                                                      | No second startup control, branch burn/terminal admission, complete processing meter or corrected distinct startup/teardown ledger.                                                                                           |
| [State transactions](../../apps/indexer/src/metadataTransactions.ts)                                                                                                                                               | Natural-key winner resolution, deterministic state locks, DB-clock fencing, invalidation CAS                                                | State-only scope; lock query uses `SELECT *`. No durable C/O/F/R/H protocol or complete incident census. Existing primitive CAS is not the future complete final CAS.                                                         |
| [Projection](../../apps/indexer/src/metadataProjection.ts), [preparation](../../apps/indexer/src/metadataPreparation.ts), [resolution](../../apps/indexer/src/metadataResolution.ts)                               | Bounded fixed historical SELECT, supported exclusions, detached pure resolution; execution/publication/production authority false           | SERIALIZABLE setup may establish an earlier snapshot. Requested assets do not prove complete incident membership. No authoritative REUSE path.                                                                                |
| [Schema](../../packages/db/prisma/schema.prisma), [metadata migration](../../packages/db/prisma/migrations/20261018110000_mp007b2a_metadata_foundation/migration.sql)                                              | Two metadata models, identity/slot uniqueness, row-local checks, provenance, cooldown                                                       | No durable invocation journal, global revocation registry or external-producer exclusion. Constraints cannot prove absence of old invisible effects.                                                                          |
| [Launcher](../../packages/db/test/runPostgres.ts), [harness](../../packages/db/test/postgresHarness.ts), [process containment](../../packages/db/test/ownedProcess.ts)                                             | Verified disposable PostgreSQL 16 target, sanitized environment, owned process tree, bounded fixture lifecycle                              | Test containment only. The fixture observer connects to the target and would veto G. Loopback/random credentials and process-group membership do not establish universal production exclusion or supervisor-death continuity. |
| [Dispatch tests](../../packages/db/test/metadataDispatch.postgres.test.ts), [fault tests](../../packages/db/test/metadataFaults.postgres.test.ts), [fault instrumentation](../../packages/db/test/driverFaults.ts) | Real SQL plus public-seam delay/lost-ack tests, independent persisted observation, checkout and SQLSTATE characterization                   | Synthetic delivery faults are not physical COMMIT stalls or server crashes; no full protocol/process receipt proof. Existing 500 ms acknowledgment-test admission risk remains.                                               |

Installed source inspected: Prisma client/adapter 7.10.0 and pg 8.23.0. Adapter
`startTransaction` awaits checkout, BEGIN and a separate isolation SET.
`PgTransaction.commit/rollback` release the client; that code alone does not show
the engine's full COMMIT/ROLLBACK trace. Savepoint methods exist, but are not an
allowance to use them. Adapter argument/result mapping occurs outside explicit
owner validation. pg queues submissions internally; normal successful completion
settles through ReadyForQuery, whereas errors may settle earlier.

The [versioned Prisma v7 reference](https://www.prisma.io/docs/orm/v7/prisma-client/queries/transactions)
documents interactive isolation/maxWait/timeout options. Context7 returned a newer,
different `db.transaction` API; it is inapplicable to this installed stack. Neither
reference proves physical COMMIT cancellation or exact future dispatch counts.
No package upgrade is proposed.

### Evidence classes must remain separate

| Class                                                     | Available evidence / permitted claim                                                                                                                 |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Arithmetic                                                | Proposed templates and reservations below; no timing or semantic guarantee                                                                           |
| Retained B2B/B2C-A measurements                           | Existing primitive results only; not rerun here                                                                                                      |
| Possible with unchanged baseline after test authorization | Characterize existing owner/driver traces, checkout/timeout/outcomes and historical projections; raw pg census/isolation experiments in tests        |
| Requires isolated proof harness                           | Supervisor/restart/census experiments; exact candidate SQL plans, deadline-policy checks and bounded SQL specimens                                   |
| Requires narrow actual library changes                    | Authentic owner G/lazy pool, dispatch policy, U mode, terminal graph and cumulative ledgers under real Prisma dispatch                               |
| Requires complete protocol                                | Genuine C→O→F or R-adoption→F receipts, full incident membership/authority, all branch predicates, complete path time/CPU/bytes and crash acceptance |

Retained results: B2B-C three existing/lazy rows measured 16/19 delegated and
17/20 reserved; B2C-A preparation measured 7 delegated/8 reserved. Corrected
B2C-A three-state/nine-snapshot projection charged 109,299 bytes; its maximum
semantic UTF-8 fixture charged 184,269 bytes, with local claim 220.99 ms,
processing 183.36 ms and setup/cleanup 18.93 ms. Claim already includes processing.
These are historical samples for different work, not maximum latency, wire size,
peak memory, D1 evidence or a complete D5 result.

## 3. D1 verdict, authority and smallest alternative

**Current infrastructure: NO-GO.** There is no concrete production component
that retains authority over all target producers, connection admission and their
restart paths. `runOwnedNode` contains test descendants; it cannot fence another
host, credential holder, Prisma Studio, scheduled job or direct editor. The
advisory lock is cooperative and its session can disappear independently of an
old transaction backend. An absent state row, expired lease, process exit or
lost in-memory `priorMutation` cannot fill this gap.

### Proposed candidate boundary, not an installed supervisor

The smallest candidate is a **dedicated, operator-established maintenance boundary**
with a retained OS/service-manager authority outside the finite controller. Before
controller entry it must close every producer launch/reconnect route except the
selected owner, own all worker trees and the endpoint/credential distribution,
and keep that exclusion until admitted work and teardown finish. Existing
connections may still have in-flight SQL: G must account for them independently.
Exclusion blocks future dispatch/reconnection; it does not retroactively cancel
already delegated work.

For the proof, a test-only target provider and independently owned containment
boundary act as the candidate supervisor. It must document the actual OS mechanism,
which process owns it, who can obtain credentials, endpoint access, scheduled
launches, and what survives the **outermost authority's death**. A Windows Job can
contain assigned descendants; it does not itself exclude other credential users.
A Unix process group is not automatically killed on parent death. Reusing either
helper without the missing endpoint/launch boundary is a failing experiment.

The candidate is eligible only on an exclusively controlled disposable target.
An independently enforced deny-by-default boundary must survive supervisor loss;
old descendants must be unable to dispatch or reconnect before any new supervisor
can reopen. If that cannot be demonstrated, leave the same database closed for
manual recovery. Killing an inner coordinator while a test parent retains authority
is only a controller-restart case, not supervisor-death proof. A fresh supervisor
must re-establish authority and census on the **same** preserved target; replacing
the database or trusting a prior capability is not restart evidence.

This can avoid an application schema migration or durable invocation journal
only if the external exclusion mechanism genuinely supplies that authority.
No such mechanism is verified now. A signed flag, PID file, application name,
caller boolean or serialized receipt is insufficient. If the operational provider
cannot be specified/proved, stop: keep metadata execution disabled. A separately
reviewed durable invocation/fencing journal plus enforced producer admission is
the next architectural alternative; a journal alone is also insufficient. No
journal, platform service, ACL change or new ADR is selected by this assessment.

### Exact clearance order and sufficient reopening evidence

1. Select immutable target/profile and start run/setup/processing accounting.
   Verify a pre-established retained producer/endpoint exclusion. Missing authority
   means zero connections and zero SQL; do not wait for a human inside the run.
2. Create only the dedicated direct owner connection. Its first fixed SELECT
   checks exact database/role/PID, PostgreSQL 16 primary, durability on/on/on and
   the fixed exclusive advisory ownership. Wrong identity/contended ownership closes.
3. On that same connection, execute one fresh autocommit G SELECT: verify effective
   visibility/access and identity; establish **no peer target backend first, then
   no prepared transaction for the target**. Include every other target PID and
   backend type, even idle, hidden-query, unrecognized-role or background peers.
   No observer exception, truncated scan, PID memory or application-name filter.
4. Validate bounded positive controls (<=8,192 bytes), actual ordered evaluation
   evidence and retained exclusion. Only their conjunction privately opens admission
   and permits pool construction. Current code does not implement this sequence.
5. Every checkout and productive delegation requires the retained authority.
   Loss is irreversible closure. Independent exclusion must remain effective even
   when JavaScript is blocked or a remote advisory loss has not yet been detected.
6. After clearance, interpret current committed primary rows under the selected
   transaction. Clearance establishes no remaining prior effect, not the result of
   a lost callback. RECOVER never speculatively inserts a claim or acquires metadata;
   absent effects end that invocation. Later ACQUIRE repeats all clearance steps.

PostgreSQL documents activity visibility/caching separately from cumulative
statistics; unknown or insufficient visibility remains denial.
[PostgreSQL 16 monitoring](https://www.postgresql.org/docs/16/monitoring-stats.html).
Prepared transactions remain independent of the originating session, so backend
absence alone is insufficient.
[Prepared transactions](https://www.postgresql.org/docs/16/sql-prepare-transaction.html),
[prepared-work view](https://www.postgresql.org/docs/16/view-pg-prepared-xacts.html).

**Ordered G remains a second D1 blocker.** The reviewed candidate query must force
and prove backend observation before prepared-work observation. SELECT-list order,
two independent EXISTS, MATERIALIZED alone or a successful EXPLAIN run is not the
proof. Review actual plan dependencies, catalog/function evaluation and PostgreSQL
backend-to-prepared lifecycle on the pinned build, including optimizer variations.
CTEs can be folded or evaluated on demand.
[PostgreSQL 16 CTE evaluation](https://www.postgresql.org/docs/16/queries-with.html).
No exact G SQL has passed that review; this plan supplies no production query.

Under uninterrupted exclusion, a backend surviving the first observation vetoes
clearance; a prepared effect published before backend disappearance must veto the
later observation. The publication/disappearance ordering is a required source and
lifecycle proof, not assumed from catalog names or finite test success. New producers,
cross-database/admin routes, background work and permissions must be included in
the target boundary. Any unresolved case denies admission; no polling/retry in G.
If one SELECT cannot establish this, reopen design/D5 for an explicitly counted
separate ordered census. Do not silently add SQL or treat arithmetic headroom as
approval. This alternative would preserve ceilings but change the fixed profiles.

Supervisor crash, inaccessible backend state, null controls, permission failure,
unknown type, unresolved prepared work or a server restart during G all close.
Cancellation/termination success is not backend disappearance or rollback evidence.
[PostgreSQL 16 signaling semantics](https://www.postgresql.org/docs/16/functions-admin.html).
Prepared work is a veto even when two-phase commit is disabled for new work;
configuration alone is not a retrospective census. Cleanup may dispose local
sockets without resolving a database outcome. Shared hosted Netlify/Neon staging
does not satisfy this candidate boundary and is excluded from all proof execution.

## 4. D1 deterministic experiment specification

Actors: S retained exclusion authority; W old controller; W2 new OS process with
no W memory; L old database backend; A admin observer connected to a **different
database**; Q target observer used only at explicit post-G barriers. IPC gates
carry bounded event IDs, not capabilities or semantic receipts. Seed connections
close before G. Test-only intentional peers remain visible and must veto it.

Each schedule has a finite watchdog, explicit barrier acknowledgment, recorded
statement IDs and independent persistence observation. Timeouts fail the case;
wall-clock sleeps never establish ordering. P means isolated PostgreSQL primitive,
R process restart, C backend/server or delivery fault. None has been executed here.

| Case                                       | Deterministic schedule                                                                                                                                                                                                                   | Required oracle / scope                                                                                                                                                                                                                                             |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1-01 lost memory / invisible insert (P/R) | L BEGINs and inserts a probe row without COMMIT; an observer proves invisibility, then closes. Discard W and start W2. Retain L at an IPC/server barrier.                                                                                | Missing row never opens W2. No pool/health/BEGIN/domain work in W2. Only identity+G may delegate if S authority exists. Probe insertion is not a durable claim receipt.                                                                                             |
| D1-02 producer not yet dispatched (R)      | Pause W immediately before a real query; lose its controller memory while its dispatch-capable process survives. Ask S to admit W2 and attempt release/reconnect by W.                                                                   | S cannot grant clearance while old dispatch remains possible. Both old future submission and reconnect must be denied before positive G. Merely finding no current DB peer fails this case.                                                                         |
| D1-03 delayed COMMIT (P/C)                 | Hold a real probe COMMIT in a test-only deferred constraint trigger on a separately controlled lock; verify server wait and COMMIT delegation. Release only after W2 denial. Paired case: real COMMIT completes, then withhold delivery. | First case retains L as veto; second distinguishes committed effect from lost acknowledgment. Trigger/helper and orchestration SQL belong to fixture accounting. Neither produces C/O receipts.                                                                     |
| D1-04 cancellation (C)                     | Cancel the owned blocking statement, wait for actual server error, retain the connection idle-in-transaction or idle.                                                                                                                    | Signal/error alone cannot clear; remaining peer still vetoes. Only after session disappearance and no prepared work may another fresh gate pass.                                                                                                                    |
| D1-05 process termination (R/C)            | Terminate only owned W tree after query/COMMIT delegation; preserve server/target. Observe PROCESS_EXIT and BACKEND_GONE separately from A.                                                                                              | No opening at PROCESS_EXIT alone; unknown COMMIT stays unknown locally. Later exact primary interpretation reports persisted/absent effect without replay.                                                                                                          |
| D1-06 supervisor restart (R/C)             | Kill the outermost S after exclusion, after identity, during G and after positive G. Attempt old dispatch/reconnect and a new supervisor on the same DB.                                                                                 | Independent fail-closed boundary survives; old work cannot regain admission. New S repeats authority/identity/ordered G. If containment/endpoint authority vanishes, result is NO-GO, not a fresh test target.                                                      |
| D1-07 unresolved state (P/C)               | Keep idle, idle-in-transaction, active, hidden-query and unfamiliar-role peers in separate cases. Inject denied catalogs/null/malformed controls; separately test real restricted-role access.                                           | Every peer/unknown/access failure denies; zero productive continuation. Injection characterizes validation only, not real server visibility. Background-peer availability failures are retained.                                                                    |
| D1-08 prepared-work visibility (P/C)       | On an explicitly enabled disposable server, prepare one probe transaction, close its backend, then run G. Resolve only during authorized fixture cleanup.                                                                                | Prepared work vetoes despite no originating backend. No application COMMIT PREPARED/ROLLBACK PREPARED or fixture-GID allowlist.                                                                                                                                     |
| D1-09 backend→prepared handoff (C)         | Advance real PREPARE and backend exit across named backend-census/prepared-census execution barriers. Run backend-present, handoff and already-prepared schedules.                                                                       | No schedule returns clear with a surviving effect. Review exact G plan and server lifecycle source too. A fixture-function G variant is a probe, not evidence that unmodified G has the same order. Missing trustworthy server barrier leaves this case unverified. |
| D1-10 positive re-admission (P/R)          | After S establishes future exclusion, finish/resolve all old work, close all peers and establish zero prepared work; start fresh W2. Repeat with prior probe committed and rolled back.                                                  | Exactly identity+G precede pool creation; later primary interpretation sees the corresponding durable result. No old receipt is reconstructed. Same DB preserved throughout.                                                                                        |
| D1-11 prerequisite denial (O/P/R)          | Remove authority, ownership, visibility, target match, timing or either census prerequisite one at a time; also release a late G result after closure.                                                                                   | Missing S gives zero SQL; later failures give only actual startup prefix (<=2). No productive SQL, H fallback, retry or late reopening.                                                                                                                             |

O denotes offline contract checks; fake clocks are useful for admission boundaries
but are not timing measurements. P/R/C case cleanup may require an administrative
session in a different database, authorized backend signaling and prepared-work
resolution. These actions are never G statements or uncounted operator behavior.

## 5. D5 SQL ledger and measurement strategy

### Exact proposed templates, not implemented protocol traces

For N participating states (1–3), K lazy creations (0–N, C only) and S new snapshots
(0–N, O only), the closure's write template is:

| Order | Dispatch                                                                                            |     Count |
| ----- | --------------------------------------------------------------------------------------------------- | --------: |
| 1–4   | BEGIN; separate SERIALIZABLE SET; timeout/identity SELECT; complete discovery SELECT                |         4 |
| 5     | C-only lazy pristine INSERT, natural-key conflict/no overwrite                                      |         K |
| 6     | Natural-key winner SELECT, then deterministic winning-row lock SELECT                               |     N + N |
| 7     | Post-lock DB-clock SELECT; authoritative projection SELECT                                          |         2 |
| 8     | O-only immutable snapshot INSERT followed by exact ID/scalar/hash/**bytes** SELECT                  |        2S |
| 9     | Final complete authority SELECT; fenced per-state CAS or explicit unchanged-companion check; COMMIT | 1 + N + 1 |

This notation separates commands, never semicolon-batches SQL. Productive count
is `8 + 3N + K + 2S`. Add one direct-session health SELECT before checkout and
reserve one ROLLBACK per attempt. Add identity/advisory + G once per invocation.
Normal success uses no rollback. No SQL unlock/disposal, SAVEPOINT, hidden
initialization or transaction retry is allowed by this ledger.

| Slot | N/K/S maximum                                | Productive | Health + rollback reserved | Total slot | Window / pool cap       |
| ---- | -------------------------------------------- | ---------: | -------------------------: | ---------: | ----------------------- |
| C    | 3/3/0                                        |         20 |                          2 |         22 | 3,000 / 500 ms          |
| O    | 3/0/3                                        |         23 |                          2 |         25 | 4,000 / 500 ms          |
| F    | 3/0/0                                        |         17 |                          2 |         19 | 4,000 / 500 ms          |
| R    | 3/0/0                                        |         17 |                          2 |         19 | 4,000 / 500 ms          |
| H    | 3/0/0                                        |         17 |                          2 |         19 | 5,000 terminal / 500 ms |
| U    | separate six-statement sequence in section 7 |          6 |                          2 |          8 | 3,000 claim / 500 ms    |

| Profile | Ordered reserved slots / attempts |       Reserved SQL | Full-size successful delegated examples                                                 |   Conservative ordinary time |
| ------- | --------------------------------- | -----------------: | --------------------------------------------------------------------------------------- | ---------------------------: |
| ACQUIRE | C/O/F/H; 4                        | `2+22+25+19+19=87` | C/O/F 65; C/H 41; C/O/H 65; C/O/F/H 83 only for independently justified active incident |                    16,000 ms |
| RECOVER | R/F/H; 3                          |    `2+19+19+19=59` | R-adoption/F 38; R-only 20; R/H 38; R/F/H 56 only if justified                          |                    13,000 ms |
| REUSE   | U; 1                              |           `2+8=10` | 9                                                                                       |                     8,000 ms |
| HOLD    | H; 1                              |          `2+19=21` | 20                                                                                      | 5,000 ms ordinary + terminal |

RECOVER+ACQUIRE `2+19+22+25+19+19=106` exceeds 96 and must reject before connection,
although five attempts fit six. ACQUIRE+U=95 still fails the claim allocation:
C+U would need 6,000 ms against 3,000. No profile may borrow another's unused slots.
ACQUIRE has nine reserved SQL slots of arithmetic headroom; this is not permission
for another statement or profile change. Original historical estimates remain intact.

Every final CAS must repeat identity/content, owner, generation, revision, phase,
ordinal/count/pointers, exact lease, null-safe expected cooldown and applicable
DB-clock live/expired predicate. F writes monotonic transient cooldown in its
already-counted CAS; no additional UPDATE. SERIALIZABLE SELECTs do not refresh the
snapshot: locks and D1 exclusion still matter. Existing state-only SQL cannot be
relabelled as complete final authority. All companions and failure contributors
must fit the same fixed statements or the design fails/requires explicit rebudgeting.

### Branch/failure accounting oracle

Reserve the entire profile before connections. Trace reserved, admitted, skipped,
attempted, denied, delegated, acknowledged, server-rejected and unresolved separately.
For actual prefix i, let p_i count delegated productive commands, including COMMIT
only if delegated. Total delegated is `startupPrefix + sum(health_i+p_i+rollback_i)`;
health_i is 0 or 1 and rollback_i is at most 1, only when permitted. No statement
is refunded after denial/unknown outcome. Reconcile delegated with acknowledged +
server-rejected + unresolved after settlement. Bound trace size; retain totals.

For N=3, completed C/O prefix is **47** including startup controls. F success adds
18, yielding **65**. Completed R-adoption prefix is 20; F adds 18, yielding **38**.
A failure before the first F CAS has 13 productive F statements already delegated:
47+1 health+13=61, plus at most one permitted rollback (62). First O INSERT denial
has 23 through C +1 O health +12 O prefix=36, at most 37 with rollback. First O
final-CAS denial has 23+1+19=43, at most 44 with rollback. Earlier semantic incidents
use their actual shorter prefixes, never dummy work to reach a maximum.

H can enter only once from a settled successful active semantic boundary, with
complete finite scope and pre-reserved H. Burn unused ordinary slots with no SQL
or attempts and no refunds; then never return to ordinary work. Exception, failed
CAS, partial required DML, deadline, lost authority, unknown COMMIT or committed
without callback closes the owner. It cannot admit H. A later HOLD needs fresh D1/D2.
Current `admit(index)` cannot skip; this is an unimplemented D4 dependency.

Safe outcome classification retains the existing four outcomes: acknowledged
COMMIT can be committed; committed-without-value grants no semantic receipt;
verified rollback/server abort can be aborted; COMMIT delegated without a known
resolution is unknown; lack of COMMIT delegation can be not_committed without
claiming all backend effects have ended. Socket errors/SQLSTATE lookalikes are not
server provenance. Unknown outcomes stop, retain charges and require a later
cleared interpretation; no replay, new ordinal, pass four or same-run reconciliation.
Local disposed/uncertain cleanup is independent of those outcomes.

### Time, processing, pool and byte oracle

Keep all existing ceilings: 96 reserved/delegated dispatches, six transaction
attempts, ordinary 20,000 ms, terminal 5,000 ms, claim 3,000 ms,
O/F/R 4,000 ms each, setup+cleanup 2,000 ms, shared processing 3,000 ms,
pool wait <=1,000 ms inside its applicable window and controller <=210,000 ms.
The selected templates use 500 ms pool caps. Health, connection startup, checkout,
setup, SQL/lock waits, COMMIT and normal transaction disposal share their window.
Statement/lock/idle timeouts are subordinate controls, not new allocations or proof
of timely physical COMMIT. A timeout closes and actively disposes in-flight work.

Use the closure's corrected cumulative setup ledger: reserve setup <=1,500 ms and
teardown capacity >=500 ms before connection; G completion <=500 ms within setup.
`D_setup=min(t0+1500,runDeadline-500)` and
`D_G=min(G_dispatch+500,D_setup,runDeadline)`.
At cleanup entry tc, after charging setup once,
`D_teardown=min(runDeadline,tc+max(0,2000-chargedSetup-chargedPriorCleanup))`.
Never inherit an expired startup deadline or restart a cleanup wait's budget.
Normal late close uses retained cumulative capacity, not the absolute t0+2,000.
On actual overruns record uncertainty; do not invent another 500 ms.

Conservative ordinary sums: ACQUIRE 3,000+4,000+4,000+2,000+3,000=16,000;
RECOVER 4,000+4,000+2,000+3,000=13,000; REUSE 3,000+2,000+3,000=8,000;
HOLD 2,000+3,000=5,000, plus separate terminal 5,000. Processing within a transaction
also counts against its phase; these sums do not grant additional processing time.

One controller-entry processing ledger covers detachment, parsing, serialization,
hashing, parameter/result mapping, decisions, receipts and final result construction.
Nested segments charge the union; awaits normally close a segment. If no public
mapping boundary exists, conservatively charge the enclosing awaited span and
measure its feasibility; no free mapping work or private engine hook. This is
elapsed synchronous processing, not OS CPU. At >=3,000 ms deny the next productive
dispatch/success even after genuine COMMIT. JavaScript cannot preempt a blocked
segment; external supervision and honest returning-overrun classification remain.

Preserve 3 states, 3 snapshots/state, 9 total, 9 dispositions/snapshot, 16 projection
rows, 1,740,800-byte projection charge, 131,072 snapshot and 65,536 assurance bytes.
Candidate query bounds: discovery/control <=8,192; winner <=1,024; locked state
<=98,304; exact snapshot comparison <=135,168 bytes. SQL must suppress oversized
transfer. Every repeated projection/input/comparison is separately charged. Bounded
output is not bounded scan cost: retain EXPLAIN plans and maximum-fixture timings
for complete incident/stream predicates, including outside-request companions.
Measure semantic charge, transport/envelope bytes and process/database memory
separately; a single after-suite sample is not peak memory.

## 6. D3 dispatch-time receipt dependency

The future protocol privately creates an immutable detached acquisition receipt
only after known C and a validated synthetic acquisition envelope. It binds the
same process/monotonic clock, run/owner, targets, ordinal/fences, content/assurance
and earliest closing-header dispatch; expiry is that dispatch +5,000 ms.
Restart/JSON/seeded pending rows cannot recreate it. No proof fixture may mint a
C/O/R semantic receipt to make a positive protocol test pass.

The actual driver must capture a private immutable phase/statement policy before
checkout, check it on checkout entry/completion, then recheck immediately before
captured pg delegation with no await in between. All productive O statements,
including BEGIN/setup/reads, each snapshot INSERT and final CAS, require receipt
age <=5,000 ms plus owner/processing/transaction/run authority. COMMIT after valid
final DML uses the transaction/historical-order contract; cleanup needs no renewed
acquisition receipt. F/R never renew or reinterpret that five-second authority.

Tests must pause before the **real guard**, after ORM handoff or pool waiting, then
advance age to exactly 5,000 and just over. Verify the INSERT/CAS is respectively
eligible or denied (other deadlines still apply), zero downstream delegation on
denial and proper bounded rollback/disposal. Test each ordinal, callback/promise
forms, mutated caller input, wrong run/statement, late checkout and stop races.
An async fault seam placed after a guard can invalidate the dispatch assumption;
such a test must not claim expiry protection from the earlier check.

Prove at most one outstanding productive query on a fully connected client with
pipeline disabled and successful predecessor awaited through ReadyForQuery.
A second busy submission is denied, never queued behind the first. After an error,
only reserved cleanup can queue; ordinary work remains revoked. If any productive
query can wait inside pg after passing its guard, this interface fails until a
reviewed dispatch boundary exists. Do not depend on pg private queue hooks.

Primitive expiry tests may exercise a distinctly named test-only deadline policy
through the actual driver, never label that policy an acquisition receipt. They
prove guard mechanics with zero additional SQL and charged processing. Complete
D3 acceptance still needs real same-controller C→O receipt construction. Guarded
delegation bounds no kernel transmission, physical execution or durability time.

## 7. D7 authoritative projection dependency

U is a separate invocation/connection mode, not B2C-A preparation. After D1 controls
and one health check, enforce exactly:

1. Adapter BEGIN.
2. `SET TRANSACTION ISOLATION LEVEL READ COMMITTED`.
3. Separate `SET TRANSACTION READ ONLY`, before any SELECT.
4. Timeout/identity/isolation/read-only/primary/durability setup SELECT.
5. **One** fixed domain projection SELECT, containing all applicable veto predicates.
6. COMMIT and bounded connection disposal; failure may use one reserved ROLLBACK.

Six productive + health + rollback + two startup controls = ten reserved; nine
delegated on success. The driver automaton must reject reordered/spoofed SETs,
a second domain SELECT, locking/DML/volatile hidden lookups and arbitrary callbacks.
Existing mutation mode stays SERIALIZABLE. READ ONLY alone is not a SQL allowlist.

B_read is server snapshot acquisition for statement 5. READ COMMITTED permits a
new snapshot there after statement 4; it is not BEGIN, setup, client dispatch or
COMMIT time. All domain inputs must share that one statement snapshot.
[PostgreSQL 16 isolation](https://www.postgresql.org/docs/16/transaction-iso.html).

Schedule: seed valid historical shapes, close seed/observer sessions, clear G,
await real SETUP_DONE, pause before projection delegation, then let a controlled
test adversary commit a matching hold (including an alternative-state veto).
Await its actual COMMIT, release projection and require no reusable result. The
adversary deliberately bypasses global admission only in the fixture; simultaneous
successful product owners would be an invalid setup. Separately prove real owner
contention and producer exclusion. A fixture G capability is never product authority.

Paired primitive case places a read-only server execution latch after the sole
SELECT acquired its snapshot, commits the hold, then resumes without another
metadata lookup. Historical output may precede that hold; the next fresh U must
exclude it. Review that latch's query/snapshot effect and report the fixture delta.
It must not claim to prove an unmodified complete projection if it changes semantics.

Freshness alone is insufficient. The final predicate must include canonical
ambiguity before filtering, full supported blocked/active stream checks, complete
finite companion/alternate-state vetoes, valid source/anchors/assurance, idle/current
confirmation with clear pointers, exact original success **and failure** contributors,
watermark/chronology/content equality and per-field provenance. Valid earlier
partial fields remain reusable at count three/during cooldown; production purpose
stays false. Missing global/future coverage defers. A raw isolation query can prove
statement freshness, but cannot prove these unimplemented complete predicates.

## 8. Smallest proof architecture and acceptance gates

Prefer two proof PRs with a hard D1 decision between them. Test-only files are
proposed names, not files created by this assessment. No production persistence
controller or independently callable C/O/F mutation entry point belongs in either.

The isolated harness reuses existing verified-target/environment/process protections,
but adds explicit observer closure, admin-database observation, private exclusion
ownership and deterministic IPC/server barriers. It may use the existing pinned
disposable PostgreSQL image as an optional verification dependency; local product
development still requires no Docker. A native alternative needs equivalent target
and process containment review. Fixtures apply existing migrations only to that
disposable database; no new schema migration is proposed. Test-only probe tables,
functions and prepared-work settings stay confined to it.

Maintain separate bounded operator and fixture traces: statement ID, kind, phase,
attempt, delegation/outcome, monotonic times and counters; no parameters, token
payloads, credentials or raw provider error strings. Every fixture SQL, server
helper, admin action, timing seam and omitted production predicate is declared.
No administrative SQL disappears into an operator count. Run standalone uncached
measurements without concurrent builds; timing-sensitive setup that misses a
barrier is FAIL/inconclusive, never a passing statistical average or relaxed cap.

| Gate                    | Measurable PASS                                                                                                                                                                                      | FAIL / remaining scope                                                                                                                                                                                      |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1 authority            | Exact provider/OS/endpoint boundary reviewed; D1-01–11 show no productive work before all prerequisites, outermost-death exclusion and same-target fresh re-admission                                | Any unowned dispatch/reconnect route, uncertain continuity, peer/prepared handoff false-clear or missing evidence: stop before D5 implementation. Test provider success does not approve a hosted provider. |
| D5 arithmetic           | Independent calculator reproduces templates/profiles, attempt/phase constraints and preconnection rejection of 106 and ACQUIRE+U                                                                     | Extra implicit query, altered profile or hidden allocation without review                                                                                                                                   |
| D5 measured primitives  | Every actually delegated command maps to a declared specimen/guard ID; rollback/denial/unresolved counts reconcile; timings and bytes remain within unchanged limits                                 | Can pass only for tested specimens. Missing complete predicates means full D5 remains unverified, not a protocol PASS.                                                                                      |
| D3 primitive guard      | Queue/pool/expiry schedules deny after 5,000 ms and prevent productive queued delegation; all guard work charged                                                                                     | Body-entry-only checks, async gap, mutable permit or fabricated semantic receipt                                                                                                                            |
| D7 primitive freshness  | Exact mode trace; committed-before-projection hold visible; one domain statement; post-snapshot historical case distinguished                                                                        | Earlier setup snapshot, split domain reads, hidden veto omission or promotion of B2C-A authority                                                                                                            |
| Setup/teardown          | Closure A28-T fake-clock pair: setup 1,500 + close 250 =1,750 disposed; unresolved close at 2,000 uncertain; only 2 startup SQL and zero pool/attempts. Paired real-time tests meet same allocations | Late G reopens, expired setup deadline becomes cleanup deadline, uncharged overrun or extra cleanup SQL                                                                                                     |
| Shared processing       | 400+500+700+800+500=2,900 ms; +100 outside validate before F CAS denies at 3,000. Nested/error/mapping spans reconcile. Post-F result-construction exhaustion retains commit but grants no receipt   | Reset between phases, omitted adapter mapping, double-charge or success after threshold. Primitive ledger test cannot stand in for real C/O/F variant.                                                      |
| Full C→O→F              | Later genuine single-controller ACQUIRE, actual receipts, maximum 65 success delegated/87 reserved; stopped F prefix/rollback accounted; original provenance retained                                | **Unavailable in proof-only scope**. Seeded claim/O or test-only F SQL cannot pass this gate.                                                                                                               |
| Full R-adoption→F       | Later RECOVER with real allowed adoption and receipt, no new ordinal/RPC, maximum 38 delegated/59 reserved; failed R denies F before health/checkout                                                 | **Unavailable in proof-only scope**. Shape seeding or foreign live lease is not adoption authority.                                                                                                         |
| Outcomes / no extra SQL | Known/unknown/aborted/not_committed remain distinct from cleanup; denied dispatch has no downstream effect, late result ignored, no retry/H after failure                                            | A committed primitive row is not a callback receipt; an observer cannot relabel local unknown as aborted                                                                                                    |
| Production boundary     | All existing preparation/production/publication gates remain false; no application export/caller, worker, RPC, staging access, canonical mutation or migration                                       | Any fixture-derived startup/metadata authority leaks into product admission                                                                                                                                 |

Full acceptance additionally retains closure A07 deterministic serialization,
independent membership/producer-exclusion cases, all E01–E08, unknown C/O/F
interpretation and full contributor/cooldown tests. A direct primitive F test can
measure its statement specimen or compare CAS expressions but must say that it
excludes claim/observation/adoption, receipt and complete protocol accounting.
Process tests and physical backend/server tests remain separate evidence classes.
No collection of primitive PASS results is promoted to complete-protocol PASS.

## 9. Proposed PR sequence and individually justified library changes

### Proof PR 1 — D1 exclusion and ordered-census falsification

- **Goal:** establish whether one concrete disposable-target exclusion boundary
  survives controller/supervisor death and whether one G statement can provide
  the required ordered census. Produce a bounded GO/NO-GO evidence record first.
- **Files:** proposed `packages/db/test/metadataRestartProofSupport.ts`,
  `packages/db/test/metadataRestartProof.postgres.test.ts` and an owned child fixture;
  narrow changes to `postgresHarness.ts`, `ownedProcess.ts` or `runPostgres.ts` only
  where necessary for explicit ownership/observer closure/selection. This plan
  document records results. No `src`, schema, migration or production issuer change.
- **Dependencies:** approve the target provider specification and permissions in
  section 10; identify actual containment/admission mechanism before implementation.
  Review exact G SQL, dependency plan and catalog lifecycle. If no credible mechanism
  exists, return NO-GO without building a pretend supervisor.
- **Measurements:** startup candidate identity+G <=2 dispatches, G <=500 ms inside
  setup <=1,500 ms; separate bounded fixture/admin ledger. Measure real elapsed
  setup/teardown and preserved-target restart; report fake-clock boundaries separately.
- **Failure/rollback:** deny every incomplete prerequisite, stop/dispose owned
  clients, bound teardown, resolve only owned prepared fixtures under authorization;
  report leaks/uncertainty before cleanup. Do not delete evidence by replacing the
  database to claim restart success. Target disposal happens after evidence capture.
- **Review / GO:** verified provider exclusion, outermost-death test, exact census
  ordering and plan/lifecycle rationale, target containment and timing. Passing
  allows a request for PR 2 authorization only for this target. **NO-GO now for
  execution; NO-GO for D5 implementation if D1 is unresolved.**

### Proof PR 2 — Actual owner/driver resource and guard feasibility

- **Goal:** only after PR 1 passes, measure narrow actual library behavior and
  bounded SQL specimens under Prisma, without building the persistence controller.
- **Files:** proposed `packages/db/test/metadataPersistenceProof.postgres.test.ts`,
  `metadataPersistenceProofSupport.ts`, `metadataPersistenceProof.unit.test.ts`;
  narrowly justified changes to `packages/db/src/metadataOperator.ts`,
  `metadataOperatorDriver.ts`, `metadataOperatorBudget.ts` plus their regressions.
  SQL specimens/test projection variants remain in tests. No new app entry point.
- **Dependencies:** explicit PR 2 implementation and test permission; accepted
  D1 provider scope and reviewed D3/D4/D5/D7 interfaces. Stop if proof would require
  a production controller or a new semantic receipt issuer.
- **Measurements:** trace actual G/read-mode/guard/cleanup sequences; the U-mode
  specimen has 9 success/10 reserved only once real G is integrated, and is not
  full REUSE acceptance without the complete domain predicate. Template specimens have their own explicitly
  scoped counts. Pure profile calculations retain 87/59/10/21. Measure pool waits,
  setup/teardown, cumulative mapping/processing, maximum valid UTF-8 history,
  transfer bounds, repeated projections and complete-candidate query plans.
- **Failure/rollback:** one-way closure and unknown-outcome handling; retain charges,
  no semantic receipts from probes, no runtime retries or terminal borrowing.
  Remove/revise a failed candidate change before merge; do not enable it as a
  dormant product authority or widen limits to make a measurement pass.
- **Review / GO:** each item below independently justified, unused APIs kept private,
  existing preparation/owner regressions preserved, exact standalone measurements
  and limitations recorded. **NO-GO now.** A future PASS establishes selected
  mechanism feasibility only; full D5 and B2C-B acceptance remain pending.

The proof can remain entirely in tests for PR 1 and raw SQL/isolation/calculator
probes. It cannot establish authentic dispatch/owner enforcement using a copied
test driver. PR 2 therefore requires these individually reviewable library changes
if those mechanisms are to be claimed as measured:

| Library change                                                | Why actual production-library code is required / restriction                                                                                                                                                                          |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Driver construction split and private G control kind          | Prove no pool object before real clearance, with actual identity/G ordering. No production clearance issuer or automatic test-provider fallback.                                                                                      |
| Budget second startup reservation                             | Current one-control formula omits G; make counted controls explicit without changing 96/six or existing preparation's one-control behavior.                                                                                           |
| Distinct cumulative startup/teardown ledger                   | Existing expired-deadline behavior cannot prove reserved cleanup; fix actual owner timing, not a test copy.                                                                                                                           |
| Private immutable dispatch policy                             | Check statement/run/deadline authority on real checkout/delegation; a test deadline token has no C/O semantic authority or caller override.                                                                                           |
| Fixed U-only read automaton                                   | Actual driver rejects READ COMMITTED/READ ONLY today; add only reviewed fixed sequence, no arbitrary isolation/SQL API or public reuse caller.                                                                                        |
| One-way preplanned terminal transition                        | Actual sequential budget cannot test safe skipping via a simulated graph; burn slots and deny all post-failure edges without reopening.                                                                                               |
| Shared processing ledger and bounded statement-ID diagnostics | Cover actual mapping, decisions and result handoff beyond `validate()`; no engine fork, raw SQL/parameter logging or reset after phase/COMMIT. If public mapping seams cannot suffice, report conservative-span feasibility or NO-GO. |

These are proposed changes, not approved edits. The default minimal PR 2 scope is
G construction/counting/teardown, the actual deadline-policy dispatch seam and
fixed read mode. Keep the branch calculator in tests; defer the production terminal
transition until a real finite-incident controller can exercise it. Likewise, a
primitive processing-meter experiment cannot prove the absent composer's complete
coverage. Add actual library metering only if the available mapping seams make
that independently meaningful. No dormant semantic admission API is justified merely
to complete this table. If the necessary diff no longer fits a small mechanism
proof, stop and narrow it; never claim a deferred mechanism passed. The complete
internal protocol PR retains terminal admission and full processing acceptance.
No mandatory extra foundation PR or separate C/O/F releases are recommended.

**Later B2C-B protocol PR is outside this proof.** Only after review of the scoped
evidence and separate implementation authorization may it build the actual internal
C/O/F/R/H/U composer. It must then execute genuine paths and all applicable
closure acceptance cases before claiming complete feasibility. No real RPC/public
metadata/hosted execution follows from either proof PR.

## 10. Exact future execution permissions and containment

No database, process termination or fault experiment is authorized in this pass.
Future approval must name the selected PR, target ownership, action set and bounds:

| Permission group                          | Required authorized actions and limits                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Offline implementation                    | Create test files and, for PR 2 only, enumerated library changes; pure/fake-clock tests, strict types/lint/build. No semantic receipt forgery.                                                                                                                                                                                                                                |
| Isolated PostgreSQL P                     | Provision/inspect only the uniquely owned disposable local PostgreSQL 16 target; verify container/endpoint/database/role/durability before commands; clear DATABASE_URL/RPC/PG ambient configuration without logging secrets; apply existing migrations there, create/drop named probe fixtures and execute bounded reads/writes/EXPLAIN. No ambient `.env` or web singleton. |
| Process R                                 | Spawn contained child controllers/supervisor and terminate only recorded owned process trees at named barriers; preserve same DB across restarts; verify OS containment and deny-by-default endpoint behavior. No host-wide process enumeration/kill or changes to shared services/ACLs. Any needed host mechanism beyond owned isolation requires its own approval.          |
| Backend C                                 | Signal only verified fixture backend PIDs, tied to owned target and backend-start identity to prevent PID-reuse mistakes; cancellation/termination with finite completion checks. Hold real deferred-COMMIT test locks, discard/delay acknowledgment at declared seams and close owned sockets. No claim those delivery seams crash PostgreSQL.                               |
| Prepared-work C                           | Start only the owned disposable server with bounded test-only `max_prepared_transactions` (propose 4); create at most one uniquely prefixed owned prepared transaction per case, retain its cleanup manifest and authorize explicit rollback/commit resolution. Enumerate all prepared work in G; never exempt the owned GID. No shared-server config change.                 |
| Physical server/network C, only if needed | Separately approve exact owned server-stop/restart or contained transport action and persistence assumptions. Default proof does not require WAL corruption, host network changes or power-loss simulation. A normal process/server restart is not durable-storage loss proof.                                                                                                |

Reuse the launcher's finite policy as an initial outer envelope: total <=240 s,
provision <=30 s, validation <=45 s, work <=120 s, process startup/termination
<=15 s, metrics <=5 s and container cleanup <=20 s, all additionally bounded by
remaining total. This is harness orchestration, never extra operator time.
Propose <=3 s per IPC/observer barrier, one scheduled fault per case, no retry
until green and <=1 MiB child output. Split cases into explicitly selected finite
batches if needed; do not lengthen production limits or run an unattended loop.
Outermost-supervisor death requires an independent bounded janitor/ownership
manifest for cleanup; that janitor is not silently counted as the killed authority.
If it retains exclusion, label the case controller death instead. If no safe
owned cleanup/containment arrangement exists, do not execute that case.

Record observed failure/leaks before teardown; cleanup success cannot convert a
failed oracle into PASS. Bound and verify owned prepared-work/session/process
cleanup before removing the disposable target. No staging/production data, migration,
acquisition RPC, canonical-ingestion change, deployment, unattended worker,
commit/push/PR/merge or automatic startup authority is included in any group.

## 11. Remaining blockers and decision

1. D1 lacks an installed retained authority and approved outermost-crash exclusion
   mechanism. A disposable test provider cannot close the hosted operational gate.
2. G's single-dispatch evaluation and backend/prepared publication ordering are
   unproved; no reviewed candidate query or trustworthy handoff barrier exists yet.
3. Startup/G and actual cleanup must fit 2,000 ms with corrected cumulative ledgers.
4. D3/D4/D7 and full processing/mapping accounting need actual library enforcement;
   the baseline cannot run the proposed profiles as written.
5. Complete finite incident scope/predicates and production assurance remain
   unavailable. Three-state output caps do not establish complete scan feasibility.
6. Complete C/O/F and R/F measurements cannot exist until that protocol exists.
   Primitive proof is necessary evidence, not a substitute or pre-approval.

**GO:** review this assessment and the bounded D1-first proof proposal.
**NO-GO:** execute/implement the proof under this pass, begin D5 implementation
before D1 resolution, or implement B2C-B now. After explicit authorization, PR 1
is the recommended first bounded action, conditional on a credible specified
provider. Failure of its authority/order gate stops the sequence. Success supports
only a scoped request for PR 2; complete protocol/production gates remain separate.

## 12. Documentation inventory and validation

| Exact path                                           | Change type                               | What / why                                                                                                                                                                                  |
| ---------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/architecture/MP-007B2C-B-FEASIBILITY-PROOF.md` | Added                                     | Assessment, D1 operational blocker, exact arithmetic/evidence distinctions, deterministic D1/D3/D5/D7 experiments, permissions, gates and two-PR proof boundary for review before execution |
| `tasks/MP-007.md`                                    | Modified, additive current-status pointer | Link the next D1-first feasibility assessment and retain NO-GO without rewriting historical design/delivery evidence                                                                        |
| `tasks/NEXT.md`                                      | Modified, additive current-status pointer | Make the immediate next step assessment review, with D1 stopping D5 and explicit execution permission still pending                                                                         |

Validation for this assessment is offline documentation validation only:

- Changed-file Prettier check passed for all three Markdown files.
- All 76 local links and 15 fragments across those files resolved.
- Removing the two additive status pointers reproduced each task's exact HEAD
  text after line-ending normalization; historical task content is preserved.
- Independent arithmetic checks passed for templates, four reservations, successful
  branch counts, denied F/O prefixes, rejected combinations, ordinary allocations,
  2,900+100 processing exhaustion and 1,500+250/500 setup/teardown cases.
- Whitespace and three-file documentation-only scope checks passed, including
  direct whitespace inspection of the new untracked plan.

The PowerShell `pnpm.ps1` shim was blocked by execution policy; `pnpm.cmd` ran
Prettier successfully. No execution policy or dependency was changed. No lint,
application typecheck/test/build, PostgreSQL command, RPC, crash/fault or process
acceptance execution is claimed. All changes are left uncommitted. Accepted ADRs,
B0 and historical records are intact.
