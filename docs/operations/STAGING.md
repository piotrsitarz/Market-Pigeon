# Market Pigeon — Staging Runbook

Status: ACTIVE
Updated: 2026-10-03

## Purpose

This runbook records the current hosted preview/staging topology and the safe
operator workflow for persisted Market Pigeon Discovery and X-Ray.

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

Do not put `ROBINHOOD_RPC_URL` in the web runtime merely to render Discovery or
X-Ray. Their normal request paths read persisted PostgreSQL data only.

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

## Controlled multi-launch Discovery validation — MP-006C

MP-006 closed on 2026-10-03 with **25 eligible unique real tokens**, comprising
the existing reviewed seed and 24 explicitly approved one-block MP-003A runs.
This is a finite validation sample, not current or complete chain coverage.

For a new controlled sample:

1. Read this runbook and the active task. Check the effective `DATABASE_URL`
   without printing it: present, Neon target, direct hostname without `-pooler`.
   Verify the intended staging target before any mutation. Keep Netlify pooled.
2. Confirm the merged MP-006B persisted `/discovery` is deployed. Count eligible
   rows with the actual MP-006A query **and mapper**, including ambiguity and
   canonical identity rules, inside a bounded read-only transaction. Raw table
   counts do not establish Discovery eligibility; check active writer claims.
3. If more rows are needed, use a temporary read-only probe with the reviewed
   factory/event and configured RPC. Start narrowly, expand incrementally, and
   stop for permission before exceeding approximately 2,000 blocks. Reduce
   windows on provider limits; do not introduce a crawler. Returned events are
   candidates, not verified launches.
4. Construct exact finite commands and obtain operator approval before staging
   backfill. Prefer launch-containing single blocks under the current one-block
   fetch/one-log commit limits. Each run retains the 80-attempt/300-second caps
   and persistence reserves; do not assume a large range or busy block fits.
5. Execute only approved commands, sequentially, using the direct connection
   and archive-capable RPC. Before the next run, require terminal
   `code=OK stage=run_complete`, persisted run status `completed`, and no
   quarantine admission. Successful runs leave database `terminalCode` null.
   Stop on any non-success, unexpected quarantine, verification/canonicality/
   provenance/processing conflict, claim loss or attempt/runtime exhaustion.
   Report sanitized code/stage; do not bypass verification or manually repair data.
6. Recount actual eligible unique tokens and stop adding data once sufficient
   for real pagination (more than 20; approximately 25–30 preferred). Validate
   the hosted product and measure its query before documenting closure.

### Exact approved sample record

The following blocks were processed once each, in this order, with
`fromBlock == toBlock`:

```text
67363307 67363410 67363480 67363486 67363547 67363588
67363608 67363768 67363772 67363800 67363974 67363986
67364105 67364140 67364224 67364229 67364237 67364253
67364340 67364449 67364552 67364677 67364760 67364859
```

Each executed command had this exact form (PowerShell used `pnpm.cmd`):

```bash
pnpm --filter @market-pigeon/indexer backfill -- --from-block <BLOCK> --to-block <BLOCK> --provider-alias alchemy
```

All 24 runs completed, each with 20 RPC attempts, one verified outcome and zero
quarantine admissions: **480 attempts total**, all block checkpoints committed,
all writer claims released, no terminal failures. The preflight found 26 unique
candidate events; the existing seed `67363698` was retained and reserve
`67364913` was not ingested. Phase 2 did no additional scanning or manual data
edits. This historical approval does not authorize additional blocks or runs.

### Hosted Discovery and X-Ray smoke

Open `https://marketpigeon.netlify.app/discovery` in a browser and compare the
completed rendered DOM with the actual MP-006A DTOs. React streaming can leave
temporary cells/templates in raw response HTML; do not mistake those for the
completed browser view.

- Check Token, Source, Deployer, Curve, Quote, Block, Verification and X-Ray
  columns, persisted/manual coverage language, and qualified canonicality.
- With this sample, page 1 has exactly 20 rows. Click its opaque next link for
  five page-2 rows. Compare the reviewed block-descending/log-descending/
  lowercase-address-ascending order, canonical identities and original lookahead.
- Require no duplicates or lost boundary record. The validated boundary was
  `(67363588, log 4)` -> `(67363547, log 6)`. Click Return to first page and
  require the original first page. Do not infer total pages or chain coverage.
- Follow several X-Ray links and match chain/address and block/log evidence.
  Closure checked page-1 rows 1/10/20 and page-2 rows 1/5. Normal reads use the
  server-only persisted DB boundaries; browser observation found zero RPC calls.

`/discovery` is dynamic: the approved database sample appeared without a code
redeploy. New data still requires deliberate finite operator ingestion.

### Observational latency and query-plan record

Use a small **sequential** sample: 20 first-page requests and 10 to a real cursor
page. Record min/p50/p95/max for the command's available TTFB/total timing.
Do not perform concurrent load testing or describe internet timing as DB latency.

MP-006C used curl 8.11.1 `time_starttransfer` and `time_total`; all 30 requests
returned HTTP 200. Milliseconds, conventional median p50, nearest-rank p95:

| Page / timing  | Requests | Minimum |     p50 |     p95 |  Maximum |
| -------------- | -------: | ------: | ------: | ------: | -------: |
| First / TTFB   |       20 | 338.642 | 512.208 | 676.653 |  702.593 |
| First / total  |       20 | 503.942 | 669.520 | 829.788 | 1524.744 |
| Cursor / TTFB  |       10 | 350.799 | 525.789 | 599.608 |  599.608 |
| Cursor / total |       10 | 506.604 | 644.546 | 717.338 |  717.338 |

For the plan, use the exact SQL and bound values produced by `findDiscovery`
for the first page. Run `EXPLAIN (ANALYZE, BUFFERS)` in a bounded read-only
transaction against direct staging. Use a temporary diagnostic; do not commit a
permanent utility solely for this measurement or expose connection details.

The measured warm 25-token sample reported **7.975 ms planning**, **0.749 ms
execution**, 21 returned candidates including lookahead, a 25-record ambiguity
window, 324 shared-buffer hits, zero shared-buffer reads and zero temporary
reads/writes. Existing index/bitmap paths and 50/37 KiB in-memory quicksorts
were sufficient. The measurements justified no new index, projection, migration
or cache and establish no SLA or larger-scale performance guarantee. Stop and
report unexpectedly poor performance for separate review before implementing
an optimization.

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
