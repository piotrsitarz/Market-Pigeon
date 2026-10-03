# MVP v0 — Pigeon Passport Foundation

Status: APPROVED
Updated: 2026-10-03

## Product goal

The first MVP is not a Pons screener.

It is the first implementation path toward Pigeon Passport and Pigeon X-Ray,
using Pons V2 as the initial verified data source and Pons V1 as a later
historical compatibility source.

The MVP is delivered through small product slices rather than attempting the
entire Passport surface at once.

## Delivery sequence

1. MP-002A — completed Pons V2 connectivity and provenance proof.
2. MP-003A — completed finite persistent Pons V2 backfill.
3. MP-004 — completed first browser-visible X-Ray/read slice from persisted data.
4. MP-005 — implemented Pigeon OS shell and visual Discovery foundation.
5. MP-006 — completed persisted Discovery, evidence-keyset pagination and X-Ray
   navigation; controlled hosted validation with 25 eligible real tokens.
6. Later slices — lifecycle projection, creator history,
   Pons V1, metadata, and richer intelligence when separately reviewed.

MP-003B live ingestion and MP-003C production ingestion hardening remain
separate; neither was required for the completed Discovery/X-Ray slices.

## First product vertical slice — MP-004

```text
Pons V2 verified facts/evidence
-> PostgreSQL
-> server-only query/service layer
-> explicit DTO
-> server-rendered token page
```

MP-004 delivered a real historical Pons V2 token visible in the web application
from Market Pigeon's own persisted data.

### `/tokens/[chainId]/[address]`

The first Pigeon X-Ray page exposes only reviewed persisted facts that already
exist after MP-003A.

Initial fields may include:

- canonical `(chainId, tokenAddress)` identity;
- source protocol and generation;
- factory deployment address;
- deployer;
- curve;
- typed quote asset;
- processing disposition;
- canonical-at-verification status;
- block/transaction/log evidence;
- adapter, ABI, derivation, and finality-policy provenance.

The page must clearly distinguish identity, source, normalized facts, processing
status, and immutable evidence.

`canonical_at_verification` must not be presented as a claim of continuously
verified current canonicality.

## Server-rendering and data access

The MP-004 token page is a Next.js Server Component by default.

The browser does not need an anonymous public JSON endpoint to obtain token data.
Database/query code and credentials remain server-only.

Client Components are reserved for genuine interaction and must not import the
persistence/query layer or contain privileged credentials.

A future developer/data API is a separate product and security boundary.

## Data extraction boundary

The MVP does not attempt to make publicly rendered information impossible to
copy. Public chain facts can also be obtained independently from Robinhood Chain.

Instead, MP-004 minimizes unnecessary machine-readable extraction surfaces:

- no public bulk token endpoint;
- no directory/export API;
- no raw Prisma/persistence responses;
- no unnecessary hydration of hidden data;
- only fields needed by the page are rendered;
- future structured API access requires separate authentication/rate-limit/
  monitoring decisions.

Bot controls and throttling may later reduce scraping, but they are not treated
as a confidentiality guarantee.

## Metadata boundary

Arbitrary token metadata is not part of MP-004.

This includes non-identity descriptive/presentation content such as:

- token name and symbol;
- description;
- logo/image;
- website;
- X/Twitter, Telegram, Discord, or other social links;
- arbitrary metadata URI/JSON.

Those values may later improve discovery and UX, but they are untrusted and URL
fetching introduces additional SSRF/content-safety concerns. Metadata therefore
requires a separate reviewed slice.

## Discovery and later MVP surfaces

### Implemented `/discovery` — MP-006

The server-rendered directory exposes only reviewed persisted identities,
source, deployer, curve, typed quote, immutable evidence coordinates and qualified
verification. A server-only DTO/query boundary resolves ambiguity before bounded
evidence-keyset pagination and links each row to `/tokens/{chainId}/{address}`.

The hosted 25-token sample exercised 20/5 pages, ordering, boundary continuity
and several X-Ray links. Normal reads require no live RPC. Existing normalized
persistence was sufficient; measured query behavior did not justify a persistent
projection or new index. Ingestion remains finite and operator-invoked.

### Future directory capabilities

Address search, filters, sorting controls and lifecycle enrichment require
separate reviewed slices. No next capability is selected by MP-006 closure.

Names/symbols must not be used as identity and require the metadata security
boundary before use.

### Creator/deployer history

A later factual history slice may show indexed launches and evidence-backed
roles without introducing a subjective creator score.

### `/methodology`

A later methodology surface should explain provenance, source verification,
derivation, uncertainty, and limitations.

## Architecture and security requirements

The Pons-specific source implementation remains behind the adapter/source
boundary so future sources do not require rewriting core product code.

All chain and metadata values are untrusted input. Follow ADR-003, preserve
provenance, fail closed on source-verification mismatches, and keep lifecycle,
source verification, and risk as independent classifications.

The product read path must not expose Prisma models directly or introduce a live
RPC dependency merely to render already-persisted facts.

## Out of scope

- reviews;
- wallet graph attribution;
- full rich X-Ray analytics;
- full market charts;
- Pigeon Score;
- Proof of Pigeon;
- `$PIGEON` utility;
- custom Market Pigeon contracts;
- signing, transaction submission, or trading.
