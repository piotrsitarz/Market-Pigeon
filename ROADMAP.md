# Market Pigeon — Roadmap

Status: APPROVED FOR FIRST PRODUCT SLICE
Updated: 2026-10-11

Two tracks run in parallel but at different speeds.

# Track A — Product

## P0 — Master / Architecture

Status: COMPLETE ENOUGH TO START

Decisions:

- chain-wide product architecture;
- Pons V2 = first adapter; Pons V1 = separate historical adapter;
- Pigeon Passport + X-Ray + Verified Community Reputation = target;
- Next.js + TypeScript;
- viem;
- Prisma + PostgreSQL;
- no required Docker;
- low-cost/free infrastructure during development;
- on-chain and external data are untrusted input;
- live deployment evidence takes precedence for runtime facts.

## P1 — MVP v0: evidence-first product foundation

Status: IN PROGRESS

Current delivered flow:

```text
Pons V2
-> bounded verified ingestion
-> Neon/PostgreSQL canonical facts/evidence
-> server-only Discovery/X-Ray read boundaries
-> explicit application DTOs
-> persisted Discovery with evidence-keyset pagination
-> Pigeon X-Ray token page
-> hosted Netlify staging
```

Goal: prove that Market Pigeon can transform verified Robinhood Chain protocol
data into understandable product intelligence without exposing persistence
internals or requiring live RPC access in the normal page-rendering path.

### MP-002A — Pons V2 connectivity proof

Status: COMPLETE — merged in PR #2 on 2026-09-20

- provider-agnostic `viem` JSON-RPC client;
- verify chain ID `4663` and Pons V2 factory bytecode;
- decode one real `TokenLaunched` event;
- cross-check factory state and token/curve bytecode;
- read one verified curve reserve interface;
- deterministic, redacted PASS/FAIL output.

MP-002A is chain-first and read-only. It excludes persistence, UI, metadata URL
fetching, snipe-tax or launch quoting, signing, trading, and transactions. The
known upstream source/documentation drift does not authorize guessing an ABI.

The completed proof uses a pinned historical launch, verifies canonical event
and state block hashes, preserves adapter provenance, and fails closed. Its
default anchored mode requires an archive-capable Robinhood Chain RPC.

### MP-003 — Staged persistent Pons V2 indexing

Status: MP-003A COMPLETE; MP-003B/MP-003C DEFERRED

- MP-003A provides finite, operator-invoked Pons V2 backfill with durable
  PostgreSQL/Prisma records, idempotent replay, provenance and canonical
  evidence, checkpoint leases, bounded quarantine, and sanitized logging;
- live polling, provider fallback, and automatic reorg repair remain deferred;
- all stages follow ADR-003 and the staged gates in ADR-004.

The current hosted staging environment still uses MP-003A manually. It does not
run an unattended live indexer. Continuous ingestion remains an explicit future
MP-003B task with cost/reorg/single-writer gates.

### MP-004 — First X-Ray & read path

Status: COMPLETE — verified end-to-end on hosted staging 2026-10-01

Delivered flow:

```text
persisted verified Pons V2 facts
-> server-only query/service layer
-> explicit DTO
-> server-rendered token page
```

Closure proof:

- reviewed Pons V2 launch at block `67363698` persisted through MP-003A;
- hosted Neon staging database migrated successfully;
- Netlify server runtime reads Neon through the pooled connection;
- `/tokens/4663/0x6c6b290C84eFe7531b76BeAc4623Dc4A6CfcFa1B`
  renders the persisted reviewed launch at `https://marketpigeon.netlify.app`;
- normal X-Ray rendering requires no live Robinhood RPC request;
- Prisma Studio was used successfully to inspect the same remote staging data.

The slice includes:

- lookup by canonical `(chainId, tokenAddress)` identity;
- existing normalized MP-003A tables queried through a dedicated service/query
  boundary;
- explicit allow-listed application DTO;
- token identity, source deployment, deployer, curve, quote asset, processing
  provenance, and immutable chain evidence;
- a minimal Next.js token page rendered server-side;
- no live RPC call in the normal page request path.

The slice intentionally excludes token directory/search, a public bulk data API,
market data, arbitrary metadata, creator history, Pons V1, Trust Graph,
reputation, Smart Money, alerts, wallet integration, signing, and trading.

### MP-005 — Pigeon OS Shell and Discovery Foundation

Status: IMPLEMENTED — visual foundation only

MP-005 introduced the reusable Pigeon OS shell and a visual-only `/discovery`
foundation. Placeholder rows deliberately do not imply a reviewed persistence or
query contract.

### MP-006 — Persisted Discovery

Status: COMPLETE — controlled hosted staging validation closed 2026-10-03

- reviewed server-only eligibility, canonical identity, ambiguity resolution,
  provenance and explicit Discovery DTO;
- immutable evidence ordering and bounded opaque keyset cursor pagination;
- server-rendered `/discovery`, qualified verification language, recovery states
  and links to persisted X-Ray;
- 25 eligible real staging tokens, 20/5 hosted pages, verified ordering and
  boundary continuity, no duplicates, and five successful X-Ray transitions;
- bounded hosted latency and read-only PostgreSQL query-plan measurements.

Existing normalized persistence remains sufficient; the measurements did not
justify a new index, projection or cache. No continuous ingestion was introduced.
See `tasks/MP-006.md` for the closure evidence.

The closure did not select a next major feature. The 2026-10-11 research update
recommends the sequence below; formal capability selection remains separate.

### MP-002B — Pons V1 historical adapter

Pons V1 remains a separate later compatibility candidate. V1 coverage is valuable
for origin and deployer history; it was not required for the completed Discovery slice.

### Later P1 slices

MP-007A is selected as a bounded read-only deployment proof; MP-007B/C remain
conditional and unselected. See [MP-007](tasks/MP-007.md) for evidence and gates.
The recommended sequence after that proof is:

```text
MP-007A — Live On-chain Metadata Proof (selected)
-> conditional MP-007B/C — independent enrichment / presentation
-> MP-003B freshness/live-ingestion research and, if approved, minimal ingestion
-> Market Context
-> Creator / Deployer Intelligence
-> Lifecycle enrichment
-> evidence-based ranking/signals
-> cohort/outcome intelligence
```

MP-007A implements and executes only a finite metadata verification harness.
Observed getter support does not authorize persistence, presentation or URL
fetching. Source correspondence/immutability remain qualified; MP-007B is NO-GO
pending the documented runtime review. Market Context and later capabilities
remain unnumbered. Pons V1 remains valuable later historical/creator context.

### MP-003B research priority — freshness

The launch scale in the 2026-10-11 reviewed source research increases the
importance of freshness. Research proceeds in parallel with metadata design;
MP-003B remains unimplemented and separately gated, and staging remains manual.

Compare bounded polling, WebSocket/subscription/event-driven ingestion, and
hybrid approaches against freshness, completeness, request volume, and cost.
Each comparison must cover single-writer behavior across live/backfill,
missed-event recovery, reorg reconciliation, archive requirements, checkpoint
recovery, hard provider/cost limits, and circuit breakers. No transport is
selected by this update.

Minimal live ingestion, if separately approved, still requires ADR-004's isolated
live cursor, deployment-wide writer, persistent daily cap/alerts and hard stop,
bounded runtime/retry/response limits, and reviewed atomic bounded reorg behavior.
MP-003C is not selected. Research-only fee intelligence is tracked in
[`MP-R-003`](tasks/MP-R-003-PONS-V2-FEE-LIFECYCLE.md); it does not change MP-003A.

Not in P1:

- reviews;
- Pigeon Score;
- custom contracts;
- `$PIGEON` utility;
- full charts/trade history;
- transaction submission or trading.

## P2 — Multi-source Passport

Add source adapter(s) based on ecosystem importance. Candidates are not
precommitted. Select them using `tasks/MP-R-001-ROBINHOOD-SOURCE-DISCOVERY.md`.

As of 2026-10-11, additional Robinhood Chain launchpads are WATCH-only future
SourceAdapter candidates. Do not start another launchpad adapter now. Stock Token
APIs/Data Streams and Pons Solana/Pump.fun work are watch opportunities, not
implementation commitments; see [`ECOSYSTEM-WATCH.md`](docs/research/ECOSYSTEM-WATCH.md).

Possible categories:

- other launchpads;
- Uniswap pools;
- canonical Robinhood Stock Token registry;
- relevant protocol registries.

## P3 — Rich Pigeon X-Ray

Later X-Ray enrichment may include:

- supply classification;
- known protocol wallets/contracts;
- fee/value-flow visualization;
- mutable vs immutable creator controls;
- Protocol / admin authority, with attributed control facts and conditions;
- effective holder concentration.

Authority facts must not be converted into SAFE / UNSAFE verdicts. Future fee
metrics must separate collection, pending inventory, conversion, distribution,
and creator credit/claimability as specified in `PRODUCT.md`.

MP-004's first evidence-first token page is intentionally much smaller than
this richer future X-Ray layer.

## P4 — Verified Community Reputation

- wallet authentication;
- structured review model;
- prove whether reviewer interacted/held/traded;
- reviewer history;
- moderation;
- sybil/spam controls.

## P5 — Reputation graph

Connect token, creator, deployer, reviewer, wallet, protocol/source, and related
launches without treating graph proximity as proof of ownership or wrongdoing.

## P6 — Proof of Pigeon

- verified trading source;
- normalization;
- public trader profile;
- proof model;
- versioned metrics.

# Track B — `$PIGEON` Launch

Status: PREPARE — DO NOT DEPLOY (reviewed 2026-10-11)

The reviewed Pons Beta Terms research raises creator-eligibility concerns. The
current public [Terms of Use](https://ponsfamily.com/terms), effective 2026-07-16,
section 03 restricts all EU member states, which includes Poland. The linked page
is titled Terms of Use, not Beta Terms; current applicability to a creator and
launch route must be clarified separately.

Deployment remains gated until public launch status is clear, audit/remediation
status is reviewed, creator eligibility / Terms are clear, and a separate legal
go/no-go exists. Onchain access alone does not satisfy these gates. This does not
establish that the read-only Market Pigeon analytics product is prohibited in
Poland. The product must remain useful without a token.

## L0 — Observe and prepare

Status: PREPARE — DO NOT DEPLOY; LOW INTENSITY

- monitor Pons V2 launch gate and audit changes;
- monitor launch mechanics and economics;
- collect branding/tokenomics hypotheses;
- do not request whitelist yet.

## L1 — Brand / Launch package

A working hosted X-Ray now exists, so lightweight public project communication
is technically supportable. It should describe the working evidence-first
product and roadmap without promising unavailable features, token performance,
or launch dates.

Possible next actions:

- identity;
- domain;
- X;
- landing/launch page;
- canonical messaging.

## L2 — Contact Pons

Trigger is now technically satisfiable because Market Pigeon has a working
hosted X-Ray slice. Contact should still have a concrete integration,
collaboration, ABI, ecosystem, or `$PIGEON` purpose rather than being outreach
for its own sake.

Then contact Pons about integration, `$PIGEON`, V2 access if still required,
and relevant ecosystem collaboration. Earlier contact remains appropriate for a
specific technical dependency such as deployed ABI confirmation.

## L3 — Tokenomics / utility

Decide only after learning from Product Track and ecosystem usage.

## L4 — Launch

Blocked by the Track B go/no-go gates; preparation is not deployment authorization.

- final Pons access check;
- public launch status, creator eligibility / Terms, and separate legal go/no-go;
- current audit/security review;
- current economics/config;
- creator tax/buyback decision;
- canonical contract publication;
- monitoring/runbook.

# Continuous Ecosystem Track

Robinhood Chain changes quickly.

Daily:

- scan new protocols/tools/APIs/launchpads/infrastructure;
- scan official Robinhood Chain developer changes;
- scan Pons changes;
- note relevant new utility/value-capture patterns.

Do not automatically change scope.

Weekly:

- triage findings;
- compare against the current roadmap;
- promote only high-value opportunities into product research, tasks, or ADRs.
