# MP-007 D1-D — Retained prepared-lock reconciliation

Date: 2026-10-31, Europe/Warsaw. **Read-only reconciliation complete.**
The fixed virtual-transaction join is a confirmed false-negative oracle defect.
The complete PD1-08 denial/rollback/recovery proof remains **INCONCLUSIVE**.
No harness correction, admission, resolution, application-data read, DDL/DML,
cleanup, suite rerun or Docker lifecycle action was performed.

## Target and scope

HEAD and local `origin/main` remain PR #42's merge
`892308907839c1264a860be86cfe0ff24dadf792`. The reviewed harness, corrected
inventory helper and all historical proof files retain their pinned hashes.
The previous proof authorization remains consumed; this operation used a new
read-only-only wrapper and distinct evidence/dispatch marker.

Before any SQL, outer checks verified exact container ID/nonce/purpose, original
creation/CID receipt, pinned configured/actual image, entrypoint/arguments,
environment, mounts, ports, logging, limits, running state, private-manifest
schema/hash/ACLs and path ancestry. The manifest was not rewritten or exported.
Docker control data and binary version were checked before SQL; each SQL session
then independently matched the server identity. The corrected protected inventory
matched before and after:
`c6908cfa5c432e442ff9c36cb6a014fa6ee674a7db404e685da20c22e6cb5738`.
All nine original containers, ten volumes and six networks remained unchanged.

| Identity           | Verified value                                                                                 |
| ------------------ | ---------------------------------------------------------------------------------------------- |
| Container          | `eb08b72a308a0757a6feab6f26ac49685612c00372b29e1d30e60b31d8f4716d`                             |
| Nonce / purpose    | `2dfeca7d1fec41d28e210f9c013ead09` / `mp007-d1d-prepared`                                      |
| Endpoint           | `127.0.0.1:53780`; fixed `npipe:////./pipe/dockerDesktopLinuxEngine`.                          |
| Server             | PostgreSQL 16.11, system identifier `7702549985269162023`, primary, exactly one prepared slot. |
| GID                | `mp_d1_62d56f9712af4cf88808b9dcc33c2aad`                                                       |
| Owner              | `mp_d1_worker_2fe6f44cff6f`                                                                    |
| Database           | `mp_d1_e974d21e67a64086a7ee959402a29ae6`, OID `16389`.                                         |
| Xid / prepared UTC | `775` / `2026-10-31T08:37:02.005865Z`                                                          |

Three complete cluster-wide censuses retained exactly this tuple, one expected
fixture database and its three expected restricted roles. Database ownership
matched bootstrap `mp_b2ba_verify`; the `mp_d1` namespace and both tables/indexes
are owned by `mp_d1_owner_2fe6f44cff6f`. Exact names, OIDs, role attributes and
the original one-PREPARE trace establish isolated-fixture provenance; prefix
matching alone is not used. No unknown prepared transaction or resource appeared.

## Observed locks

The auditor deliberately captured all PID-NULL locks without filtering by an
assumed virtual ID. It also captured locks in the exact fixture database,
transaction-ID locks for xid 775 and virtualxid locks. Relation names were
resolved from `pg_class`/`pg_namespace` **inside the fixture database**.

Thirteen detached lock rows were identical between the bootstrap and fixture
snapshots, excluding the enclosing snapshot row-count annotation. Every detached
row has holder `virtualtransaction='6/2'`, SQL `pid=NULL`, and `granted=true`:

| Lock target                                 | Observed modes                                                       |
| ------------------------------------------- | -------------------------------------------------------------------- |
| transactionid `775`                         | `ExclusiveLock`; exactly one anchor.                                 |
| `mp_d1.execution_control`, relation `16425` | `AccessShareLock`, **`RowExclusiveLock`**.                           |
| `execution_control_pkey`, relation `16453`  | `AccessShareLock`, `RowExclusiveLock`; page 1 `SIReadLock`.          |
| `mp_d1.probe`, relation `16455`             | `AccessShareLock`, `RowExclusiveLock`, `RowShareLock`, `SIReadLock`. |
| `probe_pkey`, relation `16470`              | `AccessShareLock`, `RowShareLock`; page 1 `SIReadLock`.              |

There was no detached tuple-lock row and no prepared virtualxid-lock row.
`virtualtransaction` identifies a holder; it is distinct from the `virtualxid`
column identifying a virtual-ID lock target. PostgreSQL normally stores row-lock
information on disk, so absence of a tuple row in `pg_locks` does not establish
absence of a row lock. Relation OIDs only identify names reliably in their own
database. These distinctions follow the [PostgreSQL 16 lock view documentation](https://www.postgresql.org/docs/16/view-pg-locks.html).

Only the auditor's own client was present in each of its two sequential sessions.
There was no remaining admission query, waiting transaction or peer client.
`pg_blocking_pids` returned an empty array for those unblocked auditor sessions.
Therefore PID 0 is **not independently observable now**. PostgreSQL documents 0
as the prepared-blocker representation when an actual backend waits; no new
waiter was created. See [system information functions](https://www.postgresql.org/docs/16/functions-info.html).

## Confirmed defect and remaining uncertainty

The existing oracle requires the exact prepared tuple and global count, originating
backend gone, the expected admission role/database/query waiting on a lock,
blockers exactly `[0]`, a granted prepared xid `ExclusiveLock`, its waiter's
ungranted conflicting xid `ShareLock`, and the control relation's granted
`RowExclusiveLock` on a holder whose virtual transaction equals `'-1/' || xid`.
The separate denial oracle still requires a conclusive server `55P03`/`57014`,
the exact six-command prefix, no issued authority, backend absence and unchanged
control state. A deadline or mere relation lock cannot prove successful denial.

One **materialized lock snapshot** compared the old expression with the observed
unique xid-lock holder:

| Predicate                                          | Result    |
| -------------------------------------------------- | --------- |
| Exact prepared xid anchor count                    | `1`       |
| Detached rows matching `-1/775`                    | `0`       |
| Old control-lock predicate                         | **false** |
| Control-lock predicate using observed anchor `6/2` | **true**  |
| Prepared virtualxid-lock count                     | `0`       |

Thus the control relation lock is present, and the old join discards it. This is
a confirmed sufficient false-negative defect, not an inference from the two
different strings alone. It makes the attribution barrier unable to pass for
this retained holder. It rules out a currently missing **relation** lock; it
does not independently establish the underlying row-lock target or a past/live
takeover wait. The old run did not export individual predicate rows, so additional
historical predicate failures and timeout ordering cannot be excluded. No client
deadline, current catalog row or static code review upgrades PD1-08 to PASS.

The exact upstream **REL_16_11** source corroborates the observed identity.
`MarkAsPreparingGuts` copies the live backend/local transaction ID into the
prepared dummy process; startup recovery instead uses invalid backend ID `-1`
and the permanent xid. `LockGXact` also enforces same-database resolution and
owner/superuser authority. See [twophase.c](https://github.com/postgres/postgres/blob/REL_16_11/src/backend/access/transam/twophase.c) and [backendid.h](https://github.com/postgres/postgres/blob/REL_16_11/src/include/storage/backendid.h).
`PostPrepare_Locks` transfers ownership while excluding virtualxid locks;
the lock snapshot/formatter preserves the holder identity and exposes internal
PID zero as SQL NULL. See [lock.c](https://github.com/postgres/postgres/blob/REL_16_11/src/backend/storage/lmgr/lock.c) and [lockfuncs.c](https://github.com/postgres/postgres/blob/REL_16_11/src/backend/utils/adt/lockfuncs.c).
The generic documentation's `-1/xid` example is consequently not a universal
live-preparation rule. No restart or recovery experiment was performed to test
the startup representation.

## Proposed minimal test-only correction — not implemented

In the existing attribution query, materialize one lock snapshot. From the exact
prepared xid require exactly one PID-NULL, granted transactionid `ExclusiveLock`.
Derive its observed holder virtual transaction, then require the exact control
relation OID in the exact database, with PID NULL, that same holder, granted
`RowExclusiveLock`. Reject zero, duplicate or ambiguous anchors rather than falling
back to a guessed string. Keep the single-slot, exact complete tuple, global
census and originating-backend checks.

Preserve the real expected waiting admission backend, exact query/role/database,
blocker PID 0 and conflicting xid ShareLock. Do not replace these with relation
lock presence or an empty waiter census. Preserve conclusive server rejection,
no authority/state change, exact rollback acknowledgment, empty census, durable
rollback, fresh recovery and bounded accounting/cleanup requirements.

Future offline regressions should cover live `6/2` and startup-style `-1/775`
holders; missing/duplicate/foreign xid anchors; wrong database/relation/mode/PID;
tuple/timestamp mismatches; missing waiter/blocker/conflicting lock; and deadline
without server rejection. The 20-poll/400 ms barrier and 500 ms server/client
ordering remain separately unproved; no allowance or assertion was changed.
The proof harness is untouched, and no new D1 test was run.

## Evidence, limits and disposition

The read-only operation completed at `2026-10-31T08:53:46.2380733Z`. It used eleven
SELECTs of a twelve-statement ceiling, two sequential connections with read-only
startup options, fixed loopback port and exact bootstrap/fixture database names.
The forensic subprocess took 357.8406 ms including its Docker identity calls.
Queries were capped at 500 ms server time, 1 s client wait, bounded row sets with
truncation rejection, and a 30 s dispatch window. No application table or function
was read/called. Target fingerprint, manifest, source hashes and accepted inventory
were checked again afterward. No old evidence was overwritten.

Scoped ESLint, JavaScript/PowerShell syntax, documentation command parsing,
Prettier, whitespace, sanitized-record scanning and current/historical source
integrity checks passed. These checks performed no additional database work.

New files under `tools/mp007-d1d/`:

- `reconcile-locks-once-2026-10-31.ps1`: pinned pre-SQL Docker/manifest/inventory gates and one read-only invocation.
- `reconcile-prepared-readonly.mjs`: bounded catalog-only forensic queries and exact tuple checks.
- `prepared-lock-reconciliation-attempt-2026-10-31.json`: distinct read-only dispatch marker.
- [prepared-lock-reconciliation-execution-2026-10-31.json](../../tools/mp007-d1d/prepared-lock-reconciliation-execution-2026-10-31.json): immutable raw sanitized snapshots, SHA-256 `6B7D02C983C74862E5278011DFF4A3BBBF248B3B2EDEC0AF0FE8F555BEDBEEEF`.
- [prepared-lock-reconciliation-review-2026-10-31.json](../../tools/mp007-d1d/prepared-lock-reconciliation-review-2026-10-31.json): derived findings, complete detached lock set, predicate comparison, limits and explicit uncertainties.
- `postgres16-prepared-lock-source-evidence-2026-10-31.json`: official documentation URLs and exact release-tag source paths/blob identities. The GitHub plugin was used read-only for tagged source; no source was installed or executed.

**GO for separately authorized exact-tuple rollback/validation under the
[recovery plan](MP-007-D1-D-EXACT-TUPLE-RECOVERY-PLAN.md), with all fresh gates
required.** Fixture cleanup is a distinct phase, gated on verified rollback and
explicit cleanup authorization. The transaction, database and roles remain
retained now; no recovery authority is implied by this report. A planned operator
rollback does not repair or pass the original experiment.

Residual risks are the occupied prepared slot and retained locks, volatile tmpfs,
unproved historical waiter/server-denial evidence, and the non-atomic interval
between checking the complete tuple and issuing the GID-only resolution command.
Exclusive operator control is required; uncertainty means STOP, not retry.
PD1-08 rerun, D1 operational clearance, full D5 feasibility and production B2C-B
remain **NO-GO**.

Documentation change report: **Added**
`docs/operations/MP-007-D1-D-PREPARED-LOCK-RECONCILIATION.md` for the observed
locks, confirmed predicate defect, uncertainties and source provenance. **Added**
`docs/operations/MP-007-D1-D-EXACT-TUPLE-RECOVERY-PLAN.md` for separately reviewable
exact rollback/validation and conditional cleanup phases. **Updated**
`docs/operations/MP-007-D1-D-PROVISIONING-PREPARATION.md` to link these findings and
the recovery gate while retaining the unresolved transaction status. No ADR,
task, Skill, repository instruction, production code or proof harness changed.
