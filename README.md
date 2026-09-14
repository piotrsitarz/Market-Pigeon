# Market Pigeon

Market Pigeon is a trust and intelligence layer for Robinhood Chain.

MP-001 bootstraps the monorepo foundation only.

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

The indexer validates env, logs startup, handles `SIGINT`/`SIGTERM`, and exits cleanly.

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
