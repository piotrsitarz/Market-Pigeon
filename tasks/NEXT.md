# Next actions

Updated: 2026-10-01

## Now

1. Use MP-005's visual-only Discovery foundation to define a separate, reviewed
   Discovery data/read boundary. It must not infer a market or intelligence
   contract from placeholder rows.
2. Keep the first product slices deliberately narrow: no new read-model table,
   live RPC dependency, arbitrary metadata, Trust Graph, wallet integration, or
   trading.
3. Keep MP-003B and MP-003C deferred while persisted-data product reads are
   completed and evaluated.
4. Keep `MP-DEV-001` as an optional local-development convenience rather than a
   blocker for product read work.

## MP-004 delivery boundary

The target flow is:

```text
persisted MP-003A canonical facts
-> server-only query/service layer
-> explicit application DTO
-> server-rendered token page
```

The first token page is identified by `(chainId, tokenAddress)` and exposes only
reviewed persisted identity, source, launch-fact, processing, and evidence
fields.

Normal page rendering must not require Robinhood RPC access. Persistence models
must not be exposed directly to the browser, and the browser must not require a
public data API to render the page.

A public developer/data API is a later product decision. If an HTTP API is kept
for internal integration or testing during MP-004, it must be treated as
non-public and protected independently from the page-rendering path.

## After MP-005

1. Implement the reviewed Discovery read contract and first real persisted rows
   without treating visual placeholders as a data model or adding unsupported
   market/intelligence fields.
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

## Do not do yet

- run a scheduler or unattended continuous indexer;
- implement MP-003B/MP-003C inside MP-004;
- create a public bulk data API;
- expose Prisma models or raw evidence payloads as a browser contract;
- fetch arbitrary token metadata URLs;
- implement Trust Graph, Smart Money, AI verdicts, or community reputation;
- implement signing, trading, wallet integration, or transaction submission;
- decide `$PIGEON` utility or deploy a token;
- pay for production infrastructure before measured usage requires it.

## Contact-Pons trigger

Contact Pons when:

- a demonstrable Pigeon Passport/X-Ray slice exists;
- Market Pigeon positioning is stable;
- a real product link or demo can be shared;
- launch access or collaboration is relevant.

Earlier technical contact is justified only when required to confirm a deployed
ABI or obtain testnet access.
