# Next actions

Updated: 2026-10-10

## Public Preview homepage

The public `/` page now presents the working read-only Discovery and X-Ray
product, with reviewed historical sample previews and explicit limited-coverage
language. It is static, sits outside PigeonShell, and performs no database, RPC
or external data reads. The application wordmark links back to `/`.

This presentation slice falls under the existing `ROADMAP.md` L1 Brand / Launch
package; it does not select MP-007 or add a data capability. The approved Evidence
Cut + G2 Gold Structure identity is integrated into the homepage and application
shell, with brand gold kept separate from semantic verified/success green.
Canonical production SVGs live in `apps/web/public/brand/`; App Router icons live
at `apps/web/app/icon.svg`, `apps/web/app/apple-icon.png` and
`apps/web/app/favicon.ico`. SVG geometry is unchanged. The temporary asset intake
and unused review/marketing exports are removed. The X account link remains
pending; no OG artwork, PWA or animated Observer is introduced.

## Now

1. The small Discovery/X-Ray product UX slice was selected and completed using
   existing DTO facts only: scannable Discovery columns, a deterministic X-Ray
   summary, an evidence trail and clearer detail sections. It adds no new data
   capability and is not MP-007. Select the next P1 data capability separately
   from the approved roadmap candidates.
2. Keep MP-003B and MP-003C deferred unless separately designed and approved.
3. Keep new staging data operator-invoked and finite, following
   `docs/operations/STAGING.md`; the 25-token validation sample is sufficient.

## Completed foundation

MP-004 and MP-006 are complete and verified on hosted staging:

```text
Robinhood Chain
-> operator-invoked MP-003A bounded backfill
-> Neon staging PostgreSQL
-> server-only Discovery/X-Ray read boundaries
-> explicit application DTOs
-> persisted Discovery with evidence-keyset pagination
-> Next.js X-Ray on Netlify
```

The reviewed historical Pons V2 launch at block `67363698` is persisted in Neon
staging and renders at:

```text
https://marketpigeon.netlify.app/tokens/4663/0x6c6b290C84eFe7531b76BeAc4623Dc4A6CfcFa1B
```

Normal Discovery/X-Ray rendering does not require Robinhood RPC access. Persistence models
are not exposed directly to the browser, and the browser does not require a
public data API to render the page.

MP-005 established the shared Pigeon OS shell and visual foundation. MP-006
replaced the Discovery placeholders with reviewed persisted rows.

## Completed Discovery — MP-006

MP-006A/B delivered explicit eligibility and ambiguity rules, a server-only DTO,
immutable ordering, bounded opaque cursor pagination, recovery states and X-Ray
links. MP-006C closed the slice through 24 explicitly approved single-block
MP-003A runs and read-only validation on hosted staging:

- 25 unique eligible real tokens, with 20/5 hosted pages;
- ordering and lookahead boundary preserved, no duplicates, first-page reset;
- five successful X-Ray link transitions, including two from page 2;
- bounded hosted latency and real PostgreSQL query-plan measurement;
- existing normalized persistence remains sufficient, with no justified new
  projection/index/cache and no continuous indexer.

See `tasks/MP-006.md` for the measurements and exact staging sample strategy.
Future market, intelligence and metadata fields require separate review.

## Staging operating rule

The hosted environment at `https://marketpigeon.netlify.app` is Market Pigeon
staging. Netlify reads Neon through a pooled database connection. Deliberate
local staging migrations, bounded backfills, and Prisma Studio use the direct
Neon connection.

There is no unattended staging indexer. New chain data is added through bounded
MP-003A operator runs until MP-003B is separately designed and approved.

## Planning candidates after Discovery

Choose the next P1 slice from `ROADMAP.md`, based on evidence and product value.
Candidates include factual creator/deployer history, lifecycle enrichment,
richer X-Ray and Pons V1 compatibility. Metadata requires its dedicated security
review. These are candidates, not implementation instructions.

MP-003B needs a separate approval when automatic freshness becomes necessary;
MP-003C needs measured load and its coordination controls. A read projection
likewise requires a measured query or consumer requirement.

## Do not do yet

- run a scheduler or unattended continuous indexer;
- implement MP-003B/MP-003C inside the Discovery read task;
- create a public bulk data API;
- expose Prisma models or raw evidence payloads as a browser contract;
- fetch arbitrary token metadata URLs;
- implement Trust Graph, Smart Money, AI verdicts, or community reputation;
- implement signing, trading, wallet integration, or transaction submission;
- decide `$PIGEON` utility or deploy a token;
- pay for production infrastructure before measured usage requires it.

## Contact-Pons trigger

The technical trigger is now satisfied because a demonstrable hosted X-Ray
exists. Contact Pons when there is a concrete reason such as integration,
collaboration, deployed ABI clarification, ecosystem access, or a defined
`$PIGEON` launch dependency.
