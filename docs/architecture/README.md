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

## Current boundary — MP-004

MP-004 is the first product read boundary:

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

For MP-004, lookup must resolve to exactly one eligible launch fact. Zero
eligible facts means not found; more than one eligible fact fails closed.

## Server/client boundary

The first token page is server-rendered by default.

Database clients, persistence queries, connection strings, and privileged data
logic stay server-only. Client Components may be added for genuine interaction,
but they must consume already-safe presentation data and must not import the
persistence/query layer.

Normal MP-004 page rendering does not depend on an anonymous public data API or
on a Robinhood RPC call.

A future machine-readable API is a separate boundary with its own access,
authentication, rate-limiting, monitoring, and product decisions.

## Data exposure and extraction

The system cannot guarantee that data intentionally rendered to a user's browser
cannot be copied. Public chain facts are also independently available on-chain.

Architecture therefore protects the higher-value normalized/enriched dataset by
minimizing unnecessary extraction surfaces:

- no public bulk/list/export API in MP-004;
- no direct browser-to-database access;
- no unnecessary raw persistence serialization;
- no secrets or privileged client-side access tokens;
- render only fields needed by the product page;
- treat future API access as an explicit product/security boundary.

Rate limiting and bot controls can reduce automated extraction but are not a
confidentiality guarantee.

## Metadata boundary

Token metadata such as names, symbols, descriptions, logos, arbitrary metadata
URIs, websites, and social links remains outside MP-004.

A URL found on-chain is data, not permission to fetch it. Future metadata
retrieval must follow ADR-003 and receive a dedicated SSRF/content-safety review.

Metadata fetching, signing, quoting, and trading remain separate later
boundaries with their own acceptance and security requirements.

## Deferred ingestion boundaries

MP-003B may add reviewed single-worker live ingestion and bounded reorg recovery.
MP-003C may add production concurrency, provider fallback, compression, and
shared budgets.

Those stages are not prerequisites for MP-004's first persisted-data product
slice.
