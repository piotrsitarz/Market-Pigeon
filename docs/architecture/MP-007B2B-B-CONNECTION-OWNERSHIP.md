# MP-007B2B-B — Internal connection ownership and resource enforcement

Date: 2026-10-21. Originally authored as a local implementation record; see merged-delivery status below.
Baseline: `3eae4dce26f54b523550162985d0dd00eacf0972`.
Branch: `feat/mp-007b2bb-connection-ownership`.

The user authorized B2B-B implementation and isolated PostgreSQL 16 verification.
This does not authorize B2B-C, B2C, B2D, B3, C, staging, RPC, a worker or public API.
No application consumes this foundation. The B0 historical-observation contract,
ADR-003/004, schema, migrations and MP-003A behavior are unchanged.

## Boundary and API

`@market-pigeon/db/metadata-operator` exports the owner factory, fixed advisory
identity and contract types. It imports the generated Prisma client directly.
The root database singleton and Prisma CLI configuration are not on this import
path. The factory creates no connections until `acquire()`.

Configuration supplies host, port, database, user, nonempty password, explicit TLS
policy, a direct-session assertion, the fixed advisory identity, finite run context,
AbortSignal, runtime and complete transaction plan. Unknown target options, pooled
Neon hostnames and ambient `PG*` configuration are rejected. `DATABASE_URL` is
ignored; no dotenv discovery or credential file fallback is used.

Ownership uses one dedicated direct pg client and fixed two-integer advisory key
`(0x4d50474e, 1)` / `market-pigeon-metadata-enrichment-v1`. A separate external
PrismaPg pool has max 1, min 0, maxUses 1 and pipeline false. Every transaction
connection is discarded, with local socket disposal awaited before the next
admission. There is one checkout per attempt and no retry path. Backend database,
role, PostgreSQL 16 primary, synchronous durability and SERIALIZABLE isolation are
checked before the body; the advisory PID must be distinct and its lock remains
checked on the original session before each attempt.

The API is `acquire()`, `transaction(planIndex, body)`, synchronous `validate(body)`,
`budgetSnapshot()`, bounded sanitized `diagnostics()` and idempotent `close()`.
Transaction callbacks are trusted internal finite database operations. They must
not perform RPC, external I/O or metadata protocol operations in B2B-B. Raw pool,
client, fault injection, mutable permit and unrestricted Prisma exports are absent.

## Lifecycle and dispatch

`created -> acquiring -> active -> closing -> closed` is irreversible. Cleanup
uncertainty ends in `failed`. Acquisition is attempted once. Close synchronously
revokes productive admission before waiting; repeated closes return one promise.
Observed advisory loss, cancellation, database errors and uncertain COMMIT stop
the owner permanently. No terminal allowance can reopen a stopped owner.

Public pg Client.query and Pool.connect seams enforce admission. A checkout
captures its permit before awaiting; a late result is destroyed before handoff.
Each physical client keeps its attempt identity. At query delegation, the guard
checks ownership, permit, query order, deadline and allocation without an await.
SQL attempted, denied, delegated, acknowledged, server-rejected and unresolved
counts are distinct. Delegation means a call to pg, not proof of transmission.

BEGIN, SERIALIZABLE setup, timeout/identity SELECT, body SQL, COMMIT, ROLLBACK and
direct control SQL pass the guard. COMMIT inside the callback is forbidden.
Custom Submittable objects and any SQL text containing a semicolon are rejected;
the latter is a deliberately conservative single-statement subset, including
rejection of harmless literal semicolons. Values belong in parameters. Unsupported
statement forms fail closed. No private Prisma or pg query-queue APIs are used.

Only one query per client can be outstanding. A server error revokes productive
admission immediately, since pg can reject before ReadyForQuery. An existing
transaction may use its one reserved rollback while its deadline remains valid;
otherwise connection termination supplies cleanup. Session unlock uses connection
closure, not additional SQL. Traces retain bounded kinds and outcomes, never SQL,
parameters, credentials or raw exception payloads. One bounded close summary is
emitted with sanitized context and stable code/stage/retryability.

## Resource contract and review point

The B0 ceilings remain six transaction attempts, 96 SQL dispatches, 20,000 ms
ordinary allocation and a separate 5,000 ms terminal allocation. Ordinary phase
caps remain claim 3,000; observation 4,000; confirmation 4,000; reconciliation
4,000; combined setup/cleanup 2,000; validation/mapping/other CPU 3,000 ms.

**Review point:** the unapproved five/one-attempt and 77/12/7-SQL subdivisions are
not adopted. A finite invocation plan reserves all ordinary and terminal attempts,
windows and SQL before connection establishment. For N planned transactions:

```text
N <= 6
reserved SQL = 1 identity/lock SELECT
             + N advisory-health SELECTs
             + sum(planned productive SQL)
             + N reserved ROLLBACKs
             <= 96
```

Productive SQL includes BEGIN, isolation, timeout/identity setup, body and COMMIT.
The caller must declare its complete bounded plan; there is no reservation API
after construction. Ordinary SQL cannot consume another attempt's terminal or
rollback allocation. Unused capacity is not a retry allowance. Terminal phases
must follow all ordinary phases; no ordinary work resumes afterward. Resource
snapshots expose the ordinary, terminal, rollback and control reservations.

Each plan's window fits its phase, and the sum of windows for a phase cannot
exceed that phase's cap. A window includes the health check, pool acquisition,
Prisma startup, execution, COMMIT and normal disposal. Pool/startup waiting is at
most 1,000 ms and subtracts from execution time. Up to 100 ms of the original
remaining window is retained for cleanup. A separate owner watchdog covers the
entire transaction, including COMMIT; Prisma timeouts are not cancellation proof.
Failure teardown shares the remaining setup/cleanup allocation, with no extension
of productive SQL deadlines. Runtime is at most 210,000 ms; RPC gaps do not consume
ordinary database phase allocations. Counters never reset or refund uncertainty.

The test six-attempt probe reserves 43 SQL slots and delegates 37. A second test
delegates exactly 96: two control SELECTs, 93 productive operations including a
real server rejection, and one reserved ROLLBACK. Full B2C mutation-plan feasibility
is not established by these probe measurements and remains a later acceptance gate.

## Outcomes, termination and limitations

Transaction outcome (`committed`, `aborted`, `not_committed`, `unknown`) is separate
from local cleanup (`disposed`, `uncertain`). A server-acknowledged COMMIT command
establishes commitment. A confirmed rollback or recognized server abort establishes
abortion. No COMMIT delegation means `not_committed`, not a claim that an open
transaction has physically finished rolling back. COMMIT delegation without a
conclusive result remains unknown. No metadata-state reconciliation occurs here.

The stack may release a dirty transaction after a COMMIT error. MaxUses 1 and
explicit end prevent reuse regardless of release status. Error paths stop the
owner; lost acknowledgment never causes replay. Confirmed server SQLSTATE is
retained without raw messages. Synthetic acknowledgment faults run beneath the
production admission guard around real PostgreSQL operations and independent
observations; they do not simulate a physical WAL stall.

Close initiates all owned transaction termination, Prisma disconnect and pool end,
then ends the advisory session and checks local clients, pending acquisitions and
pool counters. Every wait is bounded; failure reports cleanup uncertainty and
cannot later become a successful close. Forced harness cleanup cannot erase a
failed cleanup assertion.

Local socket disposal does not prove instantaneous server/backend disappearance,
rollback or COMMIT cancellation. Integration tests use bounded independent server
observations. Remote advisory loss is only actionable once detected. Already
delegated SQL may outlive the controller. B2B-C/B2C must provide row fencing and
durable reconciliation; no physical COMMIT deadline is claimed. JavaScript timers
cannot preempt a blocked event loop or synchronous CPU callback; elapsed overruns
are reported, and a future executable operator needs external bounded process
supervision. The existing test launcher already supplies process containment.

## Verification

The existing uncached PostgreSQL CI job and test glob discover the added suites.
No CI, harness provisioning limits, dependency, schema or migration changes are
required. Tests use only the verified disposable PostgreSQL 16.11 tmpfs target;
development PostgreSQL and hosted Neon are not verification targets.

Initial local verification (before PR #27; P1 correction evidence follows below):

| Check                       | Result                                                                                                                                   |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Disposable PostgreSQL 16.11 | 42 tests passed: 16 unchanged B2B-A regressions and 26 B2B-B cases; 13.80 s suite, 19.77 s complete launcher/cleanup.                    |
| Offline database tests      | 65 passed: 42 existing harness tests and 23 owner/budget/target cases; 3.91 s.                                                           |
| Indexer regressions         | 830 passed; 14.99 s test suite.                                                                                                          |
| Lint                        | All six workspaces passed; six existing chain/indexer warnings, none in the new files.                                                   |
| Strict types                | All workspace application checks and the separate database test check passed.                                                            |
| Build                       | Prisma 7.10.0 generated using prisma.test.config.ts; both database ESM/declaration entry points built.                                   |
| Export smoke                | Exactly the factory and fixed identity at runtime; importing needs no DATABASE_URL, and a poisoned PGHOST is rejected before connection. |
| Formatting/diff             | Affected-file Prettier and git diff --check passed.                                                                                      |

The final six-attempt measurement was 258.36 ms total, 224.38 ms in the claim phase,
37 acknowledged dispatches and 43 reserved slots. The launcher reported a clean
owned process tree, all five isolated databases removed with clean sessions, and
the disposable container removed. Its post-suite sample was 103.4 MiB under the
512 MiB limit; this is not a peak measurement. Development container
`140c34ce7921` remained running and the Docker volume inventory was unchanged.
No hosted CI execution, Neon operation, RPC, commit, push or PR was performed.

Recommendation: ready for B2B-B PR review, with the dynamic finite reservation
plan explicitly exposed for review. This is not merge or later-stage acceptance.

## PR #27 P1 correction — PostgreSQL error provenance

The [confirmed finding](https://github.com/piotrsitarz/Market-Pigeon/pull/27#discussion_r4342373072)
was reproduced on branch `feat/mp-007b2bb-connection-ownership`, starting from
`1c243197bb6a7cacbc4d6678f2f78f6b24875f08`. This correction remains local; no commit,
push, merge or review-thread resolution is performed. The initial delivery record
and verification above are historical, not a statement that PR #27 does not exist.

The original five-character code test accepted Node `EPIPE` and other ordinary
Error codes as SQLSTATEs. During delegated COMMIT this falsely marked a server
rejection/abort and removed the operation from unresolved accounting. New tests
first reproduced eight failures, including EPIPE both before pg received COMMIT
and after independently observed commitment. ECONNRESET already took the unknown
path; the new tests pin that behavior too.

Installed implementation inspection verified pg **8.23.0**, pg-protocol **1.16.0**
and PrismaPg **7.10.0**. pg's CommonJS entry and ESM wrapper publicly export the
same DatabaseError constructor used by pg-protocol's ErrorResponse parser. That
parser assigns the server severity and SQLSTATE fields. pg forwards socket errors
through a distinct connection error path without converting them to DatabaseError.
Runtime resolution also confirmed that PrismaPg and the owner share the same pg
module and DatabaseError constructor.

The production guard now requires `instanceof pg.DatabaseError`, the parser's
`name === "error"`, a nonempty severity and a valid five-character code before
retaining a SQLSTATE. Structural lookalikes, including generic Errors carrying
`name`, `severity`, `detail`, `routine` and a code, remain unverified. No regex-only
or structural fallback, private API or new dependency is introduced.

Unverified COMMIT failures stay unresolved with `MP_DB_COMMIT_UNKNOWN`, no
serverAbort flag and no serverRejected increment. Their delegated dispatch remains
charged after disposal and subsequent admission is denied. Verified PostgreSQL
40001 serialization and 23505 deferred-constraint COMMIT rejections retain their
abort behavior. Verified 08006 and 57P01 retain their SQLSTATE while remaining
unresolved under the existing conservative connection-failure policy. No admission,
deadline, attempt, reservation, cleanup or SQL-dispatch limit changes.

Regression tests exercise the real owner and guard, not a replacement classifier.
Ten cases inject generic Error codes EPIPE, ECONNRESET, ABCDE, 40001 and 23505
before/after real COMMIT. They assert transaction and trace outcomes, diagnostic
code, serverAbort, exact accounting, permanent admission closure and absence of
sensitive error details. Independent reads distinguish genuinely absent and
committed probe rows. Two deferred-trigger cases obtain real parsed ErrorResponses
for 08006/57P01; those server-raised codes test classification, not physical socket
loss. Existing real serialization and deferred uniqueness cases now assert error
constructor identity, diagnostics, trace and exact budget totals as well.

The transport-code faults are synthetic delivery failures around real PostgreSQL
operations. They do not prove physical EPIPE timing, a network partition, a WAL
stall or COMMIT cancellation. The provenance check is scoped to this installed pg
stack; an unreviewed error wrapper or other constructor identity fails closed as
unknown rather than gaining server-abort authority. Earlier B2B-B limitations and
all later-stage gates remain unchanged.

Post-fix PostgreSQL verification: **54/54 passed**, including all 16 B2B-A cases,
in **13.38 s**; complete isolated launcher and cleanup **17.88 s**. The exact
96-dispatch and six-attempt tests still pass. The disposable container was removed
and the launcher reported a clean process tree. Remaining checks are recorded in
the table below. Development container `140c34ce7921` and the Docker volume
inventory were unchanged. No Neon or RPC access occurred.

| Post-fix check         | Result                                                                                                                                   |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| PostgreSQL integration | 54 passed; 13.38 s suite, 17.88 s complete disposable launcher.                                                                          |
| Offline database tests | 65 passed; 5.28 s.                                                                                                                       |
| Indexer regressions    | 830 passed; 5.83 s test suite.                                                                                                           |
| Lint                   | All six workspaces passed; six existing warnings outside the changed files.                                                              |
| Strict types           | All workspace application checks and separate DB test typecheck passed.                                                                  |
| Build                  | Both database ESM and declaration entry points passed; existing Prisma generated using prisma.test.config.ts.                            |
| Export smoke           | Package subpath exposes only the factory and identity; no application DATABASE_URL required, poisoned PGHOST rejected before connection. |
| Formatting/diff        | Affected-file Prettier and git diff --check passed.                                                                                      |

## Merged delivery status — 2026-10-22

B2B-B merged into `main` in [PR #27](https://github.com/piotrsitarz/Market-Pigeon/pull/27) as `b223aa15fb6113d1251b10a7ea1f189226fb7444`. Final reviewed PR head: `c5a509e302063ca9e6ff23749797d57e18ee4bcd`. The Codex re-review reported no new findings after the confirmed P1 transport-vs-SQLSTATE correction; hosted `quality` and `postgres-verification` checks passed. Final local evidence: PostgreSQL 54 passed, offline DB 65 passed and indexer 830 passed. Earlier descriptions of an uncommitted or unmerged implementation in this record are dated historical statements.

Delivery is an **internal, currently unused foundation only**. No metadata mutation protocol, row fencing, durable reconciliation, B2B-C implementation, Neon migration, RPC or worker is delivered. Existing physical COMMIT, advisory-loss detection, blocked-event-loop and B2C feasibility limitations remain. B2B-C and all subsequent gates remain **NO-GO** pending separate review and authorization.
