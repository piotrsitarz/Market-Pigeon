# MP-007B0 — Minimal read-once metadata enrichment design

Status: **DESIGN READY FOR SEPARATE AUTHORIZATION REVIEW; MP-007B NO-GO**.

Date: 2026-10-17. Documentation only. This is a proposed implementation contract,
not an accepted ADR, executable runbook, adopted runtime baseline, or execution GO.
Market Pigeon remains memecoin-first and Robinhood-Chain-wide; Pons V2 is the first
adapter for this capability.

## 1. Assessment, authority and scope

The smallest defensible slice is persisted eligible launch evidence → exact token
runtime-family match → three metadata getters → immutable PostgreSQL observation.
The supplied draft is viable after resolving its identities, partial-result rules,
canonicality limitations and complete request budget as below. No architectural
deviation from the accepted ADRs is proposed. This design deliberately adds no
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
| Architecture/design readiness               | Ready for a separate authorization decision under this contract     |
| MP-007B1/B2/B3 implementation               | NO-GO; each slice needs explicit documented selection/authorization |
| Migration or staging RPC/database execution | NO-GO; separate concrete operator plan and permission               |
| MP-007C presentation                        | Deferred; separate review and authorization                         |
| Unattended or product production execution  | NO-GO; later stage controls and authorization absent                |

### Ranked risks and disposition

| Severity | Risk                                                                        | Decision / remaining gate                                                                  |
| -------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Critical | Research evidence silently becomes executable trust or authorization        | B1 pins reviewed bytes/identities offline; all execution stays NO-GO                       |
| High     | Old canonical-at-verification flags are treated as current canonicality     | Bracket launch, observation and reused partial anchors; detection only; section 4          |
| High     | Ambiguity, changed processing identity or lease loss permits a stale commit | Full eligibility recheck, bounded serializable commit and fenced state claim; sections 2/6 |
| High     | Malformed combined ABI permits misattributed sibling values                 | Prove whole byte layout first; field isolation only afterward; section 5                   |
| High     | Incomplete plan, nested retries or manual crash recovery amplifies cost     | One retry layer, persistent acquisition count, full-plan admission; section 7              |
| Medium   | Partial snapshots suppress missing fields or repeat successful getters      | Nine field dispositions, bounded history resolution, no synthetic single-block merge       |
| Medium   | URL references or declarations gain unintended trust                        | Inert references; no fetch, media execution or ownership claim                             |
| Medium   | Manual staging assumptions are reused for live/multiple writers             | Explicit quiescent operator window and single worker; later coordination is deferred       |

No unresolved architecture choice blocks a B1 authorization review. Descriptor
acceptance, implementation/security checks, migration review and measured staging
results are still gates, not outcomes asserted by this document. Historical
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
   launch height L and any reused partial snapshot height R. Deduplicate identical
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
5. Immediately enter the bounded persistence transaction. Recheck all eligibility
   receipts, source incident vetoes, observation validity and claim fences; commit
   only with a successful closing guard no older than 5 seconds at transaction
   completion. Expired guard causes rollback and a manual retry, not extra hidden
   header RPC. CPU, pool wait, SQL and commit all consume the original run budget.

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
Invalid/zero/padding-conflicting or mismatched deployer rejects all new metadata
for that token; record a source-assurance hold without rewriting its canonical
launch. Other tokens can continue only if the issue is demonstrably token-local;
descriptor-wide failures stop the run and discard the uncommitted batch.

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
   none of its apparent strings is salvaged. Name/symbol from separate valid
   getters may still be retained after the token's runtime assurance succeeds.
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

## 6. Proposed persistence and idempotency contract

Two additive models only; no migrations in B0. Core identity/status concepts are
source-agnostic. The adapter resolves the generic eligibility outcome to the
specific Pons launch fact; no Pons fields enter Asset or product DTOs.

| Model                     | Proposed fields and relationships                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MetadataEnrichmentState` | `id`; `assetId` FK; `eligibilityOutcomeId` FK to ProcessingOutcome; fixed capability `token_metadata`; complete `assuranceId` + bounded immutable descriptor payload; `operationKey` (`initial-v1` normally); status; acquisition count; nextEligibleAt; stable terminal reason; owner run UUID, monotonically increasing claim generation, DB-clock lease expiry; created/updated timestamps; bounded last-run summary |
| `TokenMetadataSnapshot`   | `id`; `stateId` FK; acquisition ordinal; B number/hash, startup H, confirmation policy evidence, observation/opening/closing timestamps; full runtime hash; three getter dispositions and bounded result hashes/byte counts; nine typed field values/statuses/reasons/flags; content hash of versioned canonical field serialization; producing run UUID, provider alias, observedAt                                    |

`assetId` remains explicit because generic ProcessingOutcome does not identify an
asset without adapter interpretation. Validate its equality to the selected
fact's token asset in every state transaction. Source deployment, raw evidence,
processing identity, ABI and launch fact follow the outcome/FK chain; do not copy
their columns into snapshots. This pins launch interpretation as well as canonical
asset identity. Runtime/ABI/field assurance is immutable metadata provenance, not
the ingestion ABI. Snapshot code/result hashes and B/hash are independent new
observations and must be stored even when content is unchanged.

Proposed scalar/shape contract: IDs are strings; block heights and H use PostgreSQL
BIGINT/Prisma BigInt with lossless bounds; counts/ordinals are bounded Int; times
are DateTime; hashes are normalized 32-byte hex strings. State/field/getter statuses
use closed enums. The nine fixed field observations and three getter records use
bounded versioned JSON with exact allowlisted keys, status/value consistency,
byte lengths, raw-slice hashes and stable reason codes; enforce those invariants
at the repository boundary before writes and after reads. Arbitrary JSON payloads
are forbidden. Asset/outcome/state links are real FKs, not IDs hidden in JSON.
Each snapshot records the code read and exactly the attempted getter dispositions;
unattempted getters have no invented response hash.

Keys and constraints:

- Existing Asset identity stays unique `(chainId, tokenAddress)`.
- State unique `(assetId, eligibilityOutcomeId, assuranceId, operationKey)`;
  capability is fixed to this metadata group in v1. The outcome already includes
  raw-evidence and ingestion-processing identity. A changed eligible launch,
  metadata assurance or explicit audit operation cannot reuse this state.
- Snapshot unique `(stateId, acquisitionOrdinal)`; ordinal is allocated durably
  under the state claim **before RPC**, maximum 3 per ordinary operation. Replay
  of that write compares all immutable payload/provenance; conflicting content
  fails as `METADATA_SNAPSHOT_CONFLICT`, never overwrites. `id` is also unique.
- B/hash alone is deliberately not unique: a later bounded pass at the same B may
  fill a previously unavailable getter. Equal content hashes cannot erase
  distinct observation provenance. Explicit audits use a different authorized
  operation key, not a random key on every normal invocation.
- FKs use restrictive deletion for evidence/history. State's asset, outcome,
  assurance payload and operation key cannot be edited after creation. Snapshot
  payloads are append-only; no mutable canonical boolean inside the observation.
  State holds known validity/incident exclusion; historical snapshots remain.

Create state lazily after exact eligibility resolution. Normal selection checks
all compatible initial-state history before creating work: no automatic fan-out
on launch ingestion. A new policy/family version triggers review first; prove
compatibility and reuse offline where possible, rather than automatically reread
all assets. If identity semantics changed, create a new state only under a finite
authorized operation. Previous observations remain attributable to their original
identity and cannot be relabelled as newly assured without a reviewed derivation.

### Completion and partial acquisition

`complete` means all nine fields resolve to valid/empty, possibly across at most
three immutable snapshots of the **same** state. `settled_partial` means all
remaining unresolved fields are terminal invalid/unavailable; it also suppresses
routine retry. If terminal and retryable failures coexist, `retryable_partial`
retains terminal dispositions while allowing only unresolved transient fields.
`retryable` applies when no field succeeded and transient recovery remains possible.
`blocked` requires operator review. `claimed` is temporary; a claim retains its
prior recovery status. Do not use one success boolean for all of these meanings.

Resolve fields from at most three snapshots ordered by acquisition ordinal;
there is no need for a per-field table or mutable copy of accepted strings in
state. Preserve the earliest still-valid success for each field. A retry requests
only getters with unresolved retryable fields, plus one fresh runtime check at
its new B. A combined getter necessarily returns already settled siblings too:
validate them, compare prior successful byte hashes/values, and block on a
contradiction under write-once assurance. Do not call standalone fallback getters.
Revalidate prior successful snapshot anchors when completing a partial state.
The resolved view retains each field's snapshot ID/B/hash; it is never labelled
as one observation at the newest B. New failures never erase previous successes.

A fully complete/settled state skips network I/O after the database eligibility,
assurance and known-invalidation checks. A crash-before-commit can require repeat
RPC; exactly-once network acquisition is not promised. Allocate each acquisition
slot durably before I/O so repeated manual starts/crashes cannot reset the
three-pass ceiling. One pass per token per invocation; maximum one transient
retry per logical call. At the ceiling hold for explicit review, never auto-reset.

### Ownership, transaction and bounded selection

One operator worker/provider is enforced by an enrichment-wide PostgreSQL
session advisory lock on a **dedicated direct connection**, held outside any SQL
transaction for the finite invocation. Use a fixed reviewed lock key and fail
fast if busy; never use transaction-pooled/session-unstable ownership. This is a
local exclusion mechanism, not a distributed billing ledger. A session failure
aborts work. Do not hold a SQL transaction or row lock over RPC.

Each candidate additionally has a DB-clock lease/CAS on state, owner run UUID and
claim generation. Lease covers at most the admitted run plus 5 seconds; no
unbounded renewal. Claim, ordinal allocation, release, takeover and every mutation
are conditional on current ownership/generation. An expired claim may be taken
over atomically by a later manual invocation; an old worker is fenced out even
if its delayed RPC succeeds. Previous consumed ordinals are never refunded.

After closing guards, a single short serializable transaction re-resolves the
batch's global interpretation cardinality, checks immutable receipts/incidents,
state leases/generations and prior observations, inserts snapshots, and updates
all completion/retry states. Check leases and the 5-second guard age again at the
last write; timeout/serialization/CAS failure rolls back the entire new batch.
No automatic replay of RPC on SQL conflict. A separate bounded fenced transaction
may persist failure status only; it may not commit new facts after lost ownership.

Staging requires an operator window without concurrent canonical ingestion,
recovery, or manual fact edits. Check for active ingestion leases before dispatch
and at commit and defer enrichment when ingestion is active. This does not pause
or change ingestion. Current ingestion does not participate in the new lock, so
these checks alone cannot prevent an uncoordinated writer starting between them;
operator coordination is an explicit prerequisite, not a concurrency proof.
Later live ingestion needs reviewed shared validity/ambiguity coordination before
concurrent enrichment can be enabled.

Indexes: existing asset/outcome unique indexes serve point selection; add the
state unique key, state `(assetId, assuranceId)` history lookup and snapshot
`(stateId, acquisitionOrdinal)` unique index. Initial input is at most three
assets and history is at most three snapshots per selected state: no global queue
scan, speculative status/time index or copied launch projection. B2 must inspect
bounded eligibility query plans; add a fact/incident lookup index only for a
demonstrated bounded query requirement. Candidate/status filtering must not hide
other eligible interpretations.

## 7. Full RPC plan, admission and limits

Let N ≤ 3 be acquired tokens, L ≤ N unique launch heights, R ≤ 2 distinct prior
partial-observation heights, and Gᵢ ≤ 3 unresolved getter calls per token. A batch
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

Proposed conservative fixed B3 profile, to be tested before authorization:

| Resource                                                 |                                                              Ceiling |
| -------------------------------------------------------- | -------------------------------------------------------------------: |
| Distinct requested/acquired tokens                       |                        3; first staging exercise should start with 1 |
| Batches / workers / providers / request concurrency      |                                                        1 / 1 / 1 / 1 |
| Logical operations                                       |                              26; actual admitted plan may be smaller |
| Physical attempts                                        |                                        52; all methods/retries count |
| Retry layers / retries per operation                     |                                     1 / 1, explicitly transient only |
| Backoff including valid Retry-After                      |                                      ≤1,000 ms per retried operation |
| Active request total timeout                             |                                                             2,900 ms |
| Total invocation duration                                |                                 210,000 ms, including DB/CPU/cleanup |
| DB/CPU/success reserve / terminal reserve                |                                       20,000 / 5,000 ms within total |
| Streamed response body per attempt                       |                                262,144 bytes, identity encoding only |
| Aggregate admitted response-body bytes                   |                                    13,631,488 (52 × 262,144; 13 MiB) |
| Metadata ABI return per getter                           |                                                         16,384 bytes |
| Runtime code accepted                                    |                                                  Exactly 3,248 bytes |
| Decoded accepted string total per snapshot               | ≤8,384 UTF-8 bytes from field caps; combined return cap also applies |
| Serialized snapshot / assurance descriptor               |                                         131,072 / 65,536 UTF-8 bytes |
| Structured diagnostic event / aggregate output           |                                     4,096 / 65,536 bytes; ≤64 events |
| Log ranges / admitted logs / quarantine                  |                                                            0 / 0 / 0 |
| Ordinary acquisition passes per state across manual runs |                                          3, including crashed passes |

Worst serial network model is `52 × 2,900 + 26 × 1,000 = 176,800 ms`;
with reserves, 201,800 ms fits inside 210,000 ms. For an isolated recovery token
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
is acquired. Invalid or deterministic-unavailable is settled, not retried forever.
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

| Slice    | Small reviewable deliverable                                                                                  | Dependencies / authorization                                                                                         |
| -------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| MP-007B1 | Pure bundled runtime/ABI assurance descriptor and exact matcher; no IO or persistence                         | Separate explicit B1 GO; reviewed MP-007A.1 evidence; pin template hash/offsets                                      |
| MP-007B2 | Additive state/snapshot schema, bounded operator eligibility, claims/CAS and idempotent repository operations | B1 accepted; separate B2 GO; migration review; isolated PostgreSQL tests only                                        |
| MP-007B3 | Strict two-stage field decoder and finite operator worker using the full guarded/admitted plan                | B1/B2 accepted; separate B3 GO; start with mocked transport/dry plan; separately approved one-token staging exercise |
| MP-007C  | Server-only persisted DTO resolution and safe Discovery/X-Ray presentation                                    | Separate product/security GO; preserve per-field observation provenance; no page-triggered RPC                       |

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
  Prove batch snapshot/state rollback, bounded query plans and ordinal consumption
  on crash. Run these only against an explicitly isolated local test database.
- B3: canonical ABI layout fuzz/negative fixtures, invalid UTF-8 in one proven
  sibling slice, oversized strings/returns, NUL/bidi/control, empty declarations,
  inert hostile URLs, mismatch deployer, deterministic revert vs transport error;
  no standalone getter fallback or URL access. Assert malformed structure salvages
  no sibling, successful fields survive independent failure and contradictions hold.
- B3 transport/canonicality: exact 10/22-call normal plans and ≤26-call recovery;
  phase-specific shared headers; wrong chain/height/hash; reorg before closing;
  prior partial-anchor mismatch; archive denial; no latest substitution; guard
  expiry; no commit after lease/session loss; crash after reads/before commit;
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
- [ ] Explicit B2 authorization, schema/unique-key review and isolated PostgreSQL validation.
- [ ] Explicit B3 authorization and offline decoding/admission/canonicality/crash verification.
- [ ] Separately approved migration target/recovery plan and finite staging RPC exercise.
- [ ] Separate MP-007C authorization before metadata reaches a public product read boundary.
- [ ] Later unattended/production gates, if ever selected; MP-003B/C remain deferred.

**Recommendation: design ready for separate authorization review. MP-007B remains
NO-GO.** A positive design assessment enables none of these actions by itself.

## 10. B0 review validation and documentation changes

Documentation-only validation on 2026-10-17:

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
