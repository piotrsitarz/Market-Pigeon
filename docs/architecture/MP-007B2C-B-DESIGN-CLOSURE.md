# MP-007 B2C-B — Proposed design closure D1–D7

Date: 2026-10-23. **PROPOSED CLOSURE PENDING APPROVAL — NOT AN ACCEPTED ADR.**
**B2C-B implementation: NO-GO. No execution authorization is granted here.**

This is a research, design and acceptance specification. It implements no protocol,
schema, migration, database operation, RPC, deployment or fault injection. Approval
of a design choice, permission to implement, permission to run local database
tests, and permission to inject faults are separate decisions. Production assurance,
B2D, B3, public metadata, staging execution and unattended indexing remain gated.

Market Pigeon is memecoin-first and Robinhood-Chain-wide. Pons V2 is the first
source adapter. Canonical identity remains `(chainId, tokenAddress)`; this slice
uses chain 4663. [B0](MP-007B-READ-ONCE-DESIGN.md) and accepted ADRs take precedence.
Nothing below changes the historical-observation contract into a physical COMMIT
deadline or promotes historical preparation into authority.

## 1. Verified repository baseline and evidence

`git fetch origin main` succeeded on 2026-10-23. Fetched `origin/main` is
`c6978ae615f7b1bb28dd5d4f4b0f1aa157c4fddc`, exactly the supplied merge SHA.
The GitHub connector independently returned `merged: true` for all three PRs:

| PR                                                          | Merge SHA                                  | Merged at UTC       |
| ----------------------------------------------------------- | ------------------------------------------ | ------------------- |
| [#31](https://github.com/piotrsitarz/Market-Pigeon/pull/31) | `ba1d218ad34d74c44fc93a594d6adf3d7c7d7c6c` | 2026-10-22 18:03:07 |
| [#32](https://github.com/piotrsitarz/Market-Pigeon/pull/32) | `b84c38bf3b02c90a28eb5fb5e8ae2bb5d6268f5d` | 2026-10-22 18:16:57 |
| [#33](https://github.com/piotrsitarz/Market-Pigeon/pull/33) | `c6978ae615f7b1bb28dd5d4f4b0f1aa157c4fddc` | 2026-10-23 16:59:32 |

The checkout began clean at PR #33 head
`b9e93f29d6bb16bf18d3bfdcfa3dc33315154f8f`. `git diff origin/main` was empty:
its tree equals the fetched merge tree. No checkout, reset, merge, commit, push
or PR operation was needed. Git's ownership exception was supplied per command;
global Git configuration was not changed. Fetch required sandbox escalation to
write `.git/FETCH_HEAD` and succeeded; there was no approval rejection.

Controlling reading:

- [PRODUCT](../../PRODUCT.md), [ROADMAP](../../ROADMAP.md),
  [MP-007](../../tasks/MP-007.md), [NEXT](../../tasks/NEXT.md),
  [ADR-001](ADR-001-STACK.md), [ADR-002](ADR-002-SOURCE-ADAPTERS.md),
  [ADR-003](ADR-003-UNTRUSTED-ONCHAIN-DATA.md),
  [ADR-004](ADR-004-OBSERVABILITY-AND-COST-CONTROLS.md).
- [B0](MP-007B-READ-ONCE-DESIGN.md), especially sections 6, 7 and 13;
  [B2 readiness](MP-007B2-IMPLEMENTATION-READINESS.md);
  [B2B-B](MP-007B2B-B-CONNECTION-OWNERSHIP.md);
  [B2B-C](MP-007B2B-C-STATE-FENCING.md);
  [B2C-A](MP-007B2C-A-PERSISTED-PROJECTIONS.md);
  [merged persistence proposal](MP-007B2C-B-PERSISTENCE-DESIGN.md), including
  its correction record, I01–I16, E01–E08 and A01–A30;
  [runtime research](../research/MP-007A.1-RUNTIME-FAMILY-AND-METADATA.md).

Evidence identifiers used below are repository evidence, not new test results:

| ID  | Actual implementation inspected                                                                                                                                                                                                                                                                          | Establishes / limitation                                                                                                                                                                                                                          |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| V1  | [owner](../../packages/db/src/metadataOperator.ts)                                                                                                                                                                                                                                                       | Irreversible stop, four outcomes, callback value distinct from COMMIT, SERIALIZABLE setup before body. No startup capability, G, U or branch-skip API.                                                                                            |
| V2  | [driver](../../packages/db/src/metadataOperatorDriver.ts)                                                                                                                                                                                                                                                | Public pg query/checkout guards; one outstanding query, pipeline disabled, maxUses=1, disposal; exact identity/health/SERIALIZABLE forms. Pool object constructed immediately. No G, READ COMMITTED/READ ONLY sequence or receipt-specific guard. |
| V3  | [budget](../../packages/db/src/metadataOperatorBudget.ts)                                                                                                                                                                                                                                                | Frozen sequential slots, phase limits, six/96, one acquisition control reservation. `admit(index)` requires the next index. No skip, refund or second startup control reservation.                                                                |
| V4  | [transactions](../../apps/indexer/src/metadataTransactions.ts), [transitions](../../apps/indexer/src/metadataTransitions.ts)                                                                                                                                                                             | Natural-key winner and ordered row fencing, invalidation CAS; reserve is pure. Existing lock query uses `SELECT *`. No durable C/O/F/R; reserve checks but does not write cooldown.                                                               |
| V5  | [projection](../../apps/indexer/src/metadataProjection.ts), [preparation](../../apps/indexer/src/metadataPreparation.ts), [resolution](../../apps/indexer/src/metadataResolution.ts)                                                                                                                     | Fixed bounded SELECT, ambiguity before filtering, exhaustive supported stream vetoes, actual contributor history. Preparation only; requested-asset census cannot establish global companion coverage.                                            |
| V6  | [assurance](../../apps/indexer/src/metadataAssurance.ts), [state](../../apps/indexer/src/metadataState.ts), [snapshot](../../apps/indexer/src/metadataSnapshot.ts), [contracts](../../apps/indexer/src/metadataContracts.ts), [eligibility adapter](../../apps/indexer/src/ponsV2MetadataEligibility.ts) | Exact bounded content, pinned semantics, original provenance. Production purpose fails closed; coverage shape is unverified.                                                                                                                      |
| V7  | [schema](../../packages/db/prisma/schema.prisma), [metadata migration](../../packages/db/prisma/migrations/20261018110000_mp007b2a_metadata_foundation/migration.sql)                                                                                                                                    | Two metadata models, restrictive FKs, slot/natural-key uniqueness, row-local checks, millisecond cooldown. No global revocation/incident registry or durable startup journal.                                                                     |
| V8  | [launcher](../../packages/db/test/runPostgres.ts), [harness](../../packages/db/test/postgresHarness.ts), [dispatch](../../packages/db/test/metadataDispatch.postgres.test.ts), [fault tests](../../packages/db/test/metadataFaults.postgres.test.ts)                                                     | Disposable-target test containment and acknowledgment seams. Not a product supervisor proving exclusion of all target credentials/hosts; observer currently connects to fixture DB and would veto G.                                              |

Installed source was also inspected, without executing it: Prisma adapter
`node_modules/.pnpm/@prisma+adapter-pg@7.10.0/node_modules/@prisma/adapter-pg/dist/index.mjs`
(`startTransaction`, `PgTransaction`) and pg 8.23.0 `lib/client.js` / `lib/query.js`.
The adapter awaits checkout, BEGIN, then a separate isolation SET. Its transaction
release methods do not themselves prove the complete engine COMMIT/ROLLBACK trace.
pg normally settles successful queries at ReadyForQuery; errors can settle earlier.
It can queue submissions internally. These are source observations, not measured
new protocol behavior. No dependency upgrade is proposed. The versioned
[Prisma 7 transaction reference](https://www.prisma.io/docs/orm/v7/prisma-client/queries/transactions)
supports configurable isolation/timeouts; unversioned docs describing a different
API are not evidence about this installed stack.

## 2. Decision register: exact D1–D7 and approval recommendation

The identifiers and titles below are taken from section 13 of the merged proposal.
“Approve now” means approve a proposed design constraint, never claim it is
implemented or authorize execution. Every implementation evidence gate remains.

| Decision                                       | Proposed resolution                                                                                | Can be approved now?                                            | Still blocked on                                                                                                          |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| D1: blanket startup/restart clearance          | Closed startup for every profile; retained supervisor exclusion AND fixed G AND advisory ownership | Blanket rule yes; operational clearance mechanism **no**        | Concrete trusted supervisor/target admission provider, permission and backend-lifecycle proof, setup fit                  |
| D2: finite versus global incident authority    | Complete existing finite scope only, <=3 states and <=3 coverage anchors; reject unsupported scope | Yes, as a restricted internal synthetic design                  | Executable exhaustive census, malformed-data treatment, predicate plans and all-or-nothing holds; no production authority |
| D3: receipt-specific final driver guard        | Private immutable receipt and fixed statement permits checked at actual pg delegation              | Yes, interface/semantics                                        | No productive pg queue, expired handoff/checkout/INSERT/CAS proof with installed stack                                    |
| D4: branch-aware preplanned terminal admission | One-way skip into the one reserved H slot while active; irreversible failure otherwise             | Yes, restricted state machine                                   | Owner/budget change and branch tests; no error/unknown-outcome continuation                                               |
| D5: full SQL/time/CPU and acceptance gate      | Separate 87/59/10/21 reservations; reject 106; retain all ceilings                                 | Arithmetic and measurement requirements yes; feasibility **no** | Actual complete guarded traces, worst branch/time/CPU/bytes/memory and authorized PostgreSQL/restart/crash evidence       |
| D6: PR sequence                                | Default one complete internal protocol PR                                                          | Yes                                                             | Implementation permission; optional foundation only with demonstrated review benefit                                      |
| D7: authoritative read boundary                | Dedicated U: READ COMMITTED, READ ONLY, one fixed domain SELECT at B_read                          | Yes, sequencing/predicate design                                | Driver mode automaton, exact trace and A29; D1/D2 still constrain any authoritative result                                |

### D1 — Blanket startup/restart clearance

**Current proposal:** blanket closed admission plus retained verified supervisor
exclusion, advisory ownership and a fresh autocommit G census before pool creation.
An external durable invocation journal is the alternative. **Evidence:** V1–V3
have none of the new authority; V8 contains only test containment. Advisory loss
does not stop an old transaction backend. V7 cannot remember an invisible claim.

**Risk:** documentation, a `priorMutation` flag or a signed JSON token cannot prevent
an old process/descendant/other host reconnecting after G. Backend signal delivery
and local socket closure do not prove server disappearance. Catalog absence without
continuous exclusion admits a time-of-check/time-of-use race. A shared hosted target
with other connections cannot satisfy the selected gate by assumption.

**Selected interface:** a trusted internal `withExclusiveMetadataTarget` supervisor
provider must own the target's execution domain and connection admission for the
whole invocation. It gives the owner an unforgeable, nonserializable capability
with synchronous `assertRetained(target, run, process, profile)` and a loss signal.
Only that provider may mint it, after positively proving prior producers and
descendants cannot dispatch or reconnect and other ingestion/repair/direct-edit
producers cannot start. A caller cannot supply `exclusive: true`, a PID list, a
custom predicate or a replacement provider. On loss it revokes admission and
contains the owned process tree; the driver checks retention before every dispatch.
The provider must define host/target identity, credential holders, child containment,
fail-stop behavior and independent cleanup. TypeScript branding alone is insufficient:
module-private runtime membership/identity checks and an actual supervisor boundary
are required. An arbitrary privileged administrator remains outside B0's participating
writer contract; unknown ordinary producer/credential holders prevent clearance.

**No suitable product provider is established in this repository.** An isolated
test provider may issue authority only for its owned disposable fixture under a
reviewed test plan. A general direct database target must receive startup-unavailable
before even opening its owner connection when no trusted provider exists. This is
an enforceable proposed boundary with a deliberately unavailable issuer, not a
claim that an operational implementation is ready. Permission to invent a provider
or rely on the existing launcher as one is not inferred from this document.

Section 3 specifies the mandatory owner ordering and G predicate. **Rejected:**
memory-only admission, absence-as-rollback, lease-only clearance, advisory reacquisition
alone, repeated G polling and lazy state insertion to discover a claim. A durable
journal remains viable with its own atomic/failure/storage-loss design; it still
needs producer fencing and is not added to diagnostics or schema here.

**Required tests:** A15–A17, A25–A28, stale/forged/cross-target capabilities,
supervisor loss between every pair of dispatches, idle/foreign-role/parallel peers,
prepared work, termination signaling versus disappearance, another crash after G,
and a fresh first invocation with no memory. **SQL/time:** +1 G; two total startup
control dispatches, <=500 ms G inside <=1,500 ms setup, >=500 ms cleanup within the
existing 2,000 ms cap. No extra administrative SQL is hidden. **Approval:** approve
closed behavior now; retain D1 operational **NO-GO** until the provider and its
proof are reviewed. If this cannot be established, the protocol stays unavailable.

### D2 — Finite versus global incident authority

**Current proposal:** two existing models and complete finite companion holds.
**Evidence:** V5 proves supported source predicates only; V6 rejects production
assurance and does not issue coverage; V7 lacks future/global negative authority.
**Risk:** requested assets, winning fields or a truncated list omit affected states.
Malformed history can hide a failure contributor. Existing finite holds cannot
prevent future states under a globally revoked assurance or shared invalid anchor.

**Selected interface:** private `censusFiniteIncident(tx, incident)` returns either
unsupported/overflow/malformed or an exact immutable candidate set and exact incident
anchors, never caller-supplied completeness. `lockAndVerifyFiniteScope` resolves and
locks the complete union of participants, repeats membership/content predicates,
then issues a transaction-local nontransferable scope capability. Total participating
states <=3, coverage anchors <=3. Section 4 defines census and future-state limits.
No scope capability is serializable, persisted, reusable in another transaction or
equivalent to production approval. U independently reconstructs persisted veto inputs;
it cannot accept a previous write's scope receipt.

**Alternatives:** new incident/revocation registry and coordinated future-state
policy could support broader authority, but need a demonstrated requirement and
separate architecture/schema approval. Splitting a four-state incident across
transactions, limiting the scan to three, or trusting `coverageComplete` is rejected.
**Invariants:** complete finite set or zero hold writes; every actual success/failure
contributor counts; monotonic holds; no confirmation/restoration/reuse on unsupported
coverage; no invented external authority. **Tests:** A03, A18–A21, E05/E06, fourth
state/anchor and malformed outside-request companion, membership races. **SQL/time:**
membership fits existing discovery/project/final templates only if proved; bounded
output does not bound scan cost. EXPLAIN and maximum-fixture timings are mandatory;
extra statements require explicit re-budgeting. **Approval:** approve finite-only
restriction now; complete incident enforcement and all production authority remain
unproved. No new registry is recommended for this synthetic stage.

### D3 — Receipt-specific final driver guard

**Current proposal:** immutable phase/statement permit with captured monotonic
receipt deadline. **Evidence:** V2 guards delegation with transaction deadlines,
but has no receipt age; V1's callback admission occurs too early. Installed pg has
an internal queue, so callback proximity is not proof. **Risk:** mutation of a
receipt/permit, clock translation, delay after checkout or ORM handoff, concurrent
submission, and treating error rejection as ReadyForQuery.

**Selected interface:** only the trusted finite controller creates a detached,
deeply immutable acquisition receipt after the known C result and validated
synthetic acquisition envelope. It binds owner/run, all target state/ordinal/fence
identities, exact payloads/assurance, earliest closing-header dispatch in the same
monotonic clock, and `expiresAt = earliestClosingDispatch + 5000`. A process restart
cannot restore this authority from JSON. The owner installs a private O statement
policy before checkout; fixed SQL statement IDs and ordinal/state bindings, not a
caller callback or arbitrary SQL prefix, determine which permit may dispatch.
All productive O dispatches, including BEGIN/setup/reads, INSERT, comparison and
each final CAS, require age <=5,000 ms, live owner and transaction/run deadlines.
COMMIT after valid final DML is governed by the transaction deadline and historical
ordering; ROLLBACK/disposal may proceed without a live acquisition receipt inside
their existing cleanup limits. F/R do not renew the five-second receipt.

The final check occurs in GuardedClient immediately before the captured pg query
delegation, with no await or asynchronous adapter call between check and delegation.
Checkout must check the same captured receipt on entry and completion. There is
one fully connected client, no pipeline or concurrent productive query, and every
successful predecessor is awaited through ReadyForQuery before another productive
delegation. After any error only bounded cleanup is allowed; never enqueue ordinary
work behind it. Deny a second submission while busy. Tests must prove no productive
submission can wait in pg's queue after passing this guard; a seam that actually
queues productive work requires a new guard at its dispatch boundary or rejection,
not an earlier timestamp check. No private pg/Prisma queue hook is selected.

**Rejected:** body-entry checks, checks only before `$executeRaw`, caller-mutable
guard closures, serialization of live receipts and a deadline attached only to
callback creation. This contract bounds guarded pg delegation, not kernel socket
transmission, physical execution or COMMIT durability. **Tests:** A09/A22/A23,
expiry at each INSERT/final CAS, exact 5,000 and just-over boundary, after checkout,
after ORM handoff, busy/error queue, both pg promise/callback paths. **SQL/time:**
zero extra SQL, no new time; checking CPU is charged. **Approval:** approve this
interface/semantics now; dispatch/queue proof remains an implementation gate.

### D4 — Branch-aware preplanned terminal admission

**Current proposal:** narrowly approved one-way skip of unused success slots into
pre-reserved H. **Evidence:** V3 enforces next-index admission; V1 permanently stops
on any failed/uncertain transaction. Present code cannot invoke H out of order.
**Risk:** a skip API becoming retry/reopening authority, silent reservation refunds,
semantic incidents incorrectly thrown as transaction errors, or recovery borrowing
an ACQUIRE slot.

**Selected interface:** the private controller seals one immutable branch graph:
ACQUIRE `C -> O -> F -> final-decision -> done`, RECOVER `R -> F -> final-decision -> done`, REUSE `U -> done`, HOLD
`H -> done`. ACQUIRE/RECOVER may transition once from a settled active boundary
into their already reserved H slot. The owner supplies private
`enterTerminal(knownFiniteIncident)`; it requires no in-flight transaction, active
clearance, a validated semantic incident and the selected profile's sole H slot.
It atomically burns remaining ordinary slots without dispatch, marks terminal-only
and admits H once. Reservations stay charged; skipped slots are not attempts
executed. Counts must distinguish reserved, skipped and admitted attempts.

An incident detected before DML may be returned as an explicit semantic result
from a successfully committed no-mutation transaction; no claim/Tobs/confirmation
receipt is issued for it. After partial required DML, rollback is mandatory and
the owner stops. H then requires a later independent invocation with fresh D1/D2
authority. Actual exceptions, server errors, failed CAS, cancellation, lost
clearance, deadline, unknown COMMIT, or committed-without-callback never allow H
or any productive continuation on that owner. Cleanup is the only continuation.

RECOVER may run F only after R is known committed with a valid adoption receipt;
empty-slot restoration, already-confirmed result or absent-effect diagnosis ends
ordinary recovery. No C/O/RPC or new ordinal follows R, even with spare budget.
There is no same-invocation recovery after failed C/O/F. This preserves B0's later
explicit reconciliation and V1's one-way failure; it does not weaken them.

**Alternatives:** multiple H positions duplicate reservations and complicate the
phase/SQL envelope; defaulting to a later standalone HOLD is safe but cannot claim
the incident was persisted in this run. Use that fallback when H cannot be safely
admitted. **Tests:** every graph edge plus forbidden edge, semantic pre-DML incident,
partial-DML rollback, unknown/absent-callback stop, terminal allocation and cleanup
exhaustion, A07/A15/A16/A22/A23. **SQL/time:** skip uses zero SQL/attempts; H retains
17 productive + health + rollback, 5,000 ms terminal. **Approval:** approve this
minimal graph/interface, subject to owner/budget enforcement tests; never approve
reopening or budget borrowing.

### D5 — Full SQL/time/CPU and acceptance gate

**Current proposal:** ACQUIRE 87, RECOVER 59, REUSE 10, HOLD 21; combined 106 rejected.
**Evidence:** V1–V3 and installed adapter explain the proposed statement skeleton;
B2B-C/B2C-A measurements validate only their existing primitives. **Risk:** implicit
SQL, G construction/order, U mode, final scope checks, error cleanup or complete
incident predicates exceed the estimates. Fast average projections prove no full
protocol envelope. Existing 500 ms acknowledgment-barrier flakiness remains.

**Resolution/interface:** `selectPersistenceProfile` accepts only a fixed profile
and freezes SQL, phase, control, rollback and branch reservations before any
connection. Owner trace records statement IDs/kinds, attempt, delegated/denied/
acknowledged/rejected/unresolved totals; never raw SQL/parameters. Freeze exact
queries and byte contracts with the controller. Section 6 is the numerical oracle;
section 7 is the required executable test contract. Additional implicit SQL must
be made explicit and reviewed; no cap increase, estimate relabeling or hidden
savepoint/rollback/retry. **Alternatives:** consolidation only with a fresh proof;
combined plans, reduced declared windows without measurement, and SQL batching
with semicolons are rejected. **Tests:** all A/E, especially A22/A23/A27; exact
branch trace, timeout, overflow and authorized durability faults. **Approval:**
approve arithmetic/ceilings and test plan; full feasibility remains **NO-GO**.

D5 also requires the corrected process-bound receipt oracle, distinct startup and
teardown deadlines, shared processing meter and deterministic A07 schedule below.
These are future reviewed owner/driver/composer requirements; no implementation
change or measured feasibility is asserted by this correction.

### D6 — PR sequence

**Current proposal:** optional pure/read-only foundation then complete protocol if
it materially reduces review size. **Evidence:** V4–V6 already provide most pure
validators/resolution; unresolved guarantees cross V1–V5. **Risk:** a foundation
exposes claim-only/confirm-only authority or a new read becomes trusted too early.
**Resolution:** default to **one complete internal protocol PR**, with section 8's
review boundaries. A preliminary PR is justified only by a concrete diff-size
benefit and preserves all existing preparation flags, exports and SQL behavior.
**Interface:** pure detached contracts/profile definitions and a private fixed
SELECT helper only; no mutation or authoritative U entry point in a foundation.
**Alternative rejected:** independent C/O/F/recovery/read releases. **Tests:** A24
and boundary regressions; complete PR requires all applicable A/E evidence.
**SQL/time:** optional foundation adds none; old preparation remains 8 reserved /
7 delegated; it cannot share a future invocation's claim allocation. **Approval:**
approve one-PR default now; extraction needs demonstrated benefit, not a mandatory
extra PR. No implementation permission follows.

### D7 — Authoritative read boundary

**Current proposal:** dedicated U, READ COMMITTED/READ ONLY, one domain SELECT.
**Evidence:** V1 setup SELECT precedes the SERIALIZABLE B2C-A projection; V5 is
explicitly historical/preparation-only. **Risk:** a hold commits after setup and
is invisible to a retained transaction snapshot; incomplete alternate-state or
incident predicates still make a fresh snapshot unsafe.

**Resolution/interface:** private `readReusableMetadata` accepts the cleared finite
controller and fixed U plan, not a callback, arbitrary isolation option, old
preparation or caller coverage token. The driver enforces section 5's exact mode
automaton, sole domain statement and read-only behavior. Its output is internal,
historical, synthetic-purpose only until separate production approval. **Rejected:**
promoting Q/B2C-A, multiple domain SELECTs at READ COMMITTED, or moving BEGIN alone
later while retaining an earlier authoritative snapshot. A separately proved
single-statement equivalent is possible but unnecessary now. **Invariants/tests:**
complete predicate at B_read, hold-between-setup/projection A29, independent readers
A20/A21, no second SELECT/DML, mode spoofing and missing callback. **SQL/time:**
six productive; ten reserved/nine successful delegated including G/health/rollback
capacity; separate 3,000 ms claim allocation, not added to C. **Approval:** approve
sequencing now; actual driver/incident/freshness proof remains pending.

## 3. Restart runtime boundary and G specification

Every new controller, including apparently fresh work and REUSE, starts CLOSED.
Only this sequence can open productive admission:

1. Freeze profile and target; validate purpose and supervisor capability. No issuer
   or no complete producer exclusion means no connection and no SQL.
2. Retain exclusion; open only the dedicated direct owner connection, verify exact
   target, PostgreSQL 16 primary and `synchronous_commit/fsync/full_page_writes=on`,
   acquire the fixed advisory identity. This is startup dispatch 1.
3. On the same connection, dispatch one fixed autocommit G SELECT, startup dispatch 2. It returns only bounded identity/visibility/clearance controls (<=8,192 bytes).
   No transaction pool object/client may be created before successful G. This
   requires splitting current driver construction; creating an empty pool early
   is not the approved sequence. No reusable preparation/clearance cache exists.
4. Owner privately binds G + retained supervisor + advisory owner + target/run/
   process/profile and only then becomes active and creates its max-one pool.
   Both checkout and actual query delegation check the same retained capability.
5. Any loss closes admission irrevocably and initiates bounded local teardown.
   A later process repeats steps 1–4; a prior G result never survives another crash.

Driver checks use the retained local capability and detected owner state. Immediate
remote advisory-loss detection is not established; periodic health checks and error
events retain their baseline limits. Row fencing still protects delayed old work.
The supervisor's no-new-producer guarantee must be independent of that advisory
connection; an undetectable supervisor/connection-admission loss cannot be treated
as retained authority and is a D1 proof failure, not a promise supplied by timers.

G's reviewed fixed query must assert its own current database/user/PID/primary/
durability/version, activity-view identity and required visibility privileges. It
must reject any `pg_stat_activity` row with this database's OID and a PID different
from the verified owner, regardless of state, application name, role, query or
remembered run. Counting all target-database backend types is conservatively
stronger than counting client/parallel backends; background peers may reduce
availability. No idle, idle-in-transaction, hidden-query, parallel or unknown-type
peer is silently excluded. A fixed EXISTS against `pg_prepared_xacts` for
`database = current_database()` must also be false. No LIMIT before either EXISTS,
PID allowlist, textual query inspection, table scan truncation or backend array.
Visibility checks and these predicates belong to the one G SELECT; needing more
control statements reopens D5. Query failure, null/unknown visibility, target
mismatch or any peer/prepared work fails closed without retry/polling.

Select a conservative verified monitoring-role policy with effective full stats
visibility and approved catalog access, proved on the test target; do not silently
grant roles. PostgreSQL exposes session existence/database even when some columns
are hidden, but that is not permission to assume a provider exposes equivalent
catalogs. G uses a fresh autocommit boundary, not a transaction-cached activity
snapshot. Dynamic session information differs from lagging cumulative counters.
These distinctions are documented in [PostgreSQL 16 activity visibility](https://www.postgresql.org/docs/16/monitoring-stats.html).

G observes sessions and prepared work at different instants; two unordered EXISTS
results are not an atomic clearance proof. In particular, an already delegated
PREPARE could finish after a prepared-work observation but before its backend
disappears. Require a reviewed execution dependency: establish no peer backend
first, then inspect prepared work, while retained exclusion prevents any new
producer/session. An in-flight backend-to-prepared handoff must always veto one
of those observations. The one fixed G statement must prove this order through
its actual PostgreSQL plan/evaluation and lifecycle tests, not textual SELECT-list
order or an assumed CTE order. If one dispatch cannot prove it, keep D1 closed and
reopen D5 before proposing another statement; do not hide extra SQL in G's estimate.
This requires an explicitly authorized prepared-work handoff test as well as idle
prepared-work tests. An already in-flight old COMMIT keeps its backend a veto;
after disappearance, the later primary transaction sees its committed effect or
the effect's absence. Prepared work remains a veto even
with no client backend; [the prepared-transaction view](https://www.postgresql.org/docs/16/view-pg-prepared-xacts.html)
exists independently of an old client. Absence then proves no remaining old effect,
not a lost acknowledgment or semantic receipt. RECOVER never inserts/acquires on
that basis; it reports the interpretation. A later ACQUIRE needs a fresh gate.

Backend cancellation, termination signal success, local client disposal or process
exit is not clearance. PostgreSQL documents that termination with zero timeout
reports signal delivery; [server signaling semantics](https://www.postgresql.org/docs/16/functions-admin.html)
do not replace disappearance evidence. Administrative termination is neither part
of G nor authorized here. No immediate backend-disappearance or COMMIT-cancellation
promise is made. Catalog correctness/termination visibility and supervisor continuity
remain target-specific acceptance gates. A shared Netlify/Neon target is **not**
cleared by this specification.

## 4. Incident census, transaction and cooldown invariants

### Complete finite incident census

The private incident input identifies a supported finite existing-state incident
and exact source/assurance/observation anchors, not a caller list of affected IDs.
Within one SERIALIZABLE transaction:

1. Scan durable state/snapshot/source relationships across **all assets, operations,
   assurances and phases** potentially matching the incident. An affected launch
   uses its eligibility outcome/raw evidence relationships; an observation-anchor
   incident uses every actual snapshot's B/hash, not just the current field winners.
   Assurance incidents use exact descriptor identity and payload. Include terminal,
   retryable, redundant and superseded contributors. A retained confirmed basis and
   pending history both count. Case-equivalent assets cannot escape the census.
2. Inspect bounded scalar/byte validity before parsing payloads. Invalid or oversized
   possible contributors cannot be filtered out as “unrelated”: conservatively
   include them or return unprovable/unsupported and make zero hold writes. Missing
   joins likewise fail closed. A parseable preferred row cannot erase an alternative.
3. Return at most three identities plus an overflow indicator proved by a fourth
   match; never call the first three complete. More than three participating states
   (including otherwise unchanged companions), more than three scope anchors or
   unbounded/unknown scope rejects the entire operation. Output/CPU/depth limits
   apply independently of exhaustive scan work. Freeze membership digest/identities.
4. Resolve actual IDs, lock the complete set in ASCII order, recheck membership
   against discovery, read DB time after all waits, load bounded full history and
   validate exact content. Recheck the same predicates before all final decisions.
   All state writers follow these locks; SERIALIZABLE conflict aborts without retry.
   Metadata exclusion cannot serialize unrelated canonical writers: D1's quiescent
   execution window remains mandatory, with fresh active-ingestion veto checks.
5. Hold every affected companion atomically: generation/revision increment,
   blocked phase, clear owner/lease/active/pending and confirming generation,
   preserve immutable snapshots, counters, watermark/basis and cooldown. Final CAS
   repeats identity, complete fences and applicable DB-time admission. One failure
   rolls back the whole set. Existing holds never reactivate or silently change
   meaning; an already held companion must satisfy an explicit compatible unchanged
   decision, not a blind overwrite.

This supports only a proved existing finite set under the internal synthetic scope.

The fixed query design must expose these separately testable bounded controls:
`sourceMatches` from outcome/raw-evidence/deployment joins, `assuranceMatches` from
exact state descriptor identity, `anchorMatches` from every snapshot's scalar
observation block/hash and all validated historical contributor anchors, and
`unprovablePotentialContributor` from missing joins or unsafe payload/scalar
representations. Their union determines the distinct affected state IDs before
the fourth-state probe. Payload parsing cannot turn the unprovable control false;
if relevant anchors exist only in unvalidated content, reject completeness. The
authoritative projection and final scope query must reproduce this same set,
including outside-request companions, rather than trust an input ID array. SQL
text and plans are still implementation deliverables; these controls define their
required relational behavior and failure output.

A known incident whose meaning covers unknown/future states is rejected even if
only one affected state exists today. Reopening future use needs separately reviewed
durable negative authority or policy withdrawal; a hold JSON field, startup exclusion
or one finite census is not that mechanism. Unsupported scope yields no confirmation,
restoration or reuse. Production purpose always fails closed, including absent-state
requests. No arbitrary caller can mint an empty/no-incident coverage receipt.

### Mutation protocol and authority

- C alone may insert pristine states before their winning-row lock, with ordered
  candidate IDs, natural-key conflict/no overwrite and exact winner checks. After
  complete ordered locks and source/assurance/scope validation, C durably consumes
  the ordinal/count (<=3), increments generation/revision, installs owner and DB
  lease <=215,000 ms, and retains the exact previous confirmed basis. Only known
  COMMIT plus valid callback establishes the private claim receipt. No RPC here.
- O uses the known claim and D3 receipt; no lazy creation or adoption. It inserts
  one immutable snapshot per acquired state and compares full original ID, scalars,
  hash **and payload bytes**, including on equal-slot conflict. Snapshot and pending
  state commit atomically. Previous confirmation remains retained but hidden. Any
  mismatch/zero-row CAS aborts the whole batch; no snapshot update/delete API.
- F is separate, admitted only after established O or known R adoption. Revalidate
  all actual success/failure contributors and original producing IDs/generations,
  historical runtime/closing/finality guards, exact resolution, every exclusion and
  chronology. Atomically advance watermark to the actual pending ordinal, match
  confirming generation to current generation, set idle, clear ownership/pointers,
  persist exact resolution and cooldown. It inserts no observation or new ordinal.
- R adopts only expired foreign ownership or a specifically established permitted
  same-owner case; live foreign lease defers. Adoption preserves original producer,
  ordinal/count/prior basis, increments fencing and installs a finite lease. F
  follows only its known adoption receipt. Empty-slot restoration instead does one
  successor confirmation in R: keep a/count and c/watermark/inputs, set idle with
  confirming generation g+1, clear pointers and increment generation/revision once.
  No prior set means no invented confirmation. Invalid prior data needs proved
  complete holds or deferral. All E01–E08 remain mandatory.
- Every final CAS repeats immutable identity/payload, owner, generation, revision,
  phase, count, active/pending, exact lease and null-safe expected cooldown plus
  applicable live/expired DB-clock condition. Post-lock time alone is insufficient.
  No BIGINT overflow, blind upsert, missing participant or partial batch commit.
- Missing/unknown transaction outcome stops the owner. `committed` without callback
  is not a claim/O/adoption receipt. Later persisted interpretation can independently
  establish exact history, never synthesize that missing callback, replay a mutation,
  refund count or fill an abandoned ordinal. Local cleanup and transaction outcome
  stay separate. Nominal expiry after valid final DML does not forbid a later
  COMMIT; locks prevent a successor overtaking that state. This is B0 ordering.

### Durable transient cooldown

In F's **final fenced per-state CAS**, evaluate `t = clock_timestamp()` once for
that row's confirmation write. When the actual newly confirmed pending observation
contains an explicitly classified transient field/getter failure:

```text
origin = date_trunc('milliseconds', t) + interval '1 millisecond'
newDeadline = origin + interval '60 seconds'
cooldownUntil = existing == null ? newDeadline : max(existing, newDeadline)
```

The origin rounds upward, including a conservative extra millisecond for an exact
boundary. It avoids shortening on assignment to the existing `timestamptz(3)`
column. Capture time in that UPDATE, not earlier setup, post-lock SELECT, application
Date, transaction-start `now()` or a monotonic receipt clock. PostgreSQL's
[time-function reference](https://www.postgresql.org/docs/16/functions-datetime.html)
distinguishes these clock origins. The clock expression adds no dispatch.

Without a newly confirmed transient failure preserve the exact deadline. C/O/R/H,
supersession and empty-slot restoration preserve it; adoption's later genuine F
sets it. A later generation, complete result or expired deadline never clears or
shortens it. Unknown F acknowledgment is interpreted later without repeating F or
extending its deadline. C checks null-or-elapsed cooldown after locks **and** in
final CAS; receipt age and DB cooldown are separate clocks.

The interval starts at F's fenced write, not delayed COMMIT or acknowledgment.
Claimed/pending already hides acquisition before that commit. Confirmed partial
fields remain reusable during cooldown and after count=3; pass four stays forbidden.
No scheduling/retry authority is created. A clock jump cannot justify an earlier
deadline from application memory; acceptance measures the actual persisted DB
origin/assignment and monotonic non-shortening across transitions/restart.

## 5. Authoritative U sequencing and full read predicate

After D1 clearance, use one new transaction connection and this exact dispatch
order. All commands pass the owner/driver guards and fixed U statement automaton:

| Order           | Statement/action                                  | Accounting / authority                                                                                         |
| --------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Outside U       | Identity/advisory SELECT; G SELECT                | 2 invocation controls, before pool creation                                                                    |
| Before checkout | Advisory-health SELECT                            | 1 control, inside U's 3,000 ms window                                                                          |
| 1               | Adapter BEGIN                                     | 1 productive                                                                                                   |
| 2               | `SET TRANSACTION ISOLATION LEVEL READ COMMITTED`  | 1 productive; fixed U-only kind                                                                                |
| 3               | `SET TRANSACTION READ ONLY`                       | 1 productive; separate, before any SELECT                                                                      |
| 4               | Timeout/identity/mode SELECT                      | 1 productive; no metadata, validates database/role/distinct PID/primary/version/durability/read-only/isolation |
| 5               | One fixed parameterized domain projection SELECT  | 1 productive; all domain predicates share B_read                                                               |
| Local           | Bounded validation/resolution of detached result  | CPU charged; no domain query, hidden SQL helper or DML                                                         |
| 6               | Owner-controlled COMMIT, then connection disposal | 1 productive; callback receipt only after known commit/disposal                                                |
| Failure only    | At most one permitted ROLLBACK, else disposal     | 1 separately reserved, never refunds another slot                                                              |

U's driver states are fresh -> begun -> read-committed -> read-only -> setup-checked
-> projected -> commit-ready -> ended. Only these fixed transitions are allowed;
SET reuse, mode changes, arbitrary callbacks, second projection, locking SELECT,
data-modifying CTE or snapshot UPDATE/DELETE fail closed. READ ONLY alone is not
the SQL allowlist. Existing mutation mode stays SERIALIZABLE; B2C-A remains unchanged.
Target/primary/mode checks also appear in projection controls and are validated.

**B_read is the server's snapshot acquisition for statement 5**, after setup;
not BEGIN, request dispatch, statement 4, result delivery or COMMIT. READ COMMITTED
gives this SELECT a new snapshot; all CTEs/subqueries must remain within that one
statement and no volatile helper may query later snapshots. This follows
[PostgreSQL 16 isolation semantics](https://www.postgresql.org/docs/16/transaction-iso.html).

Required projection and resolver predicates, applied to the whole batch:

1. Exactly one canonical asset/launch interpretation **before** work filters,
   including case equivalents, broken alternatives and unsupported processing
   versions. Exact deployment/runtime/proxy/evidence/ABI/quote relationships;
   native-zero stays a typed sentinel, never an ERC-20 identity. No repairs.
2. Exhaustive covering blocked/malformed ingestion streams and deployment-wide
   active leases, using bounded lossless coordinates and captured statement DB
   time. No 32-stream truncation; maximum BIGINT arithmetic must not overflow.
3. Complete supported finite state/incident coverage across applicable alternatives,
   source evidence orphan status, anchor holds, assurance withdrawal, contradiction,
   supersession and conflicting generation; unsupported future/global scope or
   malformed/oversized/overflow evidence yields no reusable result. Existence in
   CanonicalBlockEvidence alone proves none of this.
4. Selected state idle/unheld, owner/lease/active/pending clear, nonnull watermark,
   confirming generation equals current generation. Claimed/pending/blocked/stale/
   unconfirmed/superseded excludes. All alternative-state vetoes remain visible.
5. Every actual contributor through the watermark has exact original ID/slot/
   content/hash/scalars/producing run/generation/B/hash and valid historical receipts;
   include failed and redundant contributors. No later snapshot, invalid chronology,
   fabricated hole, missing contributor or conflicting settled field. Recomputed
   full basis/status equals persisted basis/status exactly.
6. Requested field is confirmed valid/empty with original per-field provenance.
   Attributable invalid/unavailable is not success. Count=3 and cooldown do not
   veto valid earlier partial fields; they constrain new acquisition only.
7. Purpose/approval remains synthetic internal; the production gate remains false.
   No public DTO, live canonicality promise, cache of usable authority or receipt
   from historical B2C-A preparation can replace this predicate.

Hold committed between setup and statement 5 must be visible and exclude the result.
Hold after B_read may serialize after this historical result; the next fresh U
must exclude it. Tests use server execution barriers, not wall-time comparisons,
to establish snapshot ordering. No database timestamp is claimed to identify B_read
precisely. Unknown COMMIT or missing callback yields no result to that controller.

## 6. Fixed SQL/time profiles and feasibility findings

All numbers here are **proposed reservations and arithmetic estimates**, not new
measurements. Current V1–V3 reject parts of these sequences; these are acceptance
oracles for an authorized implementation, not runnable plans on the baseline.

For complete write transaction with N participants, K lazy inserts and S new
snapshots, freeze this statement list:

```text
BEGIN; isolation SET; owner setup SELECT; discovery SELECT;
K lazy INSERTs; N natural-key SELECTs; N ordered lock SELECTs;
post-lock clock SELECT; authoritative projection SELECT;
S pairs of snapshot INSERT + exact-content SELECT;
final authority SELECT; N final CAS/unchanged decisions; COMMIT
```

The notation separates dispatches; it is **not** semicolon-batched executable SQL.
Productive count = `8 + 3N + K + 2S`. Final unchanged companions consume their
explicit fixed check; no dummy mutation is dispatched. Full projections repeat
their full byte charges. Final SELECT/CAS at SERIALIZABLE does not refresh the
transaction snapshot; locks plus the verified quiescent window remain essential.

| Template | N/K/S maximum          | Productive | Health | Rollback reserved | Slot reserved | Phase/window            | Pool wait inside window |
| -------- | ---------------------- | ---------: | -----: | ----------------: | ------------: | ----------------------- | ----------------------: |
| C        | 3/3/0                  |         20 |      1 |                 1 |            22 | claim 3,000 ms          |                  500 ms |
| O        | 3/0/3                  |         23 |      1 |                 1 |            25 | observation 4,000 ms    |                  500 ms |
| F        | 3/0/0                  |         17 |      1 |                 1 |            19 | confirmation 4,000 ms   |                  500 ms |
| R        | 3/0/0                  |         17 |      1 |                 1 |            19 | reconciliation 4,000 ms |                  500 ms |
| H        | 3/0/0                  |         17 |      1 |                 1 |            19 | terminal 5,000 ms       |                  500 ms |
| U        | separate read sequence |          6 |      1 |                 1 |             8 | claim 3,000 ms          |                  500 ms |

Add **two** controls per invocation: identity/advisory + G. Slot health is already
in the table. Baseline budget currently reserves only one startup control, and
the lock driver's allowlist lacks G; both require explicit change. No SQL unlock
or disposal query is planned: close sessions/pool with bounded waits. Administrative
clearance/termination queries are not hidden here. Any implicit savepoint, type
discovery, initialization or disposal SQL detected in the guarded trace must be
identified and re-budgeted before acceptance. Installed source supports BEGIN and
separate isolation, not a guarantee of the whole future trace.

| Immutable profile | Slots / attempts reserved |   Total SQL reserved | Maximum-size successful delegated examples                                                                       | Conservative ordinary allocation |
| ----------------- | ------------------------- | -------------------: | ---------------------------------------------------------------------------------------------------------------- | -------------------------------: |
| ACQUIRE           | C/O/F/H; 4                | `2+22+25+19+19 = 87` | C/O/F = `2+21+24+18 = 65`; C/H=41; C/O/H=65; C/O/F/H=83 only if independently justified active semantic incident |                        16,000 ms |
| RECOVER           | R/F/H; 3                  |    `2+19+19+19 = 59` | R/F=38; R alone=20; R/H=38; R/F/H=56 if justified; unused F/H not dispatched                                     |                        13,000 ms |
| REUSE             | U; 1                      |           `2+8 = 10` | 9                                                                                                                |                         8,000 ms |
| HOLD              | H; 1                      |          `2+19 = 21` | 20                                                                                                               |  5,000 ms ordinary plus terminal |

H after F cannot publish invalid new data: it is admissible only for a separately
established finite semantic exclusion with the owner still active, and only for
the fixed complete scope. A completed controller cannot be reopened to add H.
Earlier incident branches often execute fewer productive statements; exact prefix
accounting below governs those tests, not a requirement to consume maxima.

Combined R+C+O+F+H = `2+19+22+25+19+19 = 106`, **forbidden** before connections
(10 over 96). ACQUIRE+U = 95 arithmetically, but C+U allocate 6,000 ms to a
3,000 ms claim phase, also **forbidden**. ACQUIRE and RECOVER never borrow each
other's slots. Skipping ordinary slots does not reclaim SQL/time for a retry.
Historical 77/94/98/99/101 and superseded 86/58/105 remain only in their historical
records; this document does not relabel them or existing preparation measurements.

Ceilings unchanged: six attempts, 96 reserved/delegated SQL, ordinary 20,000 ms,
terminal 5,000 ms, claim 3,000, observation/confirmation/reconciliation each 4,000,
setup+cleanup 2,000, CPU/validation 3,000, pool <=1,000 inside transaction window,
controller <=210,000, lease <=215,000. Proposed setup <=1,500 and cleanup >=500
share 2,000; G <=500 is inside setup. Owner health, checkout, setup, locks, statements,
COMMIT and normal disposal share their phase window. Watchdogs and teardown are
bounded; no timers promise preemption of synchronous JavaScript or physical COMMIT.

ACQUIRE conservative ordinary = 3,000+4,000+4,000+2,000+3,000=16,000;
RECOVER =4,000+4,000+2,000+3,000=13,000;
REUSE =3,000+2,000+3,000=8,000. CPU inside a transaction is also charged to CPU;
these sums reserve conservatively, not extra time. HOLD ordinary is setup+CPU,
with its 5,000 ms terminal window separate. Expiry at any boundary aborts/defer;
unused phase allocation does not extend another phase.

### Distinct startup and teardown deadlines — P2 correction

The current owner computes cleanup as
`min(budget.deadline("setupCleanup"), acquisitionDeadline ?? Infinity)` in `close()`.
`acquire()` retains that acquisition deadline until its `finally`. If startup
expires, cleanup can therefore inherit an already expired deadline. Reserving
500 ms in arithmetic does not fix this runtime behavior. The future reviewed owner
must change; this documentation makes no such code change.

Use one monotonic, cumulative 2,000 ms setup/cleanup ledger, independent of
productive phase allocations. Let t0 be entry to finite startup verification,
including supervisor/target checks and connection establishment. Before connection,
reserve setup <=1,500 ms and teardown capacity >=500 ms within the original run
deadline; if this reservation cannot fit, reject before any connection. Define
`D_setup = min(t0 + 1500, runDeadline - 500)` and
`D_G = min(G_dispatch + 500, D_setup, runDeadline)`. These are productive startup
and active G completion deadlines. They are not cleanup deadlines.

On success or failure, finalize the actual setup charge exactly once before
teardown uses the ledger. At cleanup entry tc, compute
`remaining = 2000 - chargedSetup - chargedPriorCleanup` and
`D_teardown = min(runDeadline, tc + max(0, remaining))`. Every teardown wait shares
this single deadline; none restarts it, takes the minimum with expired D_setup/D_G,
or borrows a C/O/F/R/H/U window. Charge actual cleanup once. During normal execution
the unused cleanup allocation is retained until later close; t0+2,000 is not an
absolute deadline for cleanup after a successfully completed multi-phase run.

At D_G/D_setup, close admission before awaiting teardown: revoke startup/productive
permits, abort/dispose the in-flight owned connection, create no pool and dispatch
no health/BEGIN/domain SQL. Termination is bounded local cleanup, not proof that a
server backend or old COMMIT disappeared. On an exactly observed 1,500 ms setup
boundary, 500 ms remains and D_teardown is t0+2,000 ms, subject to the unchanged run
deadline. A blocked event loop or other setup overrun must be charged honestly;
it may leave less cleanup time and yields failure/uncertainty, never an invented
new 500 ms allowance or productive reopening. Independent supervision is still D1.

Observable outcomes remain the existing `cleanup: disposed | uncertain` and stable
failure code. A timeout, rejected disposal, remaining local session/checkout/waiter,
or unestablished close is uncertain and can never later become a successful close.
A fully completed local teardown may be disposed with the original startup-timeout
code; startup still failed, and local disposal still does not prove server quiescence.
No interactive transaction was admitted, so there is no mutation receipt or claim
that a database transaction was confirmed aborted. G uncertainty retains its
delegated/unresolved accounting. No extra cleanup SQL is added to a profile.

Required A28-T: with the future trusted disposable-target provider retained and
identity acknowledged, dispatch G at t0+1,000 and withhold its acknowledgment at a
test-only driver seam. An injected monotonic owner clock reaches t0+1,500 exactly;
assert synchronous admission revocation and teardown initiation there. Hold the
local close promise until t0+1,750, release it, and require disposed local cleanup
with 1,500 setup +250 cleanup <=2,000 ms. In a paired variant, leave close unresolved
through t0+2,000 and require uncertain cleanup, with no later upgrade. Both variants
reserve the whole selected profile, delegate only identity+G (2), admit zero
transactions and create no pool. A later G acknowledgment/result is discarded and
cannot reopen the owner. Never claim the withheld-result seam physically stalled
PostgreSQL; a separate authorized real request-cancellation variant measures actual
teardown/census behavior inside the same limits. Keep CPU accounting below active
for the synchronous instrumentation; simulated wait time is not charged as CPU.

### Shared CPU/processing accounting — P2 correction

There is one invocation-wide 3,000 ms allocation for preprocessing, canonicalization,
validation, adapter result mapping, synchronous protocol decisions and result
construction. It begins at finite-controller entry before processing untrusted
input, is shared by C/O/F and R/F, U or H, and never resets between phases, on a
terminal branch, at checkout or after a known COMMIT. Creating an owner after
preprocessing cannot start a fresh meter. The existing `owner.validate()` charges
only its explicit synchronous callbacks and is not complete coverage of this work.

The future trusted controller/owner/driver must share one private processing meter:

1. Immediately before every synchronous segment, require an active retained owner
   where applicable and remaining processing allocation, and capture the monotonic
   entry time. Pre-owner preprocessing uses the same run-bound meter without
   acquiring execution authority. Include input detachment/normalization, JSON and
   payload parsing, canonical serialization, hashing/comparison, SQL parameter and
   result mapping, transition/resolution decisions, receipt/result freezing and
   final output construction. The adapter/driver mapping path below `validate()`
   must be covered too, not relabeled as free transport work.
2. In `finally` immediately after each segment, including errors, charge its elapsed
   synchronous interval before making any new decision. Nesting uses the union of
   active intervals, so an inner validation/hash call is neither omitted nor charged
   twice. Never leave an ordinary synchronous interval open across an await. For
   mapping with no trustworthy public entry/exit seam, conservatively charge the
   enclosing awaited interval, including its waiting time, or fail closed until a
   reviewed measurable boundary exists. Document this conservative overcharge and
   measure its feasibility; do not add private engine hooks or omit the work.
3. Every productive guarded pg delegation, checkout/admission and successful result
   handoff check accumulated charge plus any still-open interval. At `>=3000 ms`,
   irreversibly close productive admission and deny success, including after a
   real COMMIT. That COMMIT remains committed without a semantic callback receipt;
   no rollback, replay or counter refund is inferred. Finish accounting/output
   construction before the final success check; no uncharged construction follows it.
4. Preserve original transaction/run deadlines and the independent setup/cleanup
   ledger. Work inside a transaction is charged to both its phase wall window and
   this shared processing allocation; those are separate caps, not extra time.
   On exhaustion only bounded cleanup and minimal failure reporting remain; record
   their actual cost/overruns honestly without borrowing productive capacity or
   granting a new processing allowance.

The selected accounting unit is conservative **elapsed synchronous processing time**
from the monotonic clock, matching the existing wall-clock validation approach.
It is not measured operating-system CPU time: descheduling/GC within a charged
interval can count, and optional process CPU samples are supplementary diagnostics.
Network/pool waits normally remain phase wall time; any deliberately conservative
mapping interval above is explicitly reported. JavaScript cannot preempt a blocked
synchronous segment exactly at 3,000 ms. A returning overrun must stop before the
next productive dispatch/success and retain its observed charge; independent process
supervision remains required for blocked workers. No hard physical CPU-preemption
claim or increase of the 3,000/210,000 ms ceilings is made.

Required A23-CPU/A27-CPU schedule: execute real known C -> O -> F on one cleared
controller, including their receipt production. Test-clock charges of preprocessing
400, C canonicalization/decisions 500, post-C adapter mapping outside `validate()`
700, O mapping/decisions 800 and F historical validation 500 total 2,900 ms. Each
segment separately fits; all production-path synchronous work, including small
overheads, must also be charged (the controlled fixture fixes their sum in these
categories). Add 100 ms outside `validate()` before the first F final CAS, then
attempt that dispatch: at exactly 3,000, deny it, roll back F inside existing cleanup
capacity or report its actual unresolved teardown, retain the earlier committed
C/O pending state, and issue no F receipt. With N=3, C/O have delegated 47 before F;
the oracle is those 47 + F health + its actual productive prefix + any permitted
rollback, with 87 still reserved. No H or recovery may reopen this exhausted owner.

Paired result-construction variant: remain below the allocation through valid F
COMMIT, then cross 3,000 while building/freezing its result before handoff. The
maximum C/O/F SQL trace remains 65 delegated/87 reserved; persist the genuine idle
confirmation but return no semantic success receipt and stop. Add nested-segment,
throwing-segment, missing-mapping-boundary, exact-threshold, overrun and attempted
counter-reset variants. A27 must reconcile the shared ledger to all covered spans
and distinguish these controlled accounting tests from authorized standalone
real elapsed/CPU measurements. No SQL/time/CPU assertion is relaxed.

Retained evidence only: B2B-C three-existing/three-lazy primitives measured
16/19 delegated, 17/20 reserved. B2C-A measured 7 delegated/8 reserved; corrected
three-state/nine-snapshot and maximum-semantic projections charged 109,299 and
184,269 bytes; maximum-semantic sample claim 220.99 ms, CPU 183.36 ms and
setup/cleanup 18.93 ms. Claim already includes CPU. Those are samples for different
work, not full protocol, restart, loaded latency or memory evidence.

Bounds remain 3 states, 3 snapshots/state, 9 total, 9 dispositions/snapshot, 16
projection rows, 1,740,800-byte projection charge, 131,072 snapshot bytes and
65,536 assurance bytes. Each new discovery <=8,192; winner <=1,024; locked state
<=98,304; clock/final/control <=8,192; exact snapshot comparison <=135,168 bytes.
SQL suppresses oversized materialization before transfer. Every repeated projection,
comparison and input is separately charged; semantic charge is not wire size or
peak memory. Maximum valid UTF-8 fields, six prior snapshots+three O inserts,
nine-snapshot F/R, malformed outside-request companions and scan plans require
measurement. A nine-snapshot exhausted fixture cannot accept a fourth pass.

**Finding:** separate profiles fit arithmetic, with ACQUIRE nine SQL slots spare;
actual branching, exhaustive predicates, queued dispatch, G setup/cleanup, worst
CPU/time/wire/memory and durability remain unproved. Do not raise ceilings or
claim complete feasibility until exact standalone traces and tests pass.

## 7. Executable acceptance specification

These are future acceptance tests, not implemented tests or executed evidence.
Every listed case is required. “Executable” here specifies fixtures, actors,
barriers and assertions precisely enough for implementation without a new safety
decision. Current acceptance-execution authorization permits only offline
documentation validation; conditional commit/push is a separate documentation
delivery operation, not test execution.

### Harness, fixtures, barriers and accounting oracle

Categories: **O** pure offline with no database; **P** real isolated PostgreSQL 16
fixture writes/concurrency; **R** owned child-process restart; **C** owned disposable
server/backend/network/acknowledgment faults. P requires separate local DB test
authorization; R/C, administrative signaling, prepared-transaction fault fixtures,
WAL/network/process/server faults need an explicit target/action/deadline/cleanup
plan and authorization. No staging/production target is an acceptance fixture.
O contract tests belong to a later authorized implementation; none is invented as
a passing result in this design session.

Common initial fixture F0: verified direct disposable PostgreSQL 16, safe durability,
synthetic complete descriptor, one-to-three distinct `(4663, address)` identities
with exactly one supported canonical launch each, `initial-v1`, no active ingestion,
no holds, no prepared work; all unrelated target connections closed before G.
States are either absent/pristine or explicitly specified below. Seed via harness
outside operator counters, detach expected immutable bytes/IDs/producers, close
seed connections, then start the owner. Never load ambient root `.env` to select
a DB. Verify owned fixture target before any database-affecting test command.

Fixtures: **Fc** exact C-committed claimed row/count=a/live owner; **Fp** exact
O-committed pending plus snapshot a and retained prior basis; **Fi** idle confirmed
partial with c=1, original valid name/symbol and unresolved transient fields;
**Fe** Fi followed by abandoned C, a=2, expired lease, no snapshot 2; **F3** Fe at
a=3 with genuine retryable_partial, count=3. Generations/revisions are lossless
known values satisfying schema; every assertion compares deltas and exact retained
bytes. Lease-sensitive cases seed explicit DB times or synchronize on a test-only
server barrier; application sleeps are never proof of ordering.

Fc/Fp name persisted shapes, not process-bound authority. A seeded Fc or Fp is
valid input to read/recovery/negative-admission tests only; its owner ID, payload
or apparent committed shape cannot mint a live claim, O or adoption receipt.
For every positive full-protocol O/F test, execute real C -> O -> F as needed
within the same controller and selected ACQUIRE profile, or execute an admissible
R adoption -> F within one RECOVER controller. Seeded pending rows with a foreign
live lease defer; recovery must genuinely admit expired ownership (or an already
established permitted same-owner case). A seeded row never creates that latter
authority. Seeding older immutable history/basis is allowed before controller entry;
all prerequisite C/O/R dispatches and processing after entry belong to its budget.
Keep original owner/run, receipt identities, ordinal/fences, producing/confirming
chronology, lease and actual O dispatch validity through the tested handoff.

Pure F decisions and direct test-only F SQL probes may separately verify primitive
semantics under bounded fixture instrumentation, but cannot issue a protocol receipt,
skip controller admission, prove full SQL/time feasibility or count as positive
protocol F acceptance. Any primitive-only trace is explicitly labeled with its
test setup/dispatch scope; it is not a new F invocation profile or a measured
protocol result. Missing/unknown O/R callback tests must reject F before its
attempt/health/checkout rather than use a fixture receipt issuer to make it pass.

Keep real schema CHECKs enabled. The current migration permits only operation
`initial-v1`; alternate-operation input/result cases therefore belong in O tests,
and P must assert attempted unsupported operation insertion is rejected. Do not
disable constraints or invent another valid operation to seed A19. Alternate
assurances/assets and failure contributors can be genuine P fixtures; census SQL
still must not prefilter away unsupported operations in its reasoning. Likewise,
corrupt-row variants that intact constraints forbid use bounded result injection
below validation plus real constraint-rejection assertions, not invalid DB seeds.
A30's genuine post-expiry variant waits under an explicitly bounded standalone
harness with controllers closed, then opens a new invocation; the 60-second wait
never extends an active owner window or relaxes existing timeout assertions.

Actors: W current cleared controller; X competing participating writer/reader;
L prior writer/backend; S trusted test supervisor; Q independent primary observer;
W2 a fresh controller in a **new process with no W objects, receipts, journal or
priorMutation memory**. Q/seed/X sessions are absent from the target during G,
then opened only at test barriers. Such controlled adversarial sessions test the
protocol, not permission for concurrent production writers. A fail-closed G case
deliberately keeps its peer present. Observe startup catalogs from a separate
administrative database when necessary, without exempting an observer in G.

X is not a second cleared owner while W holds the global advisory lock. For the
post-G race tests, X uses a test-only independent transaction executing the same
fixed transition SQL, locks, fences and bounded checks, with an exact separate
statement trace. It deliberately bypasses global admission only inside the owned
adversarial fixture; it issues no product receipt and introduces no runtime bypass.
Two full owner invocations must instead prove contention, or explicitly release
the old advisory session under an authorized fault plan before a successor acquires.
X's maximum N=3 H transaction trace is 17 productive statements (N=1:11), plus any
explicitly declared test orchestration; it has no hidden operator startup/health
queries. Never report simultaneous successful full owners as the race setup.

Barrier implementation must be awaited IPC/latches in test-only seams below the
relevant authority check, with a hard harness timeout and cleanup. Named events:

- `G_READY/G_DONE`: before G delegation / acknowledged validated G, before pool.
- `SETUP_DONE`: actual U mode/setup acknowledged; projection not delegated.
- `LOCKED(i)/ALL_LOCKED`: server-acquired state locks, verified by independent
  lock observation or completed lock statement; not merely function entry.
- `BEFORE(id)/AFTER(id)`: immediately before guarded pg delegation / real server
  acknowledgment for a fixed statement ID, including each INSERT and final CAS.
- `COMMIT_SENT/COMMIT_SERVER/ACK_RELEASE`: delegation / independently observed
  real committed effect / withheld acknowledgment released. Server visibility
  is observed through bounded primary reads. No synthetic “committed” flag.
- `READ_SNAPSHOT`: test-only, read-only execution latch inside the sole fixed
  SELECT after its server statement snapshot; no later metadata lookup. Use a
  reviewed fixture query variant or held execution lock; record exact SQL delta
  (must be zero) and show this barrier does not introduce a second snapshot.
- `PROCESS_EXIT/BACKEND_GONE`: independently verified child containment exit /
  server session disappearance, kept distinct. Signal success is neither event.

Each fault variant names the exact `(profile, statement ID, before/after/server/ack)`
barrier. Parameterized sweeps cover **every** listed position, both lock orders,
all 1/2/3-target batches and each required partial/complete/empty disposition. A
barrier timeout is a failed test, never a skip or a larger production timeout.

Budget oracle **B(profile, prefix)** is executable arithmetic over section 6's
ordered statement IDs: reserve the full fixed profile at construction, even on
early exit. Successful controls=2. Each admitted transaction adds one health;
successful productive count is `8+3N+K+2S` or 6 for U. A fault after k actual
productive delegations adds exactly k, not the planned remainder, and at most
one rollback if it actually passes the existing cleanup guard. Test scheduling
fixes whether that rollback is possible and asserts that branch exactly. A denial
increments attempted/denied, not delegated; an uncertain dispatch stays delegated
and unresolved, with no refund. Server rejection is distinct from transport error.
Observer/seed/fault-administration SQL is separately reported outside operator
budgets and cannot perform protocol work for W. All terminal/skipped/reserved/
admitted counts and deadline charges are asserted; <=96 alone is insufficient.

An approved semantic exit before the first DML may omit the remaining write-body
statements and COMMIT a no-mutation result: its oracle is the executed productive
prefix plus that one COMMIT. This early-exit edge is sealed in the profile, issues
no mutation receipt, and leaves every unused reservation charged. After any required
DML has executed, failure/exclusion cannot COMMIT that prefix; roll back and stop.

Useful exact successful **delegated** oracles, no rollback: three-lazy C=23
including startup/health; O after that C adds24 (running total47); F adds18
(17 productive +1 health, no new invocation startup). Thus known C -> O -> F is
65 delegated with 87 reserved; known adoption R -> F is 38 delegated with 59
reserved (R20 including startup + incremental F18). There is **no standalone F
protocol invocation or 20-dispatch F acceptance oracle**. Primitive-only probes
are separate evidence as above. Standalone R or H each delegates20, U9, with
RECOVER59/HOLD21/REUSE10 reserved. Existing-row N=1,K=0 write productive=11;
standalone R/H=14, C with K=1=15, C/O/F for N=1,K=1,S=1=41. Rejected preflight=0.
G peer/visibility failure after identity and G=2; no attempt/pool. If identity fails,
only its actually delegated prefix counts. Max reservations remain 87/59/10/21 even
when smaller batches or branches use less. The 106 plan is rejected with zero SQL.

Where a matrix row abbreviates its budget as B(C), B(O) or B(F), that denotes
the selected ACQUIRE/RECOVER invocation's full executed prefix through that stage,
including real preceding C/O/R work; it is not a standalone stage profile or a
permission to exclude prerequisites. For example, candidate rejection after known
maximum-size C but before O still retains C's 23 delegated dispatches/87 reservation
and consumed claims, even though it adds zero O dispatches. Fault/negative variants
after O similarly retain the known C/O 47 prefix. All positive F assertions use
the explicit 65/87 or 38/59 complete paths above; F's incremental 18 is separate.

### Deterministic A07 schedules — P2 correction

A07-S is the full-protocol serialization rejection case. Use existing state S,
no lazy insertions, and seed compatible prior rows/history before W starts. W is
a cleared ACQUIRE or RECOVER controller using its real SERIALIZABLE transaction.
Pause W after its discovery SELECT acknowledges, before its ordered FOR UPDATE
for S; this establishes W's older transaction snapshot. Only then open controlled
test actor X and begin its SERIALIZABLE transaction. X executes a valid fixed
finite H transition on S: same identity, ordered lock, post-lock time and full
fences, generation/revision increment, persisted hold. Wait for X's real COMMIT
acknowledgment before releasing W's FOR UPDATE. Do not merely insert a new row or
modify an unrelated row. Because the exact row W attempts to lock was updated
and committed after W's snapshot, require W's lock statement to receive SQLSTATE
40001; no final CAS or successful protocol receipt follows. W's entire transaction
aborts, X's committed hold remains, and no automatic retry/refresh/H reopening is
allowed. W is still responsible for its bounded cleanup. X is the controlled
post-G fixture actor, not a second cleared owner.

For N existing W participants and failure at ordered lock i, W has delegated
`2 startup +1 health +3 BEGIN/isolation/setup +1 discovery +N winner SELECTs +i lock
SELECTs = 7+N+i`, plus its one rollback only when that cleanup dispatch is actually
admitted. At N=3,i=1 this is 11 before rollback. Keep the real 40001/error and
ReadyForQuery sequence within the original window and deterministically schedule
the permitted rollback branch; separately assert disposal-only failure accounting.
X's fixed one-state H transaction has 11 productive statements, independently
traced outside W's counters. It must not secretly perform discovery/validation for W.
All counts are proposed test oracles, not measurements. No phase or SQL cap changes.

A07-M separately demonstrates membership-insertion visibility at SERIALIZABLE.
In a primitive-only SQL fixture, W-like transaction P reads the member set; X
inserts a distinct member and commits; P reads again and commits, without a reverse
dependency or conflicting update. P may retain its earlier set and commit in a
valid serial order before X. Do not require 40001 from this schedule or treat
P's historical census as present complete incident authority. This is not the U
path (which allows one domain SELECT), not full-protocol acceptance and not a
replacement for A07-S. Its SQL is separately traced as fixture work. These limits
follow [PostgreSQL SERIALIZABLE semantics](https://www.postgresql.org/docs/16/transaction-iso.html#XACT-SERIALIZABLE).

A07-E independently tests actual producer exclusion with the future trusted
provider: while W retains its execution window after G, attempt to start/connect
another ordinary member-creating producer through the real supervisor admission
boundary. Require rejection before its productive connection/SQL, or irrevocable
closure of W before any next productive dispatch if retained authority is lost.
An already connected unexpected producer before G vetoes startup. Do not run X's
deliberate adversarial bypass in this exclusion test and then claim S excluded it.
The provider/containment proof remains D1-blocked; SSI is not that authority.

Retain A07's genuine deadlock and lock-timeout variants. A deadlock fixture must
state the two lock sequences, server-observed waits forming a cycle and detection
deadline below the existing lock/statement limits; any test-only actor settings
are separately authorized/traced, never hidden operator dispatches. Assert the
actual aborted victim's SQLSTATE 40P01 and atomic rollback, not that W must always
be PostgreSQL's selected victim. The other transaction may proceed only through
valid fences. A lock-timeout fixture retains X's lock until W's existing bounded
wait expires and requires W to stop with its actual server error and no partial
commit. Neither test creates a second cleared owner or changes production timeouts.

### A01–A30 matrix

All initial states extend F0; all outcomes assert unchanged canonical ingestion
tables and zero RPC/URL fetch. Immutable snapshots/producer identities are compared
byte-for-byte after every success/failure. “Abort” means confirmed rollback/server
abort when observed; no-COMMIT with unresolved teardown is `not_committed`, and a
delegated COMMIT without conclusive server response is `unknown`. Never assert
physical rollback from local disposal alone. Budget entries refer to B above,
including full reservation and exact fault prefix, not an unspecified allowance.

| ID / category | Initial database state                                                                                                                                                                                          | Actors and deterministic barriers                                                                                                                                                                                       | Expected committed state                                                                                                                                                                                          | Expected transaction/controller outcome                                                                                                                                                                | Expected operator budget                                                                                                                                                                                                                     | Safety invariant                                                               |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| A01 O/P       | Zero launches; two launches (one broken/unsupported); case-equivalent duplicate asset; alternate processing interpretation. Separate variants.                                                                  | W pauses AFTER(discovery); Q confirms fixture cardinality; release without adding filters.                                                                                                                              | No new state/snapshot or confirmation in every ambiguous/ineligible variant.                                                                                                                                      | Semantic rejection before DML; known read-only inspection commit, or preflight rejection for malformed identity. No acquisition receipt.                                                               | Preflight 0; DB variant B(C, through discovery then commit), no lazy/lock/CAS dispatch; full 87 reserved.                                                                                                                                    | I01: census precedes work/version filters.                                     |
| A02 O/P       | Each source/deployment/runtime/proxy/ABI/evidence/quote relation invalid in turn; valid native-zero quote control.                                                                                              | W inspects after projection, one invalidity per fixture; Q verifies canonical rows were not repaired.                                                                                                                   | Invalid variants unchanged; native quote remains typed native, no `(4663, zeroAddress)` asset.                                                                                                                    | Reject before DML where discovered early; otherwise abort including lazy creations. Native control follows ordinary synthetic eligibility.                                                             | B(C, exact rejection prefix); valid control B(ACQUIRE); no repair SQL.                                                                                                                                                                       | I01/I02/I15: exact adapter evidence, field-specific zero semantics.            |
| A03 O/P       | Structurally valid unapproved production assurance, absent state; payload/hash mismatch; synthetic relabeling; fake coverage; malformed scope.                                                                  | Invoke preflight with each input; attempt to reuse forged private capability/flag in separate cases.                                                                                                                    | DB unchanged, no coverage/claim/reuse authority.                                                                                                                                                                  | Production/forged input rejected or deferred at preflight; malformed persisted evidence rejected after bounded inspection.                                                                             | 0 before connections; persisted variant B(selected profile, inspection prefix).                                                                                                                                                              | I02/I12: shape/hash/UUID never approval or coverage.                           |
| A04 P         | Three missing natural identities; incompatible existing winner variant.                                                                                                                                         | W/X enter candidate INSERT in opposite scheduled order; pause AFTER(INSERT winner), then force conflict and resolve actual IDs. Inject third-row failure separately.                                                    | Exactly one compatible natural-key state or complete loser rollback; no overwritten winner, no partial batch.                                                                                                     | Winner known commit; conflicting SERIALIZABLE/identity case aborts/stops without retry. X is a controlled fixture actor after G.                                                                       | W B(C, success or exact failed INSERT/winner prefix + permitted rollback); never second C.                                                                                                                                                   | I04/I07: lazy exception is unique/no-overwrite and atomic.                     |
| A05 O/P       | Pristine, Fi, complete, settled, cooldown-active, count=3 variants.                                                                                                                                             | Pause BEFORE(C COMMIT); handoff probe denied. Release real COMMIT+callback, then handoff probe; withhold callback separately.                                                                                           | Only eligible C consumes count/ordinal once, generation/revision+1; exact prior basis/cooldown retained; skipped rows unchanged.                                                                                  | Claim receipt only after known commit and callback; count=3/settled/cooldown deny new claim.                                                                                                           | B(C) on success; skip branch inspection prefix; no fourth pass/extra attempt or RPC.                                                                                                                                                         | I05/I06: durable reservation precedes acquisition.                             |
| A06 P         | Fc/Fp, L and successor both know old fences; advisory session-loss variant.                                                                                                                                     | L ALL_LOCKED then X lock attempt, and reverse order. Hold old transaction while advisory ownership changes in authorized fault variant.                                                                                 | Old-first serializes its valid effect before X; successor-first prevents stale snapshot/confirmation by CAS or serialization failure.                                                                             | Bounded wait/defer/abort; no stale successful mutation. No lease-only overwrite.                                                                                                                       | W B(selected profile, actual lock prefix); X/L controlled test transaction traces separate. Full successor owner only after old advisory loss; no retry.                                                                                     | I07/I10: per-state ordering survives global session loss.                      |
| A07 P         | Existing S and compatible prior rows; no lazy insertion. Separate A07-S conflict, A07-M primitive visibility, A07-E exclusion, deadlock and lock-timeout fixtures.                                              | A07-S: W discovery ACK fixes snapshot; X locks/validly holds S and COMMIT ACK; release W FOR UPDATE on S. A07-M insertion and A07-E actual producer denial use the distinct schedules above.                            | W A07-S has no committed effect; X hold remains. Primitive insertion may commit in the prior serial order. An aborted deadlock/timeout victim has no partial effect.                                              | Require 40001 from A07-S lock; stop W, no retry/refresh/terminal reopening. Do not require 40001 from insertion alone. Independently prove producer exclusion or close W admission.                    | W full selected reservation; 7+N+i delegated before rollback (11 for N=3,i=1), plus actual sole permitted rollback. X and primitive/exclusion traces separate; no refresh SQL.                                                               | I07/I12/I14: deterministic conflict, atomic failure and independent exclusion. |
| A08 P         | Fc with finite near-expiry lease; two/three states with last lock held by X.                                                                                                                                    | Wait at each LOCKED(i), release only after DB proves expiry; separately expire before each final CAS; control expires after valid final DML while COMMIT delayed.                                                       | Expiry before required DML rolls back whole batch. Valid late-COMMIT control may commit pending/confirmed history, with successor waiting for lock.                                                               | Expired admission abort/defer; late COMMIT may succeed with correct B0 order, never a physical deadline claim.                                                                                         | B(O/F, each chosen prefix); no window extension for lock/COMMIT; terminal unavailable after failure.                                                                                                                                         | I07/I08: post-lock and execution-time DB lease fences.                         |
| A09 O/P       | Real known C on W creates Fc/live claim receipt; trusted synthetic acquisition on the same controller supplies immutable near-expiry O receipt. Seeded Fc supplies no authority.                                | Expire before O admission, during/after checkout, after ORM handoff and before guarded pg delegation, each INSERT/comparison/CAS; attempt parallel submission.                                                          | No expired productive dispatch; earlier O writes roll back, genuine committed C remains consumed/claimed. Valid late-COMMIT control remains pending until admissible F.                                           | Expiry stops W; denied query is not delegated. COMMIT after valid final DML uses original transaction deadline. Forged/missing receipts deny O.                                                        | 87 reserved; maximum C already delegates23. Pre-O denial adds zero O SQL; otherwise add O health/productive prefix and actual rollback. No seeded free protocol claim.                                                                       | I08/I14: real prerequisites and actual dispatch expiry.                        |
| A10 O/P       | Fc; candidate with bad scalar/hash/bytes/runtime/closing/relationship receipt, missing failure contributor, or conflicting settled value.                                                                       | W validates detached candidate before INSERT; mutate original caller object afterward; persisted-invalid variant pauses AFTER(projection).                                                                              | No candidate snapshot or pending transition; immutable originals untouched.                                                                                                                                       | Detached-input rejection before O or post-projection abort; forged receipt never accepted.                                                                                                             | 0 O dispatch for preflight; B(O, projection prefix + rollback) for persisted mismatch.                                                                                                                                                       | I02/I03/I09: exact content and all historical contributors.                    |
| A11 P         | Real known C creates Fc/claim receipt for three targets on W; seed only older history/basis. Equal/conflicting preexisting-slot fixtures are negative/reconciliation or labeled primitive probes as applicable. | Real O on same ACQUIRE controller; sweep each INSERT, comparison, CAS and COMMIT before/after/server/ACK barriers.                                                                                                      | O abort leaves no new snapshot/pending changes, preserving committed C. O commit has all snapshots+pending. Pending/idle or incompatible slot cannot authorize replay.                                            | Atomic O commit/abort; lost ACK stops W. Full equality never supplies missing C/O receipt or permits replay.                                                                                           | 87 reserved; real C23 plus O health/productive prefix and actual rollback. Maximum successful C/O=47; F requires genuine known O and adds18.                                                                                                 | I04/I08: immutable slots and observation atomicity with real prerequisites.    |
| A12 O/P       | Positive Fp reached by real C/O on one W, or expired seeded Fp genuinely adopted by R on one RECOVER W. Older histories include holes/redundant/failure contributors.                                           | Deny F with seeded Fp alone, before known O/R, and after callback loss. Positive paths wait for real known O/R adoption, then F; separate chronology/producer mismatch variants.                                        | Valid F advances actual pending watermark with original producers/basis. Invalid authority preserves pending/prior state; no invented receipt or observation.                                                     | Missing receipt denies F before its attempt/health/checkout; invalid chronology aborts F. Valid F commits with matching controller/owner, identity/generation/lease/fences.                            | ACQUIRE87 reserved, maximum C/O/F65 delegated; RECOVER59 reserved, R/F38 delegated. F increment 18=17 productive+health. Count all genuine prerequisite prefixes/rollback; primitive F is separate evidence.                                 | I08/I09: known persistence, receipt identity, chronology and closed holes.     |
| A13 P         | W reaches Fp through real known C/O with O receipt on its ACQUIRE controller; complete finite H scope. Seeded Fp only supports negative admission or genuine R/F.                                               | After known O, X H ALL_LOCKED before W F; reverse W F ALL_LOCKED then X H. Q reads at actual server COMMIT barriers.                                                                                                    | Hold-first prevents F; F-first may confirm then H blocks/clears confirmation. Uncommitted candidate never reusable; real C/O prefix stays durable.                                                                | Writes serialize or abort; no partial F/pointer clearance; no receipt from seeded shape.                                                                                                               | W87 reserved and C/O47 plus F prefix (65 successful). X fixed test-only H trace separate (17 max productive); second full owner must contend.                                                                                                | I07/I12/I13: genuine prerequisites and monotonic invalidation.                 |
| A14 O/P       | Expired Fp, same snapshot producer p; live foreign-lease variant; no new acquired envelope.                                                                                                                     | W R ALL_LOCKED; pause before R commit; F probe denied; release known R then F. Withhold R result separately.                                                                                                            | Adoption increments fencing, preserves count/ordinal/producer/prior basis/cooldown; F confirms under newer generation only after known adoption. Live foreign row unchanged.                                      | R/F known commits; unknown/missing R callback stops without F; live ownership defers.                                                                                                                  | B(RECOVER), success R+F=38 at N=3; no C/O/RPC; prefix only when R fails/defers.                                                                                                                                                              | I09/I10: adoption without acquisition or relabeling.                           |
| A15 P/C       | C, O, F and R each poised at real COMMIT in separate fixtures.                                                                                                                                                  | For each: COMMIT_SENT -> COMMIT_SERVER -> withhold/drop ACK; also fault before COMMIT_SERVER with actual DB outcome independently observed.                                                                             | Entire actual transaction effect or no effect; later W2 interprets exact rows, never inferred from W's timeout.                                                                                                   | W unknown unless actual ack conclusively received; stop. W2 fresh clearance and separate RECOVER/U, no replay.                                                                                         | B(profile, exact COMMIT prefix), uncertainty retained; W2 separately reserved profile; fault SQL separately counted.                                                                                                                         | I10/I14: unknown outcome is controller-local, never retry credit.              |
| A16 O/P/C     | Real committed C/O/F/R effect, callback value ready only inside owner; disposal/result failure variant.                                                                                                         | AFTER(real COMMIT ack) fail disposal/result handoff; Q verifies commit.                                                                                                                                                 | Actual committed effect persists; W gets no semantic receipt; independent U may assess exact committed confirmation after fresh gate.                                                                             | `committed` without value stops W; no O/F/R continuation justified by outcome label alone.                                                                                                             | B(profile, through commit), no additional productive SQL; bounded cleanup uncertainty reported honestly.                                                                                                                                     | I10: COMMIT and semantic receipt are distinct.                                 |
| A17 O/P/R     | Unknown C with row absent, unchanged existing idle, committed claimed, aborted insertion, or delayed insertion.                                                                                                 | Keep L backend at BEFORE(INSERT)/COMMIT_SENT; remove caller priorMutation. W2 attempts G; after real L completion/disappearance retry in a new invocation.                                                              | Before clearance no speculative state/reservation; afterward exact committed effect interpreted. Absent/unchanged no-old-effect diagnosis never inserts in RECOVER.                                               | G veto/defer while L exists; cleared RECOVER returns interpretation or recovery, not old callback.                                                                                                     | Failed G=2/no attempts; cleared RECOVER B(R diagnostic/success prefix); no ACQUIRE budget borrowing.                                                                                                                                         | I10: absence/unchanged state is not rollback authority.                        |
| A18 O/P       | Blocked 33rd covering stream; active lease under alternate processing; malformed cursor/ownership; max BIGINT endpoint; valid boundary control.                                                                 | Seed every variant, close seed sessions, W projection after setup; separately X commits a veto before B_read.                                                                                                           | Veto/malformed variants exclude without canonical edits; valid boundary evaluated losslessly, no overflow wrap.                                                                                                   | Read/inspection known commit with excluded result, or bounded validation rejection.                                                                                                                    | B(U)=9 success/excluded read; write inspection prefix on C; 10/87 reservations as selected.                                                                                                                                                  | I01/I12/I13: exhaustive source vetoes, no filtering escape.                    |
| A19 O/P       | Shared anchor on another asset/operation/assurance, including failure-only contributor; fourth state/anchor, malformed hidden companion and global/future revocation variants.                                  | AFTER(discovery) compare independently known full fixture set; X changes membership in race variant; ALL_LOCKED then H CAS sweep.                                                                                       | <=3 proven scope atomically held, immutable history retained. Overflow/unsupported/unprovable or one failed CAS makes zero partial holds.                                                                         | Complete H commits or entire operation aborts/defers; no complete-coverage/production receipt fabricated.                                                                                              | Standalone H=20 max success/21 reserved; otherwise B(H, exact prefix); no split follow-up chunk in same run.                                                                                                                                 | I12: complete finite census and companion invalidation.                        |
| A20 O/P       | Fi/F3 plus claimed/pending/blocked/superseded/stale confirmation; wrong payload/producer; invalidated terminal/retryable contributor; unsupported coverage.                                                     | W sole domain SELECT; assert returned controls/history; attempt old B2C-A preparation and forged coverage as inputs.                                                                                                    | Only eligible confirmed partial fields returned with original provenance, including count=3/cooldown. Every veto yields no reusable value.                                                                        | Known U commit plus validated callback only; historical preparation remains preparation-only.                                                                                                          | U=9/10; exactly one domain SELECT; no supplementary lookup to fix missing predicates.                                                                                                                                                        | I06/I09/I13: complete persisted reusable-field predicate.                      |
| A21 P         | Fixtures before transitions/source invalidation; positive O/F executes real C/O or R-adoption prerequisites on W.                                                                                               | Q/read actors query before, during and after actual server COMMIT, with projection snapshot latch; open after G.                                                                                                        | Before C may see old Fi; after C/pending excludes; F/R confirmation visible only atomically; after H/source veto excludes. Each read has one consistent version.                                                  | Independent U/read results follow B_read; W unknown ack does not make committed state globally unknown.                                                                                                | Each U own 10 reserved/9 delegated; W mutation B(its profile); X/Q fixture traces outside W counters, never two simultaneous cleared owners.                                                                                                 | I10/I13: committed primary state, no manufactured callback.                    |
| A22 O/P       | Fixed profile descriptors and active owner; synthetic semantic incident at each allowed edge.                                                                                                                   | Exercise every success/H edge and attempt skip/reentry/7th attempt/97th dispatch; fail owner then invoke terminal/recovery; mutate original plan.                                                                       | Allowed H atomically holds; forbidden graph/cap attempts make no mutation. Plans remain immutable; no owner reopening.                                                                                            | Valid branch known result; all forbidden edges rejected; failed owner remains terminal. Combined106 and C+U rejected preconnection.                                                                    | Reserve 87/59/10/21; exact section6 prefix, skipped slots remain reserved/zero admissions; 7th/97th denial not delegated.                                                                                                                    | I14: no refund/retry/borrowing/terminal bypass.                                |
| A23 O/P/C     | Real profile paths including C/O/F; delayed pool/checkout, byte/depth boundaries and max semantic payloads. A23-CPU includes work outside validate() in the shared-meter schedule above.                        | Delay checkout/statements/locks/cleanup and release late results. CPU: accumulate2900ms across preprocessing/C/O/F then100ms before first F CAS; paired case crosses during post-COMMIT construction.                   | No unauthorized dispatch or failed-transaction partial write. Before-CAS exhaustion retains committed C/O pending with no F effect; after-COMMIT exhaustion retains actual confirmation without semantic success. | Aggregate processing>=3000 stops owner before next productive dispatch/success; no H/recovery reopening. Nested/error/missing-mapping/overrun variants stay charged; cleanup outcome honest.           | Full reservations unchanged. Before-CAS: C/O47 + F health/productive prefix + actual rollback, denied CAS not delegated. After-COMMIT:65 delegated/87 reserved. Include all actual adapter SQL and processing spans, no reset.               | I14/I16: aggregate processing, phase/pool/byte bounds and completion.          |
| A24 O/P       | Hostile strings/URLs as bound values; import graph; canonical-table before hashes.                                                                                                                              | Static export/import assertions and runtime transport/decoder traps; W synthetic protocol fixtures only.                                                                                                                | Only allowed metadata state/snapshot DML; no canonical changes, SQL/path/HTML interpolation, external fetch or public surface.                                                                                    | Correct rejection/normal internal result; sanitized stable error codes, no raw payload/credentials logged.                                                                                             | Offline 0; protocol B(selected profile); transport calls=0.                                                                                                                                                                                  | I03/I15: internal/source boundary and untrusted input.                         |
| A25 R         | Fc/Fp/Fe/F3 inspection fixtures plus real prerequisite-producing W paths; E01/E02/E07/E08 with no remembered context after restart.                                                                             | Separately authorized owned child exit after C, before/after O/F/R server and ack barriers; W2 starts with all memory absent.                                                                                           | Exact durable states/counters/history/cooldown survive; startup always closed until new authority; recovery never inserts or refunds.                                                                             | W interrupted; W2 fresh RECOVER/U known outcome or defer while backend lives. No automatic restart loop.                                                                                               | W exact prefix; W2 independent 59/10 reservation and B trace; containment/observer operations separate.                                                                                                                                      | I10/I11/I16: restart durability and no memory-based admission.                 |
| A26 C         | Real prerequisite-producing C/O/F or R/F on safe-durability disposable PostgreSQL; fault only the selected actual phase acknowledgment.                                                                         | Authorized server/backend/network/WAL fault plan at exact COMMIT barriers, restart server, verify backend/prepared census and rows independently.                                                                       | State/snapshot atomicity, no orphan snapshot/partial batch; actual recovery state reflects safe durability. No Neon inference.                                                                                    | Correct committed/aborted/unknown classifications; fresh gate and persisted interpretation only.                                                                                                       | Pre-fault B prefix with unresolved retained; new invocation independent budget; fault orchestration reported separately.                                                                                                                     | I10/I16: actual crash durability, not mock acknowledgment proof.               |
| A27 P/R/C     | Every real admissible profile/branch with authentic prerequisites, maximum semantics and incident fixtures. Primitive-only probes labeled separately.                                                           | Uncached standalone runs, exact statement traces; repeat A23-CPU outside-wrapper/nesting/error/threshold/handoff cases and A28-T setup/teardown clocks; no concurrent workspace load.                                   | Expected A/E states and provenance, no leaked fixture/session/process/prepared work. Exhausted processing never grants success even after COMMIT.                                                                 | Reconcile complete shared processing spans including adapter/driver mapping and result construction; no omission/double nesting. Barrier timeout/leak remains failure after forced cleanup.            | Reservations87/59/10/21; C/O/F65,R/F38,F increment 18. Successful processing<3000; overruns retain actual excess and deny continuation. Setup+cleanup<=2000 with distinct deadlines. Conservative elapsed differs from measured process CPU. | I14/I16: complete protocol measurement and cumulative accounting.              |
| A28 O/P/R/C   | Old invisible/delayed C with all W memory lost; idle/foreign-role/parallel/prepared peers. Separate A28-T G-timeout fixture with retained trusted test provider.                                                | Original restart/backend/prepared barriers retained. A28-T identity ACK, G dispatch t0+1000, clock t0+1500 closes admission; release local close t0+1750 or leave unresolved through t0+2000; late G ACK cannot reopen. | No speculative work/pool before clearance. Exact-boundary timeout leaves500ms cleanup capacity: disposed variant uses250ms; unresolved variant stays uncertain. Every restart requires fresh gate.                | No issuer/peer/stale authority/visibility/timeout fails closed. Separate D_setup/D_G from D_teardown; disposed local cleanup never proves backend disappearance/old abortion. No late success upgrade. | No issuer0; identity+G2, zero interactive attempts/pool/cleanup SQL; full chosen reservation. Setup1500+cleanup250<=2000; unresolved cleanup stops at2000. Synchronous instrumentation also charged to processing.                           | I10/I14: restart safety and retained bounded teardown.                         |
| A29 O/P       | Fi with valid finite scope; no hold initially; unchanged B2C-A comparison fixture.                                                                                                                              | W U SETUP_DONE; X commits matching H before projection delegation, close X; release W. Reverse variant waits at READ_SNAPSHOT then X H commits, release result; next U fresh gate.                                      | First variant returns excluded despite valid old Fi. Reverse variant returns one consistent pre-hold history, next U excludes. B2C-A remains historical with no reuse authority.                                  | Known read-only U commit, no required serialization abort; extra SELECT/DML/mode changes rejected.                                                                                                     | Each U exactly 6 productive, 9 delegated, 10 reserved; X fixture H trace 17 max productive outside W counters; no hidden latch SQL.                                                                                                          | I13: projection-time authoritative snapshot and sole domain SELECT.            |
| A30 O/P/R     | Fi older history/null cooldown may be seeded; new transient confirmation needs real known C/O/F on W or genuine expired-Fp R adoption/F. No seeded live receipt.                                                | Capture actual F UPDATE DB origin in same statement; COMMIT_SERVER then W2 restart. C before/after DB deadline; lost ACK, later existing deadline, complete/restoration/count3 variants.                                | Deadline>=actual t+60000ms with upward rounding/max(existing,new). C/O/R/H/later complete never shorten/clear it. Earlier partial fields/producers survive; no pass4.                                             | Known F or genuine client uncertainty with persisted deadline independently interpreted. Pre-expiry defer; afterward count<3 and all other gates still needed.                                         | F17 productive+health incremental18; no extra clock SQL. Maximum real C/O/F65/87 reserved or R/F38/59 reserved. W2 separate profile; processing/setup/cleanup unchanged.                                                                     | I06/I14: genuine confirmation-written durable DB cooldown.                     |

### E01–E08: all B0 empty-slot recovery cases

Each is a real PostgreSQL case, even if its pure decision has an O counterpart.
All use a cleared RECOVER invocation, exact ordered locks and post-lock DB time,
zero RPC, unchanged snapshots/IDs/B/hash/producers and preserved exact cooldown.
Fresh reusable-result assertions use a separately cleared U, never an old projection.
R has 59 reserved SQL with optional F/H left unused unless specifically required;
standalone three-state R success delegates20 (N=1:14). This fixed reservation is
not increased for E variants. Fault versions need the authorization above.

| ID  | Initial DB state                                                                                                             | Actors / deterministic barriers                                                                                                                                                                       | Expected committed state                                                                                                                                       | Transaction outcome                                                                                                     | Budget usage                                                                                                             | Protected invariant                                                     |
| --- | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| E01 | Fe: c=1,a=2; name/symbol confirmed; slot2 absent, expired claim.                                                             | W ALL_LOCKED establishes absence; BEFORE(R CAS); Q validates after R COMMIT_SERVER. Restart variant exits old child before O.                                                                         | idle; count2,c1; generation/revision+1; confirming=g+1; ownership/pointers clear; slot2 absent; exact prior fields/basis/cooldown.                             | One known R commit, no separate adoption or F; then fresh U returns original fields.                                    | B(R)=20 max, U9 separately; no F attempt; R59/U10 reserved.                                                              | I11: atomic restoration, no slot refund.                                |
| E02 | F3 with earlier valid fields and genuine retryable_partial.                                                                  | As E01; after R attempt ordinary pass4 before any claim/RPC.                                                                                                                                          | idle restored with count3, unchanged c/history, transient fields remain transient; no slot4/new operation.                                                     | R commits; separate acquisition rejects count ceiling; U still returns valid partial fields.                            | B(R); rejected admission has no C mutation/ordinal; U own10; no borrowed attempt.                                        | I05/I06/I11: exhaustion is not a reuse veto.                            |
| E03 | Fe but L O is in-flight/ambiguous.                                                                                           | Old lock first: L ALL_LOCKED, W bounded lock wait. Recovery first: W ALL_LOCKED then delayed L INSERT attempt. G must first synchronize ordinary startup; controlled L is a post-G adversarial actor. | Old-first either exact pending effect later interpreted or unchanged claimed if aborted; recovery-first fences empty slot and L inserts none.                  | Bounded defer/abort or known R restoration; never unlocked-absence success.                                             | W B(R, lock/CAS prefix); post-G L test transaction exact O prefix separately traced; no retry, late result counted.      | I07/I10/I11: lock-synchronized absence, no physical rollback assertion. |
| E04 | E01 restored result and a saved obsolete L O/F expectation.                                                                  | Schedule L first and W first in separate fixtures at ALL_LOCKED; attempt stale INSERT and confirmation.                                                                                               | No late snapshot in closed slot, no old confirmation overwrite; winning valid state retained.                                                                  | Stale CAS returns zero/whole transaction abort or SERIALIZABLE rejection; no automatic retry.                           | W B(R/O/F, exact prefix); L controlled competing transaction separately traced; no unguarded blind DML used as protocol. | I07/I11: old writer cannot defeat successor fencing.                    |
| E05 | Fe with a known orphaned original success anchor; separately a retained terminal-failure anchor; companion on another asset. | W complete incident discovery/ALL_LOCKED; mutate one companion fence before admission in conflict variant.                                                                                            | No restored confirmation. Complete finite H blocks all affected companions, preserving history/count/watermark/cooldown; unprovable scope writes nothing.      | R semantic exclusion only before DML then one approved H, or R abort/stop and later separate H. No partial fan-out.     | RECOVER59 reserved; B(R-prefix+H) when active known branch; otherwise later HOLD21 independent.                          | I09/I11/I12: failed observations participate in invalidation.           |
| E06 | Fe with persisted assurance_revoked hold/unsupported policy; future/global revocation variant.                               | W fresh source/state/scope projection; attempt supplied revocation list to bypass authority separately.                                                                                               | No matching new confirming generation or reusable fields; known holds/history/cooldown retained. Global/future case unsupported, no finite completeness claim. | Rejected/deferred; compatible existing hold unchanged, never generic reactivation.                                      | B(R, inspection prefix); optional proved finite H only per D4; no invented registry SQL.                                 | I02/I11/I12: revocation is persisted authority, not a caller list.      |
| E07 | Fe and real R restoration at COMMIT_SENT; later H/new-generation variant.                                                    | Withhold R ack after COMMIT_SERVER; Q reads before/after; W2 restart fresh G; later X H commits before obsolete receipt used.                                                                         | Actual exact restored idle state established without another generation/count increment; later hold/new generation honored.                                    | W unknown/stopped; W2 known independent interpretation, never repeated restoration or stale reactivation.               | W B(R, through commit); W2 B(RECOVER interpretation) or U9 separately; no replay/refund.                                 | I10/I11: lost restoration acknowledgment cannot repeat decision.        |
| E08 | First claim a=1, no prior confirmed set/watermark, safely empty slot, expired lease.                                         | W ALL_LOCKED and exact absence; R CAS; restart variant loses old process before O.                                                                                                                    | consumed count1, idle/unconfirmed, no owner/active/pending, confirming null; no snapshot/watermark/value fabricated; cooldown preserved.                       | One known R commit or bounded defer if absence not established. New acquisition only later with count<3 and fresh gate. | B(R), no F; later ACQUIRE87 independent; zero RPC in R.                                                                  | I05/I11: absent observation never becomes confirmation.                 |

### B0 coverage and evidence retention

The merged I01–I16 mapping is preserved, with these executable obligations:
I01 A01/A02/A18; I02 A03/A10/E06; I03 A10/A12/A24;
I04 A04/A11; I05 A05/E02/E08; I06 A12/A20/A30/E02;
I07 A06–A09/A13/E03/E04; I08 A11–A13;
I09 A12/A14/E05; I10 A14–A17/A25/A28/E03/E07;
I11 E01–E08; I12 A18/A19/E05/E06;
I13 A20/A21/A29; I14 A22/A23/A27/A30;
I15 A24/A26; I16 A25–A27.

B0's failure table additionally requires: late O COMMIT and lease expiry during
COMMIT (A08/A09/A11); takeover and both lock orders (A06/A14/E03/E04); lost O/F
acknowledgment (A15/A16/A21); later orphan (A19/E05); local completion crash
(A25/A26); reads during active/unknown work (A20/A21); and unresolved commit/lock/
serialization stop (A07/A15/A17). B0 acquisition/header/strict decoding cases remain
B3 gates; synthetic persistence envelopes do not prove a real acquisition plan.

Acceptance artifacts must contain exact baseline/dependency/server versions,
fixture and statement IDs, barrier ordering, actual four-state transaction outcomes,
before/after immutable-state comparisons, per-profile reservations and trace counts,
phase/CPU/setup/cleanup measurements, semantic versus wire/memory charges and cleanup
proof. Retain sanitized bounded diagnostics only. Uncached standalone PostgreSQL
CI is required; a cached offline suite, PGlite, acknowledged-COMMIT mock or a test
runner forcibly removing leaks cannot satisfy R/C or cleanup assertions. Report
the existing 500 ms COMMIT-barrier scheduling risk without changing its assertion.

## 8. Smallest safe implementation sequence and review boundaries

**Recommend no extra foundation PR by default.** Existing validators and pure
resolution already reduce the protocol PR. A pure/read-only extraction is optional
only if a proposed diff demonstrates a material review-size reduction. Approval
of this document alone authorizes neither PR nor test execution.

| Boundary                          | Modules/interfaces planned                                                                                                                                                                              | Dependencies and acceptance                                                                                                                                                                                                                                                                     |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Optional A, pure preparation only | Existing `metadataProjection.ts`, `metadataPreparation.ts`, `metadataResolution.ts`, `metadataTransitions.ts`; private `metadataPersistenceContracts.ts` / `metadataPersistenceProfiles.ts`, pure tests | Preserve B2C-A's preparation-only/false authority flags, exact existing projection behavior, package/application exports and 8/7 isolated count. No startup issuer, executable C/O/F/R/H/U or partial writer. Offline regressions/lint/types/build; SELECT tests only if separately authorized. |
| B, complete internal protocol     | New private `apps/indexer/src/metadataPersistence.ts`, `metadataReconciliation.ts`, `metadataReuse.ts`, `metadataPersistenceQueries.ts`; existing transactions/transitions/assurance/projection helpers | One finite controller with fixed profiles, opaque owner-bound claim/O/adoption receipts, complete scope and minimum safe U. C/O/F, recovery/restoration, full holds and read exclusions land together. No independent writer exports or raw SQL callbacks for consumers.                        |
| B, owner/driver/budget review     | `packages/db/src/metadataOperator.ts`, `metadataOperatorDriver.ts`, `metadataOperatorBudget.ts`; private trusted startup capability seam/provider boundary                                              | D1 fail-closed issuer, G-before-pool, immutable D3 dispatch policy, fixed U automaton, D4 terminal branch graph, control+rollback accounting and cleanup. Retain existing B2C-A mode/behavior. No product supervisor assumed from test launcher.                                                |
| B, tests and fixture support      | `packages/db/test/metadataPersistence.postgres.test.ts`, `metadataReconciliation.postgres.test.ts`, `metadataReuse.postgres.test.ts`; focused startup/dispatch/budget tests and offline contract tests  | A01–A30/E01–E08, separate O/P/R/C runs and permission gates, exact trace/time proof, no dormant runtime fault seam. Adapt fixture observer lifecycle for G; fault plans explicitly identify owned child/backend/server/storage and cleanup.                                                     |
| Later excluded work               | B2D operational supervisor/operator composition, B3 real acquisition/strict decoder, MP-007C presentation                                                                                               | Separate design/authorization/target proof. No production assurance, new schema, incident registry, public route/DTO, CLI, worker, RPC or hosted execution added by B.                                                                                                                          |

Review B as one inseparable authority change, with logical review passes for
startup/driver, transaction fencing, history/cooldown, incident/read predicates,
resource accounting and acceptance evidence. Module boundaries aid review; they
are not release boundaries for partial mutation authority. If a safe D1 issuer
cannot be implemented within the approved internal scope, the private protocol
must remain unreachable on ordinary targets and the unresolved operational gate
must be explicit. Do not call that state a complete operational delivery.

Why the split is safe: A can only describe historical data and pure decisions;
it cannot invoke or mint mutation, read-reuse or clearance authority. B introduces
the only private executable entry point together with every mutually dependent
writer/recovery/incident/read guarantee. No claim-only, snapshot-only, confirm-only
or reuse-without-holds intermediate entry point is available. Production approval
cannot be injected through either phase. If B cannot fit review, reduce optional
capability rather than cut essential safety across deployable PRs.

## 9. Pending measured evidence and remaining approvals

| Gate                          | Required evidence                                                                                                                                                  | Current status                                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| D1 trusted provider           | Exact target/host/credential exclusion, retained containment, capability loss at dispatch, backend/prepared visibility and repeated-crash proof, setup/cleanup fit | **Blocked**: no product issuer established; no operational startup clearance asserted               |
| D2 exact queries              | Full cross-asset/operation/assurance census including malformed/failure contributors, overflow/future-scope rejection, atomic H and U exclusions; query plans      | Specification ready for review; implementation/evidence absent; global/future authority unsupported |
| D3 dispatch guard             | Installed-stack no-productive-queue proof, all expiry handoff/checkout/INSERT/CAS paths and immutable authority checks                                             | Interface ready for review; measurements/tests pending                                              |
| D4 terminal graph             | Every allowed/forbidden edge, burned slots, no reopened owner, cleanup and recovery-only limits                                                                    | Interface ready for review; baseline has no skip API                                                |
| D5 resource/fault feasibility | Exact implicit/explicit dispatch trace, every branch/prefix/rollback, worst valid CPU/time/bytes/memory, authorized P/R/C and final uncached CI                    | **Blocked**: arithmetic only, no complete protocol measured                                         |
| D6 PR scope                   | Approve one complete PR; optional A only with demonstrated benefit                                                                                                 | Approvable design choice, no implementation authorization                                           |
| D7 U authority                | Real driver order/mode, one SELECT at B_read, A29 plus full D2 predicates, nine-delegated/ten-reserved trace                                                       | Design ready for approval; implementation/evidence absent                                           |
| Production and broader scope  | Separately reviewed complete assurance/B3 proof, operational target/role/durability/supervisor approval and any future/global policy                               | Explicitly unavailable; not inferred from finite fixtures or this closure                           |

Approve D2/D3/D4/D6/D7 as restricted design choices if their stated constraints are
accepted. Approve D1's blanket-closed rule and D5's arithmetic/measurement gates,
but do not approve operational D1 clearance or full D5 feasibility. All choices
remain **proposed pending approval**; no row is recorded as approved by this session.
Further implementation, local PostgreSQL writes and each destructive/fault test
category require their respective explicit authorization. No request for deployment,
database access or fault execution is made by publishing this documentation.

## 10. GO/NO-GO and documentation report

**GO:** review the proposed closure, finite interfaces and acceptance specification.
**NO-GO:** B2C-B implementation in this session; operational clearance, complete
protocol feasibility, production assurance, staging, real acquisition and public
metadata. D1 lacks established runtime exclusion authority; D5 lacks measurements
and required authorized restart/crash evidence. Written invariants do not close
those gates. This proposal preserves every earlier blocker and accepted ADR.

| Exact path                                        | Change type | What changed and why                                                                                                                                                                                                                                                                   |
| ------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/architecture/MP-007B2C-B-DESIGN-CLOSURE.md` | Added       | Verified PR #33 baseline, exact D1–D7 register, proposed runtime interfaces/invariants, separate fixed resource oracles, executable A01–A30/E01–E08 specification, PR boundaries and remaining NO-GO evidence. Makes the next approval concrete without claiming implementation proof. |
| `tasks/MP-007.md`                                 | Modified    | Add the proposed closure link and current decision/measurement blockers to the current next-action paragraph; preserve historical status anchors, records and gates.                                                                                                                   |
| `tasks/NEXT.md`                                   | Modified    | Point the current action to the proposed closure review, one-PR recommendation and unresolved D1/D5 proof; preserve prior design and downstream exclusions.                                                                                                                            |

No accepted ADR, merged historical design, Skill, repository instruction, production
code, schema, migration, dependency, infrastructure or generated artifact is changed.
Initial authoring left changes uncommitted. Documentation validation is reported separately from
the historical implementation measurements and future acceptance gates above.

### Documentation verification for this closure

The following verification and no-publication statement record the initial
authoring session. The subsequent four-finding correction and its separate
conditional commit/push authorization are recorded in section 11 below.

Passed changed-file Prettier checks; all 75 local links and 13 fragments across
the three changed documents resolve. Offline documentation assertions verified
seven decision sections, A01–A30 exactly once, E01–E08 exactly once, I01–I16
coverage, write-template/profile/branch arithmetic, forbidden 106 and C+U plans,
ordinary time sums and the 1,740,800-byte charge. Independent integer arithmetic
checked all 1,000 possible microsecond remainders for the upward millisecond
cooldown origin. These are specification checks, not PostgreSQL clock measurements.
Whitespace/diff and three-file documentation-only scope checks passed; task edits
are additive and historical material is preserved.

Application lint/typecheck/test/build and O/P/R/C implementation acceptance were
not run: this authorization is documentation validation only, no production code
changed, and implementation/DB/fault tests remain separate gates. No database,
RPC, staging, deployment, crash injection or commit/push/PR action was performed.

## 11. Four-finding review corrections — 2026-10-23

Status: **CORRECTED PROPOSED CLOSURE PENDING APPROVAL; IMPLEMENTATION NO-GO.**
Branch verification found the initial checkout on `main` at
`c6978ae615f7b1bb28dd5d4f4b0f1aa157c4fddc`, with this closure untracked and the two
task additions uncommitted. There was no dedicated closure branch locally or on
origin; the existing persistence-design branch belonged to already merged PR #33.
The user explicitly selected a new `docs/mp-007b2c-b-design-closure` branch from
current main. That branch was created with the documentation work preserved.
GitHub's open-PR query returned no open PRs; no PR will be created or merged for
this correction delivery. The merged PR #33 is historical evidence, not an open
closure PR to update or request re-review on.

This section preserves the independent review findings and distinguishes corrected
acceptance specifications from implementation or operational evidence. The user
authorized documentation/acceptance corrections, validation and, if internally
consistent, commit/push to the intended documentation branch. No new PR or merge
is authorized; an existing applicable PR may receive a focused Codex re-review
request. This does not authorize code, schema, database/RPC/staging execution,
fault injection or approval of any D1–D7 guarantee.

| Finding                          | Root cause in the earlier closure                                                                                                                                                                            | Correction / affected acceptance                                                                                                                                                                                                                                                                                                                                                                            |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1: standalone F acceptance      | An earlier oracle treated F as a standalone 20-delegated invocation and seeded Fc/Fp as sufficient active-phase setup, although a seeded shape cannot establish the required process-bound callback receipt. | Separate primitive-only probes from full-protocol acceptance. Positive O/F paths execute real C/O/F or genuine R-adoption/F in one controller, preserve receipt identity/owner/chronology/generation/dispatch validity and charge every prerequisite. A09/A11–A14/A21/A25/A26/A30 and the common fixture rule enforce this; A12 explicitly denies missing/unknown/seeded-only authority before F admission. |
| P2: startup cleanup deadline     | The existing owner's `close()` takes a minimum with `acquisitionDeadline`, so a failed acquire/G can have no remaining wait even when arithmetic reserves cleanup.                                           | Future owner must separate D_setup/D_G from D_teardown, finalize charges once and keep one cumulative 2,000 ms ledger. A28-T tests exact setup-boundary timeout, available 500 ms, disposed versus unresolved cleanup, late-result denial and no transaction/pool; A23/A27 retain bounded cleanup proof. No owner code changed.                                                                             |
| P2: aggregate processing         | Existing explicit `validate()` timing does not automatically include preprocessing or adapter mapping, and separate phase samples do not establish the full shared allocation.                               | One private invocation-wide 3,000 ms processing meter covers every specified synchronous category, before/after boundaries, nesting/errors and driver mapping, with conservative elapsed semantics distinct from OS CPU. A23-CPU/A27-CPU test cumulative C/O/F exhaustion outside wrappers, dispatch denial, post-COMMIT result denial and honest overrun accounting. No time/CPU ceiling changed.          |
| P2: A07 serialization assumption | A concurrent new member can remain invisible to a SERIALIZABLE transaction that validly serializes before its inserter; insertion alone does not force an abort.                                             | A07-S changes and commits the exact row after W's snapshot but before W FOR UPDATE, requiring 40001. A07-M separately permits the historical membership view without claiming authority. A07-E independently tests actual producer exclusion. Deadlock/timeout cases assert their actual victim/error and atomic failure; no refresh or speculative retry.                                                  |

Recalculated maximum-batch delegated SQL, no rollback: C20 productive+health1,
O23+health1 and F17+health1, plus invocation controls2, give
`2+21+24+18=65`. Genuine R adoption/F gives `2+18+18=38`.
F increment is `17+1=18`, not another invocation startup. Reserved rollback and
unused H capacity remain reserved, not delegated or refundable: ACQUIRE 87,
RECOVER 59, REUSE 10, HOLD 21. Combined 106 remains forbidden, and ACQUIRE+U 95 remains
inadmissible because of the claim-phase time cap. These are corrected arithmetic
oracles; no full-protocol or primitive-only measurement was performed here.

Time remains setup+cleanup 2,000, processing 3,000, ordinary 20,000, terminal 5,000,
controller 210,000 and all original transaction/pool limits. Ordinary profile sums
remain 16,000/13,000/8,000/5,000 ms. Distinct cleanup deadlines consume existing
capacity rather than another phase, and the shared processing meter consumes the
existing CPU allocation. Future implementation review must explicitly include
owner deadline separation/ledger finalization, the shared controller/owner/driver
processing meter and mapping seams, and the authentic receipt test paths.

All A01–A30 and E01–E08 remain required, under the common receipt, processing,
deadline and no-retry rules; E-case restart/history/counter/cooldown guarantees are
unchanged. Primitive/adversarial fixtures cannot supply product authority or count
as full-protocol acceptance. No accepted B0/ADR invariant, historical measurement,
merged proposal or earlier blocker is replaced. D1 still lacks an established
product supervisor/ordered census proof, D5 still lacks measured full-protocol
feasibility and required authorized restart/crash evidence, and every D1–D7 design
approval remains unresolved. The complete internal protocol is not authorized.

| Exact path                                        | Correction change type                                  | What changed and why                                                                                                                                                                                                                                     |
| ------------------------------------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/architecture/MP-007B2C-B-DESIGN-CLOSURE.md` | Modified within the previously uncommitted new document | Correct receipt prerequisites/counts, add separate startup/teardown and aggregate processing contracts/tests, replace A07's assumed conflict with deterministic schedules, update affected matrix rows and preserve initial verification/review history. |
| `tasks/MP-007.md`                                 | Modified                                                | Add correction status and future owner/driver requirements to the current action; retain all historical task content and NO-GO gates.                                                                                                                    |
| `tasks/NEXT.md`                                   | Modified                                                | Point the next focused review to these four corrections while retaining D1/D5 and implementation exclusions.                                                                                                                                             |

Correction delivery must pass changed-file formatting, local paths/fragments,
independent SQL/time/processing arithmetic, A/E/D/I coverage and diff/scope checks
before commit/push. These checks verify specification consistency only; application,
PostgreSQL and fault tests remain unexecuted and separately gated. Final branch,
commit/push outcome and any applicable existing-PR re-review are reported after
validation; no PR is created merely because the closure had no prior PR.

Correction specification validation passed: changed-file Prettier and whitespace,
all 77 local links/15 fragments, A01–A30 and E01–E08 exactly once, seven D sections,
six named correction subcases and I01–I16 coverage. Independent arithmetic verified
65/38/18 delegated versus 87/59/10/21 reserved, C/O prefix47, A07-S prefix11 at N=3/i=1,
2,900+100 processing exhaustion, 1,500+250 disposed and 1,500+500 timeout cleanup,
late normal-cleanup deadline calculation, unchanged ordinary/byte bounds and upward
cooldown rounding. Three-file Markdown-only scope and additive tracked task content
were verified before staging. These are offline specification checks; no application,
PostgreSQL, process, backend or crash acceptance test was run.
