# ADR-001 — Initial Technical Stack

Status: ACCEPTED
Updated: 2026-09-10

## Applications

- `apps/web` — Next.js App Router
- `apps/indexer` — small Node.js/TypeScript process when indexing begins

## Packages

- `packages/chain` — RPC/viem + protocol adapters
- `packages/db` — Prisma schema/client
- `packages/domain` — normalized Market Pigeon models/calculations
- `packages/config` — typed environment config

## Technology

- TypeScript strict
- Next.js
- React
- Node.js 24 LTS
- pnpm 11 workspace
- Turborepo
- viem
- Prisma ORM 7 with the PostgreSQL driver adapter
- PostgreSQL
- Zod
- Vitest
- ESLint/Prettier

## Why viem?

Viem is the preferred EVM interaction layer:

- strong TypeScript typing
- ABI/event decoding
- reads/logs/transactions
- provider-independent JSON-RPC interaction
- compatible with later wagmi wallet integration

Alternatives such as ethers remain possible, but there is no current reason to add a second EVM client.

## Why Prisma?

Market Pigeon will increasingly contain relational product entities such as:

- tokens
- launches
- creators
- reviews
- wallets
- relationships/reputation

Prisma gives a readable schema and strong application-level developer experience.

Raw SQL remains available for specialized analytics later.

## Docker

Not required for initial development.

Add Docker only when deployment portability or local infrastructure makes it useful.

## Infrastructure philosophy

Prefer free/low-cost services during development.

Current likely choices:

- RPC: Alchemy free tier, provider configurable through env
- DB: Neon PostgreSQL free tier initially
- web: local development; hosting decision at first public deployment
- indexer: local during early implementation; cheap always-on host only when continuous public indexing is needed

Do not encode Vercel/Railway/Neon/Alchemy-specific APIs into core domain logic.
