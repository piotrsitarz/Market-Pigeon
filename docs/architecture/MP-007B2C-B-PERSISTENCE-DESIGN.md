# MP-007 B2C-B — Durable metadata persistence protocol

Date: 2026-10-22. **PROPOSED DESIGN — NOT AN APPROVED ADR.**
**Implementation NO-GO pending design closure and separate authorization.**

This document proposes an internal protocol, its bounds and acceptance gates. It
implements nothing and grants no database, migration, RPC, staging, production,
public API or fault-injection permission. B2D, B3 and presentation remain separate.
Market Pigeon is memecoin-first and Robinhood-Chain-wide; Pons V2 remains its first
source adapter. Accepted ADRs and B0 take precedence over this proposal.

## 1. Verified baseline

`origin/main` was fetched during this review and resolves to
`b84c38bf3b02c90a28eb5fb5e8ae2bb5d6268f5d`, the supplied documentation merge.
GitHub's PR records independently confirm:

| PR                                                          | Result | Merge SHA                                  | Merged at, UTC      |
| ----------------------------------------------------------- | ------ | ------------------------------------------ | ------------------- |
| [#31](https://github.com/piotrsitarz/Market-Pigeon/pull/31) | Merged | `ba1d218ad34d74c44fc93a594d6adf3d7c7d7c6c` | 2026-10-22 18:03:07 |
| [#32](https://github.com/piotrsitarz/Market-Pigeon/pull/32) | Merged | `b84c38bf3b02c90a28eb5fb5e8ae2bb5d6268f5d` | 2026-10-22 18:16:57 |

The initial checkout was clean on `docs/mp-007-b2c-a-merge-sync` at
`9181bf82f49ef9d559d4dc5a1f31a41907810175`; its tree has no difference from
the fetched main tree. The dedicated local branch
`docs/mp-007b2c-b-persistence-design` was created directly from fetched
`origin/main`. Local `main` was not moved. Initial design authoring left the
changes uncommitted. The subsequent documentation-only delivery authorization
covers a commit, push and Draft PR targeting main for architecture review only.

Reviewed foundations and controlling material:

- [PRODUCT](../../PRODUCT.md), [ROADMAP](../../ROADMAP.md),
  [MP-007](../../tasks/MP-007.md), [NEXT](../../tasks/NEXT.md),
  [architecture boundaries](README.md) and accepted ADR-001 through ADR-004.
- [B0](MP-007B-READ-ONCE-DESIGN.md), including historical-observation adoption,
  section 13 restoration, all eight empty-slot cases and unchanged admission caps.
- [B2 readiness](MP-007B2-IMPLEMENTATION-READINESS.md),
  [B2B-B owner](MP-007B2B-B-CONNECTION-OWNERSHIP.md),
  [B2B-C fencing](MP-007B2B-C-STATE-FENCING.md) and
  [B2C-A](MP-007B2C-A-PERSISTED-PROJECTIONS.md), including its P2 corrections.
- [Runtime research](../research/MP-007A.1-RUNTIME-FAMILY-AND-METADATA.md),
  [Prisma schema](../../packages/db/prisma/schema.prisma) and the additive
  [metadata migration](../../packages/db/prisma/migrations/20261018110000_mp007b2a_metadata_foundation/migration.sql).
- `packages/db/src/metadataOperator.ts`, `metadataOperatorDriver.ts` and
  `metadataOperatorBudget.ts`; indexer metadata assurance, eligibility, state,
  snapshot, transitions, transactions, projection, preparation and resolution
  modules, with the Pons eligibility adapter and PostgreSQL acceptance suites.

No implementation deviation is adopted. Proposed choices requiring approval are
called out in section 13; unresolved authority cannot become an implicit default.

## 2. Existing guarantees and missing authority

| Foundation | Present guarantee                                                                                                                          | Boundary still missing                                                                             |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| B0         | Historical observations; serialized state fencing; separate Tobs/Tconfirm; restoration and fresh persisted exclusions                      | Executable complete protocol and target acceptance                                                 |
| B1         | Pinned exact direct-runtime/ABI family and independent relationship matcher                                                                | Acquisition, launch authority or complete approved metadata assurance                              |
| B2A        | Two models, restrictive FKs, identity/slot uniqueness, row-local CHECKs; bounded canonical payload/hash validators                         | Cross-row semantics, append-only writer protocol, durable incident registry or production approval |
| B2B-B      | Dedicated session advisory owner, isolated one-connection Prisma pool, guarded dispatch, four outcomes, immutable plan and bounded cleanup | Per-observation dispatch expiry and semantic mutation authority                                    |
| B2B-C      | Complete deterministic state locks, pristine lazy creation, fences and invalidation CAS; pure reservation preserves prior basis            | Durable reservation, observation, confirmation or recovery                                         |
| B2C-A      | One consistent bounded SELECT; exhaustive supported source exclusions; preparation and pure history with original provenance               | Any current mutation fence, complete incident coverage or reusable-value authority                 |

PR #33 review corrections are proposed below for restart admission, authoritative
read snapshots and durable cooldown. They change no accepted ADR or implementation.
The original delivery head was `2551a18714b449211552736e19eacf4332a8288d`.

`requireAssurancePurpose` accepts synthetic fixtures only. B2C-A's production path
fails closed even without a state row. That gate stays closed. A structurally
valid `reviewed-acquisition` descriptor, B1 fingerprint, UUID or coverage JSON is
not approval. Existing coverage validation explicitly returns unverified content.

The operator stops permanently on error/uncertainty. Its `committed` outcome may
lack a callback value after disposal failure; that is not a semantic receipt.
`not_committed` means no COMMIT delegation, not instantaneous backend rollback.
The global session advisory lock and transaction connection are distinct. Losing
the former does not prove that previously dispatched SQL on the latter finished.

## 3. Complete B0 invariant mapping

The mapping covers B0's persistence obligations and preserves the acquisition and
presentation obligations that this stage must not implement.

| ID / B0 obligation                                                                             | Proposed enforcement                                                                                                                                           | Acceptance reference   |
| ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| I01 / sections 1–2: canonical identity, exactly one interpretation before work filters         | Fresh bounded asset/launch census, including broken and case-equivalent alternatives; adapter-verified source/outcome/evidence/ABI/quote joins                 | A01–A03                |
| I02 / section 3: exact runtime and complete immutable assurance                                | Existing B1/B2A validators; exact payload plus hash equality; production gate false                                                                            | A03, A10               |
| I03 / sections 4–5: historical, bracketed observation, all dispositions and inert declarations | Validate supplied acquisition envelopes and every original contributor; no RPC/decoder, current-canonicality or URL-fetch capability                           | A10–A12, A24           |
| I04 / section 6: state and slot identity; immutable snapshots                                  | Natural-key winner validation, unique slot, exact insert comparison, no snapshot UPDATE/DELETE                                                                 | A04, A11               |
| I05 / section 6: durable passes before RPC; maximum three                                      | Claim atomically consumes ordinal/count; no refund, pass four or operation-key rotation                                                                        | A05, E02               |
| I06 / section 6: separate phase, resolution and acquisition eligibility                        | Claimed/pending hide reuse; pass-three partial values remain eligible after valid confirmation/restoration                                                     | A12, A20, E02          |
| I07 / section 6: deterministic complete locks, owner/generation/revision/lease                 | Ordered locks before snapshot/state DML; post-lock DB clock and final CAS; failures abort the batch                                                            | A06–A09                |
| I08 / section 6: Tobs is pending only, separate Tconfirm                                       | Snapshot/pending atomicity; no confirmation advancement in Tobs; known committed observation required for confirmation                                         | A11–A13                |
| I09 / section 6: actual contributor chronology and watermark holes                             | Complete success/failure history; original producing generations; confirmation no earlier than any producer; no filling closed holes                           | A12, A14, A20          |
| I10 / section 6: uncertain outcomes and successor adoption                                     | Stop the owner; blanket startup gate and positive producer/backend clearance before a fresh interpretation; no memory-only restart admission or replay         | A14–A17, A28, E03, E07 |
| I11 / section 6 and section 13: atomic empty-slot restoration                                  | Preserve a/c/count/content; successor confirmation only after full revalidation in the same transaction                                                        | E01–E08                |
| I12 / section 6: monotonic exclusions and complete finite companions                           | Exhaustive finite census, atomic ordered holds, fresh source vetoes; unknown/global/future coverage unsupported                                                | A18–A19, E05–E06       |
| I13 / section 6: one fresh primary read; all committed vetoes                                  | Separate read-only U with projection-time B_read, one consistent domain SELECT, all vetoes and content validation; B2C-A remains preparation-only              | A20–A21, A29           |
| I14 / sections 7–8: finite resources, cooldown, no replay                                      | Explicit G/U accounting; F final CAS writes monotonic DB-clock cooldown of at least 60 seconds; preserve it across recovery; no retry or unattended invocation | A22–A24, A30           |
| I15 / sections 4, 8–9: no canonical ingestion mutation or automatic repair                     | DML allowlist contains metadata states/snapshots only; no public caller, live worker or acquisition transport                                                  | A24–A26                |
| I16 / section 9: PostgreSQL, restart and target proof                                          | Separate offline, real PostgreSQL, process-restart and server-crash gates; no Neon inference                                                                   | A25–A27                |

The historical-observation contract remains literal: receipt/lease checks admit
statements, not timely WAL durability. A valid locked write may COMMIT after its
nominal lease/receipt interval. A successor cannot overtake its held state lock.
PostgreSQL documents row-lock lifetime and serialization failures; these support
this ordering argument, not a physical COMMIT deadline.
[PostgreSQL 16 locks](https://www.postgresql.org/docs/16/explicit-locking.html),
[isolation](https://www.postgresql.org/docs/16/transaction-iso.html).

## 4. Durable claim protocol

### Reusing preparation safely

Reuse B2C-A's normalized requests, exact adapter validators, bounded SQL
projection semantics and pure resolver. Do not call its standalone read wrapper
and pass the resulting SELECT snapshot as mutation authority. A future internal
transaction composer must execute a fresh projection under its own owner slot,
after locking the complete participating set, and compare expected content/fences.
It must revalidate source and incident scope in every transaction.

A SERIALIZABLE transaction retains its transaction snapshot. Repeating SELECT
does not refresh it to include every intervening commit. A changed row may instead
abort. Same-state locks serialize participating exclusions; the quiescent canonical
operator window remains required for sources outside that locking protocol.

### Transaction C

1. Require the blanket startup gate and clearance below before productive admission;
   caller-provided `priorMutation` cannot clear it. Admit one finite batch of
   1–3 distinct normalized `(4663, tokenAddress)` assets.
   Validate explicit target, fixed owner, supported operation and complete immutable
   profile before connections. Production-purpose work remains rejected.
2. Run bounded discovery of launch identities and **all** relevant state identities
   across operations, assurances and phases before selecting work. Include any
   incident companions proved by section 8. Total participating states, not just
   acquired assets, must be at most three. Probe a fourth to detect overflow.
3. For ordinary new work only, create missing pristine states in candidate-ID
   ASCII order with `INSERT ... ON CONFLICT DO NOTHING`. This is the sole pre-lock
   DML exception. Never overwrite a winner. Resolve each natural-key winner and
   compare its identity, descriptor bytes and expected initial/fenced version.
   A changed or incompatible winner aborts; do not recapture it as new authority.
4. Lock the complete resolved set by actual state ID in ASCII order. Verify bounded
   row bytes before transfer; B2B-C's existing `SELECT *` is not sufficient for the
   stronger untrusted-data transfer bound. Recheck the full set against discovery.
   Additional/missing states or changed membership abort; no incremental lock loop.
5. Read `clock_timestamp()` after **all** lock waits. Execute the bounded authoritative
   projection and validate source, assurance, state, contributors and finite incident
   coverage. Complete/settled work skips acquisition; claimed/pending work requires
   a separate recovery invocation. An unresolved prior mutation always takes the
   reconciliation/deferral path, including when no row was observed.
6. Use the pure reserve decision for each eligible target: idle, no owner/hold,
   matching prior confirmation or none, cooldown elapsed, unresolved work and count
   below three. Allocate `a = count + 1`, `g' = g + 1`, `r' = r + 1`; set claimed,
   owner and DB-clock lease no longer than 215,000 ms. Preserve confirmed watermark,
   confirming generation, resolution inputs/status and all snapshots exactly.
   Non-acquiring companions must satisfy their specific unchanged/hold decision;
   never consume their acquisition counters as a side effect.
7. Run the final bounded authority/scope check and final conditional state updates
   under the same locks. CAS includes immutable identity/payload, old owner,
   generation, revision, phase, count, pointers, exact lease and applicable DB-time
   admission; lease assignment uses DB time. Each required update must affect one
   row; required unchanged companions must still match. Any failure rolls back all
   lazy creations and reservations. Overflow of signed BIGINT also aborts.
8. Only acknowledged committed outcome **and** a validated callback value establish
   a claim receipt for this controller. It binds run, every state/ordinal/fence,
   prior confirmed basis and exact eligibility/assurance identities. No actual RPC
   or production caller is added in B2C-B. Later acquisition may consume only this
   receipt while the owner remains active.

### Restart admission and unknown claim with no visible row

Root cause of [P1 restart admission](https://github.com/piotrsitarz/Market-Pigeon/pull/33#discussion_r4352694169):
a process can die after C is delegated while its insertion/COMMIT is still in flight.
Its successor may see no row and has lost the caller's `priorMutation` memory.
Neither a default `none` nor a request to default interrupted work to `unresolved`
identifies which process was interrupted. An absent row alone never proves rollback.

| Alternative                                                                 | Safety requirement and cost                                                                                                                                                                                                                                                     | Proposed disposition                                                                                                        |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Mandatory externally durable invocation/recovery context                    | Record intent durably before any claim dispatch; every process must verify complete target/run/asset context and an exclusive writer fence. Missing/corrupt context fails closed. Requires a reviewed durable store, atomic updates, storage-loss behavior and cleanup protocol | Viable if automatic recovery/liveness is required; additional persistence/architecture decision, not approved here          |
| Blanket fail-closed startup gate with explicit clearance authority          | Treat every new controller as potentially interrupted; prove old producers cannot dispatch and all old database effects have finished before classifying current rows                                                                                                           | **Selected minimal proposal** for the single-worker manual operator boundary; trades availability for no invocation journal |
| Caller flag, new UUID, lease expiry, advisory reacquisition or empty SELECT | Cannot exclude a still-running old transaction whose claim is not yet visible                                                                                                                                                                                                   | Rejected; cannot satisfy B0                                                                                                 |

**No process attempts to distinguish fresh work from interrupted work from memory.**
Every new finite controller, including the first invocation in a new process and
an intentionally fresh invocation, begins closed. No claim INSERT, metadata DML,
RPC or reusable-value result is permitted until the following clearance succeeds:

1. The explicitly authorized operator/supervisor establishes and retains B0's
   exclusive execution window for the selected target: prior metadata processes
   and descendants cannot run, reconnect or resume callbacks; no other metadata,
   ingestion, repair or direct-edit producer can start. The supervisor verifies
   ownership/process containment, rather than accepting a CLI flag or stale
   clearance token. Unknown hosts/producers, lost containment or inability to stop
   old dispatch keeps the gate closed. This is single-worker manual operation,
   not a distributed lease service or permission to terminate anything now.
2. Only the dedicated direct owner connection may be opened. Acquire the existing
   fixed advisory lock and verify target/primary/durability. Before creating or
   checking out the transaction pool, dispatch one fixed autocommit **G SELECT**
   on that connection. It must freshly and exhaustively establish that there is
   no other client/parallel backend in the target database and no prepared
   transaction for that database. Include idle and idle-in-transaction sessions;
   never filter on application name, current query, lease, PID supplied by a caller
   or only the expected old run. Any other backend is conservatively a veto,
   including an otherwise harmless reader. Exclude only this verified connection.
   Autocommit gives this catalog inspection a new transaction/statistics boundary.
3. G returns bounded booleans and target/backend identity only, not SQL text or
   provider data. Its privilege/visibility and dynamic activity predicates require
   isolated verification. Incomplete visibility, prepared work, another backend,
   timeout or uncertain result fails closed, with no same-invocation polling.
   PostgreSQL activity and prepared-transaction views supply the server evidence;
   neither alone stops a producer from opening a new session.
   [Activity visibility](https://www.postgresql.org/docs/16/monitoring-stats.html),
   [prepared transactions](https://www.postgresql.org/docs/16/view-pg-prepared-xacts.html).
4. Clearance authority is the **conjunction** of the retained supervisor exclusion,
   verified G result and held owner lock, bound privately to this target, process,
   run and one finite immutable profile. A human assertion, signed text, JSON
   shape or database absence alone is insufficient. Losing any component stops
   dispatch. Clearance cannot survive a crash, be transferred, be cached for a
   later invocation or clear an already stopped owner. The entry point must enforce
   it for ACQUIRE, RECOVER, HOLD and the new read-only REUSE profile alike.
5. Only after clearance inspect authoritative persisted state in the selected
   transaction. Existing claims/pending observations follow locked reconciliation;
   higher generations/holds remain authoritative. Because no old backend/prepared
   transaction or dispatch-capable producer remains, absent/unchanged state can
   then establish **no remaining old metadata effect**. It does not establish the
   old client's lost COMMIT acknowledgment or manufacture a callback receipt.
   A recovery invocation reports that interpretation and never acquires. A later
   separately authorized acquisition requires its own gate and normal admission.

Before that complete synchronization, an absent or unchanged row returns
`PRIOR_MUTATION_UNSYNCHRONIZED`/startup-unavailable, with no speculative insertion,
reservation, replay or RPC. A visible old backend holding a delayed insertion
prevents clearance even when the state row is invisible. Local socket closure,
process death, old-lease expiry and global advisory reacquisition are not substitutes
for G. If a prior transaction committed before its backend disappeared, the later
primary inspection sees its persisted effect; it is not retried.

Persisted protocol evidence remains the existing state/snapshot rows and database
prepared-transaction catalog; the fresh activity observation proves current session
quiescence only under the retained external exclusion. There is deliberately no
new persisted `clean` bit whose absence could be confused with a fresh deployment.
The blanket rule therefore survives complete memory loss without an invocation
journal. It is unavailable where exhaustive producer/session exclusion cannot be
proved. A shared hosted target is not assumed to satisfy it.

D1 must approve the exact supervisor/clearance interface, permission checks and
single-target quiescence predicate before implementation. This is an explicit
additional admission requirement within B0's manual/quiescent boundary, not proof
that the baseline owner already enforces it. No schema migration or accepted-ADR
amendment is required by this selected proposal. Relaxing it for multiple hosts,
concurrent readers/writers or automated restart would require a separate architecture
decision; a durable external journal is a pending alternative, not silently added
to the existing diagnostics contract.

## 5. Tobs — Atomic observation persistence

Tobs is a separate SERIALIZABLE transaction, with no RPC or lock held across RPC.
It accepts only an established claim and a bounded acquisition receipt matching
its entire batch. A plain B2C-A object or structurally valid snapshot is insufficient.

1. Validate and detach all candidate payloads before DML. Enforce B2A exact canonical
   bytes and content hashes, scalar/payload agreement, original snapshot IDs,
   allocated ordinals, producing run/generation, independent expected runtime,
   observation B/hash, H/depth/policy, required opening/closing checks and all
   retained success **and failure** contributors. No ordinal or snapshot is invented.
2. Require receipt age at most 5,000 ms from the earliest closing-header dispatch,
   using the original controller monotonic clock. Check before admission, after
   checkout and at **each actual guarded pg dispatch** of snapshot INSERT and
   final pending-state DML. Any required statement arriving too late is denied.
   The existing operator checks only its transaction deadline: a receipt-specific
   immutable dispatch guard is missing and must be implemented/tested inside the
   owner/driver boundary, without exposing a caller-mutable permit or raw SQL hook.
   A JavaScript check immediately before `$executeRaw` is not sufficient because
   Prisma/driver delay can intervene. Receipt checks must also cover any other
   productive statement designated by the reviewed Tobs receipt policy.
3. Discover the full set, resolve IDs, lock all states deterministically, read
   post-lock DB time and load the authoritative bounded projection/history. Every
   target must still be claimed under its original owner/generation/revision/active
   ordinal and a live lease. Revalidate eligibility, scope, assurance and all known
   exclusions. No lazy creation or ownership adoption occurs inside Tobs.
4. For each acquired target, insert one immutable snapshot with the unique slot.
   Use a fixed parameterized insert with no overwrite, then one bounded exact-slot
   SELECT to compare ID, complete scalar tuple, content hash **and original payload
   bytes**. Compare also on a conflict; equal hash alone is insufficient. Conflicting
   data aborts the whole batch as `METADATA_SNAPSHOT_CONFLICT`.
5. Recheck complete authority/scope and perform final CAS for every target: claimed
   to observation_pending, `pendingOrdinal = activeOrdinal`, revision incremented;
   keep owner, generation, count and lease. Preserve previous confirmed watermark,
   confirming generation, `resolutionInputsJson` and `resolutionStatus` unchanged.
   The pending candidate is derived from the actual snapshot/history; it is not
   written over the confirmed basis. There is no extra pending-basis schema field.
6. A zero-row CAS, expiry, changed scope, payload conflict or invalid contributor
   rolls back every snapshot and state change, including earlier batch rows.
   COMMIT acknowledgment plus callback receipt establishes this controller's Tobs
   result. Pending observations cannot independently publish reusable fields.

The insert comparison is idempotency/conflict validation, not permission to replay
an uncertain Tobs. A previously committed equal snapshot must be accompanied by
the correct pending/confirmed durable state. If the state is already pending or
idle, branch to later reconciliation; do not execute the claimed-to-pending CAS
again. Duplicate input slots/IDs are rejected before admission. Same-run SQL
replay, even with equal bytes, is forbidden after uncertainty.

Unknown Tobs COMMIT stops this invocation. A later locked pending row with the
exact immutable snapshot establishes the historical observation for recovery;
absence of a slot is useful only after its state row is synchronized. Receipt
expiry after valid final DML does not undo a late COMMIT, but the result remains
pending until a separate confirmation decision. No physical COMMIT deadline is
claimed.

## 6. Tconfirm — Separate historical confirmation

Admission requires an established committed Tobs receipt, or a validated locked
reconciliation/adoption receipt from an earlier transaction with a known outcome.
`committed` without a callback value stops the controller; it cannot manufacture
the missing semantic receipt. A later authoritative persisted interpretation may
establish the actual state independently.

1. Discover, resolve and lock the complete set; read post-lock DB time. Reload the
   exact state, original pending snapshot and **all** actual snapshots through the
   candidate watermark, at most three per state/nine overall. Validate complete
   eligibility, assurance, finite scope and every persisted veto.
2. Require the expected live owner/generation/revision/lease, observation_pending,
   matching active/pending ordinal and no unresolved local mutation. Pending
   observation must already be durably established; this transaction inserts none.
3. Use `resolveMetadataHistory` for the retained basis and separate pending candidate.
   Verify original IDs, scalar fields, payload bytes and hashes; all producing
   generations increase with actual ordinals and are no later than the confirming
   generation. Adoption may confirm producer generation p under g > p. Never rewrite
   producer run/generation to g or infer provenance from the confirming run.
4. Validate every contributor, including failed/redundant/superseded field observations
   and their original B/hash/runtime/guard receipts. Field winner inputs alone are
   not the complete contributor set. Closed ordinal holes remain holes; no later
   insertion is allowed under the watermark. Write-once contradictions reject.
5. Recheck final authority and atomically CAS: advance confirmed-through to the
   actual pending ordinal; store the exact canonical candidate resolution inputs
   and semantic status; set `confirmingGeneration = current generation`, idle;
   clear owner/lease/active/pending pointers; increment revision. Preserve all
   observation rows and consumed counts. Establish/preserve the durable cooldown
   by the rule below in this same CAS. Applicable live lease is repeated at SQL
   execution. All required participants succeed or the entire transaction aborts.

Confirmation needs no fresh chain request or renewed five-second acquisition
receipt. It confirms historical evidence under the same policy. A valid confirmation
may COMMIT after nominal expiry while holding its locks. Competing participating
invalidation either serializes later and vetoes subsequent reads, or wins first
and prevents confirmation through CAS/serialization failure.

Lost acknowledgment stops the initiating owner. A fresh primary statement seeing
the exact idle confirmation and valid full predicate can establish the committed
historical result for that reader. It does not synthesize the lost callback receipt,
increment confirmation again or authorize another acquisition. A later generation
or hold takes precedence over an obsolete expected receipt.

The current schema retains the latest confirmation decision plus immutable producer
history, not an append-only journal of every prior confirmation. Claim/Tobs/adoption
must preserve the retained prior decision until a genuine confirmation/restoration
replaces it. Do not claim a full historical confirmation audit log exists; adding
one would require a demonstrated separate requirement and design review.

### Durable transient cooldown

Root cause of [P2 cooldown](https://github.com/piotrsitarz/Market-Pigeon/pull/33#discussion_r4352694186):
the existing pure reserve contract checks `cooldownUntil` but no persistence
transition creates it. **Tconfirm's final fenced UPDATE is the deadline writer.**
When the actual pending snapshot being newly confirmed contains any explicitly
classified retryable getter/field failure, capture `t = clock_timestamp()` inside
that UPDATE and assign `cooldownUntil = max(existing deadline, t + at least 60s)`.
For the `timestamptz(3)` column, use an upward millisecond origin, for example
`date_trunc('milliseconds', t) + interval '1 millisecond'`, then add 60 seconds;
rounding down must not make the interval shorter. Capture t once in the existing
statement, not an earlier setup SELECT or the controller clock. Null becomes the
new deadline; a later existing deadline wins. The bounded field classifier uses
the actual immutable pending observation, not an invented failure for a missing slot.

No extra SQL is needed: the clock CTE/expression and monotonic assignment belong
to the same final CAS that publishes idle confirmation. Repeat the expected old
deadline with null-safe equality alongside all existing fences. For a confirmation
without a newly confirmed transient failure, preserve the exact existing deadline;
do not clear it just because the field basis is now complete or settled.

| Transition                                     | Cooldown obligation                                                                                                                                                                                         |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C claim/reserve                                | Preserve deadline exactly; both post-lock admission and final SQL require null or `cooldownUntil <= clock_timestamp()`                                                                                      |
| Tobs                                           | Preserve exact deadline; pending cannot acquire again, so no unconfirmed failure needs a reusable-state cooldown write                                                                                      |
| Pending adoption                               | Preserve exact old deadline; original producing time/generation is unchanged. The later genuine Tconfirm of that pending transient observation establishes at least 60 seconds from its own DB-clock UPDATE |
| Tconfirm                                       | Assign the monotonic maximum above atomically with confirmation; reject shortening even across later generations                                                                                            |
| Empty-slot restoration / no-prior-set recovery | Preserve exact deadline, including expired deadlines. No observation exists at the empty slot, so neither fabricate a failure nor reset/rebase cooldown                                                     |
| Holds, supersession and other recovery         | Preserve deadline; no generic transition clears/shortens it. Returning an already committed confirmation after lost acknowledgment does not repeat or extend its UPDATE                                     |

The minimum interval is from the actual fenced DB-clock confirmation write,
not a promise of 60 seconds after a possibly delayed COMMIT/acknowledgment.
Before that COMMIT, claimed/pending excludes acquisition; after it, the persisted
deadline is authoritative. Confirmed partial fields remain eligible for historical
reuse during cooldown. A deadline never schedules a run or permits pass four.
This fills in B0 section 7's existing policy without changing schema or policy
identity; all assignments remain proposed until implementation is separately approved.

## 7. Recovery and reconciliation

Use a separately selected **recovery-only** invocation. It performs one bounded
reconciliation transaction for at most three states, optionally one subsequent
Tconfirm after a known adoption result, and zero RPC. It cannot fall through to
acquisition. Current owner errors/uncertainty close admission even when unused
terminal capacity remains; terminal reservation is not a recovery back door.

| Persisted situation after complete locked inspection                                                       | Decision                                                                                                                                                                                                       |
| ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claimed or pending under a foreign live lease                                                              | Defer; no takeover or lease renewal                                                                                                                                                                            |
| Pending, exact snapshot/receipts, expired old ownership, all authority valid                               | Adopt: generation/revision increment, new owner and finite DB lease; preserve pending ordinal, count, retained prior confirmation and original snapshot producer. After known COMMIT, Tconfirm in its own slot |
| Pending but invalidated, conflicted, revoked or historically unverifiable                                  | Never adopt/confirm; complete finite companion holds only when their authority is established; otherwise defer                                                                                                 |
| Claimed with a safely absent reserved slot and expired ownership                                           | Atomic empty-slot reconciliation below; no separate adoption/claim or Tobs                                                                                                                                     |
| Exact idle current confirmation after unknown Tconfirm/restoration                                         | Return existing historical result after full predicate; no new mutation/ordinal                                                                                                                                |
| Unknown claim, existing row now visible                                                                    | Lock and inspect actual state/producer/fences; committed claim selects pending/empty recovery, still-live ownership defers, higher generation is honored                                                       |
| Unknown claim, row absent                                                                                  | Defer until section 4's full startup clearance and fresh primary interpretation prove no remaining old effect; no inference from absence alone, no acquisition in RECOVER                                      |
| Missing/contradictory pointer, unexpected snapshot beyond watermark, unresolved lock/serialization outcome | Fail closed; no guessed resolution or same-run retry                                                                                                                                                           |
| Blocked/superseded state                                                                                   | Preserve holds/history; generic recovery cannot reactivate                                                                                                                                                     |

An existing pristine/previously idle row also does not prove that an unknown claim
failed: the old transaction might not yet have acquired that row's lock. Merely
locking and releasing an unchanged row does not fence a delayed claim. If the
expected claim effect or a genuine successor fence cannot be established, retain
unresolved context and defer further acquisition just as for absent state, unless
section 4's full producer/backend clearance establishes no remaining old effect. An
independent fresh reader may still assess an actually committed historical idle
confirmation; that read does not resolve the interrupted controller's claim or
authorize a new one. The blanket startup gate covers this unchanged-existing-row
case without relying on the interrupted process's caller flag or memory.

### Existing-row empty-slot transition

Let a be the active reserved ordinal/count, g/r the locked generation/revision,
c the retained prior watermark and f its confirming generation. For restoration,
`0 < c < a <= 3` and `f < g`; require all actual original producers at/below c to
be no later than f. An expired foreign lease permits recovery; a same-owner live
reconciliation is permitted only with established ownership, not a missing receipt.

While holding the same state lock, establish there is no snapshot at a and no
contradictory pending pointer. If an old Tobs holds the lock, wait within the
original lock/window limit or defer. If it commits, inspect pending evidence in a
later synchronized invocation if SERIALIZABLE aborted this one. If the old writer
has not passed the lock, it cannot insert and will lose to the new fence.

Revalidate the complete retained basis and all success/failure contributors, original
anchors, identities, assurance, unique launch and complete persisted exclusions.
In **one** final fenced transaction: g/r increment once, clear ownership/pointers,
keep count a and watermark c, preserve exact inputs/status, set idle and confirming
generation to g+1. This is a real successor confirmation decision, not a new
observation. Record only an allowed bounded diagnostic reason/run. No slot refund,
snapshot insertion or synthetic terminal disposition is permitted.

If no prior confirmed set exists, fence the proven empty slot with no confirmation
or watermark advance. If prior data is inconsistent/excluded, retain historical
payloads/watermark, clear confirmation authority and block under a verified hold;
never invoke the normal resolver as though a null confirming generation still
proved a confirmed historical basis. Its current chronology rejection is correct.
If incident coverage itself is unavailable, abort/defer rather than fabricate a
restoration or partial companion invalidation.

Unknown reconciliation COMMIT stops the owner. A later exact idle result can
establish restoration independently; a still-visible claimed row may have an
in-flight restoration and needs bounded synchronization again. Preserve counters
and producer identities after restart. Neither transaction IDs nor
`pg_xact_status()` are required authority or assumed retained forever.

Every recovery/adoption final CAS repeats the locked old immutable identity,
owner, generation, revision, phase, count, active/pending pointers and exact lease.
At actual SQL execution it must again prove either the permitted same-owner live
lease or the expired foreign lease. Adoption installs a finite DB-clock successor
lease; empty-slot restoration atomically finishes idle without a new claim.
Checking expiry once before lock acquisition is insufficient. A zero-row CAS
rolls back all participants; nominal expiry never permits an unfenced overwrite.

### All eight B0 empty-slot scenarios

Each E-case is a future real PostgreSQL test. Assert fresh-read behavior, count,
watermark, generation/revision, cleared/retained pointers as appropriate, unchanged
snapshot IDs/content hashes/B/hash/producer identities, and zero RPC in every case.

| ID / B0 scenario                                          | Setup and required result                                                                                                                                                                                 |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E01 / pass 2 dies before Tobs after name/symbol confirmed | c=1, a=2, no snapshot 2. Expired ownership plus synchronized absence restores prior fields atomically under g+1; count=2, watermark=1, snapshot 2 remains absent                                          |
| E02 / pass 3 dies with earlier fields                     | a=3; restore genuine retryable_partial and original fields. Reject pass four before reservation/RPC; exhausted acquisition is not a read veto                                                             |
| E03 / old Tobs still running or ambiguous                 | Unlocked absence grants nothing. Old lock first: bounded wait/defer or observe committed pending; recovery first: fence delayed old DML. No assertion of physical rollback                                |
| E04 / old insertion/confirmation after restoration        | Exercise both lock orders and both stale Tobs/Tconfirm. Old CAS fails or SERIALIZABLE aborts; no late snapshot at a, no old confirmation overwrite                                                        |
| E05 / retained anchor known orphaned                      | Include a successful contributor and a retained terminal-failure contributor. Neither permits restoration; verified finite holds exclude all companions and preserve immutable evidence                   |
| E06 / assurance revoked                                   | Per-state persisted revocation or unsupported assurance blocks reuse; no matching new confirming generation. A supplied revocation list is not persisted authority                                        |
| E07 / restoration acknowledgment lost                     | Before COMMIT readers exclude claimed; after COMMIT independently establish exact idle result. No second increment/new ordinal/RPC. Subsequent hold/new generation defeats the stale recovery expectation |
| E08 / no previous confirmed observation                   | Consume/fence only the proven empty reserved slot; no snapshot, invented ordinal, watermark or confirmation. Future acquisition, if count<3, requires a different normal invocation                       |

Every E-case preserves `cooldownUntil` through empty-slot restoration; it must not
be cleared or shortened in the successor generation. Pending transient adoption
uses the later Tconfirm deadline rule instead of fabricating an empty-slot failure.

## 8. Incident and assurance coverage matrix

Categories: **P** = supported by existing persisted predicates; **I** = requires
internal protocol implementation; **D** = requires architecture/scope decision;
**F** = unsupported and must fail closed. A P predicate is evidence that a veto
exists, not evidence of current chain canonicality or permission to execute.

| Case                                                                            | Category       | Concrete evidence and limitation                                                                                                                                                         |
| ------------------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Orphaned launch source evidence                                                 | P              | Join ProcessingOutcome to RawLogEvidence canonicalStatus, including exact provenance and source identities; never trust an old preparation                                               |
| Blocked finite covering ingestion stream                                        | P              | Exhaustive deployment/processing/range predicate. Validate stream shape and next-uncommitted cursor ordering, including the 33rd stream and overflow-safe BIGINT boundaries              |
| Active writer on deployment, including another processing identity              | P              | Exhaustive DB-time live-lease predicate defers metadata. A lease check does not prevent a new ingestion writer starting later                                                            |
| Existing state hold or supersession                                             | P              | phase/holdCode/hold context, generation and exact state identity; holds monotonic under participating writers                                                                            |
| Metadata anchor invalidation confined to complete finite existing state set <=3 | I              | Prove exhaustive affected-state census across assets, operations and assurances; atomically hold the entire set; compare incident anchors to each actual contributor, including failures |
| Known contradiction detected during acquisition, within complete finite scope   | I              | Abort new observation, then use a preplanned terminal slot only if owner is still active and complete finite hold authority exists. No partial batch publication                         |
| Assurance revocation confined to explicitly proved existing finite set          | I              | `assurance_revoked` holds with exact assurance identity on every affected state; bundled supported-policy gate and fresh reads. No revocation table exists                               |
| Complete finite census and receipt issuance                                     | I              | Fresh primary transaction plus exact membership/content proof, full ordered locks and final predicates; shape-valid B2A receipt remains unverified                                       |
| Finite incident affects >3 existing states                                      | D/F            | All-or-nothing three-state cap cannot fit the fan-out. Defer the entire incident/mutation; do not split holds and call coverage complete                                                 |
| Shared anchor reaches a state outside the requested assets                      | I or D/F       | Discover beyond requested assets before locking; <=3 total can use the same atomic hold batch, otherwise fail closed. B2C-A's requested-assets projection alone cannot prove this        |
| Unknown/global anchor scope or future states                                    | D/F            | Two state models cannot persist durable negative authority for uncreated states or unknown scope. No broad coverage claim, no automatic new assurance/operation                          |
| Assurance revoked for all future uses                                           | D/F            | Finite holds do not prevent creation of future states. Requires separately reviewed bundled policy withdrawal/new authority mechanism; keep production approval disabled                 |
| CanonicalBlockEvidence exists at height/hash                                    | F as authority | Table permits competing hashes and has no canonical-status flag. Existence cannot establish anchor validity or absence of incidents                                                      |
| Operator-memory incident or incomplete external list                            | F              | No durable scope/completion proof; reject, never convert a flag/hash into coverage                                                                                                       |
| Concurrent canonical ingestion/reorg repair/direct edits                        | D/F            | Requires coordination beyond metadata locks. Existing active-lease checks do not establish a quiescent interval                                                                          |
| Production complete metadata assurance                                          | F              | Existing approval gate remains false; B3 decoder and separate reviewed authority are absent                                                                                              |

For a finite incident, discovery must determine the entire affected set from
durable source relationships, snapshot observation anchors and recorded historical
contributors, including alternate operations/assurances. Inspect malformed potential
contributors conservatively; parsing failure cannot remove an affected state.
Use bounded result/overflow probes and statement deadlines, not a limited array
presented as exhaustive coverage. Full-table predicate work may exceed the time
budget without a suitable index; measure before proposing any index or migration.

An internal finite-coverage result is bound to the exact locked set, incident,
source/assurance identities, anchors and transaction. Revalidate it at mutation
boundaries and independently reconstruct relevant exclusions on reads. Do not
persist a `coverageComplete` boolean or repurpose diagnostic JSON as a registry.
The current receipt shape supports at most three anchors as well as three states;
an incident requiring more cannot silently truncate them. Read/acquisition history
still validates every actual contributor within its separate B0 bounds.

The recommendation is to keep the two existing models and limit support to
provably finite incidents. No registry necessity has been demonstrated for this
internal synthetic stage. Broader incident requirements would justify a separate
architecture decision, not a hidden new model now. Unsupported coverage means
no confirmation, restoration or reuse.

B0's explicit quiescent operator window remains an external prerequisite for
later real execution: no concurrent canonical ingestion, repair or direct edits.
Recheck leases at each boundary and defer on activity; do not pause ingestion or
claim these checks enforce quiescence. There is no new ingestion lock or mutation
of facts, raw evidence, checkpoints, quarantine or canonical anchors.

## 9. Minimum safe persisted read predicate

Propose an internal-only resolver fed by **one fresh primary SQL statement** through
the read-specific U mechanism below. It returns a bounded consistent
state/history/source/incident projection. Run exact
content validation/resolution on that one statement's returned data. Do not combine
separate SELECT versions, cache a usable flag, use a replica or expose a read API.
SQL supplies cardinality and all committed veto inputs; TypeScript validates
canonical payload/hash/content semantics without further database reads.

A requested field is reusable only when all of the following hold:

1. Exactly one canonical asset and launch interpretation, before work filtering;
   all reviewed source, ingestion, ABI, relationship, finality and complete metadata
   assurance identities match. Production-purpose invocation still returns no
   eligible value until separately approved. No new assurance is learned from data.
2. Full supported incident coverage is established. Reject every relevant committed
   orphaned source, covering blocked stream, malformed stream, applicable active
   ingestion veto, revoked assurance, anchor incident, relationship contradiction,
   alternate-state hold and supersession. Unsupported global/future scope and
   overflow defer, including when the preferred state itself looks complete.
3. State is idle and unheld; owner/lease/active/pending pointers are clear;
   confirmed-through is non-null; `confirmingGeneration == generation`. Claimed,
   observation_pending, blocked, superseded, stale or unconfirmed states are excluded.
4. Every actual snapshot through the watermark exists and is valid with its exact
   ID/slot/payload/hash/scalars, original producer and recorded runtime/acquisition
   receipts. All producers are no later than confirmation. Reject unexpected
   snapshots beyond the confirmed basis, inconsistent holes/pointers and missing
   success/failure contributors. Recomputed basis/status exactly equals persisted
   resolution inputs/status; do not validate only the winning field's snapshot.
5. The requested field has a valid/empty confirmed disposition with its original
   snapshot/B/hash provenance. Confirmed invalid/unavailable fields retain attributable
   failure, not a successful value. Partial successes remain eligible under
   settled_partial or retryable_partial, including count=3. The acquisition ceiling
   is tested for future acquisition only and is absent from the reuse veto.

The one statement can observe confirmation before a later concurrent hold, as B0
permits; a fresh statement after that hold commits must exclude it. Uncommitted
confirmation leaves claimed/pending visible and excluded. Known committed state
can establish historical reuse independently of a lost initiating acknowledgment;
it cannot supply that controller's missing callback receipt. Persisted reads
cannot detect unknown reorgs or unrecorded incidents and must retain historical,
single-provider canonical-at-observation semantics.

### Authoritative read boundary and separate U mechanism

Root cause of [P1 read freshness](https://github.com/piotrsitarz/Market-Pigeon/pull/33#discussion_r4352694175):
`metadataOperator.transaction()` currently begins SERIALIZABLE and performs its
timeout/identity SELECT before invoking the projection body. That setup SELECT can
establish the transaction snapshot. A hold committed between setup and projection
can therefore remain invisible without a serialization error in a read-only run.
B2C-A is safe because it explicitly returns historical preparation with no reuse
authority. Neither its wrapper nor its Q dispatch structure may be promoted to
authoritative reuse. No existing B2C-A/owner code is modified by this document.

Define **B_read** as PostgreSQL's acquisition of the MVCC snapshot for the one
metadata projection statement, after owner setup, on the verified primary.
All relevant vetoes committed before B_read must be included by that statement's
complete predicates. B_read is not controller invocation, network dispatch,
transaction BEGIN, setup SELECT, result validation or COMMIT acknowledgment.
A hold committing after B_read may be excluded from that result, consistent with
B0's historical read ordering; the next fresh read must observe it.

Select a separate, fixed, internal **U read-only transaction kind**, subject to
the same owner/driver admission, startup gate, request windows and cleanup rules:

1. Acquire/clear the owner and perform its normal advisory-health check. BEGIN a
   dedicated transaction with the adapter's fixed
   `SET TRANSACTION ISOLATION LEVEL READ COMMITTED`, then the separate literal
   `SET TRANSACTION READ ONLY` before any SELECT. Count both statements; do not
   assume Prisma combines them. The trusted driver must admit exactly this fixed
   read-mode sequence, not arbitrary isolation overrides. This requires a reviewed
   separate owner entry point.
2. Execute one bounded timeout/identity SELECT: verify target, role, distinct
   backend, primary, synchronous durability, READ COMMITTED and read-only mode.
   It retrieves no metadata. Its snapshot is not reused by the next statement.
3. Execute exactly **one** parameterized metadata projection statement containing
   every asset/launch/state/history/incident veto input and bounded controls. Under
   READ COMMITTED this statement takes a new snapshot at B_read, after setup.
   Include effective target/primary/mode assertions in its controls and validate
   them with the returned data. Return all domain data from that one statement;
   no volatile helper may perform hidden SQL or DML. Validate exact content and
   resolve that result without any further domain queries.
4. COMMIT the read-only transaction and dispose its connection. Return a reusable
   historical result only after known COMMIT plus a valid callback result. Unknown
   outcome or missing callback supplies no controller receipt; stop without replay.
   A later U invocation is a new read at a new B_read, not a retry of mutations.

This is not merely relaxing isolation: all domain predicates share a single
statement snapshot, read-only mode prohibits writes, setup observations cannot
authorize domain data, and the driver admits no second metadata SELECT or DML.
Every mutation C/O/F/R/H remains SERIALIZABLE. The existing B2C-A path remains
unchanged and preparation-only. PostgreSQL documents a statement snapshot at
READ COMMITTED and a retained transaction snapshot at SERIALIZABLE.
[PostgreSQL 16 isolation](https://www.postgresql.org/docs/16/transaction-iso.html).

The defined ordering is testable: pause U after its real setup SELECT returns,
commit a matching hold from an independent test session, then release the projection
barrier. U must exclude the value without depending on a serialization abort.
Also commit after the projection snapshot is established and verify consistent
historical visibility, then fresh exclusion in the next U. PostgreSQL does not
promise a timestamp identifying the precise snapshot-acquisition instant; the
test uses execution barriers, not comparison of controller timestamps.

D7 must approve this fixed read mode, driver sequencing, single-statement proof
and actual adapter dispatch trace. It requires no schema or accepted-ADR amendment:
B0 requires SERIALIZABLE **mutations** and a consistent fresh statement for reads.
No existing production gate or incident-coverage limitation is relaxed.

## 10. SQL and time budgets — mandatory approval gate

### Counting basis and immutable proposed transaction templates

These are exact **proposed reservations**, not measured implementation costs.
The revised 87/59/106 SQL dispatch figures and ten-dispatch REUSE path are
arithmetic estimates, not measurements or proof of complete protocol feasibility.
The original 86/58/105 estimates predate the newly required G startup-clearance
dispatch; they remain historical design arithmetic, not current admission plans.
Do not infer that their SELECT predicates or timings have been proved. Every plan
is frozen before connection establishment; there are no retries or dynamic slots.
Use fixed parameterized raw statements through the existing owner, avoiding ORM
create/update helpers whose hidden SQL has not been counted. No semicolon-separated
multi-statement SQL is admitted. Snapshot inserts are one per acquired state,
not nine: nine is the maximum total retained history after insertion.

Let N be the complete participating state set (1–3), K lazy state creations (0–N),
and S new snapshots (0–N). The implementation may use fewer dispatches but must
reserve the selected fixed maximum and prove every implicit driver dispatch.

| Step in each complete write transaction                         | Productive dispatches | Content / ordering                                                                                          |
| --------------------------------------------------------------- | --------------------: | ----------------------------------------------------------------------------------------------------------- |
| Prisma transaction BEGIN                                        |                     1 | Implicit, counted                                                                                           |
| SET TRANSACTION ISOLATION LEVEL SERIALIZABLE                    |                     1 | Implicit, counted                                                                                           |
| Owner timeout/database/role/backend/durability/isolation SELECT |                     1 | Existing combined setup statement                                                                           |
| Complete bounded discovery SELECT                               |                     1 | Resolve launch/state/incident membership before DML/locks                                                   |
| Lazy INSERT, claim only                                         |                     K | Candidate-ID order; unique-key no overwrite                                                                 |
| Natural-key winner identity SELECTs                             |                     N | Exact identity, bounded IDs                                                                                 |
| Deterministic FOR UPDATE SELECTs                                |                     N | Resolved actual-ID order, byte-bounded row projection                                                       |
| Post-lock DB clock SELECT                                       |                     1 | After every lock wait                                                                                       |
| Bounded authoritative source/state/history projection SELECT    |                     1 | Fresh within this transaction; B2C-A semantics plus required incident coverage                              |
| Snapshot INSERTs, Tobs only                                     |                     S | Original producer, fixed slot, no overwrite                                                                 |
| Exact slot-content SELECTs, Tobs only                           |                     S | Bounded scalar/payload/ID/hash equality, including duplicate conflict                                       |
| Final authority/history/scope predicate SELECT                  |                     1 | Recheck exact membership/veto predicates; same SERIALIZABLE snapshot, not a newer committed snapshot        |
| Final per-state conditional decisions                           |                     N | Required CAS UPDATE or explicit expected unchanged-companion check; complete identity/fences/DB-clock lease |
| COMMIT                                                          |                     1 | Implicit, counted; unknown outcome stops                                                                    |
| **Total productive**                                            |   **8 + 3N + K + 2S** | Includes the separate DB-clock SELECT                                                                       |

The final CAS itself repeats applicable source/incident identity guards or binds
their validated locked representation and tests every state fence. The separate
final SELECT is not a substitute for these conditions. If implementing complete
incident/history proof needs another statement, add it to the immutable profile
and re-evaluate admission; do not hide it inside an estimate.

In addition reserve **one identity/advisory acquisition SELECT and one G startup
clearance SELECT per invocation, one advisory-health SELECT per attempt, and one
ROLLBACK per attempt**. G is on the dedicated direct connection in autocommit,
before the transaction pool is created; it consumes one control dispatch and no
interactive transaction attempt. The proposed reservation formula is
`2 + sum(productive SQL per slot + 1 health + 1 rollback)`, not the baseline
owner's current one-control formula. Its immutable guard/control plan must be
extended explicitly before implementation; G is not uncounted operator SQL. Normal
success does not dispatch ROLLBACK. Cleanup closes sockets/pool/advisory session;
it adds no SQL unlock/disposal statement. Error paths may dispatch the reserved
ROLLBACK only if the existing owner still permits it within the original window.
Unresolved COMMITs, server errors and denied dispatches never refund reservations.

| Fixed template, maximum N=3                         | Productive SQL | Window ms | Pool wait ms | With health + reserved rollback |
| --------------------------------------------------- | -------------: | --------: | -----------: | ------------------------------: |
| C: claim, K=3, S=0                                  |             20 |     3,000 |          500 |                              22 |
| O: Tobs, K=0, S=3                                   |             23 |     4,000 |          500 |                              25 |
| F: Tconfirm, K=0, S=0                               |             17 |     4,000 |          500 |                              19 |
| R: existing-row reconciliation/adoption/restoration |             17 |     4,000 |          500 |                              19 |
| H: complete finite terminal hold batch              |             17 |     5,000 |          500 |                              19 |
| U: new authoritative read-only statement path       |              6 |     3,000 |          500 |                               8 |

U's six productive dispatches are exactly BEGIN, the adapter's fixed READ COMMITTED
isolation SET, a separate explicit READ ONLY SET, one timeout/identity SELECT,
one complete projection SELECT and COMMIT. Add health and reserved ROLLBACK, plus
the two invocation control SELECTs: ten reserved/nine delegated on success.
Any further implicit adapter query requires re-budgeting, not silent omission.
Its 3,000 ms window uses
the claim-phase allocation in a separate read invocation. U is unimplemented and
unmeasured; the old Q preparation remains eight reserved/seven delegated under the
unchanged B2C-A owner and supplies no reusable-value authority.

R has no lazy insertion before clearance or speculative retry after uncertainty.
The absent-effect diagnostic branch may use less than its reserved 17, but only
after full G/external clearance and authoritative interpretation. Do not execute
dummy mutations to use a reservation. Cooldown establishment is an expression in
the already counted F final CAS, so F remains 17 productive dispatches.

| Immutable invocation profile | Ordered slots | Attempts reserved |   Total reserved SQL |                        Success delegated, terminal skipped |
| ---------------------------- | ------------- | ----------------: | -------------------: | ---------------------------------------------------------: |
| ACQUIRE                      | C, O, F, H    |                 4 | `2+22+25+19+19 = 87` |                                          `2+21+24+18 = 65` |
| RECOVER                      | R, F, H       |                 3 |    `2+19+19+19 = 59` |    `2+18+18 = 38` when adoption then confirmation succeeds |
| REUSE                        | U             |                 1 |           `2+8 = 10` | 9, estimated, not the measured historical preparation path |
| HOLD                         | H             |                 1 |          `2+19 = 21` |    20 if the complete authorized finite hold batch commits |

H is admitted only for a known semantic exclusion while the owner is still active,
not after owner error, deadline closure or unknown outcome. In ACQUIRE it replaces
the remaining success path on a detected incident; in RECOVER it is similarly
terminal. No ordinary work resumes after H. A protocol wrapper must hide/skip the
remaining ordinary slots safely rather than call an out-of-order terminal index:
the existing owner requires `planIndex == next` and currently has **no skip API**.
Therefore branch-specific terminal admission is an unresolved owner-interface
gate, not an existing feature. Safe fallback is to stop without H and defer to a
new bounded hold invocation; that fallback cannot claim a known incident was
durably covered. See D4 in section 13 before authorizing a profile controller.

The unconditional success paths above fit arithmetically, but the full branching
protocol is **not yet execution-feasible** with the baseline owner interface.
Unused SQL headroom does not resolve an ordering/API defect.

### Prior estimates and combined-plan rejection

| Retained estimate | Meaning and assessment                                                                                                                                                           |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 77                | Earlier acquisition estimate; not measured. The first PR #33 template estimated 86; adding mandatory G makes the current estimate 87. No unrecorded derivation of 77 is asserted |
| 94                | Earlier recovery-plus-acquisition/confirmation estimate; only two SQL slots spare, and not proof that full history/authority fits                                                |
| 98                | Conservative missing-row recovery/lazy synchronization estimate; exceeds 96 by two. Absent unknown claims instead defer under this proposal                                      |
| 99                | Earlier extra authority/history query scenario; exceeds 96 by three                                                                                                              |
| 101               | Earlier extra read-transaction scenario; exceeds 96 by five                                                                                                                      |

The retained B2C-A record also reports an existing-row recovery/confirmation estimate
of 52; the first PR #33 template estimated 58. Adding G makes the current RECOVER
estimate 59. Original 86/58/105 and Q's reuse-unsafe dispatch comparison are
superseded design arithmetic. All historical numbers remain estimates or scoped
preparation measurements as originally attributed, not new protocol measurements.

Under the corrected templates, combining R+C+O+F+H reserves
`2+19+22+25+19+19 = 106`, exceeding 96 by ten despite only five attempts.
Reject it before connection establishment. The safer separate ACQUIRE/RECOVER
profiles reserve 87/59; U remains a separate REUSE invocation. Adding U to ACQUIRE
is 95 SQL arithmetically, but U's 3,000 ms claim-phase window plus C's 3,000 exceeds that
phase cap; it is **not an admissible profile**. Reducing windows or folding in
another query needs its own immutable plan and measurements, not runtime borrowing.

### Time, bytes and CPU feasibility

Unchanged limits: six attempts, 96 SQL; ordinary 20,000 ms; terminal 5,000 ms;
claim 3,000, observation/confirmation/reconciliation 4,000 each; combined setup
and cleanup 2,000; validation/CPU 3,000; pool wait at most 1,000 **inside** the
transaction allocation; controller runtime at most 210,000 ms. These profiles use
500 ms pool caps. Health, startup, locks, SQL, COMMIT and normal disposal share
each transaction's one window, with the owner's existing cleanup retention.

Startup/supervisor verification, direct connect, identity/lock acquisition and G
share the existing 2,000 ms combined setup/cleanup cap: reserve at most 1,500 ms
for all setup and at least 500 ms for cleanup, within the unchanged controller
deadline. G's active completion window is at most 500 ms and is shortened by
remaining setup/run time; it is not an extra 500 ms allocation. Bound OS/supervisor
checks too; a manual window must already exist before starting the finite controller.
No wait for human clearance or repeated catalog poll occurs inside it. Failure to
fit setup leaves admission closed. No administrative termination, process-kill or
extra clearance SQL is hidden in these estimates or authorized by this design.

ACQUIRE's conservative ordinary allocation is
`3000+4000+4000+2000+3000 = 16000 ms`; RECOVER's is
`4000+4000+2000+3000 = 13000 ms`. Optional terminal handling uses its separate
5,000 ms and no extra attempts beyond the selected plan. CPU inside transaction
windows is also charged to the owner's CPU cap; these sums conservatively reserve
it, not grant extra wall time. The sum of all ordinary phase/setup/CPU ceilings
remains B0's 20,000 ms; unused phases are not more CPU/retry time. Slow locks or
checks abort/defer, even when total reservation remains.

REUSE conservatively reserves `3000+2000+3000 = 8000 ms` ordinary; standalone HOLD
reserves `2000+3000 = 5000 ms` ordinary plus its 5,000 ms terminal allocation. G
adds no interactive attempt or phase window. U adds one attempt only in its own
selected profile. No ceiling increases, counter reset or terminal bypass is
permitted. Branch-aware one-way terminal admission remains D4; a failed G/owner
cannot open H. A later HOLD invocation requires fresh external/G clearance and
complete finite incident authority; an uncovered incident is still not usable.

Use `clock_timestamp()` after waits and in CAS, not transaction-start `now()`.
Monotonic receipt age is a distinct clock and may not be translated into an absolute
DB lease deadline. PostgreSQL documents these clock differences.
[PostgreSQL 16 time functions](https://www.postgresql.org/docs/16/functions-datetime.html).

Retained measured evidence, **not rerun in this session**:

| Existing measurement                                  | What it establishes / does not establish                                                                                 |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| B2B-C three existing / three lazy state batch         | 16 delegated / 17 reserved; 19 delegated / 20 reserved. Actual primitive accounting, not full authority/history protocol |
| B2C-A isolated projection                             | 7 delegated / 8 reserved; one SELECT; preparation-only                                                                   |
| Corrected B2C-A three states/nine snapshots           | 109,299 projected byte charge; local claim 219.75 ms, CPU 173.98 ms, setup/cleanup 17.48 ms                              |
| Corrected B2C-A maximum semantic UTF-8/nine snapshots | 184,269 bytes; local claim 220.99 ms, CPU 183.36 ms, setup/cleanup 18.93 ms                                              |

Claim measurements already include their CPU time. Samples prove neither load
latency nor maximum memory nor a complete protocol window. Retained final-head
counts are 1,225 offline and 191 PostgreSQL tests; no new test pass is inferred.

The conservative single-projection charge remains 1,740,800 bytes, 16 tagged rows,
three states, three snapshots/state, nine overall and nine dispositions/snapshot.
Schema snapshot/assurance byte caps remain 131,072/65,536. No truncation or padded
nonsemantic metadata can satisfy a payload test. Every new discovery/lock/exact-slot
query needs its own bounded result; the existing B2B-C unbounded row transfer cannot
be inherited accidentally. Repeated projections charge their full bytes each time.

Proposed additional response bounds, to freeze with the query templates: discovery
returns one bounded summary plus at most three participant identities (a fourth
only sets overflow and suppresses data), charged at most 8,192 UTF-8 bytes per
statement; each winner-ID SELECT at most 1,024; each locked state at most 98,304
(the existing assurance plus other-state projection allowances); each post-lock
clock/final authority/unchanged-companion control result at most 8,192; each exact
snapshot comparison at most 135,168 (payload plus scalar allowance). SQL must
suppress oversized data before transfer; PostgreSQL TEXT defaults and app-side
rejection alone do not enforce these bounds. Snapshot INSERT input is bounded by
the same validated payload/scalar contract and remains charged on uncertain dispatch.
Record actual wire/envelope and memory costs separately from these semantic charges.

Measure at least: three targets with six prior snapshots plus three new inserts;
three-state/nine-snapshot confirmation and recovery; one asset with alternate
assurances/operations; maximum **valid semantic** UTF-8 payloads and byte-boundary
rejections; incident companion discovery outside requested assets; multiple retained
failure contributors and holes. Nine existing snapshots leave no room for another
ordinary pass in those same exhausted states. Recovery/confirmation can inspect
nine; new Tobs must keep total history at or below nine.

Required implementation evidence: exact guarded trace/reservations and rollback
counts for every branch; implicit Prisma SQL; worst observed phase/CPU/setup/cleanup;
maximum projected/inserted/comparison bytes; memory high-water measurements; query
plans for exhaustive incidents/streams; lock waits; receipt expiration after Prisma
handoff but before pg dispatch; delayed COMMIT and disposal. No per-RPC DB rows.
Unknown outcomes retain unresolved dispatch counts. SQL arithmetic is feasible for
separate profiles; SQL semantics, branching admission and time/CPU feasibility
remain **unproved approval gates**. No ceiling increase is proposed.

## 11. Failure and acceptance test matrix

O = offline deterministic contracts; P = authorized isolated real PostgreSQL 16;
R = isolated child-process restart; C = disposable server crash/restart. Every
new test below is **planned, not executed**. Existing tests are reusable evidence
only for their current foundation behavior.

| ID  | Tier  | Required adversarial test and assertions                                                                                                                                                                                                                                                            |
| --- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A01 | O/P   | Zero/multiple/case-equivalent assets and launch facts, broken alternate joins and alternate processing versions; ambiguity precedes work filters                                                                                                                                                    |
| A02 | O/P   | Full deployment/runtime/ABI/version/provenance/quote semantics, native zero sentinel; no zero ERC-20 identity or canonical-record repair                                                                                                                                                            |
| A03 | O/P   | Assurance bytes/hash conflict, synthetic relabeling, missing production approval, malformed scope/overflow; no injectable approval/coverage flag                                                                                                                                                    |
| A04 | P     | Simultaneous lazy insertion, different candidate IDs, incompatible winner, partial batch creation failure; no overwrite, complete rollback, one attempt                                                                                                                                             |
| A05 | O/P   | Durable claim before acquisition handoff; lease/count/ordinal/generation monotonicity; complete/settled skip, cooldown, pass-three ceiling, retained prior basis                                                                                                                                    |
| A06 | P     | Both old/new owner-generation lock orders, including advisory-session loss with old transaction alive; no stale insert or confirmation                                                                                                                                                              |
| A07 | P     | Real SERIALIZABLE conflicts, deadlock/lock timeout and changed membership; abort/defer, no retry or extra transaction                                                                                                                                                                               |
| A08 | P     | Lease expires during each lock wait and before final CAS; DB clock after all locks; complete rollback; valid DML with late COMMIT preserves ordering                                                                                                                                                |
| A09 | O/P   | Receipt expires before admission, checkout completion, each INSERT and last final UPDATE after ORM handoff; deny actual driver delegation, not only callback admission                                                                                                                              |
| A10 | O/P   | Exact payload/content identity, scalar mismatch, forged closing/runtime/historical receipts, missing failure contributor, conflicting settled value; no snapshot survives                                                                                                                           |
| A11 | P     | Tobs fails at each snapshot insert/comparison/state CAS/COMMIT; all states and snapshots roll back; equal/conflicting duplicate slots distinguished; pending never reusable                                                                                                                         |
| A12 | O/P   | Tconfirm requires established Tobs; old/new producing and confirming chronology, including redundant/failure contributors; retained/pending bases separate, exact original IDs/hashes                                                                                                               |
| A13 | P     | Atomic confirmation plus pointer clearance; hold races before/after confirmation; no candidate published from uncommitted/pending state                                                                                                                                                             |
| A14 | O/P   | Expired pending adoption under successor generation, no new ordinal/RPC, original producer unchanged; live foreign lease defers; adopted claim outcome must be established before F                                                                                                                 |
| A15 | P     | Lost COMMIT acknowledgment at C/O/F/R: inspect actual database before/after fault; stop owner, no replay; fresh later invocation interprets only committed exact state                                                                                                                              |
| A16 | O/P   | Real COMMIT acknowledged but post-COMMIT disposal/callback result lost: outcome committed without semantic value grants no claim/Tobs/confirmation receipt                                                                                                                                          |
| A17 | P     | Unknown claim with committed/aborted/in-flight insertion: absence or unchanged state without full producer/G clearance always defers; RECOVER never inserts or acquires. After clearance inspect actual committed effect, never replay a lost attempt. Restart cannot default priorMutation to none |
| A18 | O/P   | Exhaustive blocked/active/malformed streams, 33rd stream, checkpoint ordering and maximum BIGINT; all source vetoes survive alternative metadata filtering                                                                                                                                          |
| A19 | O/P   | Complete finite incident companions across assets/operations/assurances; invalidated original success/terminal/retryable contributors; fourth state/fourth coverage anchor/global/future scope fails closed; no partial fan-out                                                                     |
| A20 | O/P   | One-statement fresh read excludes claimed/pending/blocked/superseded/stale confirmation, inconsistent provenance and unknown coverage; eligible count-three partial values survive                                                                                                                  |
| A21 | P     | Independent primary readers before/during/after C/O/F/R/H COMMIT and invalidation; consistent history, fresh exclusion after hold, no callback receipt manufactured                                                                                                                                 |
| A22 | O/P   | Exact immutable profile construction, six/96 hard caps and phase totals; deny seventh/97th, no unused-slot retry, no fallback, no late ordinary work after terminal                                                                                                                                 |
| A23 | P     | Pool saturation, delayed checkout, statement/lock timeouts, CPU/byte/depth/result overflow and maximum semantic fields; every query/implicit BEGIN/isolation/COMMIT/ROLLBACK counted; cleanup bounded and honest                                                                                    |
| A24 | O/P   | Internal import/export boundaries: no real RPC, public API/DTO/UI/CLI/worker, decoder execution or canonical-ingestion DML. Parameterized hostile strings; sanitized bounded diagnostics without credentials                                                                                        |
| A25 | R     | Kill only an owned child at barriers after claim, before/after O, before/after F and before/after R acknowledgment. New process reinterprets durable state; all E01–E08 and absence/unknown-context cases retain counters/provenance                                                                |
| A26 | C     | Authorized disposable PostgreSQL crash after acknowledged/unacknowledged COMMIT; restart with safe durability settings, inspect state/snapshot atomicity and old session loss. No assumption of Neon behavior                                                                                       |
| A27 | P/R/C | Record exact driver/time/CPU/byte/memory measurements for every profile/branch under standalone load; no timeout/assertion relaxation; final uncached CI and complete fixture/session/process cleanup                                                                                               |
| A28 | O/P/R | Lose all controller memory before an old claim insertion is visible; blanket startup/G clearance must block speculative work and safely interpret the later committed effect                                                                                                                        |
| A29 | O/P   | Commit a hold between U setup and projection; projection-time B_read must include it. Prove one domain SELECT, read-only sequencing and the ten-dispatch reservation                                                                                                                                |
| A30 | O/P/R | From null cooldown confirm a transient failure, restart without memory and deny reservation before the persisted deadline. Prove monotonic preservation and no pass four                                                                                                                            |

Correction-specific adversarial details:

- **A28:** Drop every run receipt, controller object and caller `priorMutation`
  field after C delegation but before row visibility. End its advisory session
  while keeping its transaction backend alive. A fresh process/default request
  must remain closed; G vetoes that backend. No INSERT, reserve, RPC or reuse is
  admitted. Spoofed/stale clearance, hidden-role visibility, prepared work, idle
  peer backends, late callbacks, lost supervision and G timeout also veto. After
  separately proved producer/backend quiescence, inspect actual claimed/pending/
  absent effects without replay or invented provenance. Include first startup
  with no remembered prior invocation: it still requires the same gate.
- **A29:** Pause after actual READ COMMITTED, READ ONLY and owner setup statements.
  Commit a matching hold from an independent fixture session before dispatching
  the projection, then require exclusion without relying on serialization abort.
  Compare the unchanged B2C-A historical/preparation-only behavior. Also commit
  after the projection snapshot is acquired: require one consistent prior result
  and fresh exclusion on the next U. Deny a second domain SELECT or DML and verify
  six productive/ten reserved dispatches including implicit adapter statements.
- **A30:** Start from null, confirm a genuine transient failure and earlier valid
  partial fields, and verify at least 60,000 ms from the actual F database clock
  with upward millisecond rounding. Restart with all memory lost, pass fresh
  clearance and deny reservation before persisted expiry. At/after expiry,
  ordinary work still requires count<3. Adopted transient confirmation uses its
  genuine F write; max(existing,new), lost F acknowledgment, later complete
  results, restoration and holds never shorten/clear cooldown or erase values.

Run all E01–E08 from section 7 in P, with restart variants for E01/E02/E07/E08.
Offline mocks/PGlite do not prove connection ownership, ordering or durability.
Reusing current acknowledgment faults does not simulate a physical WAL/quorum stall.
The existing 500 ms acknowledgment-test scheduling risk remains and must be
reported rather than hidden by weakening assertions.

This session authorizes no P/R/C execution. A later implementation authorization
must explicitly include isolated local database mutation/tests. Process termination,
server crash, network/WAL fault injection and administrative backend termination
require a separate concrete fault plan/authorization: exact owned targets,
disposable storage, deadlines and cleanup. Never crash the shared development
server, staging or production. R/C durability claims remain open until the relevant
authorized tests pass; normal PostgreSQL tests are not substitutes.

G/clearance observations in these planned tests require a quiescent fixture at
startup; close observer connections before G and reconnect only at explicit
test barriers. Competing-session fault scenarios intentionally exercise the read
and fencing proof after that barrier; they do not authorize concurrent production
writers or relax the selected manual execution window.

The startup G result uses the existing 8,192-byte bounded control allowance;
no backend/query-text array is transferred or logged. Its exhaustive catalog
predicate work is separately time-bounded and must be measured, not truncated.

## 12. Proposed implementation PR sequence

One complete protocol PR is the minimum safe mutation boundary. An optional
read-only preparation foundation can reduce review size without shipping unsafe
partial writers. Recommend **optional foundation, then one complete internal
protocol PR** if extraction materially simplifies the latter; do not create the
foundation just to multiply PRs. Approval of this document alone authorizes neither.

| Attribute       | Optional B2C-B0 foundation                                                                                                                                                                                                                                 | Required B2C-B1 complete internal protocol                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope           | Extract transaction-local fixed projection/content helpers and pure transition/receipt/profile definitions; preserve all authority flags/gates                                                                                                             | C/O/F, existing-row recovery/adoption/restoration, bounded absent-claim deferral, atomic finite holds, minimum internal read predicate and all safety acceptance together                                                                                                                                                                                                                                                                                                                                                  |
| Dependencies    | Approved design choices; merged B2C-A/B2B-C; separate implementation permission                                                                                                                                                                            | Accepted optional foundation if used; closed D1–D7 gates and explicit full protocol permission                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Proposed files  | `apps/indexer/src/metadataProjection.ts`, `metadataPreparation.ts`, `metadataResolution.ts`, `metadataTransitions.ts`; new private `metadataPersistenceContracts.ts` / `metadataPersistenceProfiles.ts` and matching offline tests; relevant delivery docs | New private `apps/indexer/src/metadataPersistence.ts`, `metadataReconciliation.ts`, `metadataReuse.ts`, transaction-local query helper/tests; `metadataTransactions.ts`, `metadataTransitions.ts`; `packages/db/src/metadataOperator.ts`, `metadataOperatorDriver.ts`, `metadataOperatorBudget.ts` only for reviewed immutable receipt/branch admission; focused tests in `packages/db/test/metadataPersistence.postgres.test.ts`, `metadataReconciliation.postgres.test.ts`, `metadataReuse.postgres.test.ts` and support |
| Interfaces      | Pure bounded decisions and private transaction-local SELECT helper; existing preparation wrapper stays read-only. No partial mutation entry points                                                                                                         | One private finite controller selecting ACQUIRE, RECOVER, REUSE or HOLD after verified startup clearance; opaque semantic receipts bound to owner/run/fences; private C/O/F/H helpers unavailable as independent imports/exports. Acquisition handoff remains synthetic/internal, no real RPC caller                                                                                                                                                                                                                       |
| Acceptance      | No behavior/authority expansion, no DML, historical preparation semantics preserved, package/application boundaries unchanged                                                                                                                              | Atomic whole-batch protocol, E01–E08 and A01–A30 as separately authorized; production assurance stays disabled; no application/package/public mutation path                                                                                                                                                                                                                                                                                                                                                                |
| Tests           | Offline regression/format/link checks; isolated SELECT tests only if separately authorized; lint/types/build                                                                                                                                               | Full lint/typecheck/offline/build, uncached authorized PostgreSQL integration, exact measured profiles; separately authorized R/C fault gates before durable-restart claims                                                                                                                                                                                                                                                                                                                                                |
| Resource budget | Existing isolated preparation 8 reserved/7 delegated; pure helpers no SQL; no preparation/reuse authority promotion                                                                                                                                        | Proposed ACQUIRE 87 / RECOVER 59 / REUSE 10 / HOLD 21 reserved, <=4/3/1/1 attempts; startup G included, cooldown folded into F, original time/size/CPU caps; actual measurements mandatory                                                                                                                                                                                                                                                                                                                                 |
| Exclusions      | All durable mutation, production assurance, new registry/schema, RPC, public API and staging                                                                                                                                                               | No schema/migration by default; no real decoder/acquisition, B2D operational integration, B3 worker, public reads/presentation, staging or infrastructure changes                                                                                                                                                                                                                                                                                                                                                          |
| GO gate         | Separate approval plus demonstrable review-size benefit; fail if extraction expands authority                                                                                                                                                              | Closed design decisions, approved private controller/dispatch enforcement, measured complete branch envelope and authorized acceptance evidence                                                                                                                                                                                                                                                                                                                                                                            |
| NO-GO trigger   | New callable partial writer, changed B0/ADR/policy, SQL scope expansion hidden as refactor                                                                                                                                                                 | Any unresolved fence/incident/receipt/unknown-outcome issue, cap overrun, missing required fault evidence, unsafe helper exposure or production approval injection                                                                                                                                                                                                                                                                                                                                                         |

Proposed filenames are implementation planning, not files created in this session.
Do not release a claim-only, insert-only or confirm-only runtime workflow in separate
PRs. A foundation may define pure types but must not export independently callable
partial protocol mutations. Re-review scope if the complete protocol cannot be
reviewed coherently: reduce optional capability, not essential atomic safety.
B2D later supplies real operator composition/operational acceptance under its own
gate; B3 supplies acquisition/strict decoding. Neither is folded into B2C-B.

## 13. Remaining decisions requiring approval

| Decision                                       | Alternatives                                                                                                                                                                            | Recommendation / blocker                                                                                                                                                                                                                                                                                                                               |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D1: blanket startup/restart clearance          | Mandatory external durable invocation journal; or blanket closed admission plus verified supervisor exclusion and fresh G backend/prepared-work census                                  | Select the blanket gate for the manual single-worker boundary; no memory-only fresh-work distinction. Exact supervisor interface, catalog visibility and 2,000 ms setup/cleanup fit need approval. Unprovable quiescence stays closed. No new schema/ADR is assumed; broader liveness or an external journal requires a separate architecture decision |
| D2: finite versus global incident authority    | Two-model, complete finite <=3 state holds; or separately designed broader durable policy/incident authority                                                                            | Keep finite only and fail closed outside it. Need precise exhaustive census/query and future-state exclusion policy accepted before calling confirmation/reuse authority complete                                                                                                                                                                      |
| D3: receipt-specific final driver guard        | Immutable phase/statement-scoped owner permit with captured monotonic deadline; or a reviewed equivalently strong guarded dispatch mechanism                                            | Extend existing owner/driver minimally. No callback-only check, raw driver access, caller-mutable guard or runtime budget increase. Exact trusted interface and tests still need design closure                                                                                                                                                        |
| D4: branch-aware preplanned terminal admission | Explicit one-way skip of unused success slots to a pre-reserved terminal slot; reserve multiple branch positions within phase caps; or stop and use a later independent hold invocation | Prefer a narrowly reviewed immutable branch plan/one-way skip, never productive reopening after uncertainty. Existing sequential owner cannot execute arbitrary terminal planIndex. Without this decision, report/defer; a known uncovered incident cannot be treated as safely persisted                                                              |
| D5: full SQL/time/CPU and acceptance gate      | Separate ACQUIRE/RECOVER/REUSE/HOLD; or further consolidation supported by measurement                                                                                                  | Revised 87/59/10/21 are estimates, combined 106 rejected. G, explicit U READ ONLY setup and cooldown are counted; actual adapter SQL, quiescence visibility, complete incident proof, worst CPU/payload and restart evidence remain gates                                                                                                              |
| D6: PR sequence                                | One complete internal protocol PR; optional pure/read-only foundation then complete protocol                                                                                            | Optional foundation only when it reduces review size. Essential writers and read/recovery exclusions land together                                                                                                                                                                                                                                     |
| D7: authoritative read boundary                | Dedicated READ COMMITTED/READ ONLY U with exactly one domain SELECT; or a separately proved equivalent statement-fresh mechanism                                                        | Select U with B_read at actual projection snapshot acquisition. Approve fixed driver sequence, six productive/ten reserved count, complete veto coverage and setup-to-projection hold test. Existing B2C-A remains unchanged; no schema or accepted-ADR change needed                                                                                  |

These choices do not amend accepted ADRs or approve production assurance. Any
required change to B0 semantics, existing content-addressed policy, model count or
incident scope must be stated and separately reviewed before implementation.
The mandatory blanket startup gate, bounded deferral without clearance and finite
incident restrictions avoid pretending unavailable authority exists. No baseline
operator currently enforces G, U or the proposed cooldown transition. These are
proposed mechanisms awaiting approval and proof, not automatic recovery or
production-operability claims.

## 14. Explicit GO/NO-GO and documentation report

**GO: focused review of these corrections and pending D1–D7.**
**NO-GO: B2C-B implementation until separate design approval and implementation
authorization.** The full mutation protocol also needs measured guarded resource
and authorized PostgreSQL/restart/durability acceptance. In particular, final
dispatch expiry, terminal admission, finite incident authority, blanket startup
clearance and the new U snapshot boundary are not supplied by existing preparation.

### PR #33 correction record

The two P1 findings require approval of additional **internal** admission/read
mechanisms, not a current schema change or amendment to accepted ADRs. The selected
startup gate deliberately strengthens B0's already required quiescent manual
window; an external durable journal remains an explicitly unapproved alternative.
U preserves B0's single consistent fresh read while leaving SERIALIZABLE mutation
and historical preparation contracts intact. The P2 deadline writer completes
the existing B0 cooldown policy without changing its assurance identity.

Re-evaluated invariants: I10 adds startup clearance after total context loss;
I13 defines projection-time B_read and separates U from B2C-A; I14 counts G/U and
defines the monotonic F cooldown. I05–I09/I11 retain durable three-pass allocation,
state locks/fences, pending/confirmed separation, original contributors and all
eight atomic recovery scenarios. I01–I04/I12/I15–I16 retain identity, assurance,
immutable evidence, finite incidents, ingestion/public boundaries and separately
authorized fault proof. No other B0 decision is relaxed.

No persistence code, schema, migration, accepted ADR, Skill, repository instruction,
canonical ingestion behavior, RPC, public capability or infrastructure changes.
No database was selected or contacted. No fault test or staging/production
operation was performed. Initial design authoring made no commit, push, PR or
merge. The subsequent delivery authorization permits committing these three
documentation files, pushing this branch and opening a Draft PR for architecture
review; it does not authorize implementation or automatic merge.

Original PR file inventory:

| Exact path                                            | Change type | What changed and why                                                                                                                                                      |
| ----------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/architecture/MP-007B2C-B-PERSISTENCE-DESIGN.md` | Added       | Proposed protocol, invariant mapping, explicit authority/liveness blockers, exact arithmetic profiles, acceptance matrix and review sequence for separate design approval |
| `tasks/MP-007.md`                                     | Modified    | Add a current proposed-design pointer and pending-approval status; preserve historical delivery/test records                                                              |
| `tasks/NEXT.md`                                       | Modified    | Link the proposed design and name the remaining review action without authorizing implementation                                                                          |

Retained original-head documentation validation: changed-file Prettier passed for all three
files; all 51 local relative links and heading/explicit anchors in those files
resolved; `git diff --check` passed. A read-only documentation arithmetic check
confirmed C/O/F/R/H productive counts of 20/23/17/17/17, reservations of 86/58/105
and all fourteen required numbered sections/eight E-cases. Final diff/status
contained only the three reported Markdown files, with no staged changes at that
pre-commit check. Those 86/58/105 counts predate G and are superseded estimates.
Correction validation must check current 87/59/106, U=10, HOLD=21, thirty planned
acceptance groups and seven pending decisions in addition to the preserved eight
E-cases and sixteen B0 mappings; actual results are reported with delivery.

Correction validation passed: formatting for all three changed files, all 51 local
links/anchors, whitespace/scope checks, SQL/phase/setup arithmetic, sixteen
invariant mappings, eight E-cases, thirty planned acceptance groups and seven
pending decisions. The unchanged measured-evidence table and historical task
suffixes were compared against the original PR head and preserved. These are
documentation checks, not runtime or acceptance-test measurements.

| Exact correction path                                 | Change type | What and why                                                                                                                                                            |
| ----------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/architecture/MP-007B2C-B-PERSISTENCE-DESIGN.md` | Modified    | Correct restart clearance, authoritative read snapshot and fenced cooldown; revise estimates, acceptance and pending decisions in response to all three PR #33 findings |
| `tasks/MP-007.md`                                     | Modified    | Update the current design-review pointer with the corrected mechanisms and estimated budgets; preserve historical delivery evidence                                     |
| `tasks/NEXT.md`                                       | Modified    | Identify focused re-review and current pending gates without authorizing implementation                                                                                 |

The general lint/typecheck/test/build pipeline, database tests and RPC proof
were not run locally: validation for this documentation-only delivery is limited
to documentation checks. Historical measured evidence is separate from design
arithmetic and future gates. PR updates may trigger existing repository CI;
its results must be reported separately from these local checks.
