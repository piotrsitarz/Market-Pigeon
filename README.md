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
- Docker Desktop (or Docker Engine) with Docker Compose v2 for the supplied local PostgreSQL setup

Enable the pinned pnpm version with Corepack:

```bash
corepack enable
corepack install
```

## Install

```bash
pnpm install
```

## Local development

Docker is required for this repository's supplied local PostgreSQL workflow. It
is opt-in; the application does not otherwise require Docker.

Start the persistent local PostgreSQL 16 container and wait until its healthcheck
passes:

```bash
pnpm db:up
```

`db:up` has a bounded 60-second wait, so commands such as `pnpm db:migrate` can
run immediately after it returns successfully. The service listens only on
`127.0.0.1:5432`. `pnpm db:down` stops and removes the container and network but
keeps its named volume; ordinary container restarts also preserve the database.
Use `pnpm db:logs` to follow PostgreSQL logs.

Copy `.env.example` to the root `.env` and set:

```dotenv
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/market_pigeon
ROBINHOOD_RPC_URL=https://robinhood-mainnet.g.alchemy.com/v2/REPLACE_WITH_YOUR_PRIVATE_API_KEY
NODE_ENV=development
```

`ROBINHOOD_RPC_URL` must be an archive-capable Robinhood Chain endpoint for the
connectivity proof and historical backfill. Never commit or print its private
secret/key.

Apply the checked-in Prisma migrations, then generate the Prisma client:

```bash
pnpm db:migrate
pnpm db:generate
```

`db:migrate` uses the existing database workspace Prisma configuration, which
loads the root `.env`. Migrations are needed for a new database or after pulling
new migrations, not on every computer restart. Prisma generation is likewise
needed after Prisma/schema/dependency changes, not on every restart.

The indexer reads the root `.env`. For local Next.js development, create
`apps/web/.env.local` containing only the required server-side database URL:

```dotenv
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/market_pigeon
```

Run the web app:

```bash
pnpm dev:web
```

After initial setup, normal daily development is essentially:

```bash
pnpm db:up
pnpm dev:web
```

## Environment

For MP-004, the normal token-page request path reads persisted PostgreSQL data
and must not require `ROBINHOOD_RPC_URL`.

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
unattended live crawler. With PostgreSQL migrated and an archive-capable
`ROBINHOOD_RPC_URL` in the root `.env`, the smallest reviewed real-data example
is the single known launch block:

```bash
pnpm --filter @market-pigeon/indexer backfill -- --from-block 67363698 --to-block 67363698
```

After it completes, open the reviewed persisted X-Ray example at:

```text
/tokens/4663/0x6c6b290C84eFe7531b76BeAc4623Dc4A6CfcFa1B
```

The page is server-rendered from persisted data; its normal request path does
not require a live RPC request. See `tasks/MP-003.md` for the reviewed
backfill boundaries.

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
