# Market Pigeon

Market Pigeon is a trust and intelligence layer for Robinhood Chain.

MP-001 established the monorepo foundation. MP-002A proved the reviewed Pons V2
read path. MP-003A is complete and provides finite, restart-safe PostgreSQL/Prisma
persistence for verified Pons V2 launches, provenance, evidence, outcomes, and
checkpoints. MP-004 is complete and provides the first browser-visible X-Ray
read from persisted Market Pigeon data. MP-005 established the Pigeon OS shell
and visual Discovery foundation. MP-006 is complete: reviewed persisted
Discovery, evidence-keyset pagination, and Discovery -> X-Ray navigation were
validated on hosted staging with 25 eligible real tokens.

## Current product flow

```text
Robinhood Chain (Pons V2 first source adapter)
-> bounded verified ingestion
-> persisted normalized facts/evidence
-> server-only Discovery/X-Ray read boundaries
-> explicit application DTOs
-> server-rendered persisted Discovery
-> Pigeon X-Ray token page
```

The current product reads intentionally do not add live indexing, a public
bulk data API, arbitrary metadata fetching, Trust Graph, wallet integration, or
trading.

## Hosted staging

The current hosted staging application is:

```text
https://marketpigeon.netlify.app
```

It is deployed from `main` by Netlify and reads the remote Neon
`market-pigeon-staging` PostgreSQL database. Netlify calls this its production
context, but for Market Pigeon it is the **staging environment**, not a product
production environment.

The current staging data flow is:

```text
Robinhood Chain
-> operator-invoked MP-003A bounded backfill
-> Neon staging PostgreSQL
-> Prisma server-only read boundary
-> Next.js on Netlify
-> marketpigeon.netlify.app
```

There is no unattended continuous indexer in staging. MP-003A is still a
manually started finite backfill. Continuous ingestion remains the separate
MP-003B design boundary.

See [`docs/operations/STAGING.md`](docs/operations/STAGING.md) for the staging
runbook, direct-vs-pooled database connection rules, migrations, Prisma Studio,
and the verified smoke-test route.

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

After initial setup, normal daily development with the supplied local database
is essentially:

```bash
pnpm db:up
pnpm dev:web
```

If the root `.env` is deliberately pointed at remote Neon staging instead, do
not start Docker merely to use that remote database. The selected
`DATABASE_URL` determines which PostgreSQL instance Prisma, migrations, Studio,
and MP-003A target.

## Environment

For normal Discovery and token-page reads, persisted PostgreSQL data is sufficient;
`ROBINHOOD_RPC_URL` is not required by the web request.

Staging uses two connection paths to the same Neon database:

- **direct connection** (host without `-pooler`) for operator-controlled local
  migrations, bounded backfills, and Prisma Studio;
- **pooled connection** (host with `-pooler`) for the Netlify serverless runtime.

Both are credentials and must stay in local/hosted environment configuration,
never in committed files, logs, screenshots, or browser code.

## Run Indexer Skeleton

```bash
pnpm dev:indexer
```

The indexer validates env, logs startup, handles `SIGINT`/`SIGTERM`, and exits
cleanly. This skeleton is not the future live indexing loop.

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
pnpm --filter @market-pigeon/indexer backfill -- --from-block 67363698 --to-block 67363698 --provider-alias alchemy
```

After it completes, open the reviewed persisted X-Ray example at:

```text
/tokens/4663/0x6c6b290C84eFe7531b76BeAc4623Dc4A6CfcFa1B
```

The hosted staging form is:

```text
https://marketpigeon.netlify.app/tokens/4663/0x6c6b290C84eFe7531b76BeAc4623Dc4A6CfcFa1B
```

The page is server-rendered from persisted data; its normal request path does
not require a live RPC request. See `tasks/MP-003.md` for the reviewed
backfill boundaries.

## Inspect the selected database

Prisma Studio uses the `DATABASE_URL` selected by the repository's Prisma
configuration. To inspect the current database through a local browser UI:

```bash
pnpm --filter @market-pigeon/db exec prisma studio
```

When the root `.env` points to the direct Neon staging connection, Studio is
local but the data being viewed and edited is remote staging data.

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
- [`docs/operations/STAGING.md`](docs/operations/STAGING.md) — Netlify/Neon staging runbook
- [`docs/architecture/ADR-003-UNTRUSTED-ONCHAIN-DATA.md`](docs/architecture/ADR-003-UNTRUSTED-ONCHAIN-DATA.md) — trust boundary and data safety
- [`docs/architecture/ADR-004-OBSERVABILITY-AND-COST-CONTROLS.md`](docs/architecture/ADR-004-OBSERVABILITY-AND-COST-CONTROLS.md) — staged ingestion safeguards
- [`docs/product/MVP-V0.md`](docs/product/MVP-V0.md) — MVP product boundary
- [`tasks/MP-003.md`](tasks/MP-003.md) — completed MP-003A and deferred MP-003B/C
- [`tasks/MP-004.md`](tasks/MP-004.md) — completed first X-Ray/read-path slice
- [`tasks/MP-005.md`](tasks/MP-005.md) — implemented visual-only Pigeon OS/Discovery foundation
- [`tasks/MP-006.md`](tasks/MP-006.md) — completed persisted Discovery and controlled staging validation
- [`tasks/NEXT.md`](tasks/NEXT.md) — immediate execution order

All on-chain and external data is treated as untrusted application input. See
ADR-003 before adding a new data source, metadata path, or rendering boundary.
