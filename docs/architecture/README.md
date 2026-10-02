# Market Pigeon Architecture

This document summarizes the current system boundaries. Accepted architecture
and security decisions are recorded in the ADR files in this directory.

## Decision records

- [`ADR-001-STACK.md`](ADR-001-STACK.md) — initial technical stack
- [`ADR-002-SOURCE-ADAPTERS.md`](ADR-002-SOURCE-ADAPTERS.md) — chain-wide source adapters
- [`ADR-003-UNTRUSTED-ONCHAIN-DATA.md`](ADR-003-UNTRUSTED-ONCHAIN-DATA.md) — trust boundary and data safety
- [`ADR-004-OBSERVABILITY-AND-COST-CONTROLS.md`](ADR-004-OBSERVABILITY-AND-COST-CONTROLS.md) — staged diagnostics, reliability, and cost controls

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

## Current boundary — Discovery data/read slice

The next product boundary is to connect the existing MP-005 Discovery visual
foundation to reviewed persisted data.

The new boundary should remain:

```text
existing reviewed persistence
-> explicit server-only Discovery query contract
-> explicit list/row DTO
-> server-rendered Discovery view
-> link to existing X-Ray route
```

The Discovery contract must define eligibility, canonical row identity,
provenance, deterministic ordering, pagination/cursor semantics, and error/empty
behavior before implementation.

Visual placeholders do not authorize or define price, market cap, liquidity,
volume, holder concentration, Smart Money, risk, metadata, or ranking fields.
Those require their own reviewed data sources and semantics.

A persistent read projection remains optional and must be justified by measured
query complexity, aggregation needs, multiple consumers, or version-resolution
requirements rather than created preemptively.

## Server/client boundary

Product data pages are server-rendered by default.

Database clients, persistence queries, connection strings, and privileged data
logic stay server-only. Client Components may be added for genuine interaction,
but they must consume already-safe presentation data and must not import the
persistence/query layer.

Normal X-Ray rendering does not depend on an anonymous public data API or on a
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

Those stages are not prerequisites for the next persisted-data Discovery slice.
