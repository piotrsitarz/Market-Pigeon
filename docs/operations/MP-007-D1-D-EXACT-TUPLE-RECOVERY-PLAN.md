# MP-007 D1-D — Exact-tuple rollback and separate fixture cleanup plan

Date: 2026-10-31, Europe/Warsaw. **PLAN ONLY — NOT EXECUTED.**
The current authorization permits read-only forensics and preparation of this
plan. It does not permit any resolution or cleanup statement below.

Readiness assessment: **GO for separately authorized phase A**, subject to every
fresh gate. **Phase B remains NO-GO until phase A passes and cleanup is explicitly
authorized.** Both ordered phases may be reviewed and authorized together, but
phase B must still stop unless all phase-A postconditions are established.
This plan never authorizes a proof rerun, admission, capability reuse, container
lifecycle action, production/staging access or COMMIT PREPARED.

## Immutable target and exact tuple

| Binding                       | Required exact value                                               |
| ----------------------------- | ------------------------------------------------------------------ |
| Container ID                  | `eb08b72a308a0757a6feab6f26ac49685612c00372b29e1d30e60b31d8f4716d` |
| Ownership nonce / purpose     | `2dfeca7d1fec41d28e210f9c013ead09` / `mp007-d1d-prepared`          |
| Docker endpoint               | `npipe:////./pipe/dockerDesktopLinuxEngine`                        |
| SQL endpoint                  | `127.0.0.1:53780`                                                  |
| Version / system identifier   | 16.11 / `7702549985269162023`                                      |
| GID                           | `mp_d1_62d56f9712af4cf88808b9dcc33c2aad`                           |
| Prepared owner                | `mp_d1_worker_2fe6f44cff6f`                                        |
| Affected database / OID       | `mp_d1_e974d21e67a64086a7ee959402a29ae6` / `16389`                 |
| Xid / prepared UTC            | `775` / `2026-10-31T08:37:02.005865Z`                              |
| Control / probe relation OIDs | `16425` / `16455`                                                  |
| Fixture object owner          | `mp_d1_owner_2fe6f44cff6f`                                         |
| Original manifest SHA-256     | `1A1B278032B4FEFA161378872E04554EA1879DD168126D8012F3B81E590D8A07` |

The [forensic report](MP-007-D1-D-PREPARED-LOCK-RECONCILIATION.md) binds this tuple
to the single acknowledged PREPARE, exact isolated fixture metadata, expected
restricted roles and the current prepared xid/control-relation lock holder.
Names/prefixes alone are insufficient. Recheck the full tuple immediately before
resolution, not merely its GID, owner or age. The current holder `6/2` is supporting
evidence, not a durable recovery identifier replacing the tuple.

## Common fresh gates and execution boundary

Require a new explicit authorization and a newly reviewed one-shot operator wrapper
before either mutable phase. Do not rerun or delete any existing attempt/result
marker. Record the authorized phase(s), exact source hashes, target, complete tuple,
planned limits and each dispatch/acknowledgment in new create-new sanitized files.
Implement and review that wrapper only under its later authorization; no executable
recovery helper is installed by this plan.

Use the reviewed `Invoke-D1Clean` environment allowlist. Preserve the original
credential-bearing manifest and ACLs; never rewrite it to select another database.
Derive connection credentials in memory and override only the database to the
literal affected fixture name when required. Never select a URL, ambient `.env`,
name-only container, another private manifest or a wildcard target. Export no
password, secret, raw capability or secret control-row fields.

Before SQL, attest the exact full Docker ID, nonce/purpose, creation/CID receipt,
pinned actual/configured image, entrypoint/arguments, environment, mounts, logging,
limits, port, healthy running state and unchanged restart count. Revalidate manifest
hash/ACLs/path ancestors and Docker control-data system ID. The corrected inventory
must match accepted
`c6908cfa5c432e442ff9c36cb6a014fa6ee674a7db404e685da20c22e6cb5738`,
normalizing only the exact owned endpoint/allocation. New or changed non-owned
resources are STOP conditions. Recheck source/history/manifest and inventory after
each phase.

Every SQL connection must independently match current database, session user,
primary PG16.11, system identifier, prepared slots exactly one and durability.
Verify current owner/superuser permissions; do not change grants. No other client
backend may exist except the phase's single approved session. Connections are
sequential, with acknowledged close before the next opens. Require exclusive
operator control and no concurrent privileged writer; otherwise NO-GO.

Use explicit 500 ms server statement/lock timeouts, 1 s connection/query/close
deadlines and a hard phase wall-clock bound. A lost/timeout/disconnected response
is an ambiguous SQL outcome: STOP, retain artifacts and request separate read-only
reconciliation. Never retry a resolution or destructive statement automatically,
even if a later observation might suggest success.

The complete tuple check and a GID-only resolution command cannot be one atomic
predicate: PostgreSQL disallows resolution inside a transaction block. The plan
therefore relies on exclusive operator control and an immediate same-session
recheck. If that assumption cannot be established, the recovery remains NO-GO.
See [ROLLBACK PREPARED](https://www.postgresql.org/docs/16/sql-rollback-prepared.html)
and the exact release's [LockGXact checks](https://github.com/postgres/postgres/blob/REL_16_11/src/backend/access/transam/twophase.c).

## Phase A — Exact owned rollback and independent validation

Bound phase A to **20 SQL dispatches**, **three sequential connection attempts**,
one mutable statement and **30 s wall clock**. The planned path uses fifteen
dispatches: fourteen SELECTs and one ROLLBACK PREPARED. Unused allowance is not
permission for another rollback, polling indefinitely or exploring another target.

1. Open a read-only connection to the exact fixture database. Use six SELECTs for
   identity, complete global prepared/database/role census, no-peer check, exact
   catalog ownership/OID checks, probe count and committed control-state projection.
   Reject any unknown prepared work, database, role or object identity. Require
   exactly the one immutable tuple above and its expected worker owner.
2. Capture a nonlocking MVCC baseline of the committed fixture state in private
   memory. Require zero committed probe rows. The reviewed single-admission trace
   and fixture SQL imply generation/revision `1`/`1`, status `INTENT`, manifest
   `{"requested":[1]}`, checkpoint `{}`, null open transaction/phase and no prior
   terminal xid. Treat that as a gate to verify, never a state to write or repair.
   If the observed state differs, STOP for review.
3. Close the read-only connection. Open a new, write-capable **autocommit** session
   to the **same fixture database**, using verified bootstrap credentials, not
   leaked/expired worker capabilities. Verify identity and owner/superuser
   permission in one SELECT. In the next SELECT, immediately recheck the entire
   global tuple census, expected affected database/OID, roles and no other clients.
4. After explicit phase-A authorization, dispatch exactly the following one
   constant statement, outside BEGIN or any transaction block:

   ```sql
   ROLLBACK PREPARED 'mp_d1_62d56f9712af4cf88808b9dcc33c2aad';
   ```

   This statement is **not executed by this document or the current task**.
   Do not interpolate a catalog GID, loop over catalog rows, use wildcard matching,
   substitute a different tuple or resolve from bootstrap database. PostgreSQL
   requires the original database and owner/superuser authority.

5. Require an unambiguous server acknowledgment: command tag `ROLLBACK`, zero
   returned rows and `rowCount=null`, matching the reviewed response contract.
   No response, unexpected command/tag, rejection or timeout means STOP with no
   retry and no cleanup. Close the resolution session.
6. Open a separate read-only fixture connection. Use six SELECTs for identity,
   global prepared census, probe count, committed control projection, old prepared
   xid-lock absence together with relation OID/ownership checks, and peer census. Require complete **cluster-wide prepared
   count zero**, no exact-GID entry and no PID-NULL granted transaction-ID lock on
   xid `775`. Do not require an arbitrary virtual ID to disappear from every live
   backend: virtual IDs can be reused.
7. Require zero probe rows and complete equality with the pre-rollback safe control
   projection, especially generation, revision, manifest and checkpoint. Preserve
   relation/schema identity throughout. Retain the raw baseline only in private
   process memory; export bounded hashes and equality/absence results. Never print
   assertion diffs containing private control fields.
8. Close the final connection; verify Docker/inventory/manifest/source integrity
   and record phase-A PASS only if all acknowledgment and postconditions pass.
   The database and all three fixture roles must still exist at this boundary.
   Phase A does not issue fresh recovery authority, rerun admission or pass PD1-08.

The future SELECT projections are reviewed here but **not run in this forensic
task**. They must not use FOR UPDATE, a guard/admission function, `SET ROLE`,
DDL/DML, or return the control secret/capability:

```sql
SELECT count(*)::int AS probe_rows FROM mp_d1.probe;

SELECT scope, version, generation::text, revision::text, status,
       manifest, checkpoint, phase_context, open_phase, open_xid::text,
       last_xid::text, statements, affected, touched,
       intent_id::text, origin_run::text
FROM mp_d1.execution_control
WHERE scope = 'metadata-execution-v1';
```

Send these as separate statements and require exactly one complete control row.
Keep UUID provenance fields private in memory; compare them without exporting
capability-like values. Equality of visible state alone is insufficient: it must
be combined with acknowledged rollback and independent prepared absence.

The complete prepared census must list all cluster entries, not filter to the
desired GID before counting. For example, use one bounded SELECT containing the
global count plus an ordered prepared-row projection limited to two, then require
count and row length both one before resolution or both zero afterward. Compare
GID, owner, database, xid and the canonical microsecond UTC timestamp exactly.
A second row, missing field, catalog permission error or malformed result is STOP.

## Phase B — Separately authorized bounded fixture removal

This phase is **not enabled by phase-A authorization alone**. Require an explicit
cleanup grant and a complete phase-A PASS receipt. Reverify current exact target,
private artifacts, source/history and inventory, not merely the old receipt.

Bound phase B to **10 SQL dispatches**, **one bootstrap connection attempt** and
**15 s wall clock**. The planned path is seven dispatches. Use a bootstrap
autocommit connection to `mp_b2ba_bootstrap` with the same verified system ID.

1. SELECT identity/permissions. SELECT complete global prepared/database/role and
   backend census plus exact database OID/ownership. Require zero prepared work,
   no other clients, precisely the retained fixture database/OID and the three
   expected roles. Require phase-A probe/checkpoint checks to have passed. Unknown
   dependencies or replacement objects are blockers, not permission to broaden
   cleanup.
2. Dispatch the four literal statements below **individually**, acknowledging and
   recording each before the next. Do not batch them into one call:

   ```sql
   DROP DATABASE "mp_d1_e974d21e67a64086a7ee959402a29ae6";
   DROP ROLE "mp_d1_worker_2fe6f44cff6f";
   DROP ROLE "mp_d1_admission_2fe6f44cff6f";
   DROP ROLE "mp_d1_owner_2fe6f44cff6f";
   ```

   There is no FORCE, CASCADE, wildcard, role reassignment, backend termination or
   fallback. A busy database, foreign dependency or ambiguous acknowledgment means
   STOP and retain partial-state evidence. Do not recreate or repair anything.

3. Independently SELECT final cluster census from bootstrap: zero prepared work,
   zero fixture database/roles and no other clients, with unambiguous count/types.
   Require the normal pristine database/role census too. Close the connection.
4. Verify protected Docker inventory, target identity, source/history and manifest
   integrity. Record cleanup PASS only if all conditions pass. Retain the running
   Docker target, original private manifest and all sanitized evidence; container
   removal and deletion of private files are outside this plan.

No cleanup statement is dispatched unless phase A has a known successful rollback
and independent post-resolution/effect/checkpoint verification. A successful
operator recovery/cleanup resolves the retained specimen; it does not retroactively
establish PID-0 takeover blocking, a server denial, fresh authority or a successful
prepared proof.

## Remaining gates

The confirmed oracle defect needs a separate test-only correction and offline
review before any future proof authorization. The original per-predicate wait
evidence, timeout ordering and complete prepared denial/recovery result remain
unproved. The sole prepared slot remains occupied now. Preserve the volatile tmpfs
target without stop/restart/removal while the plan awaits separate authorization.

No recovery or cleanup has been executed. D1 operational clearance, full D5
feasibility and production B2C-B remain **NO-GO**.
