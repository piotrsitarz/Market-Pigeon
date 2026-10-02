# Next actions

Updated: 2026-10-02

## Now

1. Define the reviewed Discovery data/read boundary on top of MP-005's
   visual-only foundation.
2. Query only persisted, reviewed MP-003A facts; do not infer market,
   intelligence, or metadata fields from placeholder columns.
3. Keep the first Discovery slice server-side and narrow: explicit eligibility,
   ordering/pagination, provenance, deterministic empty/error states, and links
   into the existing X-Ray route.
4. Keep MP-003B and MP-003C deferred while persisted-data product reads are
   completed and evaluated.
5. Use the hosted staging environment and `docs/operations/STAGING.md` for
   end-to-end verification.

## Completed foundation

MP-004 is complete and verified on hosted staging:

```text
Robinhood Chain
-> operator-invoked MP-003A bounded backfill
-> Neon staging PostgreSQL
-> server-only query/service layer
-> explicit application DTO
-> Next.js X-Ray on Netlify
```

The reviewed historical Pons V2 launch at block `67363698` is persisted in Neon
staging and renders at:

```text
https://marketpigeon.netlify.app/tokens/4663/0x6c6b290C84eFe7531b76BeAc4623Dc4A6CfcFa1B
```

Normal X-Ray rendering does not require Robinhood RPC access. Persistence models
are not exposed directly to the browser, and the browser does not require a
public data API to render the page.

MP-005 is also implemented as a visual-only Pigeon OS shell and `/discovery`
foundation. Its placeholder rows are not a data contract.

## Next Discovery boundary

The next product task should explicitly decide:

- which persisted records are eligible for listing;
- canonical row identity;
- source/provenance fields shown in the list;
- deterministic sort order;
- pagination/cursor semantics;
- how a row links to `/tokens/{chainId}/{address}`;
- empty/not-found/error behavior;
- whether the existing normalized tables remain sufficient or measured query
  needs justify a read projection later.

Start with persisted fields that already exist and are reviewable. Do not add
price, market cap, volume, liquidity, holder concentration, Smart Money, risk,
or arbitrary metadata merely because the visual table currently has placeholder
columns for future product direction.

## Staging operating rule

The hosted environment at `https://marketpigeon.netlify.app` is Market Pigeon
staging. Netlify reads Neon through a pooled database connection. Deliberate
local staging migrations, bounded backfills, and Prisma Studio use the direct
Neon connection.

There is no unattended staging indexer. New chain data is added through bounded
MP-003A operator runs until MP-003B is separately designed and approved.

## After the first real Discovery slice

1. Evaluate whether additional Pons V2 sample data is useful for Discovery UX
   and pagination testing; add it through controlled bounded backfills rather
   than an ad-hoc live crawler.
2. Evaluate Pons V1 historical coverage as a separate adapter.
3. Perform `MP-R-001` source discovery without blocking the Pons V2 product
   slice.
4. Add metadata only after a dedicated SSRF/content-safety design and review.
5. Design MP-003B separately when continuous ingestion is product-necessary.
6. Design MP-003C only when measured production load requires concurrency,
   provider fallback, compression, or shared budgets.
7. Introduce a persistent read projection only when multiple consumers,
   measured query complexity, aggregation, or version-selection requirements
   justify it.
8. Return to X-Ray/Discovery UI polish after the real data contract is stable,
   prioritizing interaction based on actual fields rather than placeholder UI.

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
