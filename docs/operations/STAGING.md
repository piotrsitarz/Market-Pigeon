# Market Pigeon — Staging Runbook

Status: ACTIVE
Updated: 2026-10-02

## Purpose

This runbook records the current hosted preview/staging topology and the safe
operator workflow for the first real Market Pigeon product slice.

The current hosted environment is **staging**, even though Netlify labels the
`main` deploy context as `production`.

## Topology

```text
Robinhood Chain
  -> archive-capable JSON-RPC provider
  -> operator-invoked MP-003A bounded backfill
  -> Neon `market-pigeon-staging` PostgreSQL
  -> Prisma server-only query boundary
  -> Next.js `apps/web`
  -> Netlify
  -> https://marketpigeon.netlify.app
```

Staging does **not** run an unattended indexer. New chain data appears only when
an operator deliberately runs a bounded MP-003A backfill.

## Hosted web

- Host: Netlify
- Repository branch: `main`
- Monorepo package: `apps/web`
- Staging URL: `https://marketpigeon.netlify.app`
- Runtime database credential: Netlify environment variable `DATABASE_URL`

Netlify uses the Neon **pooled** connection string. Its hostname contains
`-pooler`.

Do not put `ROBINHOOD_RPC_URL` in the web runtime merely to render the current
X-Ray page. The normal X-Ray request path reads persisted PostgreSQL data only.

## Neon staging database

- Project: `market-pigeon-staging`
- Region: AWS Europe Central 1 (Frankfurt)
- Service used: PostgreSQL
- Current role/database names are provider-managed configuration and are not
  application contracts.

Two connection strings point to the same database but serve different workloads.

### Direct connection

The direct Neon hostname does **not** contain `-pooler`.

Use it for deliberate operator-controlled work such as:

- `pnpm db:migrate` against staging;
- MP-003A bounded backfills;
- Prisma Studio inspection;
- other short-lived administrative commands that explicitly target staging.

For the current implementation these commands read `DATABASE_URL`, so an
operator who intentionally targets staging places the direct Neon URL in the
local root `.env` for that session/workflow.

### Pooled connection

The pooled Neon hostname contains `-pooler`.

Use it for Netlify's serverless Next.js runtime. Pooling prevents many short
serverless invocations from each behaving like an unconstrained long-lived
PostgreSQL client.

Do not replace Netlify's pooled runtime URL with the direct URL without a
reviewed reason.

## Secrets

Both connection strings contain database credentials. The RPC URL may contain a
private provider key.

Never:

- commit either database connection string;
- paste credentials into documentation, PR descriptions, issues, logs, or
  screenshots;
- expose database credentials or the private RPC URL to client-side code;
- log complete private provider URLs.

Repository examples must contain placeholders only.

## Apply migrations to a new/stale staging database

Before running migrations, deliberately verify that the root `.env`
`DATABASE_URL` points to the intended **direct** Neon staging endpoint.

Then run:

```bash
pnpm db:migrate
```

`db:migrate` applies checked-in migrations with `prisma migrate deploy`. It does
not create a new migration.

Do not rerun migrations merely because a machine, Neon compute, or Docker was
restarted. Run them when initializing a database or after pulling a newly
checked-in migration.

## Seed one reviewed real launch

The smallest reviewed end-to-end staging proof is the pinned Pons V2 launch at
block `67363698`.

With root `.env` containing the direct Neon staging `DATABASE_URL` and the
archive-capable `ROBINHOOD_RPC_URL`, run:

```bash
pnpm --filter @market-pigeon/indexer backfill -- --from-block 67363698 --to-block 67363698 --provider-alias alchemy
```

A successful run ends with structured events equivalent to:

```text
run_start       code=OK
checkpoint_commit code=OK
run_finish      code=OK stage=run_complete
```

The reviewed X-Ray route is:

```text
https://marketpigeon.netlify.app/tokens/4663/0x6c6b290C84eFe7531b76BeAc4623Dc4A6CfcFa1B
```

Expected persisted evidence includes block `67363698`, log index `6`, and the
reviewed Pons V2 launch/factory provenance already pinned by the adapter.

## Inspect staging through Prisma Studio

No Docker startup or migration is required merely to inspect an already migrated
Neon staging database.

When the root `.env` deliberately points to the direct Neon staging connection,
run:

```bash
pnpm --filter @market-pigeon/db exec prisma studio
```

Prisma Studio is served locally, but its data is remote Neon staging data.
Treat edits in Studio as real staging mutations.

Useful models for sanity checks include:

- `PonsV2LaunchFact`;
- `RawLogEvidence`;
- `ProcessingOutcome`;
- `IngestionRun`;
- `CheckpointStream`;
- `Asset`;
- `SourceDeployment`.

## Local PostgreSQL vs remote staging

`pnpm db:up` only starts the supplied local Docker PostgreSQL service. It does
not choose the active database.

The active `DATABASE_URL` chooses the database used by Prisma, migrations,
Prisma Studio, and MP-003A.

Therefore:

- local Docker URL -> local PostgreSQL;
- direct Neon URL -> remote staging PostgreSQL;
- Netlify pooled Neon URL -> the same remote staging data through the pooler.

Do not assume that starting Docker changes an `.env` that still points at Neon.

## Deployments

A merge to `main` triggers the Netlify staging deployment. Changes to Netlify
environment variables can also require/recommend a fresh deploy so the deployed
runtime uses the intended configuration.

The current build targets `apps/web` from the monorepo and uses Turborepo. pnpm
script-time dependency verification is disabled at the workspace level because
Netlify already installs dependencies before parallel Turbo builds; this avoids
concurrent pnpm installs racing in the shared build directory.

## Current ingestion boundary

MP-003A is finite and operator-invoked. Do not turn this runbook into a scheduler
or repeatedly scan open-ended ranges.

Unattended continuous ingestion belongs to MP-003B and requires its reviewed
stage gates, including an isolated live cursor, a single deployment-wide writer,
persistent daily cost caps/alerts, circuit breaking, and bounded reorg behavior.

## Staging completion proof

The first staging slice was accepted after all of the following succeeded:

1. Netlify built and served `apps/web` from the monorepo.
2. Neon staging accepted all checked-in Prisma migrations.
3. Netlify reached Neon through the pooled `DATABASE_URL`.
4. MP-003A persisted the reviewed Pons V2 launch through the direct connection.
5. The public staging X-Ray rendered that persisted record without a live RPC
   call in the page request.
6. Prisma Studio successfully inspected the same remote Neon staging database.
