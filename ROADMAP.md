# Market Pigeon — Roadmap

Status: APPROVED FOR FIRST PRODUCT SLICE
Updated: 2026-10-03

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

The next P1 product slice remains a deliberate planning decision among approved
roadmap candidates. No next major feature is selected by this closure.

### MP-002B — Pons V1 historical adapter

Pons V1 remains a separate later compatibility candidate. V1 coverage is valuable
for origin and deployer history; it was not required for the completed Discovery slice.

### Later P1 slices

Candidates for a separately selected next P1 slice include:

- lifecycle projection from persisted verified facts;
- creator/deployer history;
- safely bounded metadata only after a dedicated security review;
- richer X-Ray enrichment;
- MP-003B continuous ingestion when product usage justifies automatic freshness.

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
- effective holder concentration.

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

## L0 — Observe and prepare

Status: NOW, LOW INTENSITY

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

- final Pons access check;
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
