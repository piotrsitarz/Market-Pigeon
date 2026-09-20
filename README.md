# Market Pigeon

Market Pigeon is a trust and intelligence layer for Robinhood Chain.

MP-001 established the monorepo foundation. MP-002A is complete: Market Pigeon
can verify a reviewed Pons V2 launch against live Robinhood Chain logs, contract
state, runtime code, canonical block hashes, and curve reserves. The next
delivery target is MP-003A: a finite, persistent Pons V2 backfill.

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

## Run Web App

```bash
pnpm dev:web
```

Web routes:

- `/`
- `/health`

## Run Indexer Skeleton

```bash
pnpm dev:indexer
```

The indexer validates env, logs startup, handles `SIGINT`/`SIGTERM`, and exits
cleanly.

## Run the Pons V2 Connectivity Proof

Set `ROBINHOOD_RPC_URL` to an archive-capable Robinhood Chain mainnet endpoint,
then run:

```bash
pnpm --filter @market-pigeon/indexer connectivity
```

The default command verifies a pinned historical launch at its event block and
therefore requires historical state access. It is read-only, prints
deterministic redacted `PASS`/`FAIL` output, and never requires
`DATABASE_URL`.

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

- [`PRODUCT.md`](PRODUCT.md) — product definition and boundaries
- [`ROADMAP.md`](ROADMAP.md) — delivery sequence
- [`docs/architecture/README.md`](docs/architecture/README.md) — architecture map
- [`docs/architecture/ADR-004-OBSERVABILITY-AND-COST-CONTROLS.md`](docs/architecture/ADR-004-OBSERVABILITY-AND-COST-CONTROLS.md) — staged diagnostics, reliability, and cost controls
- [`docs/product/MVP-V0.md`](docs/product/MVP-V0.md) — first product slice
- [`docs/research/PONS-V1-V2.md`](docs/research/PONS-V1-V2.md) — protocol research
- [`tasks/MP-002.md`](tasks/MP-002.md) — completed connectivity proof
- [`tasks/MP-003.md`](tasks/MP-003.md) — staged indexing plan; MP-003A is next

All on-chain and external data is treated as untrusted application input. See
ADR-003 before adding a new data source or metadata path.
