# MP-007 D1-D — Retired target and minimal oracle repair

Date: 2026-10-31. **Incident closed with evidence preserved; target retired and
excluded from reuse. PD1-08 remains INCONCLUSIVE.** The closure is administrative:
it does not establish transaction resolution, recovery or cleanup. No Docker or
PostgreSQL operation was performed for this work.

## Incident disposition

Retire exact container
`eb08b72a308a0757a6feab6f26ac49685612c00372b29e1d30e60b31d8f4716d`, name
`mp-b2ba-2dfeca7d1fec41d28e210f9c013ead09`, ownership nonce
`2dfeca7d1fec41d28e210f9c013ead09`, purpose `mp007-d1d-prepared`.
Its former SQL endpoint `127.0.0.1:53780`, system identifier
`7702549985269162023`, private manifest and capabilities are historical evidence,
not selectors or credentials for any future target. Do not restart, reconnect to,
adopt, repurpose or remove this target under this task. Private artifacts remain
unchanged and must never be rebound to another container. No denylist or
production runtime feature is introduced; this is the explicit operator retirement
disposition, with the already consumed execution wrappers retained as evidence.

The [single execution](MP-007-D1-D-FIRST-PREPARED-EXECUTION.md) acknowledged one
PREPARE and failed the attribution barrier. Independent
[read-only lock forensics](MP-007-D1-D-PREPARED-LOCK-RECONCILIATION.md), completed
at `2026-10-31T08:53:46.2380733Z`, subsequently confirmed exactly this tuple:

| Field          | Historical observed value                |
| -------------- | ---------------------------------------- |
| GID            | `mp_d1_62d56f9712af4cf88808b9dcc33c2aad` |
| Owner          | `mp_d1_worker_2fe6f44cff6f`              |
| Database       | `mp_d1_e974d21e67a64086a7ee959402a29ae6` |
| Transaction ID | `775`                                    |
| Prepared UTC   | `2026-10-31T08:37:02.005865Z`            |

The [Phase A attempt](MP-007-D1-D-RECOVERY-PHASE-A-ATTEMPT.md) stopped before SQL,
with `D1_INVENTORY_EXCLUSION_NETWORK`: **zero rollback dispatches and no rollback
acknowledgment**. The old recovery plan is historical and superseded for this
retired target; its earlier conditional GO is not current recovery readiness.

The latest **recorded Docker evidence**, not a fresh observation in this task,
shows exit code 255, finish time `2026-10-31T19:11:20.7641356Z`, zero restarts,
no active owned bridge endpoint and no runtime published port. The two
[network-attestation captures](MP-007-D1-D-RECOVERY-NETWORK-ATTESTATION.md) agree.
The changed bridge and historical container lifecycle were correctly rejected
by the shared comparator. No inventory bypass or comparator change is needed.

PGDATA was tmpfs. Its lifecycle provides no persistent cluster-continuity guarantee
after the exit. There is no current SQL census, current system-ID attestation,
acknowledged rollback, verified probe/checkpoint rollback, fresh recovery authority
or verified fixture cleanup. Do not infer any of those from disappearance of the
endpoint, volatile storage or administrative retirement. The historical prepared
transaction remains **unresolved in the evidence record**, with current presence
unattested; no new observation claims it still exists or has been resolved.

Original execution, forensic, network, failed-recovery receipts and their hashes
are preserved in `tools/mp007-d1d/retired-target-incident-2026-10-31.json`.
Historical D1-B/C results and the accepted inventory baseline remain unchanged.
Do not overwrite dated reports to make their original runtime findings appear
current. The current provisioning-preparation header links this disposition.

## Minimal test-only oracle correction

`Fixture.preparedBlocks` previously guessed the detached holder as `-1/<xid>`.
Forensics established that the exact granted xid `775` lock and execution-control
relation lock shared live holder `6/2`, while the guessed join matched no rows.
The previously inspected PostgreSQL 16.11 source explains live and startup-style
representations; the historical evidence and source provenance remain in the
forensic report. No startup/restart experiment was performed.

The test support query now:

1. Materializes one `pg_catalog.pg_locks` snapshot.
2. Selects the complete exact prepared tuple with the original eight bound
   parameters unchanged.
3. Finds detached (`pid IS NULL`), granted transaction-ID `ExclusiveLock` rows
   for that tuple's exact xid. Requires **exactly one** anchor; it never chooses
   an arbitrary row using LIMIT/min/max or an assumed string representation.
4. Derives the observed holder from that anchor and correlates the detached,
   granted execution-control `RowExclusiveLock` through the same holder, exact
   database OID and exact control relation. The waiting transaction's ungranted
   xid `ShareLock` uses the same materialized snapshot.
5. Returns anchor cardinality/holder alongside the existing evidence. The offline
   response validator requires one valid holder in addition to every original
   boolean, full tuple, global prepared count and exact `[0]` blocker requirement.
   Missing or ambiguous anchors cannot pass even if other booleans are true.

This changes test support and its offline unit regressions only. The PD1-08
experiment file, production driver, fixture schema/SQL functions, launcher,
inventory comparator, resource/deadline limits and accepted ADRs are unchanged.
It is not an architectural deviation or a new execution path.

The originating backend must still be gone; the real waiting admission backend
must match PID, database, role, active lock wait and exact query; the conflicting
ShareLock and blocker PID 0 must still be observed. A mere relation lock or client
deadline remains insufficient. Exact server rejection, no takeover/authority,
unchanged control state, exact owned rollback acknowledgment, empty global census,
rolled-back effects/checkpoint, fresh authority and complete bounded cleanup and
accounting remain required by the unchanged prepared experiment and denial/recovery
helpers.

## Explicit offline validation

Only these test files were selected using the offline Vitest configuration:

- `test/metadataPortableD1.prepared.unit.test.ts`: **146/146 PASS**.
- `test/metadataPortableD1.unit.test.ts`: **107/107 PASS**.

Total **253/253 PASS**, one worker, no file parallelism. The tests forbid real
PostgreSQL connections and Docker/process boundary calls unless explicitly
stubbed. Their stubbed SQL strings and responses do not execute SQL.
New regressions cover `6/2` and startup-style `-1/775`, zero/multiple anchors,
missing/malformed holder/cardinality and contradiction between a selected holder
and nonunique cardinality. Existing negative tuple, waiter, control-lock,
conflicting-lock, PID-0, server-denial, rollback and recovery regressions remain.
Query-wiring assertions verify the materialized snapshot, exact granted anchor,
same-holder join, database/relation filters and original waiter/ownership filters.

TypeScript passed through direct `tsc --noEmit -p tsconfig.test.json`; no Prisma
generation or package lifecycle hook ran. Scoped ESLint and Prettier passed.
The first sandboxed Vitest launch failed during esbuild config loading, before
tests started; the same explicitly selected offline command passed with filesystem
access for that loader. No runtime group, lifecycle experiment, build, database
test, Docker command or SQL connection was run.

These are mocked-response and SQL-wiring regressions, not PostgreSQL query-plan or
runtime validation. They do not prove startup recovery behavior or upgrade the
original INCONCLUSIVE proof. The materialized query's actual runtime behavior and
timing remain to be verified on a separately authorized target.

## New target and next review gate

**GO for a subsequent reviewed test-only PR; no PR was created. Runtime execution
and provisioning remain NO-GO without separate authorization.** Review the two
test-file changes and this incident disposition before any new proof attempt.
Historical operator hash pins must not be silently rewritten or old consumed
wrappers reused to run the repaired harness.

A future target requires all of the following:

- A fresh, independently owned container ID, nonce/purpose, unique name, random
  credentials and restricted private manifest/creation receipt. Never reuse the
  retired ID, manifest, capability, port assumption or system identifier.
- A separately reconciled and explicitly accepted **current** inventory with
  provenance. Preserve the old accepted baseline as historical evidence; do not
  silently replace it to accommodate the observed lifecycle changes.
- The separately reviewed pinned PostgreSQL 16 image and independent Docker/SQL
  system-ID match; SCRAM; durability on; pg_stat_statements; exactly one prepared
  slot and sixteen connections; pristine complete cluster census and no peers.
- The reviewed isolation/resource contract: loopback-only random port, 512 MiB
  RAM with equal memory-plus-swap, one CPU, 64 PIDs, 256 MiB tmpfs, local logging
  `1m`, one file, `compress=false`, no unreviewed mount/entrypoint changes.
- An explicit storage/lifecycle decision. If tmpfs is retained, an exit invalidates
  the target for continuation; it cannot support later forensic continuity across
  a stop. Any persistence alternative requires separate review, never a silent
  storage or ownership change.
- A dedicated independent read-only preflight, then separate authorization for
  exactly one bounded prepared-group run, with fresh markers and separate
  sanitized evidence. Preserve exact tuple, lock/waiter/PID-0 attribution,
  conclusive server rejection and uncertainty-preserving resolution/cleanup rules.

Still unproved: runtime blocking attribution and conclusive takeover denial;
the 400 ms attribution barrier versus 500 ms server/client timeout ordering;
acknowledged rollback and post-resolution prepared/lock absence; durable effects
and checkpoint rollback; fresh recovery authority; final fixture cleanup and
complete internal accounting. COMMIT PREPARED, complete 94/96 ACQUIRE and full
protocol feasibility remain outside the completed evidence.

D1 operational clearance, full D5 feasibility and production B2C-B remain
**NO-GO**. All changes are uncommitted.

Documentation change report: **added**
`docs/operations/MP-007-D1-D-RETIRED-TARGET-AND-ORACLE-REPAIR.md` to close the
incident without claiming resolution and document the bounded repair, offline
validation and future gates; **updated**
`docs/operations/MP-007-D1-D-PROVISIONING-PREPARATION.md` with a retirement notice
and historical-status boundary to prevent its old target/readiness statements
from authorizing reuse. No other Markdown, ADR, task or repository instruction
was changed for this task.
