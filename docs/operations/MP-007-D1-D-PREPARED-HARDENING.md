# MP-007 D1-D — Prepared proof hardening

Status: test-only correction; runtime proof **NOT EXECUTED**. PostgreSQL
provisioning, connections, prepared work, resolution and D1 runtime execution
remain **NO-GO** without separate authorization. COMMIT PREPARED remains unproved.
D1 operational clearance, complete D5 feasibility and production B2C-B remain
**NO-GO**. No accepted B0/ADR, production owner/driver or schema decision changes.

## Scope and evidence contracts

The existing private fixture acquires the control-row lock before checking the
cluster-wide prepared-work census in `admission_read`. The check is part of the
existing counted admission-context command; rotation repeats it inside the
existing input-validation command. This preserves the prepared control-lock wait
as an observable event and refuses unrelated prepared work before authority is
issued. Neither check uses the pristine database/role census. These are safeguards
inside an exclusively owned test cluster, not coordination against a concurrent
privileged administrator or a production admission implementation.

PD1-08 captures the originating PID, worker/database and full transaction ID
before PREPARE; its low 32 bits must match the prepared catalog transaction ID.
The immutable resolution tuple includes exact GID, owner, database, transaction ID
and preparation timestamp. The bounded global census accepts at most one entry;
missing, malformed, ambiguous or mismatched evidence refuses resolution.

The takeover observer requires the original backend gone, exact prepared tuple,
one blocker PID 0, the expected admission query/role/database waiting on a lock,
the prepared transaction's granted exclusive transaction-ID lock, the waiter's
conflicting ungranted shared transaction-ID lock, and a prepared virtual-
transaction relation lock on the execution-control table. Missing attribution
cannot release the observer barrier.

Only an acknowledged server lock/cancellation rejection at `S.read`, an exact
six-command admission prefix, no issued capability, independently absent backend
and unchanged durable control state can establish denial. A client-side
`D1_DEADLINE` remains INCONCLUSIVE, even if local disposal later succeeds. Server
error delivery versus the existing 500 ms client deadline remains a runtime
uncertainty; no timeout or observation allowance was enlarged.

Rollback uses the original captured tuple, checks the whole cluster immediately
before dispatch, requires the PostgreSQL command acknowledgment and verifies an
empty global census afterward. Unknown PREPARE or rollback outcomes latch fixture
uncertainty and prohibit retries, resolution and destructive cleanup. There is no
automatic failure-path resolution. Resolution occurs in the fixture database.

The proof verifies protected effects, checkpoint, manifest and control revision
rolled back, then obtains a new admission and verifies its durable authority and
an actual guarded recovery transaction, which it rolls back. Credentials are
never included in assertions or exported evidence.

Before dropping fixture resources, cleanup requires no fixture backends and no
prepared work anywhere in the cluster. A final independent SQL census verifies
the fixture database and roles are absent, no fixture backend remains and no
prepared work exists. Uncertainty prevents a successful cleanup result; no forced
backend termination or container removal is added.

## Read-only verifier

`tools/mp007-d1d/verify-target.mjs` delegates to the typed, import-safe private
verifier. It retains the D1-B identity, local Docker ownership, tmpfs, resource,
SCRAM, wrong-password, durability, system-identifier, logging and five-SELECT
read-only checks. It additionally requires purpose label
`market-pigeon.purpose=mp007-d1d-prepared` and exactly
`max_prepared_transactions=1`. The D1-B verifier and old evidence are unchanged.

After separately authorized provisioning and fresh-creation attestation, the
proposed command, in the existing sanitized operator environment, is:

```powershell
pnpm.cmd exec tsx tools/mp007-d1d/verify-target.mjs --target-file $targetFile
```

This verifier does not create a cluster, establish that a container was freshly
created by the current operation, install a fixture or grant runtime permission.
The provisioning wrapper must still bind its fresh nonce, returned full container
ID and creation receipt to the private manifest. No provisioning command or
executable provisioning helper is added by this correction.

## Unchanged limits and static accounting

All existing invocation and fixture limits remain unchanged. In particular:
SQL 96, attempts 6, setup/cleanup 2 s, setup 1.5 s, processing 3 s, run 210 s,
ordinary work 20 s, terminal work 5 s, phase deadlines 3/4/5 s; fixture SQL 256
with 64 reserved for cleanup, eight connections, 10 s total, 20 observations per
barrier and 3 s maximum barrier. Infrastructure stays at one CPU, 512 MiB/no
additional swap, 64 PIDs, 256 MiB tmpfs and 16 PostgreSQL connections. Logging
still requires local driver, max-size 1m, max-file 1 and compress=false.

| Work                                                        | Static successful-path expectation; not a runtime measurement                                |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Original admission/protected transaction, including PREPARE | 19 delegated SQL; 2 attempts; existing 32-SQL reservation                                    |
| Rejected takeover through S.read                            | 6 delegated SQL; 1 attempt; existing 32-SQL reservation                                      |
| Fresh admission and guarded recovery rollback               | 13 delegated SQL; 2 attempts; existing 32-SQL reservation                                    |
| Fixture install                                             | 39 SQL, including the existing 25 fixture installation statements                            |
| Observer work                                               | At most 82 SQL, including three barriers at at most 20 polls each and six statistics queries |
| Exact prepared rollback protocol                            | 3 cleanup SQL: owned census, ROLLBACK PREPARED, empty census                                 |
| Destructive cleanup and final absence audit                 | 6 cleanup SQL                                                                                |
| Aggregate successful path at maximum polling                | At most 168 SQL: 38 invocation, 39 install, 82 observer, 9 cleanup                           |

Non-cleanup work fits inside 192 SQL and cleanup inside its existing 64-SQL
reservation. Preflight's five SELECTs, two authentication connection attempts and
Docker inspection are separate operator work. Fixture connection attempts and all
observer/cleanup charges are exported. No connection slot is added.

Internal prepared-catalog checks add work inside existing counted statements;
their execution time is unmeasured. pg_stat_statements utility tracking stays off,
so PREPARE and ROLLBACK PREPARED are explicitly charged through client traces.
Bounded before/after/delta statistics remain separate from client accounting and
are not exhaustive trigger traces or exclusive hardware/WAL measurements. The
existing evidence event/byte caps remain active.

This isolated specimen does not validate the complete 94/96 ACQUIRE plan. Live
lock representation, catalog permissions, timeout ordering, PostgreSQL command
tags, statistics, timings, cleanup and the new verifier still need separately
authorized runtime evidence. Offline tests validate parsing, refusal, uncertainty,
mocked lifecycle behavior and SQL contracts only.

## Offline validation record

The final explicit allowlist passed 290/290 tests, including 123 new D1-D
regressions and the existing 107 portable-harness regressions. DB application and
test TypeScript checks, changed-code ESLint, changed-file Prettier and tracked diff
whitespace checks passed. No PostgreSQL connection, D1 runtime group, prepared
transaction, provisioning or publication occurred.

The final test command deliberately excludes the process-lifecycle unit suite:

```powershell
pnpm.cmd --filter @market-pigeon/db exec vitest run --configLoader runner test/metadataPortableD1.prepared.unit.test.ts test/metadataPortableD1.unit.test.ts test/dockerTestSupport.unit.test.ts test/postgresHarness.unit.test.ts test/metadataOperator.unit.test.ts
```

Validation deviation: an earlier broad default unit run also selected the existing
five-test `ownedProcess.unit.test.ts`. Its lifecycle tests started/reaped fixture
processes, including forced termination of its stubborn fixture child/worker.
That exceeded this correction's no-process-termination authorization. The tests
completed and reported their owned process trees clean. They were excluded from
the final validation; this incident is not D1 runtime evidence or authorization
for further process experiments.
