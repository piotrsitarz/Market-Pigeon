# MP-007 B2C-B — D1 operational proof execution proposal

Date: 2026-10-24. **ASSESSMENT / TEST DESIGN ONLY. NOT APPROVED OR VERIFIED.**

**Conditional GO recommendation for a test-only falsification harness, after
explicit implementation authorization. NO-GO for proof execution now, operational
D1 clearance, D5 implementation or complete B2C-B.** The concrete candidate below
is restricted to an exclusively owned Windows test fixture. Its exclusion,
outermost-supervisor death and catalog ordering still require evidence. No
production supervisor, durable invocation journal or production API is proposed.

**D1 operational clearance remains NO-GO; D5 full-protocol feasibility remains
unmeasured.** Windows Job Object containment is a Windows-specific test candidate,
not portable production authority. Independently retained exclusion across both
supervisor and worker failure remains mandatory; loss or uncertainty denies fresh
admission. This documentation PR authorizes no harness implementation, database
fault execution, process termination, backend signaling or prepared transactions.

## 1. Baseline and actual implementation

On 2026-10-24, `git fetch origin main` succeeded. Local `main`, HEAD, fetched
`origin/main` and `FETCH_HEAD` all equal
`fdd2d5e8345629f531d503b91f9e9e9ec1b1aad4`. The initial checkout was clean.
The GitHub connector independently confirmed [PR #35](https://github.com/piotrsitarz/Market-Pigeon/pull/35)
merged at 07:01:35 UTC (09:01:35 Europe/Warsaw), with that merge SHA.
Fetch used a per-command safe-directory exception and sandbox escalation for Git
fetch metadata; no global Git setting, branch, commit or publication changed.
The PR merged a proposed plan, not operational approval.

Controlling references: [PRODUCT](../../PRODUCT.md), [ROADMAP](../../ROADMAP.md),
[MP-007](../../tasks/MP-007.md), [NEXT](../../tasks/NEXT.md), accepted
[ADR-001](ADR-001-STACK.md), [ADR-002](ADR-002-SOURCE-ADAPTERS.md),
[ADR-003](ADR-003-UNTRUSTED-ONCHAIN-DATA.md), [ADR-004](ADR-004-OBSERVABILITY-AND-COST-CONTROLS.md),
[B0](MP-007B-READ-ONCE-DESIGN.md), [persistence design](MP-007B2C-B-PERSISTENCE-DESIGN.md),
[closure and corrections](MP-007B2C-B-DESIGN-CLOSURE.md),
[feasibility plan](MP-007B2C-B-FEASIBILITY-PROOF.md),
[connection ownership](MP-007B2B-B-CONNECTION-OWNERSHIP.md),
[state fencing](MP-007B2B-C-STATE-FENCING.md) and [staging runbook](../operations/STAGING.md).
Earlier documents remain authoritative and unchanged. The twelve case IDs in
this document follow the new request; they do not renumber the eleven cases in
the earlier feasibility plan. Those cases' obligations remain required, including
backend-to-prepared handoff, late results and prerequisite failures.

| Inspected implementation                                                                                                    | Established behavior / D1 gap                                                                                                                                                                                                                                                          |
| --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/db/src/metadataOperator.ts`                                                                                       | Separate direct advisory session and transaction pool, irreversible stop, four outcomes, bounded disposal. No supervisor capability, G or restart gate. Failed acquisition cleanup can inherit the expired acquisition deadline.                                                       |
| `packages/db/src/metadataOperatorDriver.ts`                                                                                 | Public pg query/checkout guards, no pipeline, one outstanding query, pool max 1 / maxUses 1. Only identity/health direct SQL is accepted. Pool object is constructed before identity succeeds; no private G kind or lazy construction exists.                                          |
| `packages/db/src/metadataOperatorBudget.ts`                                                                                 | Six attempts, 96 dispatches, frozen plans, one startup control. No second startup reservation. Explicit validation timing is not the proposed complete shared processing meter.                                                                                                        |
| `apps/indexer/src/metadataTransactions.ts`                                                                                  | Natural-key resolution, deterministic locks and state-only invalidation CAS. Reservation is pure. No C/O/F persistence or clearance implementation.                                                                                                                                    |
| `packages/db/test/postgresHarness.ts`, `runPostgres.ts`                                                                     | Explicit inspected disposable PostgreSQL 16 container, unique migrated database, seven migrations, bounded process/container lifecycle. Bootstrap credentials are used by current workers; target observer remains connected. Neither is suitable unchanged for positive D1 clearance. |
| `ownedProcess.ts`, `windowsProcessJob.ps1` in that test directory                                                           | Windows suspended assignment to a Job with KILL_ON_JOB_CLOSE and no breakaway; Unix process group cleanup while the launcher lives. No named-Job replacement protocol, credential-holder completeness or outermost-death proof.                                                        |
| `metadataDispatch.postgres.test.ts`, `metadataFaults.postgres.test.ts`, `driverFaults.ts`, `metadataOperatorTestSupport.ts` | Real SQL and public-seam delivery faults, independent persisted observations. Delegation to pg is distinguished from delivery. Lost acknowledgment tests are not physical COMMIT stalls or supervisor-restart proof.                                                                   |

The existing PostgreSQL test glob discovers all `test/**/*.postgres.test.ts`.
The default DB suite discovers `src/**/*.test.ts` and `test/**/*.unit.test.ts`.
Disruptive proof cases therefore need separate names/configuration and an explicit
launcher; they must not enter either existing test glob accidentally. The current
Linux PostgreSQL CI job is not evidence for the proposed Windows authority.
Node, pnpm and Docker executables are present; psql was not found on PATH. No
Docker daemon, running database or target availability has been verified this pass.

## 2. Formal safety property

For target T, fresh invocation i and first productive admission time a, require:

```text
ADMIT(T,i,a) implies E(T,i,[e,end(i)]) AND O(T,i,a) AND Q(T,[b,p]) AND V(T,i,a)
e <= b < p <= a

E: every old producer is unable to dispatch or reconnect; no other producer
   can enter throughout the retained interval, including after supervisor death.
O: this invocation holds the verified direct owner/advisory identity.
Q: fresh complete backend census at b excludes every target backend except
   the verified owner; later prepared-work census at p excludes all target
   prepared work, with the backend-to-prepared lifecycle ordering justified.
V: identity, permissions, deadlines and private one-invocation authority remain valid.
```

Before this conjunction, deny pool construction/checkout, health probes for a
productive attempt, BEGIN, claim INSERT, metadata DML, acquisition and reusable
metadata results. Only the bounded startup identity/census prefix is eligible
after E is established. Missing E means zero target connections and zero SQL.

Producer exclusion E prevents future submission. Database quiescence Q accounts
for previously delegated effects, including buffered SQL, unknown claim COMMIT,
an invisible uncommitted INSERT, surviving backend and detached prepared work.
Neither implies the other. Advisory ownership and a single activity snapshot
cannot supply E. Signal delivery and local socket/process exit cannot supply Q.
Loss of E/O/V permanently closes this invocation; no late result reopens it.

Every restart, including first startup with no history and repeated complete
memory loss, starts closed. Clearance plus a subsequent fresh primary read may
classify persisted or absent effects. An absent state row before clearance says
nothing about completion; absence afterward establishes no remaining old effect,
not the old client's COMMIT acknowledgment or a reconstructed semantic receipt.
RECOVER never acquires metadata. Test probe rows never become C/O/F receipts.

## 3. Smallest concrete maintenance candidate

### Windows-only, test-owned producer containment

Candidate S is a finite test supervisor, outside controller W, owning the sole
handle to one **named Windows Job Object** derived from the verified fixture
nonce. It creates each credential-bearing worker suspended, assigns it before
resume, disables both breakaway flags, sets KILL_ON_JOB_CLOSE and keeps the Job
handle non-inheritable and unshared. S never opens SQL connections; its only
credential use is private handoff to contained workers. W has neither
bootstrap/admin credentials nor a Job handle. No controller obtains credentials
before containment succeeds.
The current unnamed Job helper is a starting point, not this implementation.

S owns launch admission. While replacing W, S closes admission, terminates the
whole old Job membership and positively queries zero active processes before
launching W2. It retains its Job handle during W2. On **S death**, Windows closing
the last handle terminates all associated processes. A fresh S may only create a
new Job under the same immutable fixture name: ERROR_ALREADY_EXISTS closes the
attempt immediately, without adopting/reconfiguring that Job or retaining its
handle. Access denied or an uncertain API result also closes. No same-invocation
polling/retry. A later explicitly started attempt may retry fresh clearance.

Microsoft documents that final-handle closure with KILL_ON_JOB_CLOSE terminates
the associated processes and destroys the Job. This supports the candidate's
same-name replacement argument; actual handle inheritance, process containment,
API outcomes and timing must still be verified. Job notifications alone are not
the completion oracle. [Windows Job Objects](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects).

This is a bounded proof for reviewed Node fixtures using contained process
creation. Job membership is **not** a general security sandbox: out-of-process
launch routes such as WMI, services, scheduled tasks, external credential holders
or another host invalidate the candidate. No such route may receive the worker
secret. No ordinary actor may duplicate S's handle or launch outside containment.
Review those assumptions before implementing the supervisor helper; inability to
establish them is NO-GO, not an application-name filter. Arbitrary privileged OS/DB
administrators remain outside the participating-writer contract, as in the closure.

Fixture provisioner P owns only the disposable target and cleanup manifest;
read-only recorder A observes S death without holding a Job handle or keeping
producer exclusion alive. P must not retain a hidden launch gate that makes killing
S merely an inner-controller test. Provisioning/cleanup admin access is disabled
as an active fixture actor during admission. Its later cleanup first invalidates
admission. If a janitor retains authority over producers, report that experiment
as controller death and leave outermost-supervisor death unproved.

The immutable fixture descriptor contains container identity, database identity,
nonce and Job name, not invocation outcomes, priorMutation, receipts or a clean
bit. It is target/cleanup ownership evidence, not a durable invocation journal.
No product service, host-wide ACL, firewall or credential change is included.
Unsupported OS or incomplete holder/launch ownership remains closed. The Unix
process-group helper cannot be substituted for last-handle death behavior.

### Census, issuance and non-reuse

After E, W2 opens only direct owner L and executes the existing fixed identity /
advisory SELECT. Verify exact database/role, PID, PostgreSQL 16 primary and
synchronous_commit/fsync/full_page_writes on. Use server/database OID and pinned
target evidence established by P; application_name is diagnostic only.

The **reference harness** then awaits two separate autocommit SELECTs on L:

1. B returns bounded identity/permission controls and an exhaustive NOT EXISTS
   over `pg_catalog.pg_stat_activity` for the target database OID, excluding only
   L's server-reported PID. Every backend type and role, idle and active, counts.
   No LIMIT, truncation, expected-PID list or harmless-reader exception.
2. Only after a successful B acknowledgment, Pq checks every prepared transaction
   for that target database in `pg_catalog.pg_prepared_xacts`, with fresh identity
   and permission controls. Null/error/unknown output is denial. Pq is read-only;
   G never resolves prepared transactions.

No explicit transaction, hidden SET, helper function, semicolon batch or parallel
Promise.all joins the reference census. Fixed catalog-qualified SQL and a fixed
search path avoid shadowed objects. Controls require effective pg_read_all_stats
visibility and catalog/function access; the harness verifies these against actual
foreign-role/hidden-query peers. Restricted users still see session existence:
null query text alone must never be interpreted as an absent backend.
[PostgreSQL activity visibility](https://www.postgresql.org/docs/16/monitoring-stats.html).

Prepared work is detached from its session; its catalog copies transaction-manager
state. Review the pinned server's PREPARE publication, backend registration/exit,
commit completion and prepared-resolution lifecycle to justify that an old effect
cannot fall between B and Pq. Instrumented probes supplement that source argument.
[PREPARE](https://www.postgresql.org/docs/16/sql-prepare-transaction.html),
[prepared-work catalog](https://www.postgresql.org/docs/16/view-pg-prepared-xacts.html).
An unreviewed lifecycle or missing real handoff barrier leaves ordering INCONCLUSIVE.

The production proposal requires **one G SELECT**, not this B/Pq reference.
No reviewed single-dispatch SQL exists today. An exact candidate needs dependency
and PostgreSQL source review plus real handoff tests; SELECT-list order, separate
EXISTS, MATERIALIZED alone or EXPLAIN success cannot prove order. A fixture function
with sequential internal queries is also not proof of an unmodified G statement.
[CTE evaluation](https://www.postgresql.org/docs/16/queries-with.html).

Only the test supervisor/controller's private state may issue one nonserializable
clearance bound to target, current process, owner session, run and immutable finite
test profile. No exported issuer or caller-supplied boolean. It gates each test
dispatch synchronously; S loss kills the whole worker independently of JS. Closing,
deadline, owner loss, permission failure or fixture phase change revokes it forever.
Restart/cross-target/cross-profile replay is denied. No pool object exists before
clearance. A later productive **probe**, not metadata work, demonstrates admission.
Tests of this copy establish harness behavior only; real owner integration is later.

## 4. Disposable target and privilege requirements

Reuse the existing inspected target **provider**, not `createHarness()` unchanged.
Keep the pinned PostgreSQL 16 image digest from `postgresHarness.ts`, local Docker
endpoint validation, exact container ID/name/run label, random loopback port and
credentials, tmpfs data directory, no persistent bind/volume, PostgreSQL version,
primary and durability checks. Use only a newly provisioned proof container; no
existing development container, compose database, Neon endpoint or arbitrary URL.
Docker is an optional proof dependency, not a local product requirement.

P verifies ownership before the first DB connection and again before signaling or
cleanup. In bootstrap DB, verify server settings/role; create one unique test DB
and record its OID. Validate that mapping for every actor. Restart tests preserve
the **same container, server lifetime and database OID**; replacing the DB is not
restart evidence. Server restart/power-loss/storage-durability proof is excluded.

| Configuration / actor                                  | Requirement                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `MP_PG_VERIFIED_TARGET`                                | Existing provider's validated injection, held only by trusted fixture provisioning. Never accept it merely because JSON parses or NODE_ENV/test DB name matches. No secret serialization in output.                                                                            |
| `DATABASE_URL`, `ROBINHOOD_RPC_URL`, all ambient `PG*` | Remove from child environment; no dotenv, config discovery, Prisma singleton or browser import. Explicit pg/owner target objects only. Do not read or print root .env contents.                                                                                                |
| Proposed `MP_D1_PROOF_GROUP`                           | Explicit enum offline / postgres / process / backend / prepared; deny missing or unsupported selection. Group selection alone does not establish target ownership or authorize execution.                                                                                      |
| Bootstrap provisioner P                                | Disposable-container superuser/CREATEDB/CREATEROLE only for fixture lifecycle: existing migrations and test grants/probes. No bootstrap secret in W or S's worker environment.                                                                                                 |
| Controller/owner worker                                | Dedicated NOSUPERUSER, NOCREATEDB, NOCREATEROLE, NOREPLICATION, NOBYPASSRLS role; CONNECT only target, schema USAGE, minimal probe SELECT/INSERT, required advisory/catalog functions and pg_read_all_stats. No SET ROLE/admin membership or canonical-table writes.           |
| Observer A                                             | Separate nonsuperuser login, CONNECT bootstrap only; pg_read_all_stats and needed catalog reads. Revoke PUBLIC CONNECT on target and do not grant A target CONNECT. No signaling, fixture DML, role creation or prepared resolution.                                           |
| Fixture Q / backend signaler                           | Explicitly selected fixture actor, limited to owned DB/fixture locks; signaling requires pg_signal_backend or membership in target role, never superuser worker backends. Resolve only verified fixture PID + backend_start + database OID; recheck immediately before signal. |
| Prepared cleanup                                       | Same preparing role or isolated admin; COMMIT/ROLLBACK PREPARED requires a target connection and cannot run inside a transaction. Available only after admission is closed and cleanup authorization applies.                                                                  |

Use bootstrap DB for A's activity/prepared observations; a target observer would
itself veto B. Q, seeders, lockers and post-clearance readers connect to target
only at named barriers and must close before any positive census. No pg_stat_activity
query-text logging. Table/trigger/role names are fixed or locally generated,
validated and identifier-quoted; values are bound parameters.

Permitted future fixtures: existing seven migrations in the unique disposable DB,
one small `d1_probe` table with a unique key/value and at most three rows, a deferred
constraint-trigger lock latch, and minimal roles/grants. No application migration
or Prisma schema change. Synthetic coordinates use `(4663, tokenAddress)` with
fixed fixture addresses. A probe INSERT models invisible claim insertion without
implementing a durable claim or seeding a semantic receipt.

Prepared cases need a **separately provisioned** owned server configured at startup
with `max_prepared_transactions=4`, at most one prepared fixture per case and a
bounded GID manifest. Default disabled configuration is insufficient for positive
prepared-work evidence. Do not restart or reconfigure a shared server to enable it.
[PostgreSQL prepared settings](https://www.postgresql.org/docs/16/runtime-config-resource.html).

Future cleanup order: permanently close admission; stop owned worker trees; release
fixture latches; independently check backends and prepared work; resolve only exact
owned GIDs after authorization; close clients; verify no leaks; drop unique DB and
roles, then remove only the inspected owned container. DROP DATABASE FORCE cannot
resolve prepared work and must not hide leak failures. If cleanup cannot classify
the state, retain bounded target identifiers, report uncertainty and stop. Container
disposal is an explicitly authorized last resort after recording evidence, never a
passing cleanup assertion. No host-wide PID kill, database scan/drop or Docker prune.

## 5. Deterministic experiment matrix

Actors: P provisioner; S outermost named-Job supervisor; W old worker; W2 fresh
worker with no invocation memory; L/L2 PostgreSQL backends; A bootstrap observer;
Q explicit target fixture locker/reader, closed before positive clearance.
All groups below are **designed, unimplemented and unexecuted**.

Common rules (apply to **every** row): one fault schedule, one admission attempt,
no retry-until-green, same target, bounded IPC messages and immutable statement IDs.
Emit ATTEMPTED / DELEGATED_TO_PG / SERVER_BARRIER / ACK_WITHHELD / PROCESS_EXIT /
BACKEND_GONE / ADMISSION_DENIED or ADMITTED separately. IPC observations establish
program order; independent pg_locks/pg_stat_activity/pg_prepared_xacts and committed
reads establish server state. Delegation alone is never a server barrier.

Each IPC/server observation barrier has <=3 s and <=20 observation dispatches,
one outstanding query, <=100 ms per observer request, all inside the case watchdog.
Polling waits back off only between actual observations; elapsed sleeps never
establish concurrency. Case cap <=10 s, selected work batch <=120 s, outer launcher
<=240 s using existing provisioning/validation/process/metrics/cleanup sublimits.
Additional one-shot experiments do not enlarge those limits; split explicitly
selected batches if needed. Operator-style startup has its own unchanged stricter
limits in section 6; fixture waiting never extends those deadlines.

On any timeout, close admission, revoke permits and actively end owned requests /
processes within their authorized group; a Promise.race alone is not cancellation.
Classify missing environmental evidence INCONCLUSIVE and a violated observed oracle
FAIL. Record the failed state **before** cleanup. In every row cleanup follows
section 4, <=20 s container cleanup and remaining total; uncertainty never becomes
PASS. The cleanup column adds row-specific actions.

| Case / group                                         | Setup, actors, deterministic barrier and injection                                                                                                                                                                                                                       | PostgreSQL state / expected admission                                                                                                 | PASS evidence and fail-closed oracle                                                                                                                                                                                                                                                                                                                           | Cleanup addition                                                                                                                                |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| D1-01 Fresh startup / postgres                       | P seeds only probe schema then closes target clients. S proves exclusive empty prior membership; W2 requests clearance. No injected fault.                                                                                                                               | Only L2 in target, no prepared work; identity then B then Pq may clear.                                                               | Exactly 3 reference startup dispatches before any probe pool/BEGIN; bounded fresh controls, retained Job authority, one admitted probe. Wrong identity/lock/permissions/time denies.                                                                                                                                                                           | Close probe/owner; verify no peers or prepared work.                                                                                            |
| D1-02 Old dispatch capability / process              | Pause W before query while its connection is absent/idle; prove its queued IPC dispatch/reconnect route exists. Ask S to admit W2 before exclusion; release W only in negative-control fixture.                                                                          | Empty backend snapshot is possible while W can reconnect. No E; W2 stays closed, zero owner SQL.                                      | Negative control proves W can submit on owned target; real path denies until whole old tree excluded. After exclusion, attempts through old worker/descendant cannot execute or reconnect. Ignoring old capability fails even with clear catalogs.                                                                                                             | Stop all owned descendants; close negative-control sessions; never overlap a positive probe with the adversary.                                 |
| D1-03 Exit after claim INSERT dispatch / process     | Q holds fixture lock; W delegates probe INSERT whose trigger waits on it. A confirms exact L wait/lock and an independent Q read proves row invisible. Exit W before delivery/ack; start W2.                                                                             | Missing committed row plus old L executing/aborting; E alone cannot clear Q.                                                          | PROCESS_EXIT and BACKEND_GONE are distinct; no speculative INSERT/BEGIN/pool. Retained L is a B veto. If server already drained, clearance additionally requires complete fresh census, never row absence alone. Missing controlled overlap is INCONCLUSIVE.                                                                                                   | Release Q, close it; observe L completion/absence and exact persisted row count; no replay.                                                     |
| D1-04 Open old transaction / postgres + process      | W BEGIN/INSERT acknowledges but waits before COMMIT; Q proves invisibility then disconnects. Start replacement admission while W/L remains idle-in-transaction. Include separate owner-lock-session loss with transaction L retained.                                    | Open old transaction; advisory lock may be obtainable on another session.                                                             | New controller denies E while W can dispatch; advisory reacquisition cannot clear. After excluding W, independently observe remaining backend or its completed abort before new clearance. No COMMIT/ROLLBACK inferred from process exit.                                                                                                                      | Bounded old rollback/close for ordinary variant; process variant only under process permission.                                                 |
| D1-05 Delayed / unknown COMMIT / postgres + process  | Deferred constraint trigger blocks real COMMIT on Q's advisory latch; A proves L Lock wait, Q verifies no visible row. Lose W acknowledgment/context and start W2; paired variant lets COMMIT finish but suppresses delivery at public pg seam.                          | First: real transaction outstanding/invisible. Pair: committed row, local unknown COMMIT.                                             | B denies while L or Q exists. No synthetic delivery delay described as physical COMMIT stall. After all effects finish and Q closes, cleared primary read sees exact committed/absent row with no repeated insertion or callback receipt.                                                                                                                      | Release latch; classify via fresh post-clearance read. Preserve local unknown outcome; no compensating DML.                                     |
| D1-06 Cancel / terminate uncertain backend / backend | L waits inside INSERT or deferred COMMIT. A verifies PID/backend_start/DB; authorized signaler sends pg_cancel_backend or bounded pg_terminate_backend at named server barrier. Retain canceled session idle/failed transaction where possible.                          | Signal may be delivered while L/effect remains; cancellation can leave a session.                                                     | Signal true, SQLSTATE, client error and local disposal never clear. Peer still vetoes. Only later fresh full census can clear; current committed/absent result is observed, never guessed. Wrong PID identity denies signal.                                                                                                                                   | Signal only exact owned PID; independently verify actual exit and prepared census.                                                              |
| D1-07 Outermost supervisor restart / process         | Kill **S holding the sole Job handle**, not just W, at four barriers: before identity, after identity, between B/Pq, after positive census before probe. W plus descendant attempts dispatch/reconnect. P/A retains no Job handle/producer authority; same DB preserved. | Kernel must exclude old tree; old PostgreSQL L may survive. Fresh S starts closed and must obtain new named Job, identity and census. | OS creation/assignment/handle evidence, S process-handle exit, old descendant termination and fresh named-Job creation with no existing-object adoption; no old continuation. A retained higher supervisor or missing handle evidence is INCONCLUSIVE, not outermost-death PASS.                                                                               | Reap exact owned processes; never substitute target replacement. Failed new-Job creation ends attempt; no loop.                                 |
| D1-08 Repeated total memory loss / process           | Three finite W generations on same DB: lose context after invisible INSERT, after delegated COMMIT and after successful census. Each new process receives only target/profile, no priorMutation, PID list, clearance or receipt.                                         | Old result may be absent, committed or still delegated.                                                                               | Every generation independently starts closed, excludes predecessors and runs full fresh census; exact rows/counters unchanged by speculative recovery. Stale/cross-target/serialized clearance denied before probe.                                                                                                                                            | Close each generation within watchdog; preserve target through all three, then common cleanup.                                                  |
| D1-09 Prepared census and handoff / prepared         | Enabled isolated server: W INSERT/PREPARE one owned GID; close W/backend, then census. Also schedule real PREPARE publication and backend exit across B/Pq boundaries, and an already-prepared control.                                                                  | No original backend may remain while prepared effect exists.                                                                          | Prepared work vetoes regardless of GID/role; never exempt fixture. Source-reviewed publication/exit order and real barrier evidence required for handoff PASS. Sequential query hooks only prove reference order; instrumented single-G variants cannot prove unmodified G. Disabled feature or missing real handoff barrier is INCONCLUSIVE for that subcase. | Close gate; resolve exact owned GID with authorized preparing role/admin; verify no prepared work. Unknown GID vetoes and stops normal cleanup. |
| D1-10 Incomplete census / postgres + offline         | Create foreign-role idle/active peer, then restricted census role; separately revoke required catalog/function access in fixture and inject null/malformed/truncated controls at test seam.                                                                              | Peer exists; ordinary user may see existence but hidden query columns. Permission/result controls may be unavailable.                 | Real peer always vetoes; missing pg_read_all_stats policy or denied/null controls deny. Injection validates parsing only; cannot replace real permission tests. No observer exception, LIMIT-based empty proof or permission fallback.                                                                                                                         | Restore fixture grants only with admission closed; close intentional peers.                                                                     |
| D1-11 Census/admission race / process                | Pause after Pq success before probe. Attempt old worker descendant/reconnect; separately kill S or invalidate owner/deadline and release a delayed successful census result. Include new-Job name contention.                                                            | With valid E old submission is impossible; after loss the gate must be unusable.                                                      | No probe dispatch across lost authority/deadline/owner; stale result never reopens. Finite pre/post barriers prove retained exclusion across observation-to-use interval; catalog polling is not the fence. If adversary dispatches under allegedly retained E, FAIL even when row write is harmless.                                                          | Reap race actors and close owner; no same-invocation reacquisition.                                                                             |
| D1-12 Positive re-admission / postgres + process     | Pair committed and rolled-back old probes, initially denied at explicit old-work barrier. Finish/classify old work, exclude producers, close Q/seeders; start a separate fresh W2 on same target.                                                                        | Exactly L2, no prepared work; old committed effect or verified absence is stable under E.                                             | Fresh identity+B+Pq, one nonreusable clearance, then exactly one bounded primary read/probe. Committed row appears once; aborted row absent; no replay/new ordinal/RPC or recovered C/O receipt. Failure of any prerequisite denies.                                                                                                                           | Record interpretation before cleanup; verify zero backends/prepared work/process leaks.                                                         |

For D1-09, the exact unmodified one-G query and genuine server handoff barrier
remain open design work. No source patch/debugger extension is presumed authorized.
If a deterministic barrier cannot be built with permitted fixture tools, preserve
INCONCLUSIVE and stop the fixed-G gate; do not substitute random timing stress.

## 6. Resource impact and fixed-G discrepancy

No current limit or immutable profile changes. Reference B/Pq ordering is a
**proposed test-only deviation** from the single-G specification, exposed here
before implementation. It provides a diagnostic reference, not fixed-G acceptance.

| Resource              | Estimate / required accounting                                                                                                                                                                                                                                                                                                                                       |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Startup SQL           | Existing owner: 1 identity dispatch. Proposed production design: identity+G = 2. Reference harness: identity+B+Pq = **3**, zero transaction attempts at startup. Full denial prefix is 0 without E; 1–3 after E. No hidden SET/disposal SQL.                                                                                                                         |
| Profile discrepancy   | Replacing one G by two census statements adds 1: arithmetic would be ACQUIRE 88 / RECOVER 60 / REUSE 11 / HOLD 22 rather than 87/59/10/21. These are counterfactual figures, **not adopted profiles**, despite fitting 96. Baseline owner's single-control accounting cannot run either new startup design unchanged.                                                |
| Backend/catalog reads | Reference: one exhaustive activity predicate and one prepared predicate, serialized, with bounded controls; aggregate output <=8,192 bytes. Output size does not bound server scan work. Record all catalog/privilege subqueries and measure on the pinned build. No startup polling.                                                                                |
| Connections           | One direct owner through census/probe lifetime. Zero pool objects before clearance; at most one separate probe transaction connection afterward, disposed before next admission. A's one bootstrap observation connection belongs to fixture ledger and never receives target CONNECT. Intentional Q peer is always a veto until closed.                             |
| Setup / cleanup       | Keep combined **2,000 ms**, setup <=1,500 and reserve >=500 cleanup. For comparison require **combined B+Pq <=500 ms**, not 500 each. Direct connect, target/control validation and supervisor verification share setup. Existing expired-acquire teardown and cumulative-charge defects prevent an authentic owner fit claim.                                       |
| Shared processing     | Keep **3,000 ms**, one cumulative meter for detachment, IPC/control validation, mapping, decisions and results, including errors/nesting. No per-restart refund within one invocation. O(1) bounded control parsing; OS process scans bounded by fixture actor cap. No measured CPU or latency result exists yet.                                                    |
| Other caps            | Keep 96 reserved SQL, 6 attempts, ordinary 20,000 ms, terminal 5,000 ms, claim 3,000, O/F/R 4,000 each, existing pool caps and controller <=210,000 ms. G/census control output and sanitized diagnostics retain existing byte caps.                                                                                                                                 |
| Supervisor/fixtures   | Initial provision, migrations, role grants and process startup belong to separately traced bounded fixture setup. A per-invocation stop/reap/query is part of startup maintenance cost even if performed by a fixture actor; cannot move it outside 2,000 ms to claim operator feasibility. A slow maintenance reset yields safe unavailable status, not extra time. |

Use the closure's corrected timing oracle in the test-only model:
`D_setup=min(t0+1500,runDeadline-500)`,
`D_census=min(censusStart+500,D_setup,runDeadline)`, and after setup charged once,
`D_teardown=min(runDeadline,cleanupStart+max(0,2000-chargedSetup-chargedPriorCleanup))`.
At setup 1,500, disposed cleanup 250 totals 1,750; unresolved cleanup at 500 totals
2,000 and stays uncertain. Late result delivery cannot renew either deadline.
The model is not a fix to the real owner and does not establish its feasibility.

Proposed outer fixture bounds: <=8 contained processes, <=8 total connections,
<=3 probe rows and <=1 prepared transaction per case; <=256 fixture SQL dispatches
per case **including observation/cleanup**, <=64 of those preallocated for cleanup.
Precompute each concrete case plan before running; reject a plan exceeding those
fixture caps. No counter reset on fault/restart. Separate operator and fixture
ledgers, with every externally performed per-invocation maintenance action also
reported in the combined startup cost. One bounded sanitized evidence artifact
<=1 MiB per selected batch; product-style summaries <=64 events / 65,536 bytes,
<=4,096 bytes per event. No credentials, raw SQL parameters/query text or payloads.

**Current single G cannot be claimed sufficient.** Its SQL order/lifecycle proof,
real timing, privilege checks and real owner construction are missing. Reference
PASS plus an additional-query discrepancy leaves fixed-profile D1 **unproved**.
Any proposal to adopt extra SQL or change the profiles requires separate D1/D5
design review; arithmetic headroom is not authorization.
Proceeding requires either a separate proof of single-G compatibility within the
unchanged profiles or a future reviewed architecture/budget revision. Neither
alternative is approved by this documentation PR; 88/60/11/22 remain counterfactual
estimates, not approved profiles.

## 7. Verdict rules and proposed implementation files

Report separate outcomes for (a) harness exclusion/reference clearance and (b)
compatibility with single-G/fixed profiles. Overall D1 proof PASS requires **both**.

- **PASS:** reviewed ownership/launch/credential assumptions and lifecycle argument;
  every required schedule/subcase has deterministic real evidence; zero preclearance
  productive dispatch, outermost-death exclusion and same-target re-admission;
  no peer/prepared handoff false-clear; exact single-G ordered census and unmodified
  resource limits measured; clean bounded teardown. Passing denial cases is expected.
- **FAIL:** any observed productive admission with a capable old producer/unresolved
  effect, survived old dispatch under claimed exclusion, false census clearance,
  reused capability, uncharged dispatch/resource overrun presented as success,
  or leakage outside owned target. Deny safely and stop further proof stages.
- **INCONCLUSIVE:** missing privilege/OS/daemon support, unestablished target or
  containment, missing real server overlap/handoff barrier, skipped prepared tests,
  incomplete traces/source review, or cleanup/outcome ambiguity. A safely denied
  unavailable environment is not positive proof. Reproducible measured budget
  overflow fails that candidate's budget gate; it is not cured by calling it unknown.

Even complete harness PASS applies only to the verified Windows/pinned PostgreSQL
fixture and participating actors. It creates no production supervisor, provider,
metadata authority or deployment approval. Sequential-reference PASS is useful
mechanism evidence, with fixed-G compatibility INCONCLUSIVE or FAIL as observed;
it never permits D5 implementation while required D1 evidence remains unresolved.

Exact proposed files, none implemented by this assessment:

| Path                                                   | Proposed responsibility / execution group                                                                                                                                                                |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/db/test/metadataRestartProofSupport.ts`      | Private explicit-target fixture adapter, roles, observer separation, B/Pq reference, bounded ledgers and IPC/server barriers; no production imports that discover environment.                           |
| `packages/db/test/metadataRestartProof.unit.test.ts`   | Offline invalid target/capability/result/deadline/replay/ledger checks; no DB or real process termination.                                                                                               |
| `packages/db/test/metadataRestartProof.safe.d1.ts`     | Explicit selected harmless integration schedules: fresh startup, peer/permission denial, graceful transaction closure and reference positive clearance; all DB writes still need separate authorization. |
| `packages/db/test/metadataRestartProof.process.d1.ts`  | Owned worker/outermost supervisor death, repeated memory loss and census/admission races.                                                                                                                |
| `packages/db/test/metadataRestartProof.backend.d1.ts`  | Real COMMIT latch, cancellation/termination and acknowledged-versus-unknown outcomes; signaling isolated from ordinary cases.                                                                            |
| `packages/db/test/metadataRestartProof.prepared.d1.ts` | Prepared veto, publication/handoff and owned resolution, conditional on supported server configuration/barriers.                                                                                         |
| `packages/db/test/metadataRestartProofChild.ts`        | Minimal trusted worker with fixed statement IDs, explicit credentials and barriers, no C/O/F/acquisition code or serialized clearance.                                                                   |
| `packages/db/test/metadataRestartProofSupervisor.ps1`  | Named-Job finite supervisor, create-new-only ownership, suspended assignment, sole private handle, zero-active completion and sanitized native evidence; explicit Windows scope.                         |
| `packages/db/test/runMetadataRestartProof.ts`          | Standalone opt-in launcher reusing inspected disposable-target provider, group selection, budgets and cleanup. Must not invoke existing run-all integration suite.                                       |
| `packages/db/vitest.d1.config.ts`                      | Explicit selected `*.d1.ts` suites, one worker, no default-suite discovery; offline unit remains nondisruptive.                                                                                          |

Reuse `dockerTestSupport.ts`, image/inspection/connection primitives from
`postgresHarness.ts` and appropriate contained-process helpers by import. Default
proposal leaves those existing files and package scripts unchanged. If an extension
is unavoidable, first identify its exact diff and scope for review; never put D1
faults on the existing `test:postgres` path. No production-facing export, source
owner/driver/budget change, schema/migration, dependency, CI change or full C/O/F
implementation is included. Future single-G SQL belongs privately in proof support
only after an exact query/barrier design is reviewed; a copied test owner cannot
prove authentic production-owner enforcement.

Separate authorizations required before proceeding:

1. **Test-only implementation:** the above files, candidate assumptions and
   diagnostic two-query reference deviation. This alone authorizes no DB execution.
2. **Ordinary isolated PostgreSQL execution:** owned container/DB/roles, existing
   migrations, probe DDL/DML, read-only observation/EXPLAIN, graceful close and
   bounded owned fixture cleanup; no staging/production.
3. **Process faults:** exact owned workers, descendants and outermost S termination
   at named barriers, plus any proposed per-object security controls. No host-wide
   process/ACL/service manipulation.
4. **Backend faults:** only verified fixture PIDs, bounded cancellation/termination,
   deferred-COMMIT latch and declared public-seam acknowledgment loss.
5. **Prepared work:** separate configured disposable target, PREPARE and exact owned
   COMMIT/ROLLBACK PREPARED cleanup. Unsupported settings do not authorize restart.

Physical server restart, network fault tools, patched PostgreSQL/debugger hooks,
host security changes and durable invocation storage are excluded and would each
need their own concrete proposal. The initial assessment authorized no publication.
The later documentation-only commit/push/Draft PR authorization is recorded below;
it grants no implementation, execution, merge or deployment authority.

Production B2C-B still needs a real independently enforced target provider,
single-G catalog/lifecycle and permissions proof, authentic owner lazy construction
and corrected startup/teardown/processing accounting, D3 dispatch enforcement,
D4 terminal admission, D7 read freshness, complete D2 finite incident predicates,
production assurance, measured D5 full C/O/F and R/F paths and all original
A01–A30/E01–E08 acceptance. Shared hosted Neon/Netlify does not meet this isolated
boundary by assumption. No local result removes those blockers.

## 8. Documentation change report and validation scope

| Exact path                                            | Change type | What changed / why                                                                                                                                                                                                                                                                                                           |
| ----------------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/architecture/MP-007B2C-B-D1-PROOF-EXECUTION.md` | Added       | Verified PR #35 baseline, formal safety invariant, concrete conditional Windows boundary, disposable-target/permission contract, requested twelve-case matrix, explicit two-query resource discrepancy, exact proposed files and separate authorization/verdict gates, to make a D1-only implementation decision reviewable. |

The initial assessment added only this Markdown specification and left it
uncommitted. No previous design, closure, task, ADR, Skill or repository instruction
changes. Validation is limited
to formatting, local links/fragments, matrix/required-topic coverage, independent
arithmetic and whitespace/scope checks. Application lint/typecheck/test/build and
all DB/process/fault execution are outside this assessment's authorization.
Validation passed: changed-file Prettier, all 15 local links (no fragment links),
all twelve requested matrix rows exactly once, required-topic assertions,
independent profile/setup/cleanup arithmetic and direct untracked-file whitespace
checks. At that assessment's completion, tracked diff was empty and the sole
untracked change was this specification.
Git's no-index whitespace check against NUL returns the normal difference status
1 with no whitespace diagnostics; the separate direct whitespace assertions pass.
None of these checks is D1 verification.

### Documentation-only delivery authorization — 2026-10-24

The user subsequently authorized this single-file documentation delivery from
latest verified main on `docs/mp-007b2c-b-d1-proof-execution`, with commit message
`docs(mp-007): specify D1 restart feasibility experiments` and a Draft PR targeting
`main` titled `docs(mp-007): D1 operational restart proof specification`.
The delivery fetch again verified main at
`fdd2d5e8345629f531d503b91f9e9e9ec1b1aad4`. This authorization covers only the
documentation commit, push and Draft PR, with no automatic merge.

Delivery clarifications explicitly retain the Windows-only candidate, independent
failure exclusion, three-versus-two startup dispatch discrepancy, counterfactual
88/60/11/22 estimates, separate single-G proof or reviewed architecture/budget
revision, D1 operational NO-GO and D5 unmeasured status. All D1-01 through D1-12
matrix rows are preserved without content changes. Previous design/closure/task
documents and accepted ADRs remain unchanged. No harness is implemented or run;
database/process/backend/prepared-work fault execution remains unauthorized.

Before commit, repeat formatting, local-link, exact matrix-preservation, resource
arithmetic, historical-consistency and one-file scope checks. Report their results
and the actual commit/PR identifiers separately; documentation delivery does not
verify or approve D1.
