# Market Pigeon Architecture

This document summarizes the current system boundaries. Accepted architecture
and security decisions are recorded in the ADR files in this directory.

## Decision records

- [`ADR-001-STACK.md`](ADR-001-STACK.md) — initial technical stack
- [`ADR-002-SOURCE-ADAPTERS.md`](ADR-002-SOURCE-ADAPTERS.md) — chain-wide source adapters
- [`ADR-003-UNTRUSTED-ONCHAIN-DATA.md`](ADR-003-UNTRUSTED-ONCHAIN-DATA.md) — trust boundary and data safety
- [`ADR-004-OBSERVABILITY-AND-COST-CONTROLS.md`](ADR-004-OBSERVABILITY-AND-COST-CONTROLS.md) — staged diagnostics, reliability, and cost controls

## Draft planning

- [`MP-OPT-001-DATA-FRESHNESS.md`](MP-OPT-001-DATA-FRESHNESS.md) — product-wide
  freshness/tier and resource policy; pure offline foundation only. No worker,
  schema or live-execution approval; remaining MP-007B2 protocols, B3/C and
  MP-003B/C remain gated. Merged internal foundations are summarized below.
- [`MP-007B-READ-ONCE-DESIGN.md`](MP-007B-READ-ONCE-DESIGN.md) — MP-007B0
  documentation-only design review: exact runtime-family matching, persisted
  eligibility, field-level observations, durable deduplication, detection-only
  canonicality and finite RPC admission estimates. B0 READY under the explicitly
  adopted historical-observation contract: pending observations, reconciled
  persistence, same-row generation fencing and confirmed persisted reuse with
  known-invalidation vetoes. It replaces the physical-COMMIT deadline requirement;
  no timeout-based durability proof is claimed. B0 was merged in PR #21. B1 is now
  complete, merged in PR #22 with successful CI and final review; see
  [current B1 closure](../../tasks/MP-007.md#current-b1-closure--2026-10-18).
  Approved descriptor fingerprint:
  `0x29f2f9d6ade7aa9c38b22225c47f468277e9f5973a5721804fbf3e272d197016`.
  Offline checks bind the unchanged manifest and five specimens and verify full
  3,248-byte matching. B1 is pure matching only; it supplies no independent launch
  eligibility, RPC, persistence or worker. Remaining B2 protocols, B3/C, migrations
  and staging execution remain NO-GO pending separate authorization. The dated B0
  design is preserved; subsequent foundation deliveries are summarized below.
- [`MP-007B2-IMPLEMENTATION-READINESS.md`](MP-007B2-IMPLEMENTATION-READINESS.md) —
  repository readiness assessment, PostgreSQL/Prisma verification obligations and
  proposed small implementation PRs; historical planning, not independent B2
  implementation authorization. Subsequent merged scopes are recorded below.

## Merged MP-007 internal foundations

B1 (PR #22), B2A (PR #24), B2B-A (PR #25), B2B-B (PR #27), B2B-C (PR #29)
and B2C-A (PR #31)
are merged within their separately authorized scopes. See the
[B2B-B owner record](MP-007B2B-B-CONNECTION-OWNERSHIP.md) and
[B2B-C merged-delivery record](MP-007B2B-C-STATE-FENCING.md#merged-delivery-status--2026-10-22)
for exact review/CI evidence and dated historical records.

B2B-C adds pure transition contracts and internal deterministic state-row
locking/fencing with invalidation CAS through the existing bounded owner. It has
no application caller; reserve remains pure. It does not deliver durable claims,
Tobs/Tconfirm, recovery, reusable metadata, public metadata fields or a worker.
Full-protocol SQL/time feasibility and crash/restart guarantees remain unverified.

B2C-A is **COMPLETE — MERGED / VERIFIED**. Its bounded persisted projection SELECT,
preparation-only eligibility assessment, exhaustive supported persisted exclusion
checks and pure metadata history resolution preserve provenance and fail closed.
It is internal and read-only. See the [B2C-A merged-delivery record](MP-007B2C-A-PERSISTED-PROJECTIONS.md#merged-delivery-status--2026-10-22)
for exact merge, final-head review/CI and local verification evidence. B0, schema,
transaction ownership and resource ceilings remain unchanged. No durable metadata
claim/reservation, Tobs/Tconfirm, recovery/reconciliation mutations, production
assurance, complete global incident coverage, public reusable metadata, RPC
acquisition, worker, public API/UI or staging/production metadata execution is delivered.

Next: **MP-007 B2C-B — Persistence Protocol Readiness and Design Closure**, planning
only, under B0 and the existing ceilings. **B2C-B implementation remains NO-GO
pending separate design approval.** B2D, B3, public metadata, staging execution and
unattended indexing remain separately gated. No accepted ADR,
canonical-ingestion behavior, staging migration or later ingestion stage changes.

## Chain source boundary

```text
JSON-RPC provider
  -> Chain Client
  -> Versioned Source Adapter
  -> Normalized Domain Facts
  -> Persistence
  -> Server-only Query/DTO Boundary
  -> Server-rendered Product UI
```

Robinhood Chain is not equivalent to Pons. Pons V2, Pons V1, DEX protocols,
other launchpads, and generic ERC-20 discovery are independent sources.

Each protocol deployment is represented by a versioned descriptor containing
chain ID, protocol, generation, factory address, deployment block, provenance,
verification status, verification date, and adapter version.

Discovery answers, "this contract or pool exists." Protocol verification
answers, "this asset was created by this verified source deployment." These
states must remain distinct.

## Deployment evidence precedence

For runtime facts, the configured chain, deployment address, bytecode, emitted
logs, and verified read-only calls take precedence over conflicting repository
or documentation claims. A source tree is associated with a deployment only
when exact provenance or equivalent verification supports that association.

Runtime authority does not make returned data trusted application input.
Unresolved required mismatches fail closed. See ADR-003.

## Independent classifications

- Lifecycle describes where the asset is in its protocol flow.
- Source verification describes whether origin is verified.
- Risk assessment describes evidence-backed security or integrity concerns.

These dimensions must not be implemented as one mutually exclusive status.

## Completed implementation boundaries

MP-002A implemented the verified Pons V2 read proof:

```text
Robinhood RPC -> Pons V2 deployment verification -> event/state cross-check -> PASS/FAIL
```

MP-003A implemented the first durable ingestion boundary:

```text
finite manual backfill
-> verified adapter facts
-> immutable evidence/outcomes
-> atomic PostgreSQL persistence
-> restart-safe checkpoint
```

MP-003A is one worker and one provider with hard per-run limits. It detects a
canonicality mismatch and stops; it does not run continuously or repair reorgs.
MP-003B and MP-003C remain separate deferred stages.

Operational logs and aggregate metrics diagnose runs; PostgreSQL stores durable
facts, checkpoints, run summaries, and bounded quarantine evidence. It does not
duplicate every log line or RPC response.

MP-004 implemented the first product read boundary:

```text
existing MP-003A persistence
-> server-only query/service layer
-> explicit application DTO
-> Next.js Server Component
-> Pigeon X-Ray token page
```

The first slice deliberately queries the existing normalized persistence model.
It does not introduce a persistent denormalized projection unless a later
measured requirement justifies one.

Prisma models are persistence implementation details. They must not become UI,
browser, or external API contracts.

The query/service layer owns:

- canonical `(chainId, tokenAddress)` lookup;
- eligible verified/canonical-at-verification record selection;
- version ambiguity detection;
- JSON-safe/domain mapping;
- explicit allow-listing of fields exposed to presentation.

For MP-004, lookup resolves to exactly one eligible launch fact. Zero eligible
facts means not found; more than one eligible fact fails closed.

MP-005 implemented the shared Pigeon OS shell and a visual-only Discovery
foundation. It did not add a persistence/query contract for Discovery.

MP-006 implemented the server-only Discovery DTO/read boundary and connected it
to `/discovery`. Controlled hosted validation closed on 2026-10-03 with 25
eligible real tokens, 20/5 cursor pages, preserved ordering/boundary continuity,
no duplicate canonical tokens, and five successful Discovery -> X-Ray links.

## Hosted staging architecture

The current hosted Market Pigeon environment is staging:

```text
Robinhood Chain
  -> archive-capable JSON-RPC provider
  -> operator-invoked MP-003A finite backfill
  -> Neon `market-pigeon-staging` PostgreSQL
  -> Prisma server-only read boundary
  -> Next.js `apps/web`
  -> Netlify
  -> https://marketpigeon.netlify.app
```

Although Netlify labels the `main` deploy context as `production`, the current
Market Pigeon environment is not product production. The provider label does not
change the project's stage gates.

### Database connection boundary

The same Neon staging database is reached through two connection paths:

- **direct connection** for deliberate operator work such as migrations,
  bounded MP-003A backfills, and Prisma Studio;
- **pooled connection** for the Netlify serverless runtime.

The direct hostname does not contain `-pooler`; the pooled hostname does.
Credentials remain environment-only secrets.

The current implementation reads `DATABASE_URL` for both paths, so the active
runtime/operator environment determines which connection is selected. The
connection role distinction is operational, not a second database.

See `docs/operations/STAGING.md` for the exact runbook.

### Staging ingestion boundary

Staging currently contains persisted data only because an operator explicitly
ran MP-003A. No scheduler, polling loop, or unattended live ingestion process is
running.

Continuous indexing belongs to MP-003B. It must not be smuggled into the hosted
staging environment without the MP-003B single-writer, isolated live cursor,
persistent daily cost cap/alerts, circuit-breaking, and reviewed bounded reorg
requirements.

## Implemented Discovery read boundary — MP-006

```text
existing normalized MP-003A persistence
-> server-only parameterized Discovery query
-> eligibility and global canonical-token ambiguity resolution
-> immutable evidence-keyset pagination
-> explicit Discovery DTO
-> server-rendered Discovery view
-> link to existing X-Ray route
```

The implemented contract defines canonical `(chainId, tokenAddress)` identity,
reviewed source/processing provenance, verified/canonical-at-verification
eligibility, and fail-closed ambiguity resolution before cursor selection.
Ordering is block descending, log descending, then lowercase token address
ascending under PostgreSQL C collation. Opaque versioned cursors consume at most
20 candidates with one unconsumed lookahead; mapping and empty/error behavior
remain bounded. Normal reads perform no RPC and add no public data API.

Visual placeholders do not authorize or define price, market cap, liquidity,
volume, holder concentration, Smart Money, risk, metadata, or ranking fields.
Those require their own reviewed data sources and semantics.

Normalized persistence remains sufficient. The controlled read-only first-page
`EXPLAIN (ANALYZE, BUFFERS)` measured 0.749 ms execution and 7.975 ms planning,
21 returned candidates from 25 eligible records, and zero shared-buffer or
temporary-block reads. No persistent read projection, migration, index or cache was required.
This small warm sample does not establish larger-scale performance; future
optimization still requires a measured requirement. Detailed hosted latency and
query-plan evidence is recorded in `tasks/MP-006.md`.

## Server/client boundary

Product data pages are server-rendered by default.

Database clients, persistence queries, connection strings, and privileged data
logic stay server-only. Client Components may be added for genuine interaction,
but they must consume already-safe presentation data and must not import the
persistence/query layer.

Normal Discovery/X-Ray rendering does not depend on an anonymous public data API or on a
Robinhood RPC call.

A future machine-readable API is a separate boundary with its own access,
authentication, rate-limiting, monitoring, and product decisions.

## Data exposure and extraction

The system cannot guarantee that data intentionally rendered to a user's browser
cannot be copied. Public chain facts are also independently available on-chain.

Architecture therefore protects the higher-value normalized/enriched dataset by
minimizing unnecessary extraction surfaces:

- no public bulk/list/export API in the first slices;
- no direct browser-to-database access;
- no unnecessary raw persistence serialization;
- no secrets or privileged client-side access tokens;
- render only fields needed by the product page;
- treat future API access as an explicit product/security boundary.

Rate limiting and bot controls can reduce automated extraction but are not a
confidentiality guarantee.

## Metadata boundary

Token metadata such as names, symbols, descriptions, logos, arbitrary metadata
URIs, websites, and social links remains outside the current read slices.

A URL found on-chain is data, not permission to fetch it. Future metadata
retrieval must follow ADR-003 and receive a dedicated SSRF/content-safety review.

Metadata fetching, signing, quoting, and trading remain separate later
boundaries with their own acceptance and security requirements.

## Deferred ingestion boundaries

MP-003B may add reviewed single-worker live ingestion and bounded reorg recovery.
MP-003C may add production concurrency, provider fallback, compression, and
shared budgets.

Those stages were not prerequisites for the completed persisted Discovery slice.
