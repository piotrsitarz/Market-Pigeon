# Market Pigeon

Market Pigeon is a trust and intelligence layer for Robinhood Chain.

MP-001 established the monorepo foundation. MP-002A proved the reviewed Pons V2
read path. MP-003A is complete and provides finite, restart-safe PostgreSQL/Prisma
persistence for verified Pons V2 launches, provenance, evidence, outcomes, and
checkpoints.

The current delivery target is **MP-004 — First X-Ray & Read Path**: the first
browser-visible product slice backed by Market Pigeon's own persisted data.

## Current product flow

```text
Pons V2
-> MP-003A verified persistence
-> server-only query/service layer
-> explicit application DTO
-> server-rendered Pigeon X-Ray token page
```

MP-004 intentionally does not add live indexing, a public bulk data API,
arbitrary metadata fetching, Trust Graph, wallet integration, or trading.

## Requirements

- Node.js 24 LTS (`>=24 <25`; see `.nvmrc`)
- pnpm 11.27.0 (pinned by `packageManager`)

Enable the pinned pnpm version with Corepack:

```bash
corepack enable
corepack install
```

## Install

```bash
pnpm install
```

## Environment

1. Copy `.env.example` to `.env`.
2. Set real values for:
   - `DATABASE_URL`
   - `ROBINHOOD_RPC_URL`
   - `NODE_ENV` (optional; defaults to `development`)

Never commit `.env` or print the private RPC URL.

For MP-004, the normal token-page request path reads persisted PostgreSQL data
and must not require `ROBINHOOD_RPC_URL`.

## Run Web App

```bash
pnpm dev:web
```

Current baseline routes before MP-004 implementation:

- `/`
- `/health`

MP-004 will add the first token route:

```text
/tokens/[chainId]/[address]
```

The first page is server-rendered by default. Database/query code remains
server-only and the browser does not require an anonymous public JSON endpoint
to render token data.

## Run Indexer Skeleton

```bash
pnpm dev:indexer
```

The indexer validates env, logs startup, handles `SIGINT`/`SIGTERM`, and exits
cleanly.

## Pons V2 Connectivity Proof

Set `ROBINHOOD_RPC_URL` to an archive-capable Robinhood Chain mainnet endpoint,
then run:

```bash
pnpm --filter @market-pigeon/indexer connectivity
```

The default command verifies a pinned historical launch at its event block and
therefore requires historical state access. It is read-only, prints
deterministic redacted `PASS`/`FAIL` output, and never requires
`DATABASE_URL`.

## MP-003A finite backfill

MP-003A is a manually started finite persistent backfill. It is not an
unattended live crawler. See `tasks/MP-003.md` for the reviewed boundaries.

## All Apps (Turbo)

```bash
pnpm dev
```

## Quality Commands

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

## Project documentation

- [`PRODUCT.md`](PRODUCT.md) — product definition and intelligence strategy
- [`ROADMAP.md`](ROADMAP.md) — delivery sequence
- [`docs/architecture/README.md`](docs/architecture/README.md) — architecture map
- [`docs/architecture/ADR-003-UNTRUSTED-ONCHAIN-DATA.md`](docs/architecture/ADR-003-UNTRUSTED-ONCHAIN-DATA.md) — trust boundary and data safety
- [`docs/architecture/ADR-004-OBSERVABILITY-AND-COST-CONTROLS.md`](docs/architecture/ADR-004-OBSERVABILITY-AND-COST-CONTROLS.md) — staged ingestion safeguards
- [`docs/product/MVP-V0.md`](docs/product/MVP-V0.md) — MVP product boundary
- [`tasks/MP-003.md`](tasks/MP-003.md) — completed MP-003A and deferred MP-003B/C
- [`tasks/MP-004.md`](tasks/MP-004.md) — current first X-Ray/read-path slice
- [`tasks/NEXT.md`](tasks/NEXT.md) — immediate execution order

All on-chain and external data is treated as untrusted application input. See
ADR-003 before adding a new data source, metadata path, or rendering boundary.
