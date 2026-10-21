# MP-007B0 — Minimal read-once metadata enrichment design

Status: **B0 READY — HISTORICAL OBSERVATION CONTRACT; MP-007B NO-GO**.

Date: 2026-10-17. Documentation only. This is a proposed implementation contract,
not an accepted ADR, executable runbook, adopted runtime baseline, or execution GO.
Market Pigeon remains memecoin-first and Robinhood-Chain-wide; Pons V2 is the first
adapter for this capability.

Current-status pointer (2026-10-21): the decisions and authorization gates below
record the 2026-10-17 design review. Subsequent B1, B2A and B2B-A completion and
remaining B2B-B/later gates are tracked in
[MP-007 current delivery status](../../tasks/MP-007.md#current-delivery-status--2026-10-21).
This pointer changes no architecture contract or execution authorization.

## 1. Assessment, authority and scope

The smallest defensible slice is persisted eligible launch evidence → exact token
runtime-family match → three metadata getters → immutable PostgreSQL observation.
The user-selected metadata policy replaces physical COMMIT-before-deadline with
historical observations, reconciled persistence and serialized generation fencing.
This is an explicit change to the earlier B0 proposal, not a weakening of canonical
launch verification or a claim that PostgreSQL timeouts bound COMMIT. Ordinary
PostgreSQL 16 primitives support the ordering contract in section 6. Implementation,
target-capability validation and staging authorization remain separate. This adds no
live ingestion, reconciliation, distributed admission or public read path.

Authority, in order:

- [ADR-003](ADR-003-UNTRUSTED-ONCHAIN-DATA.md) and
  [ADR-004](ADR-004-OBSERVABILITY-AND-COST-CONTROLS.md) govern security and operations.
- [MP-007A.1 research and closure](../research/MP-007A.1-RUNTIME-FAMILY-AND-METADATA.md)
  establish research GO for one exact runtime family and effectively write-once
  metadata, including source-confirmed social ordering. They do not approve a worker.
- [MP-003](../../tasks/MP-003.md), [MP-007](../../tasks/MP-007.md),
  [MP-OPT-001](MP-OPT-001-DATA-FRESHNESS.md) and the
  [current schema](../../packages/db/prisma/schema.prisma) constrain reuse.
- The supplied draft is review input only. Its vague `complete`, observation
  uniqueness, continuity and retry language is replaced by the decisions here.

| Decision level                              | Current result                                                      |
| ------------------------------------------- | ------------------------------------------------------------------- |
| Runtime-family/mutability research          | Scoped GO from MP-007A.1; no general ERC-20/Pons approval           |
| Architecture/design readiness               | B0 READY under the explicit historical-observation reuse contract   |
| MP-007B1/B2/B3 implementation               | NO-GO; each slice needs explicit documented selection/authorization |
| Migration or staging RPC/database execution | NO-GO; separate concrete operator plan and permission               |
| MP-007C presentation                        | Deferred; separate review and authorization                         |
| Unattended or product production execution  | NO-GO; later stage controls and authorization absent                |

### Ranked risks and disposition

| Severity | Risk                                                                    | Decision / remaining gate                                                                                            |
| -------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Critical | Research evidence silently becomes executable trust or authorization    | B1 pins reviewed bytes/identities offline; all execution stays NO-GO                                                 |
| High     | Old canonical-at-verification flags are treated as current canonicality | Bracket launch, observation and reused partial anchors; detection only; section 4                                    |
| High     | Ambiguity, stale generation or unknown outcome permits unsafe reuse     | Same-row serialized fencing, pending observations, committed confirmation and fresh persisted read vetoes; section 6 |
| High     | Malformed combined ABI permits misattributed sibling values             | Prove whole byte layout first; field isolation only afterward; section 5                                             |
| High     | Incomplete plan, nested retries or manual crash recovery amplifies cost | One retry layer, persistent acquisition count, full-plan admission; section 7                                        |
| Medium   | Partial snapshots suppress missing fields or repeat successful getters  | Nine field dispositions, bounded history resolution, no synthetic single-block merge                                 |
| Medium   | URL references or declarations gain unintended trust                    | Inert references; no fetch, media execution or ownership claim                                                       |
| Medium   | Manual staging assumptions are reused for live/multiple writers         | Explicit quiescent operator window and single worker; later coordination is deferred                                 |

The pure B1 descriptor/matcher can receive its own authorization review.
B0 readiness does not approve B1/B2/B3 implementation, a migration or RPC execution.
Descriptor acceptance, implementation/security checks, migration review and
measured staging results remain gates. Historical
runtime/ABI caveats in MP-007 and MP-OPT-001 describe their earlier evidence state;
the dated MP-007A.1 closure supersedes only that scoped research uncertainty.

## 2. Eligibility and minimum existing data

An operator supplies 1–3 distinct normalized assets, not an unbounded selection
query. Initial staging candidates must come from the reviewed sample. The existing
25-token sample is an outer candidate universe, not permission for a 25-token run.
Resolve interpretations across the eligible set for each requested asset **before**
applying work-state filters or selecting a preferred processing version. Zero
matches is ineligible; multiple eligible launch interpretations is ambiguous even
if their values agree. Never choose newest, `DISTINCT` them away, or use a snapshot
to conceal ambiguity. Unsupported records do not become eligible by association.

Use an operator/indexer query boundary; do not import Next.js `server-only` modules.
Reuse the reviewed predicate and negative fixtures from
[Discovery](../../apps/web/lib/discovery/discovery.server.ts), then strengthen it:

1. `Asset`: ID, chain 4663 and viem-normalized nonzero token address. Query by
   canonical `(chainId, tokenAddress)` with representation-consistent identity;
   detect case-equivalent duplicate assets as ambiguity, not separate work.
2. `PonsV2LaunchFact`: ID, token asset, source deployment, processing outcome,
   nonzero deployer/curve, quote kind/raw pair/quote asset and all version fields.
   Verify native zero sentinel vs nonzero ERC-20 quote semantics without creating
   an asset for zero. Quote relationships remain eligibility checks, not metadata.
3. `ProcessingOutcome` and `RawLogEvidence`: verified disposition, raw evidence ID,
   `canonical_at_verification`, chain, block number/hash, transaction hash,
   log index and exact factory emitter. Validate complete immutable provenance,
   nonnegative/lossless numbers and hash/address shapes. Orphaned evidence fails.
4. `SourceDeployment`, `ProcessingIdentity`, `AbiFragmentSet`: join IDs consistently;
   compare **all** descriptor/fingerprint, adapter, verification, finality,
   normalization, derivation and ABI content/version inputs with the reviewed
   ingestion descriptor. `liveVerified` or an ABI version string alone is
   insufficient. Preserve factory runtime/block/proxy provenance. The ingestion
   adapter `mp-003a-1` and source adapter `mp-002a-1` are distinct identities.
5. `CheckpointStream`: conservatively reject a blocked stream of the selected
   deployment/processing identity whose finite range covers the launch. This is
   an incident veto, not an invented fact-to-stream FK; current outcomes are not
   owned by a unique run/stream. Reject inconsistent/incomplete descriptor joins.
6. Reuse verified event/factory/curve relationships from this immutable outcome.
   Revalidate launch block hash for a new acquisition; do not replay `getLogs`,
   factory membership, curve or quote getters. Missing/unreviewed relationship
   evidence makes the candidate ineligible; do not repair it inside enrichment.

An eligibility receipt contains these IDs, the processing fingerprint, expected
token/deployer/curve/factory and launch coordinates. Content/descriptor equality
must be rechecked before commit, not trusted from a stale application object.
Full raw log JSON, full source code and arbitrary upstream metadata are not
candidate-query payloads. They remain referenced by existing immutable evidence.

The existing schema proves historical launch relationships, not current factory
membership or an always-canonical launch. No new factory runtime check is required
to read a token that independently matches this direct, non-upgradeable family;
the design makes no claim about current factory behavior. Future integrations
requiring current factory authority must budget and review that separately.

## 3. Exact runtime-family assurance

B1 proposes an immutable, bundled adapter descriptor with:

- ID `pons-v2-launcher-token-family-v1`, chain 4663, required factory
  `0x7eD598BcEf8bd9Edd8C97A195C6d13f40801EC7e` and a descriptor content hash;
- R1's exact 3,248-byte zero-immutable compiler template, including CBOR;
  keccak256 `0xfaa55f9f9b0db66181468400d0609ed9b9499520e5c0dbb04561042781ef391f`;
- compiler/source/settings and evidence-manifest references/hashes, original
  specimen hashes and block evidence, mutation-analysis version and limitations;
- four 32-byte compiler-confirmed entries: deployer at 379 and 529, curve at 1094,
  launchFactory at 1357; exactly 128 immutable and 3,120 non-immutable bytes;
- exact metadata ABI signatures/tuple order/content hash and per-field
  `effective_write_once` assurance under a versioned analysis/policy identity.

Offsets are zero-based. At observation block B, one `eth_getCode` must return
well-formed nonempty bytes of exactly 3,248 bytes. Patch a copy of the bundled
template using **independently verified persisted** expected relationship values,
with 12 leading zero bytes per address word. Compare every observed byte against
that expected buffer. Both deployer copies and all padding bytes must agree.
Preserve keccak256 of the original full observed runtime, not just a masked hash.
Unknown differences, length changes and CBOR changes reject the token before calls.

No template download, learning, fuzzy match, trailer exclusion, candidate-derived
relationships or dynamic baseline promotion is allowed. R2's differently
recompiled CBOR is not an approved template. No proxy lookup is needed **after**
exact matching of this direct-runtime family; unknown/proxy code is unsupported.
The matcher proves this family and relationships, not constructor-history or local
compiler reproduction. Those MP-007A.1 limitations must remain visible.

Metadata uses its own immutable assurance descriptor, separate from the existing
ingestion `ProcessingIdentity`/`AbiFragmentSet`. Its content-addressed identity
includes runtime descriptor, metadata ABI, matcher/decoder versions, field and
trust policy, canonicality/finality policy and snapshot schema version. Persist
the bounded canonical descriptor payload alongside its fingerprint in work state;
an existing fingerprint with conflicting contents fails closed. Source provenance
is obtained through the eligibility outcome, not copied into this descriptor.

## 4. Observation block and detection-only canonicality

One run is one homogeneous, serial batch and one provider. Before RPC, validate
configuration, claim work and admit the whole finite plan. No work means zero RPC.
For a new acquisition:

1. Read `eth_chainId` once and `eth_blockNumber` once, yielding startup height H.
   Use the existing reviewed policy from
   [chain configuration](../../packages/chain/src/robinhoodChain.ts): B = H − 20.
   Require nonnegative B and every included launch ≤ B. Insufficient confirmation
   defers the token; never silently substitute `latest`. Persist policy/version,
   confirmation depth, H and B/hash as observation assurance.
2. Read opening `eth_getBlockByNumber(height, false)` headers for B, every unique
   launch height L and every historical snapshot height R contributing a retained
   disposition, including terminal or retryable failures. `not_requested` creates
   no independent observation. Deduplicate identical
   heights within a phase. Require requested number, well-formed hash, parent hash
   and state root; compare launch/prior-observation hashes with persisted values.
   One height with conflicting expected hashes is an immediate canonicality hold.
3. For each token, read code then the unresolved getters with the **numeric B**
   parameter on every call. The first acquisition reads all three getters.
   Never mix latest/pending or blocks. Historical-state unavailability stops the
   acquisition; no latest or provider fallback. No extra archive preflight call:
   the actual bounded code/call operation supplies that capability check.
4. After all reads, freshly re-read every launch and reused observation header,
   then B last. Compare every opening/closing/expected hash. Closing reads cannot
   be satisfied from opening cache. Cache sharing applies only inside each phase
   of this one bounded batch. Any mismatch blocks the entire uncommitted batch.
5. Admit Tobs only while its closing receipt is at most five seconds old and its
   current claim/lease/generation is valid. Repeat the local guard before final
   DML dispatch and the DB-clock ownership checks at statement execution.
   Use the earliest closing-header dispatch as the conservative receipt
   origin; provider delay counts. Recheck eligibility and all contributing
   dispositions. Pool wait/SQL and a finite client completion window consume the
   original work budget. RPC age uses the controller's monotonic clock; lease
   admission uses DB time. Do not compare them as one absolute server deadline.
   These are pre-transaction/pre-COMMIT admission checks,
   not proof of timely durability. Failure before COMMIT aborts; an unknown COMMIT
   stops further work until reconciliation. A late valid Tobs stores pending
   historical evidence only. Reuse requires Tconfirm and the read predicate in
   section 6. No new header phase or automatic SQL/RPC replay is introduced.

These are **single-provider bracketed canonical-at-observation checks**. Equal
headers at distant heights do not constitute a parent-by-parent ancestry proof;
there is no ancestry scan. Numeric block pinning plus brackets also cannot prove
that a provider never switched forks between calls or that no reorg occurs after
the closing check. The same limitation exists in finite MP-003A verification.
Do not claim cryptographic current canonicality or stronger hash-addressed state
assurance. EIP-1898 support is not assumed or silently probed; a stronger policy
would require its own evidence and reviewed cost/compatibility decision.

On hash mismatch: discard all new batch snapshots, record a bounded enrichment
`CANONICALITY_MISMATCH` hold for claimed work, stop the run and require operator
review. No retry interprets a changed hash as a transient timeout. On unresolved
required header, chain, or runtime-assurance failure: no snapshot commit for work
whose required assurance is missing; a shared guard failure rejects the batch.
A getter-only transient failure may be recorded as unavailable alongside successful
siblings only if runtime assurance and all closing guards still complete inside
the admitted plan. Mark retryable only if explicitly classified transient.
Never alter ingestion facts, raw evidence, checkpoints,
quarantine or canonical anchors. Previously stored observations remain immutable
history; an affected enrichment state is blocked and excluded from reuse.
An orphaned, missing or conflicting contributing historical anchor prevents
resolution and new persistence, including transitions based on terminal failures.
Unestablished historical canonicality requires explicit review/recovery; do not
silently drop a terminal disposition and then declare the state settled.

No continuous reorg watcher is introduced. Complete snapshots skip routine RPC
based on persisted eligibility, assurance and absence of known invalidation; this
does **not** freshly establish present canonicality. Explicit audits/recovery can
revalidate them. MP-007C must preserve observation-time language and known-incident
exclusion. Future automatic repair belongs to separately approved MP-003B and
must atomically include affected enrichment validity with all ADR-004 chain state;
partial rewinds or metadata-only canonical repair are forbidden.

## 5. Calls, byte validation and field semantics

The exact successful first-acquisition contract plan at B is:

```text
eth_getCode(token, B)
eth_call(name(), token, B)
eth_call(symbol(), token, B)
eth_call(getTokenInfo(), token, B)
```

The minimal metadata ABI is:

```text
function name() view returns (string)
function symbol() view returns (string)
function getTokenInfo() view returns (address tokenDeployer, string tokenLogo, string tokenDescription, (string twitter, string telegram, string discord, string website, string farcaster) tokenSocials)
```

There are nine string observations: name, symbol, description, logoReference and
five individually labelled socials. `tokenDeployer` is a required relationship
check against the eligibility receipt, not creator metadata or another identity.
Prove the entire combined ABI structure, including address-word padding, before
interpreting its deployer. Use the following single policy for this pass; every
permitted retention is also conditional on the confirmed historical-persistence protocol in
section 6. A token-local hold need not stop unrelated tokens, but descriptor-wide
failures stop the run and discard the uncommitted batch.

| Response class                                                                                                 | New observations allowed in an otherwise authorized persistence path                                                                                | State / recovery                                                                                                                                    |
| -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Structurally malformed `getTokenInfo()` (offsets, tuple, address padding, noncanonical encoding)               | None from the combined getter; independent valid name/symbol may survive only with runtime, provenance, all canonicality and persistence assurances | Combined fields terminal `invalid`; `settled_partial` only when no retryable fields remain; no fallback getters                                     |
| Structurally valid combined ABI with zero or unexpected nonzero `tokenDeployer`                                | Reject **all** newly acquired metadata for that token in this pass, including independent name/symbol                                               | Relationship/source-assurance contradiction: `blocked`, explicit review; no new snapshot for that token                                             |
| Structurally valid combined ABI and expected nonzero deployer, but invalid UTF-8/length/text policy in a field | Preserve independently valid combined siblings and name/symbol; mark only the bad field invalid                                                     | Partial/settled according to remaining retryable fields; preserve source social labels                                                              |
| Provider/envelope/hex failure, response limit, archive denial or transport error                               | Never reinterpret it as a creator declaration, ABI field value or deployer contradiction; only separately assured observations can be considered    | Stable provider/transport classification; only explicit transient failures retry, within the same caps; missing required guards prevent persistence |

Address padding failure is structural and does **not** establish a contradictory
deployer. A canonically encoded zero address is structurally valid but violates
the verified relationship. Prior immutable snapshots survive a contradiction as
history; block their use in this state's resolution pending review. Neither case
rewrites canonical launch facts, infers a creator identity or verifies URL ownership.

Within the provider/transport row, exhausted **transient getter** failures may
produce retryable `unavailable` beside successful independent observations only
when runtime and every required guard succeed. Malformed envelopes/raw hex,
streamed response overflow or unsupported content encoding stop the run without
new batch snapshots. Archive-state denial blocks the affected acquisition without
a new token snapshot. These provider failures cannot become terminal creator-field
`invalid` results or cause `settled_partial`; unknown deterministic provider errors
require review. The smaller metadata-return/ABI policy cap remains a separate
getter-validation rule, not the streamed transport cap.

### Two-stage decoder decision

Do not call the proof's all-or-nothing `decodeMetadata()` and label it production
assurance. Reuse its defensive concepts; B3 needs separately tested decoding:

1. Enforce streamed envelope cap, exact JSON-RPC ID/version/result/error shape,
   hex byte syntax and ≤16,384 decoded return bytes before inspecting ABI. Check
   all bounded integer lengths/offsets before allocation or conversion. Prove
   canonical tuple heads/tails, nesting, sequential offsets, non-overlap, complete
   bounds, zero padding and absence of gaps/trailing bytes. Reconstruct/compare
   canonical encoding at the **byte-slice** level before string decoding, so
   invalid UTF-8 cannot be repaired by a library decoder. Exact address-word
   encoding is part of this proof. Invalid structure rejects the whole getter;
   none of its apparent strings is salvaged. Independent name/symbol retention
   follows the response-class table above and requires all its assurances; runtime
   equality alone is insufficient. After structural success, validate deployer
   equality before accepting any of this pass's metadata for the token.
2. Only with proven independent slices: validate each field separately using fatal
   UTF-8 decoding, preserving BOM rather than silently stripping it; never use
   replacement characters. Apply UTF-8 byte limits below. Invalid UTF-8, field
   oversize or prohibited control characters reject that field only. An invalid
   optional field cannot discard a structurally valid sibling or a canonical launch.

| Field                | Maximum UTF-8 bytes | Accepted meaning                                                                    |
| -------------------- | ------------------: | ----------------------------------------------------------------------------------- |
| name                 |                 128 | Creator-declared plain text; never asset identity                                   |
| symbol               |                  64 | Creator-declared plain text; never a unique ticker                                  |
| description          |               2,048 | Plain text; LF/TAB allowed; no HTML interpretation                                  |
| logoReference        |               1,024 | Inert creator reference, not fetched or rendered media                              |
| Each social position |               1,024 | Inert creator value in source order: twitter, telegram, discord, website, farcaster |

These retain MP-007A's conservative application-limit suggestions: the protocol
itself imposes no string cap, and observed sample values fit well below them.
All fields at these maxima fit the combined return cap with canonical ABI overhead.
An oversized full return is still rejected before field isolation and never
triggers individual getter fallback.
Reject NUL, C0/C1 controls (except LF/TAB in description), and Unicode bidi-control
code points as field-policy invalid. Preserve accepted Unicode exactly; record
bounded flags for normalization differences, format/invisible characters and
non-ASCII. No normalization/trimming silently replaces the observed value. These
flags do not prove impersonation or external ownership. Invalid bytes are not
stored as PostgreSQL text: retain only bounded reason, length and hashes where
available. No raw provider body or unsafe string appears in logs.

For v1, references are stored as inert text without URL acceptance claims. Even
`javascript:`, `data:`, SVG, local/private hosts or unusual schemes cannot become
href/src, fetch targets, filenames or imports. Empty reference is an explicit
declaration, not unavailability. Future clickable links/media need MP-007C policy;
no privileged URL fetching is authorized by any field status.

| Field status    | Stored value                                    | Recovery / meaning                                                        |
| --------------- | ----------------------------------------------- | ------------------------------------------------------------------------- |
| `valid`         | Exact bounded string                            | Successful acquisition; no routine refresh                                |
| `empty`         | Exact empty string                              | Successful acquisition; do not retry as missing                           |
| `invalid`       | Null + stable reason/hash/length when available | Settled deterministic field/getter validation failure                     |
| `unavailable`   | Null + stable reason and retryability           | Revert is terminal; exhausted transient failure can allow manual recovery |
| `not_requested` | Null + prior-success or plan reason             | No observation of this field in this pass; never a successful empty value |

Structural failure marks all fields of that getter invalid with one shared getter
reason; a deterministic revert marks them terminal-unavailable. Envelope/hex,
response-size, encoding or header failures are provider/transport failures, not
creator declarations. They cannot manufacture invalid metadata. Only explicit
transient transport/429/timeout failures retry in v1; deterministic ABI, UTF-8,
source, state and canonicality failures do not. This is a separate enrichment
policy, not a change to MP-003A's malformed-provider-result handling.

## 6. Historical-observation persistence and reuse contract

**Metadata policy decision: `metadata-historical-observation-v1`.** This explicitly
replaces the former durable-before-D requirement. A snapshot says what was observed
at B/hash under its recorded launch/runtime/ABI/validation policy. It does not
assert perpetual current canonicality, current factory authority or physical
COMMIT before a wall-clock deadline. This follows MP-003A's historical
`canonical_at_verification` interpretation without changing its ingestion behavior.

A delayed COMMIT of correctly fenced historical evidence is not itself a failed
observation. A missing guard, invalid assurance, unknown persistence outcome,
relationship contradiction or known orphan is different and cannot authorize
reuse. Metadata remains non-authoritative creator-declared evidence, separate
from canonical launch facts, outcomes, checkpoints and quarantine. No launch
verification invariant or canonical-ingestion recovery rule is changed.

### Models, keys and immutable evidence

Two additive model proposals; no schema implementation or migrations in B0:

| Model                     | Proposed fields and relationships                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MetadataEnrichmentState` | Asset FK; eligibility ProcessingOutcome FK; immutable complete metadata assurance ID/payload; fixed capability; operation key; acquisition count and active/pending ordinal; phase; resolution status; owner run UUID, claim generation, revision, DB-clock lease; confirmed-through ordinal and confirming generation; known invalidation/hold reason; bounded counters/summary and timestamps |
| `TokenMetadataSnapshot`   | State FK; acquisition ordinal; producing claim generation/run; B/hash and H/finality; acquisition/header timestamps and successful closing receipt; original full runtime hash; three getter records; nine bounded field observations/statuses/byte hashes/reasons; versioned content hash and static provider alias                                                                            |

Source deployment, raw evidence, ingestion processing identity/ABI and specific
launch fact follow the eligibility outcome's existing FK chain. Asset stays
explicit because generic ProcessingOutcome has no asset identity by itself; every
write checks it against the adapter-resolved token asset. Do not duplicate source
columns or put metadata in Asset/PonsV2LaunchFact. The assurance payload includes
this new metadata reuse policy and pre-DML guard semantics, so observations cannot
silently acquire the new assurance identity by changing a version string.

- Asset uniqueness remains `(chainId, tokenAddress)`.
- State unique `(assetId, eligibilityOutcomeId, assuranceId, operationKey)`;
  normal operation key `initial-v1`, fixed metadata capability.
- Snapshot unique `(stateId, acquisitionOrdinal)`. Allocate ordinals durably before
  RPC, at most three ordinary passes including crashes. Equal-key replay compares
  the full immutable payload; disagreement is `METADATA_SNAPSHOT_CONFLICT`.
- B/hash and content hash are not unique: partial acquisitions/audits retain
  distinct provenance. Explicit audits require a separately authorized operation
  key; normal starts cannot manufacture new keys to bypass deduplication.
- FK deletion is restrictive. State's asset/outcome/assurance/operation identity
  and snapshot content never change. Exclusion and confirmation live in state;
  supersession never deletes or rewrites observation history.

IDs are strings; heights/H use bounded PostgreSQL BIGINT/Prisma BigInt; ordinals
are bounded Int; generation/revision use lossless monotonic integers; times are
DateTime; hashes are normalized 32-byte hex. Field/getter JSON has fixed versioned
allowlisted shapes, status/value consistency, byte lengths and bounded reasons.
Use the existing field/return/serialized-size caps. Missing calls have no invented
return hash. Foreign keys are real relations, not arbitrary JSON IDs.

### State axes and field resolution

Separate mutable `phase` (`idle`, `claimed`, `observation_pending`, `blocked`) from
`resolutionStatus` (`pending`, `complete`, `settled_partial`, `retryable_partial`,
`retryable`). Initial phase is idle with no confirmed ordinal. A controller's
`outcome_unknown` diagnosis is not an assertion that a durable row has that value.

`complete` resolves all nine fields to valid/empty. `settled_partial` means all
remaining failures are terminal. With successful valid/empty fields and any
transient/unobserved unresolved field, resolution remains retryable-partial,
including mixed terminal/transient failures. With no successful fields and
nonterminal unresolved work it is retryable.
These statuses alone never authorize a read: phase and confirmed provenance must
also satisfy the persisted reuse predicate below. An active acquisition hides this
state's resolved metadata until reconciled; previous immutable snapshots survive.

`confirmingGeneration` identifies the latest valid confirmation **decision**, not
the generation that produced a snapshot. Tconfirm may advance it for new persisted
observations; empty-slot reconciliation may advance it for a revalidated, unchanged
prior confirmed set. Claim/reserve retains the prior confirmed-through ordinal,
confirming generation and resolution inputs while incrementing claim generation
and hiding reuse. This retained basis makes restoration possible; it is not reuse
authority while phase is claimed. No new state field/phase is needed. Bind this
transition to the versioned reconciliation/state-machine policy in the complete
assurance descriptor; never reinterpret a deployed identity silently.

Ordinary acquisition eligibility is separate from field semantics: it requires
fewer than three consumed passes, unresolved retryable/unobserved work, ordinary
eligibility/assurance/cooldown/resource admission and no pending mutation or hold.
At three consumed passes it is false even if `resolutionStatus` remains
`retryable_partial`. Do not change transient/unobserved fields into successes or
terminal failures, set phase blocked, clear confirmation, or introduce a reuse veto
merely because the acquisition ceiling was reached. Preserve reusable confirmed
values; report `acquisition_limit_reached` as an acquisition-admission reason only.

Resolve at most three snapshots. Every retained valid, empty, terminal invalid,
terminal unavailable or retryable disposition contributes its original snapshot
ID/B/hash. `not_requested` contributes no observation of its own. A new acquisition
revalidates **all** contributing historical anchors in both existing header phases,
within R <= 2; it never invents one newest block for a composite field view.
An absent/orphaned/conflicting required anchor blocks new resolution/commit.

Example: pass 1 has valid name, terminal-invalid description and transient symbol;
pass 2 obtains symbol but detects pass 1's orphaned block. Neither its name nor its
terminal description can make the state complete/settled. Keep history, block the
state and require explicit recovery. Previously settled failures cannot suppress
recovery using an orphaned observation.

Read only unresolved getters on a new pass, plus one fresh runtime read. Combined
getter siblings are unavoidable: compare already successful values and block a
write-once contradiction. Preserve the structural-vs-deployer policies in section 5. Valid/empty fields get no routine refresh; deterministic failures are settled
only after confirmed persistence and in the absence of known invalidation.

### Ownership, lock ordering and admission

One finite operator invocation/provider is guarded by an enrichment-wide session
advisory lock on a dedicated **direct** database connection, outside transactions.
Loss stops new RPC/SQL dispatch and triggers bounded outcome handling; it does not
prove an already dispatched COMMIT rolled back. Per-state fencing supplies data
correctness even when a later invocation acquires the global lock after a session
failure. No SQL transaction/row lock spans RPC, and no claim is renewed forever.

Every metadata state mutation uses a short SERIALIZABLE transaction, locks the
same state row with `SELECT ... FOR UPDATE` **before any snapshot/state DML**, and
checks owner, generation, revision, phase and ordinal against the expected receipt.
For batches, lock state IDs in one deterministic order. Every modifying path,
including claim, recovery adoption, confirmation, release, invalidation and
supersession, follows this rule. New state creation uses the unique key and then
locks the winning row; conflict is not permission to merge interpretations.

Use `clock_timestamp()` after lock acquisition for live-lease admission, not
transaction-start `now()`. Final conditional DML repeats the applicable owner,
generation, revision, phase, ordinal and live-lease checks; zero affected rows
roll back. Increment revision on every transition and generation on each new claim
or invalidating/superseding ownership change. No blind upsert/update, stale-object
save, counter reset or automatic retry after serialization/lock failure is allowed.
A transaction encountering a changed serializable snapshot aborts and defers.

**Lease meaning:** it admits guarded statements and takeover attempts, not an
absolute COMMIT cancellation deadline. After a valid fenced write, its row lock
remains until transaction end; nominal expiry during COMMIT cannot let a new
writer commit a higher generation ahead of it on that row. All later work must
obtain the lock and inspect the committed result. If a newer generation committed
first, an old writer's predicates fail (or SERIALIZABLE aborts). This explicitly
changes metadata's temporal contract; it does not assert timely physical COMMIT
or permit stale-generation writes to canonical ingestion tables.

### Persistence protocol and explicit transitions

The following are bounded per-batch transactions; no RPC occurs inside:

1. **Claim/reserve:** resolve exactly one eligible launch, create state lazily,
   lock/recheck it and admit a claim. Allocate the next ordinal, set claimed phase
   and a finite DB-clock lease of at most 215,000 ms (controller cap plus safety
   margin), without comparing an absolute DB timestamp to a monotonic clock. Complete
   state skips this step. Three consumed passes also skip ordinary acquisition
   without suppressing valid confirmed fields. Unknown prior work must follow reconciliation first.
   RPC starts only after this claim/reservation outcome is established.
2. **Acquire:** outside SQL, execute the existing shared opening/read/closing plan.
   No new RPC/header phase is introduced. Preserve its finite assurance receipt.
3. **Persist observation (Tobs):** lock/recheck all selected state rows and global
   eligibility/incident predicates; prove live claim and matching ordinal. Require
   the closing receipt no older than five seconds before transaction admission,
   after pool acquisition and before final DML dispatch on the controller's
   monotonic clock; the final SQL ownership predicate uses DB time. Insert
   immutable snapshots and atomically set
   `observation_pending` with their ordinal and intended field-resolution result.
   **Do not** advance confirmed-through ordinal or expose a reusable completion.
   If a fence fails before COMMIT, abort. A COMMIT already dispatched may finish
   later: this stores historical evidence only, and remains non-usable pending
   confirmation. Snapshot and pending state can never commit separately.
4. **Confirm known persistence (Tconfirm):** only after Tobs success is established,
   use a separate short transaction. Lock/reload state and the exact persisted
   snapshot payload; recheck complete assurance identities, unique eligibility,
   all recorded successful acquisition guards and all persisted known-invalidation
   vetoes. Require the current live claim, generation, revision, pending ordinal
   and no outstanding unresolved mutation. Advance confirmed-through ordinal,
   record confirming generation, set idle phase plus the computed resolution
   status, and clear owner/lease atomically. Confirmation does not assert a new
   chain observation and needs no fresh RPC or five-second acquisition guard.
   It authorizes only the recorded historical evidence. Its guarded statements
   still require live ownership; its COMMIT has the historical ordering semantics
   above. Do not insert unrelated observations or hide ambiguous interpretations.

Confirmed-through is a bounded watermark over the actual snapshots inspected by
Tconfirm, not permission for later backfill into old slots. An abandoned slot
stays consumed; an old transaction cannot insert into it later because every
insertion also needs matching current phase/ordinal/generation under the state
lock. Tconfirm compares all existing contributor dispositions, including failures,
and only advances after their immutable payloads and historical receipts match.

A delayed Tconfirm COMMIT does not recreate the abandoned deadline requirement:
its input observation was already committed and reconciled; every required
acquisition check is historical evidence. There is no requirement that this
confirmation become durable before the old RPC guard expires. A competing claim,
revocation or invalidation cannot overtake its locked state row. Confirmation that
serializes first may be reused until a later committed exclusion; one that
serializes after exclusion cannot pass its predicates. This is a transaction-order
argument, **not** a claim that locks/CAS/SERIALIZABLE prove wall-clock durability.

### Unknown outcomes, bounded reconciliation and restart

Stop a run's further acquisition on ambiguous claim/Tobs/Tconfirm outcome. No
blind new ordinal, RPC replay, lease-expiry shortcut or default-to-idle release.
A local missing acknowledgment is uncertainty to that controller, not an oracle
that a committed database row is uncertain to every independent reader.

A later explicit invocation may perform **one** bounded reconciliation transaction
for at most three states, before any new acquisition. It acquires the same row
locks with bounded wait and inspects fresh committed state, slot and immutable
payload. If an old transaction has already locked a row, wait only within the
budget; otherwise defer. Do not interpret a missing snapshot observed without
that synchronization as rollback. Under SERIALIZABLE, a concurrent change may
instead abort; no same-run retry loop.

- Committed pending snapshot, exact payload and valid assurance: Tobs outcome is
  established. An expired claim may be adopted under a new generation by the
  recovery transaction; it records the existing pending ordinal and original
  producing generation, allocates **no new acquisition** and performs no RPC.
  After that claim outcome is known, Tconfirm may confirm under the new generation.
  Original snapshot provenance is never relabelled. Adoption is forbidden on a
  known invalidation, conflict, revoked assurance or missing historical receipt.
- Committed idle state with matching confirming generation and confirmed ordinal:
  Tconfirm succeeded even if its acknowledgment/run summary was lost. Return the
  existing result; do not insert, promote again or reread metadata.
- No snapshot for the reserved ordinal while holding its state row: fence that
  slot and atomically revalidate/reconfirm the prior confirmed set as specified
  below. Closing the reservation without restoring valid prior confirmation would
  strand confirmed values behind a stale confirming generation. No new acquisition
  or optimistic restoration may precede the known reconciliation outcome.
- Still-running lock holder, unknown transaction status, inconsistent pointer,
  conflicting payload, source incident or failed reconciliation: keep the result
  non-usable, release no uncertain accounting, stop and require operator review.

### Atomic empty-slot reconciliation and prior-confirmation restoration

This is one restoration branch of the existing single bounded reconciliation
transaction, not a new acquisition or a second Tobs/Tconfirm cycle. It performs
no RPC. Let `a` be the abandoned reserved ordinal, `g`/`r` the locked current
generation/revision, `c` the retained prior confirmed-through ordinal and `f` its
retained confirming generation. For a restorable prior set, `0 < c < a <= 3`,
`f < g`, and the consumed acquisition count remains `a`; holes below c must already
be terminally fenced according to the existing watermark contract.

1. Acquire the same state-row lock and inspect its committed version under the
   established SERIALIZABLE/lock-wait limits. Require the exact claimed phase,
   reserved ordinal, old owner/lease, generation/revision and no pending snapshot
   pointer. A foreign **live** lease prevents takeover; an expired lease admits
   recovery, or the same owner may reconcile under its own live claim. No generic
   path may clear a blocked/invalidated/superseded state.
2. Establish absence while holding that lock: no snapshot exists at `(stateId, a)`
   and no inconsistent pointer/record contradicts it. An old Tobs that has passed
   its fenced mutation holds this same lock until transaction end: boundedly wait
   or defer; if it commits, use pending-snapshot reconciliation instead. If it has
   not yet acquired the lock, it has not been allowed to insert metadata and will
   be fenced by the generation change below. This establishes the absent **metadata
   effect** safely, not an assumption that an unknown database transaction aborted.
   Lock failure, serialization conflict or unresolved evidence authorizes nothing.
3. Revalidate the retained confirmation basis at/below c: its actual snapshots,
   producing identities, immutable payload/content hashes, complete launch and
   metadata assurance identities, required historical runtime/decoding/guard
   receipts, every contributing disposition and original field provenance. Resolve
   the fields again under the same policy and verify consistency with the retained
   confirmed inputs/status. Check unique eligible launch and **all persisted**
   source, anchor, revocation, invalidation and conflicting-generation vetoes.
   This is historical persisted revalidation, not a fresh chain read; terminal and
   retryable dispositions receive the same checks as valid/empty fields.
4. Make one atomic fenced restoration decision under that lock: advance generation
   to `g + 1` and revision to `r + 1`; permanently close reserved ordinal a; leave
   acquisition count/highest allocated ordinal unchanged at a; clear active/pending
   ordinal pointers; leave confirmed-through **exactly c**; set
   `confirmingGeneration = g + 1`; restore idle phase and the revalidated semantic
   resolution; clear owner and lease. Record a bounded restoration reason/run
   context in existing diagnostics. A final conditional transition must still
   match g, r, claimed phase, a, the expected owner/lease and allowed recovery
   admission at DB statement time, with no intervening veto. Zero affected rows or
   any error rolls back the whole transition. No snapshot is inserted, changed,
   relabelled or fabricated at a.

The recovery admission above is a narrowly scoped atomic takeover-and-confirmation:
it checks the old claim's permitted recovery condition and installs the successor
generation already idle/unclaimed in the same transaction. It does not require a
separate persisted claim/reservation, reset a counter, or perform an unfenced write
under an expired foreign owner. `confirmingGeneration` changes because a new
confirmation decision was made after revalidation; immutable producing generations,
snapshot IDs, original B/hash and field provenance remain unchanged.

An old transaction holding the row serializes first and must finish before absence
can be established. Otherwise this restoration serializes first and its new
generation/revision plus cleared active ordinal reject every delayed old insertion
or confirmation (or cause SERIALIZABLE abort). No later backfill into abandoned a
is permitted. The same proof applies if restoration COMMIT is delayed: the row lock
prevents takeover overtaking it; no physical COMMIT deadline is asserted.

If c/its prior confirmation is absent, ambiguous, inconsistent, unverifiable or
excluded by a known orphan/revoked assurance/incident, **do not** set a matching
confirming generation or restore reuse. A proven absent slot may still be fenced
and consumed without confirmation: clear active ownership/pointers, keep prior
immutable evidence and the watermark as history, and clear `confirmingGeneration`
to null. With no prior set, idle/unconfirmed plus the genuine pending/retryable
semantics permits only separately admitted future acquisition when count < 3;
known invalidity/ambiguity requires blocked state and explicit review. Failure to
establish absence or reconciliation outcome means no successful recovery at all.

If the restoration loses its acknowledgment, the controller stops. A fresh
authoritative read/locked reconciliation can establish the exact committed idle
state: unchanged a/c, restored field inputs, cleared ownership and matching new
generation/revision/confirmation. Return that existing result without another
generation increment, new ordinal or RPC. If the old claimed state is still
visible but restoration may be in flight, its row lock/outcome must first be
resolved; never repeat the transition blindly or assume absence from a timeout.
If a higher generation, new claim or invalidation is now committed, honor that
current state instead; a lost acknowledgment never authorizes replay of an obsolete
restoration receipt or reactivation of excluded evidence.
New acquisition requires established recovery outcome and separate normal admission.

At `a = 3`, this decision still restores eligible prior values and preserves
`retryable_partial` when unresolved fields are transient/unobserved. Ordinary
acquisition remains disabled; there is no pass four, counter refund, fabricated
terminal result or automatic new operation key. Any exceptional audit/new operation
continues to require the already defined explicit review and authorization.

A known transaction ID may aid diagnosis via `pg_xact_status()`, but retained row
identity/locking and exact comparison are the protocol, not an assumed transaction
status retention period. Unknown/NULL status is never itself success. Snapshot
existence proves neither current canonicality nor a physical commit deadline.
Use the verified target's synchronous durability semantics; asynchronous commit
or unsafe durability settings cannot be substituted to make acknowledgment fast.

### Persisted read-time reuse predicate

An operator/indexer skip decision and future MP-007C DTO resolver use one fresh
SQL statement/consistent persisted snapshot, with no page-triggered RPC. Separate
unguarded reads must not mix state generations and payloads. A field is reusable only
if all these predicates hold:

1. Canonical asset identity resolves to exactly one supported eligible launch
   interpretation, with the exact source, ingestion and metadata assurance
   identities; no blocked covering source stream or revoked policy applies.
2. State phase is idle; its owner/lease are clear; confirming generation equals
   current generation, whether confirmed by Tconfirm or the atomic revalidated
   empty-slot restoration above. Acquisition-budget exhaustion is not a reuse
   veto. Resolution is complete, settled-partial or retryable-partial
   as appropriate to the requested field. Claimed, pending, blocked, unconfirmed
   and superseded state is excluded, even if an old resolution flag says complete.
3. Every contributing snapshot exists at/below the confirmed-through ordinal with
   exact immutable identities, valid runtime assurance and successful required
   historical guard receipts. Runtime/relationship failure cannot masquerade as
   a field observation. A field's invalid/unavailable status is an attributable
   absence/error, never a successful value; it can contribute only to a confirmed
   partial disposition with its original provenance.
4. No persisted orphaned launch, invalidated metadata anchor, state hold,
   relationship contradiction, source incident, evidence revocation or conflicting
   generation excludes a contributor. A previously confirmed result is not immune
   to this veto. A retryable-partial field preserves its snapshot ID/B/hash.

Uncommitted Tconfirm remains invisible: readers see pending/claimed and exclude
it. Once its atomic idle/confirmation transition is visible on the authoritative
primary under verified durability settings, its committed outcome is established
for that reader even if the initiating client lost its acknowledgment. No third
publication transaction is needed. Conversely, stale replicas, cached `usable`
booleans, a controller's success message or a previous long-lived SQL snapshot
cannot establish this predicate. No unreviewed cache may bypass invalidation.

Invalidation/revocation/supersession is a monotonic veto under the same state lock:
increment generation/revision, set blocked and clear reuse authority without
editing snapshot content. A blocked operation cannot be reactivated by a generic
claim/confirmation; recovery needs an explicitly reviewed operation/new assurance.
Existing canonical source/evidence vetoes remain joined in the read query, even
before per-state metadata maintenance. Every persisted metadata-anchor incident
must exclude its affected states; bounded operator recovery identifies that finite
set. No watcher or partial canonical-chain rewind is implemented here.

Unknown reorgs, revocations or provider dishonesty cannot be detected by a persisted
read. Reuse is historical, single-provider canonical-at-acquisition evidence with
**no known invalidation**, not a claim of present chain canonicality. This limit
must remain in the DTO and must not become an MP-OPT-001 current-state assertion.
Here known means committed predicate inputs visible to the fresh database read.
A read can serialize before a concurrent invalidation; subsequent fresh reads
after that invalidation commits exclude it. This is not instantaneous revocation
of data already delivered to clients or an uncommitted operator-memory incident.
Likewise, before a new claim commits a reader can still see the preceding confirmed
idle state; it reuses only that historical result, never the new candidate. RPC
cannot start on that new claim until its committed outcome is established. Once
the claim is visible, claimed phase hides the state's metadata until resolution.

### Failure matrix and proof obligations

| Case                                         | Ordering and allowed outcome                                                                                                                                                                                           |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tobs COMMIT finishes after five-second guard | Allowed historical persistence if its guarded DML was valid; pending is non-usable until known outcome and confirmation. Missing/expired guard at its required DML check aborts.                                       |
| Lease expires during COMMIT                  | No new statements admitted under expired ownership. An already fenced transaction may finish; its row lock prevents a higher generation overtaking it. Pending requires adopted live ownership for later confirmation. |
| Second invocation attempts takeover          | Acquire the same row lock or boundedly defer. Re-read state; normal complete state skips; pending state is reconciled; eligible takeover increments generation. No lease-only overwrite.                               |
| Old/new transactions contend                 | Old lock first: old commits/aborts before new proceeds. New generation first: old CAS fails or serialization aborts. No stale overwrite/reactivation.                                                                  |
| Tobs acknowledgment lost                     | Controller stops; pending or absent state is reconciled under the lock before any new acquisition/promotion. Missing unlocked row is insufficient.                                                                     |
| Tconfirm acknowledgment lost                 | Before commit, readers exclude pending. Visible exact confirmed state establishes completion for a fresh authoritative read; retry returns it without another promotion.                                               |
| Confirmed observation later known orphaned   | Read-time source/anchor/state veto excludes it; invalidation blocks and increments generation, preserving all immutable content. No automatic chain repair.                                                            |
| Snapshot committed, local completion crashes | Pending is reconciled/confirmed or already confirmed state reused; summary/cleanup is not the source of truth. Same ordinal/key is never duplicated.                                                                   |
| Read during claimed/pending/unknown work     | Exclude that state. A committed confirmation is not globally uncertain solely because its former client lost an acknowledgment.                                                                                        |
| Commit/lock/serialization outcome unresolved | Stop within controller limits; leave non-usable pending work for a later bounded manual reconciliation. No automatic SQL/RPC replay.                                                                                   |

B2 must test the two lock orderings, expiry after final DML, delayed Tobs/Tconfirm,
acknowledgment loss, slot fencing without assuming abort, recovery adoption,
confirmed-through holes, stale generation, invalidation racing confirmation,
read predicates and atomic rollback against isolated PostgreSQL 16. These are
implementation acceptance gates, not claims that a wall-clock COMMIT bound was
proved. Direct data edits or nonparticipating metadata writers violate the
protocol and are outside the operator-controlled staging window.

### Required B2 empty-slot recovery scenarios

These are required isolated PostgreSQL acceptance tests for the future B2
implementation, not database activity or application tests performed by B0.
Every success assertion includes the fresh persisted reuse predicate, unchanged
snapshot hashes/IDs/producing generations/B/hash, monotonic counters and no RPC.

| Scenario                                                 | Required assertion                                                                                                                                                                                                                                                                                           |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Pass 1 confirms name/symbol; pass 2 crashes before Tobs  | With c=1, a=2 and a safely absent slot, the single recovery transition fences the claimed generation, restores idle confirmation in its successor generation and makes the prior fields reusable. Count stays 2, confirmed-through stays 1 and snapshot 2 does not exist.                                    |
| Pass 3 crashes before Tobs with earlier confirmed fields | Restore prior values with count 3 and unchanged confirmed-through; retain genuine `retryable_partial`/unresolved dispositions. Ordinary pass 4 is rejected before claim/reservation/RPC, without turning the ceiling into a metadata reuse veto.                                                             |
| Old Tobs still runs or its outcome is ambiguous          | An unlocked empty-slot read proves nothing. A lock holder is waited on only within bounds or deferred; its committed snapshot selects the pending branch. An old writer not past the shared lock can be fenced only by the synchronized atomic transition; never assert physical rollback.                   |
| Old worker inserts/confirms after restoration            | Old generation/revision/active-ordinal predicates fail or serialization aborts; no delayed snapshot at a and no overwrite of restored confirmation. Exercise both competing lock orders.                                                                                                                     |
| Previous contributing anchor is known orphaned           | Prior confirmation is not restored even if its old fields were valid; retain immutable history and block/exclude according to the persisted veto. Include a retained terminal-failure contributor.                                                                                                           |
| Prior metadata assurance is revoked                      | Identity/policy checks fail closed; no matching confirming generation is written and no prior values become reusable.                                                                                                                                                                                        |
| Restoration COMMIT acknowledgment is lost                | Before commit readers still exclude claimed state; after commit the exact idle confirmed result is independently established. Reconciliation does not increment again, allocate a slot or repeat RPC. Also test a subsequent invalidation/new generation: an obsolete recovery receipt cannot reactivate it. |
| No earlier confirmed snapshot exists                     | Fence/consume only a proven abandoned slot, with no fabricated snapshot, watermark advance or confirmation authority. No reusable success; remaining acquisition, if any, needs separate normal admission.                                                                                                   |

Restoration uses the existing one reconciliation transaction and its 4,000 ms
allocation, at most three states/nine prior snapshots and the existing global
transaction/SQL caps. Abort/defer if full revalidation does not fit. There is no
extra transaction, header phase, retry allowance or acquisition-counter reset.

### PostgreSQL/Neon assumptions and bounds

The local optional profile is PostgreSQL 16. Neon staging's exact server build,
role permissions and effective durability settings remain unverified; no DB was
contacted. A direct hostname alone does not pin a backend session: B2 must prove
the dedicated advisory-lock lifetime and actual ORM transaction connection
ownership. Netlify keeps its pooled runtime connection; it acquires no worker lock.

PostgreSQL row locks last until transaction end; SERIALIZABLE may reject a row
changed since transaction start. These support ordering, not a deadline. Primary
references: [row locking](https://www.postgresql.org/docs/16/explicit-locking.html#LOCKING-ROWS),
[isolation](https://www.postgresql.org/docs/16/transaction-iso.html),
[transaction status](https://www.postgresql.org/docs/16/functions-info.html#FUNCTIONS-PG-SNAPSHOT),
[durability settings](https://www.postgresql.org/docs/16/runtime-config-wal.html#GUC-SYNCHRONOUS-COMMIT),
[Neon pooling](https://neon.com/docs/connect/connection-pooling) and
[Neon durability architecture](https://neon.com/docs/introduction/architecture-overview).
Timeouts bound admission, interruptible SQL and client waiting. They do not
physically cancel every COMMIT/WAL/quorum wait. A server transaction may outlive
the finite controller; unknown outcomes stop dispatch and remain subject to the
bounded reconciliation protocol above. Do not turn this into an unattended poll.

Staging still requires an operator window without concurrent canonical ingestion,
recovery or direct fact edits. Check active ingestion leases before dispatch and
persistence and defer enrichment, without pausing ingestion. These checks alone
are not coordination with an uncooperative ingestion writer; later live operation
requires separately reviewed shared validity/reorg coordination. No source
processing identity, checkpoint, quarantine or canonical fact is modified here.

Indexes: existing Asset/outcome identities; the state unique key and
`(assetId, assuranceId)` history lookup; snapshot unique
`(stateId, acquisitionOrdinal)`. Candidate input <=3, history <=3 per state,
reconciliation <=3 states; no unbounded queue scan. B2 measures predicate plans
before adding speculative indexes. Read selection never hides ambiguity through
work-state filtering.

## 7. Full RPC plan, admission and limits

Let N ≤ 3 be acquired tokens, L ≤ N unique launch heights, R ≤ 2 distinct prior
observation heights contributing **any retained disposition**, and Gᵢ ≤ 3
unresolved getter calls per token. Include valid/empty, terminal invalid/unavailable
and retained retryable dispositions in R; `not_requested` adds no anchor itself.
A batch
with more than two prior heights is split/deferred **before dispatch**; a run
still executes only one batch. Overlapping heights may reduce actual calls.

| Method                       | Successful first acquisition, no retries |
| ---------------------------- | ---------------------------------------: |
| `eth_chainId`                |                                1 per run |
| `eth_blockNumber`            |                                1 per run |
| `eth_getBlockByNumber`       |     2 × (1 + L), opening + fresh closing |
| `eth_getCode`                |                                        N |
| `eth_call`                   |                                       3N |
| **Total logical operations** |                          **4 + 2L + 4N** |

For one token/L=1: **10** total, including 4 contract operations. For three
tokens/L=3: **22** total (1 chain, 1 head, 8 headers, 3 code, 9 calls).
Recovery plan: `4 + 2L + 2R + Σ(1 + Gᵢ)`, conservatively ≤26. No logs, receipt,
storage, standalone relationship, factory-code or URL requests are included or
permitted. Deduplicate within each header phase, never across opening/closing.

This corrects the definition of R, not the cap: mixed terminal/success histories
must fit the existing ≤2 historical-height allowance. If three tokens collectively
need more heights, select a smaller independent batch or defer before dispatch;
never omit an anchor, drop a disposition or start a second batch in this run.
There are no post-COMMIT header calls. Pending-outcome reconciliation and Tconfirm
use persisted historical receipts and known-invalidation state, not another chain
observation. A recovery-only invocation performs zero RPC. A subsequent actual
partial acquisition still revalidates every contributing anchor within R <= 2.

DB overhead compared with the original single snapshot/completion transaction:
normal acquisition now has claim/reserve, Tobs and Tconfirm (three short write
transactions, **one extra confirmation transaction**). Tconfirm loads at most three
states and nine existing snapshots, plus bounded eligibility/incident results.
One explicit reconciliation transaction may precede a later confirmation; it never
spins or creates an automatic SQL retry. Controller unknown outcomes stop the run.

Proposed local admission ceilings: at most six DB transaction attempts and 96 SQL
statement dispatches per invocation, including BEGIN/COMMIT/ROLLBACK, isolation/
timeout setup and cleanup. Ordinary SQL/pool wait/CPU share the existing 20,000 ms
reserve; terminal handling has the separate 5,000 ms reserve, not an extension.
Individual pool wait is at most 1,000 ms and short transaction/client windows at
most 5,000 ms, further reduced by remaining reserves and the Tobs admission guard.
Statement/lock timeouts are load controls inside the same remaining window. B2
must expand the actual Prisma/driver statement plan and instrument it; if it
cannot fit, defer/fail instead of silently raising these caps. Same-key SQL
reconciliation is permitted; replaying RPC or a failed transaction automatically
is not. Backend COMMIT may outlive client waiting; that costs an unresolved outcome,
not fresh budget or a successful invocation. No per-RPC DB telemetry table is added.

Conservative partition of the 20,000 ms ordinary reserve (unused portions are not
new retry allowances):

| Phase                             |                          Maximum client/pool/SQL/CPU allocation |
| --------------------------------- | --------------------------------------------------------------: |
| Claim/reserve                     |                                                        3,000 ms |
| Tobs                              | 4,000 ms, also limited by remaining acquisition admission guard |
| Tconfirm                          |                                                        4,000 ms |
| Optional single reconciliation    |                                                        4,000 ms |
| Setup/cleanup combined            |                                                        2,000 ms |
| Validation, mapping and other CPU |                                                        3,000 ms |
| Total ordinary reserve            |                                                       20,000 ms |

Each transaction divides its single window between pool wait and execution as
MP-003A does; never grant both the full window. The separate terminal reserve
does not add transaction/statement slots beyond the global caps. If those slots
are exhausted, report bounded sanitized failure without another DB attempt.

Proposed conservative fixed B3 profile, to be tested before authorization:

| Resource                                                 |                                                                  Ceiling |
| -------------------------------------------------------- | -----------------------------------------------------------------------: |
| Distinct requested/acquired tokens                       |                            3; first staging exercise should start with 1 |
| Batches / workers / providers / request concurrency      |                                                            1 / 1 / 1 / 1 |
| Logical operations                                       |                                  26; actual admitted plan may be smaller |
| Physical attempts                                        |                                            52; all methods/retries count |
| Retry layers / retries per operation                     |                                         1 / 1, explicitly transient only |
| Backoff including valid Retry-After                      |                                          ≤1,000 ms per retried operation |
| Active request total timeout                             |                                                                 2,900 ms |
| Total invocation duration                                | 210,000 ms controller/admission bound; no physical COMMIT-time guarantee |
| DB/CPU/success reserve / terminal reserve                |                                           20,000 / 5,000 ms within total |
| Streamed response body per attempt                       |                                    262,144 bytes, identity encoding only |
| Aggregate admitted response-body bytes                   |                                        13,631,488 (52 × 262,144; 13 MiB) |
| Metadata ABI return per getter                           |                                                             16,384 bytes |
| Runtime code accepted                                    |                                                      Exactly 3,248 bytes |
| Decoded accepted string total per snapshot               |     ≤8,384 UTF-8 bytes from field caps; combined return cap also applies |
| Serialized snapshot / assurance descriptor               |                                             131,072 / 65,536 UTF-8 bytes |
| Structured diagnostic event / aggregate output           |                                         4,096 / 65,536 bytes; ≤64 events |
| Log ranges / admitted logs / quarantine                  |                                                                0 / 0 / 0 |
| Ordinary acquisition passes per state across manual runs |                                              3, including crashed passes |

Worst serial network model is `52 × 2,900 + 26 × 1,000 = 176,800 ms`;
with reserves, 201,800 ms fits inside the 210,000 ms admission model. This arithmetic
does not bound backend COMMIT or guarantee that the closing phase fits the
five-second Tobs admission guard. Six closing headers alone have a conservative
`6 × (2 × 2,900 + 1,000) = 40,800 ms` ceiling; two have 13,600 ms. Slow cases
fail/defer before new Tobs DML, without an extra header phase. Historical reuse
does not require a physical-COMMIT bound. For an isolated recovery token
with L=1, R=2, G=3, the plan is ≤14 logical/28 physical attempts; shared control
cost is not charged anew per token in a batch. Per-token contract work is ≤4
logical/8 physical operations per pass; prior/launch-header attribution is
reported separately. Across three passes a getter has at most six physical
attempts, not unlimited new-run retries. These are admission bounds, not latency
or billing promises. Enforce byte limits while streaming; count all consumed
bytes and abort overflow before retaining/parsing an oversized body.

Deduct fixed persistence/CPU reserves before RPC planning. Admit only if the full
remaining plan, attempts, worst bytes and serial runtime fit. Before **each**
initial dispatch/retry consume an attempt and check all remaining limits,
ownership, cooldown and a full request timeout. The active completion deadline is
`min(workDeadline, requestStartedAt + 2,900 ms)`, itself within the total run
deadline. Abort transport/response on expiry. No `dispatchBy`, nested logical
retry, reset on retry, provider rotation, batching/multicall or library retry
multiplier. Valid Retry-After must fit the same original plan/deadline; larger
delays defer to a later explicitly invoked pass. Manual transient recovery has
a persisted ≥60-second cooldown; a timestamp never schedules execution.

Reject redirects/compression, malformed envelopes, oversized responses, unknown
methods and deterministic errors predictably. Exhaustion stops acquisition and
permits only fenced bounded failure persistence. Resume does not inherit an old
provider-response cache or claim. A request possibly dispatched remains counted
even if its response is lost.

`estimateResources()` and `decideCapabilityRead()` remain pure **advice** with
`admittedRpc: 0`. The executor must expand the complete control/recovery plan,
enforce dispatch locally and count actual attempts. These helpers provide no
atomic reservation, run lease, provider quota, persistent daily budget or GO.
CU estimate is `Σ(attempt bound per method × configured units per attempt)` with
an explicit rate-table version. No numeric CU/credit/USD claim is justified by
retained evidence. A requested CU ceiling without a matching rate table fails
configuration. Actual provider billing remains unknown until measured separately.

Emit sanitized aggregate method counts (logical vs physical), retry count,
bytes/max response, time, successes/empty/invalid/unavailable, dedupe skips,
claim/incident failures, estimated CU/version and per-success cost only when its
denominator and inputs exist. Include stable code, stage, retryability, run ID,
chain, source/deployment, ingestion and metadata identities, static provider alias
and bounded launch/observation range. No token strings, provider envelopes,
credentials, private RPC URL or per-RPC database rows. State may retain one bounded
last-run summary; exported structured run diagnostics supply aggregate history.

## 8. Freshness, exceptions and staging operations

All five field groups (name, symbol, description, logo, socials) are read once for
this family; all five social positions have individual acquisition status. Empty
is acquired. Invalid or deterministic-unavailable is settled only with valid
contributing anchors and established usable persistence, not retried forever.
An orphan-derived terminal disposition or uncertain commit cannot suppress recovery.
HOT/WARM/COLD cannot force a refresh or gate canonical ingestion. Unknown activity
is not COLD; no market-data source is created by this task.

Exceptions require an explicit finite operation and retain earlier observations:

- Reorg/known orphan or invalid evidence: block reuse, keep history, obtain
  separately authorized canonical recovery before reacquisition. Never silently
  switch eligible launch pointers in existing state.
- Policy/decoder correction: first ask whether retained bounded observations can
  be revalidated offline. Raw bytes for invalid/unavailable fields may not exist;
  new RPC then requires explicit approval. Changed semantics use a new assurance
  identity, not edits to historical descriptors.
- Newly approved runtime family: independent descriptor/security decision; no
  dynamic acceptance or mass enqueue. Existing complete compatible state stays
  read-once unless its assurance was invalidated.
- Operator audit: explicit bounded audit key/reason and authorization, with new
  observation provenance even if values match. It cannot become routine refresh.

Before any future database-affecting operator command follow
[STAGING.md](../operations/STAGING.md): deliberately identify the active target
without printing credentials; confirm Neon `market-pigeon-staging` direct
connection for operator work, preserve pooled Netlify runtime, inspect proposed
migration and recovery plan, and enforce the finite allowlist/limits. Never assume
Docker changes `.env` targeting. Local DB verification uses an explicitly isolated
PostgreSQL database, without requiring Docker or paid infrastructure. No staging
RPC/migration/DB access is authorized here. Stop/release the worker is the runtime
rollback; preserve additive snapshots/history, never delete canonical ingestion
records or automatically reverse a migration as cleanup.

Before unattended execution: separately authorize a persistent daily provider cap,
alerts/hard stop, circuit breaking and enrichment coordination with MP-003B live
ingestion/reorgs. Concurrent workers, provider fallback, compression, shared quota
admission and processing-version handover require MP-003C's atomic/load-tested
controls. They are not dormant implementation branches in B1–B3.

## 9. Implementation slices and verification gates

| Slice    | Small reviewable deliverable                                                                       | Dependencies / authorization                                                                               |
| -------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| MP-007B1 | Pure bundled runtime/ABI assurance descriptor and exact matcher; no IO or persistence              | Separate explicit B1 GO; reviewed MP-007A.1 evidence; pin template hash/offsets                            |
| MP-007B2 | Additive schema, eligibility, two-stage historical persistence, reconciliation and read predicates | Separate B2 GO; B1 accepted; schema/ORM/durability review and isolated PostgreSQL 16 ordering tests        |
| MP-007B3 | Strict two-stage decoder and finite operator worker                                                | Separate B3 GO; B1/B2 accepted; mocked verification, then separately authorized migration/staging exercise |
| MP-007C  | Server-only persisted DTO resolution and safe Discovery/X-Ray presentation                         | Separate product/security GO; preserve per-field observation provenance; no page-triggered RPC             |

B1 is the first proposed implementation PR and stays descriptor/matcher-only.
No worker stub, database dependency, scheduler or migration belongs in it. Before
any separately authorized implementation completes, run lint, typecheck, relevant
tests and build, plus affected formatting and diff checks.

Required offline acceptance cases:

- B1: exact retained specimens/relationships; every runtime byte mutation,
  CBOR/length/padding, inconsistent deployer copies, wrong expected addresses,
  unknown/proxy code and tampered template/descriptor all reject. No candidate
  value can seed the expected template. Preserve original runtime hashes.
- B2: zero/multiple/case-duplicate interpretations; every identity/version/ABI
  mismatch; missing or orphaned provenance; blocked covering streams; native zero
  sentinel; immutable conflict and equal replay; lazy creation; SQL parameterization;
  complete/settled skip; partial history; expired takeover and stale-writer fences.
  Verify pending/confirmed atomic transitions, both row-lock orderings,
  delayed Tobs/Tconfirm, expiry during COMMIT, lost acknowledgments, claimed/pending
  read exclusion, same-key recovery adoption, abandoned-slot fencing, confirmed
  watermark holes, monotonic invalidation and actual driver/statement caps.
  Include every required B2 empty-slot scenario in section 6, especially restored
  confirmation at the three-pass ceiling and unknown restoration outcomes.
  Run only against an explicitly authorized isolated local test database.
- B3: canonical ABI layout fuzz/negative fixtures, invalid UTF-8 in one proven
  sibling slice, oversized strings/returns, NUL/bidi/control, empty declarations,
  inert hostile URLs, mismatch deployer, deterministic revert vs transport error;
  no standalone getter fallback or URL access. Assert malformed structure salvages
  no combined sibling, while independent name/symbol may survive; canonically
  encoded zero/wrong deployer rejects all new token values; valid deployer permits
  isolated field failures. Earlier immutable snapshots remain history on a hold.
- B3 transport/canonicality: exact 10/22-call normal plans and ≤26-call recovery;
  phase-specific shared headers; wrong chain/height/hash; reorg before closing;
  all contributing prior anchors, including terminal/retryable failures;
  the two-pass orphaned-description example; missing/conflicting anchors and
  pre-dispatch R overflow; archive denial; no latest substitution; guard expiry;
  uncertain COMMIT/lease/session loss excluded from usable resolution;
  crash after reads/before commit;
  cooldown/three-pass ceiling; every attempt/byte/time/response/retry limit;
  in-flight abort and no secret/provider-body leakage. Tests must not run the live
  metadata proof or depend on RPC credentials.
- Staging later: approved direct DB target, reviewed additive migration, offline
  gates passing, explicit one-token allowlist/run plan with limits and operator
  window, archive behavior and bounded diagnostics reviewed. Repeat invocation
  should skip complete/settled work with zero RPC; staging is not production GO.

### Outstanding GO/NO-GO record

- [ ] Explicit separate written authorization for B1, identifying accepted descriptor evidence.
- [ ] B1 security review accepts exact descriptor/ABI/assurance identities and negative tests.
- [ ] B2 validates historical-reuse state/transaction ordering, pending-outcome reconciliation, fresh persisted reads, actual server/driver durability and dedicated advisory-lock behavior; no wall-clock COMMIT guarantee is asserted.
- [ ] Explicit B2 authorization, schema/unique-key review and isolated PostgreSQL validation.
- [ ] Explicit B3 authorization and offline decoding/admission/canonicality/crash verification.
- [ ] Separately approved migration target/recovery plan and finite staging RPC exercise.
- [ ] Separate MP-007C authorization before metadata reaches a public product read boundary.
- [ ] Later unattended/production gates, if ever selected; MP-003B/C remain deferred.

**Recommendation: B0 READY for documentation merge under the explicitly adopted
historical-observation contract.** Its former physical-COMMIT cutoff is replaced,
not claimed solved by a timeout. No critical design contradiction remains under
the bounded operator and participating-writer assumptions. B1/B2/B3, migration,
staging RPC/database work and MP-007C still require their separate authorization
and implementation/security gates. **MP-007B remains NO-GO.**

## 10. B0 review validation and documentation changes

Original B0 validation on 2026-10-17 (historical; section 12 records the current
contract/readiness and this adoption's validation):

- Existing offline metadata/freshness suites: **184 tests passed** via
  `pnpm.cmd --filter @market-pigeon/indexer exec vitest run src/metadataProof.test.ts src/freshnessPolicy.test.ts`.
  These validate existing foundations, not the proposed unimplemented worker.
- Affected-file Prettier check, local Markdown links/anchors, request/attempt,
  byte/time/field-limit arithmetic and `git diff --check` passed. ADR-003/004,
  current schema/ingestion/proof/policy and retained research were reviewed offline.
- No application code changed; application lint/typecheck/build were not rerun.
  No live RPC/proof, database command, migration, commit, push or PR was executed.

| Exact path                                      | Change type | What changed and why                                                                                       |
| ----------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------- |
| `docs/architecture/MP-007B-READ-ONCE-DESIGN.md` | Added       | Refine the supplied proposal into a precise, bounded review contract while retaining NO-GO.                |
| `docs/architecture/README.md`                   | Modified    | Index the design and distinguish readiness from authorization.                                             |
| `tasks/MP-007.md`                               | Modified    | Record B0 assessment, candidate slices and separate execution gates without rewriting historical evidence. |
| `tasks/NEXT.md`                                 | Modified    | Replace pending design review with the completed B0 assessment and the conditional B1 next candidate.      |

The original untracked `docs/architecture/MP-007B-READ-ONCE-DESIGN.md.md` review
input is preserved unchanged. The named Downloads draft was absent; the repository
copy supplied the proposal. No other Markdown, ADR, task, Skill or instruction
file was changed.

## 11. Historical PR #21 correction review — 2026-10-17

This records the earlier deadline-based review. Its B2/B3 blocker/readiness
conclusion is superseded by the explicit contract adoption in section 12.
The three review findings were read from PR #21; their remote thread resolution
status does not establish architectural correctness. This correction changes no
GitHub state and supersedes the original B0 readiness assessment.

| Finding                                                                                                       | Assessment and correction                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [P1 historical terminal anchors](https://github.com/piotrsitarz/Market-Pigeon/pull/21#discussion_r4304430250) | Valid; corrected. Every retained disposition contributes its original anchor, including terminal/retryable failures. Missing/orphaned/conflicting anchors block resolution and new persistence. R remains capped at two.                 |
| [P1 COMMIT fence](https://github.com/piotrsitarz/Market-Pigeon/pull/21#discussion_r4304430259)                | Valid; prior guarantee withdrawn. Common D, server capability limits, unknown outcomes, failure matrix and restart requirements documented. No accepted durability fence: architecture still requires revision and B2/B3 remain blocked. |
| [P2 deployer policy](https://github.com/piotrsitarz/Market-Pigeon/pull/21#discussion_r4304430264)             | Valid; corrected. Malformed address encoding is a getter-structural failure; a canonically encoded zero/wrong deployer is a token-wide relationship contradiction; valid deployer permits isolated field validation.                     |

Current validation: affected Markdown formatting, 27 local links/anchors,
18 bounded acquisition/recovery-plan combinations, response/time/field arithmetic,
closing-guard timing arithmetic and `git diff --check` passed. Consistency was
reviewed against AGENTS.md, ADR-003/004, MP-007A.1, MP-OPT-001 and MP-003A's actual
lease/statement-timeout/final-CAS implementation. PostgreSQL primary documentation
and source supplied the external capability research; no database capability was
inferred from a live target. Existing application tests/lint/typecheck/build were
not rerun for this documentation correction; the earlier 184-test result above
is historical, not a test run of a COMMIT fence or these revised requirements.

| Exact path                                      | Change type | What changed and why                                                                                                                                                                    |
| ----------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/architecture/MP-007B-READ-ONCE-DESIGN.md` | Modified    | Correct contributing-anchor and deployer semantics; replace the unsupported COMMIT claim with researched limits, deadline requirements, a failure matrix and an explicit B2/B3 blocker. |
| `tasks/MP-007.md`                               | Modified    | Align B0 readiness, recovery-height accounting and B2/B3 dependencies with the corrected guarantees.                                                                                    |
| `tasks/NEXT.md`                                 | Modified    | Record the unresolved design revision before persistence/worker selection, retaining separate pure B1 authorization.                                                                    |
| `docs/architecture/README.md`                   | Modified    | Remove the stale design-ready summary and expose the COMMIT blocker in the architecture index.                                                                                          |

No application code, tests, Prisma schema, migrations, dependencies, infrastructure,
other Markdown/ADR/Skill/instruction files, RPC or database state changed. No commit,
push, merge or remote GitHub modification was performed. That earlier review
required revision before approval; section 12 supersedes its readiness conclusion.

## 12. Historical-observation contract adoption — 2026-10-17

The user's explicit metadata policy decision replaces the former physical
COMMIT-before-guard/lease deadline. It is not an assertion that the old guarantee
was proved. The reviewed contract is coherent and implementable using PostgreSQL
16 transactions, row locks, conditional generation/revision updates, immutable
observation identities and fresh persisted eligibility reads. It changes no
canonical launch verification, MP-003A stream or accepted ADR text.

The proof boundary is transaction ordering: a committed newer generation cannot
be overwritten by an older confirmation; a known exclusion vetoes historical
reuse; pending/claimed/unconfirmed state never authorizes metadata. A delayed
valid commit can be historical evidence rather than a time-invalid observation.
Fresh readers can establish a committed confirmation even when its former client
lost acknowledgment. No final transition depends on the abandoned physical deadline,
so no third acknowledgment/publication transaction is required.

Historical partial-anchor and deployer-failure corrections remain. Acquisition
still brackets all required anchors and uses the five-second Tobs admission guard.
There is no new RPC phase or periodic refresh. Normal RPC estimates remain 10/22;
recovery remains <=26 logical / 52 attempts, R <= 2. Tconfirm adds one short DB
transaction; proposed per-run DB caps are six transaction attempts and 96 statement
dispatches within the original 20,000/5,000 ms reserves. Backend COMMIT is not
claimed to obey a physical controller deadline; uncertainty stops new work and
uses a later finite, synchronized reconciliation.

Validation: affected Markdown formatting, local links/anchors and heading/path
consistency, RPC/response/runtime/DB-envelope arithmetic, invariant review against
AGENTS.md, ADR-003/004, MP-003A and MP-OPT-001, and `git diff --check`. No application
tests/lint/typecheck/build or database ordering tests were run for this documentation
decision. The earlier 184-test result is historical. B2 must verify actual SQL,
ORM/session ownership, supported target durability and all failure-matrix cases
against an explicitly isolated PostgreSQL instance before staging authorization.

| Exact path                                      | Change type | What changed and why                                                                                                                                                                            |
| ----------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/architecture/MP-007B-READ-ONCE-DESIGN.md` | Modified    | Adopt the historical policy; replace the deadline blocker with Tobs/Tconfirm, serialized claims/reconciliation, persisted reuse/invalidation predicates, failure proof and bounded DB overhead. |
| `docs/architecture/README.md`                   | Modified    | Index the adopted contract/readiness while preserving all implementation and execution gates.                                                                                                   |
| `tasks/MP-007.md`                               | Modified    | Align B0 decision, historical guarantees, budgets, persistence protocol and separately authorized B1/B2/B3/C.                                                                                   |
| `tasks/NEXT.md`                                 | Modified    | Replace the obsolete physical-deadline blocker with the adopted contract and implementation/security verification gates.                                                                        |

**Recommendation: B0 READY for documentation merge; MP-007B remains NO-GO.**
No application code, tests, schema, migrations, dependencies, infrastructure,
other Markdown/ADR/Skill/instruction files, RPC or database state were changed.
No commit, push, merge or remote GitHub/PR modification was performed.

## 13. P2 empty-slot confirmation restoration — 2026-10-17

The [P2 finding](https://github.com/piotrsitarz/Market-Pigeon/pull/21#discussion_r4304581658)
is valid and resolved in this design. The old absent-slot branch advanced fencing
without reconfirming prior evidence, leaving `confirmingGeneration` stale and
stranding valid metadata, particularly after the third pass.

Section 6 now defines one atomic recovery takeover/confirmation decision: prove
slot absence under the shared state lock, fence the abandoned generation/ordinal,
revalidate the complete prior confirmed set and persisted vetoes, and restore
current-generation confirmation with the original watermark/content unchanged.
Semantic field status and ordinary acquisition eligibility stay separate. Unknown
outcomes and invalid/missing confirmation fail closed. The eight required B2
scenarios cover restoration, ceiling behavior, concurrent/late writers, orphaning,
revocation, acknowledgment loss and no prior snapshot.

Only `docs/architecture/MP-007B-READ-ONCE-DESIGN.md` was modified for this correction:
restore prior reuse safely without weakening generation fencing or adding a new
phase, state field, RPC, transaction allowance or infrastructure. Task/index
summaries remain accurate and were left unchanged. The transition must be pinned
in the complete versioned assurance/state-machine policy before B2 implementation.

Validation: affected Markdown formatting, local links/anchors and heading/path
consistency, unchanged budget arithmetic, transition/status invariant review
against AGENTS.md, ADR-003/004 and MP-OPT-001, and `git diff --check`. No application
or database tests/queries, code, migrations, RPC, commit, push or remote GitHub
modification were performed. B2 must implement and test this protocol separately.
**B0 remains READY at design level; MP-007B remains NO-GO.**
