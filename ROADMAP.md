# Market Pigeon — Roadmap

Status: APPROVED FOR FIRST PRODUCT SLICE
Updated: 2026-09-29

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

Current target flow:

```text
Pons V2
-> bounded verified ingestion
-> PostgreSQL canonical facts/evidence
-> server-only read/query layer
-> explicit application DTO
-> Pigeon X-Ray token page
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

### MP-004 — First X-Ray & read path

Status: NEXT PRODUCT SLICE

MP-004 is the first visible product slice built from MP-003A persistence.

Target:

```text
persisted verified Pons V2 facts
-> server-only query/service layer
-> explicit DTO
-> server-rendered token page
```

MP-004 must end with one real historical Pons V2 token being viewable in the
browser from Market Pigeon's own persisted data.

The slice includes:

- lookup by canonical `(chainId, tokenAddress)` identity;
- existing normalized MP-003A tables queried through a dedicated service/query
  boundary;
- explicit allow-listed application DTO;
- token identity, source deployment, deployer, curve, quote asset, processing
  provenance, and immutable chain evidence;
- a minimal Next.js token page rendered server-side;
- no live RPC call in the normal page request path.

The slice intentionally excludes:

- token directory/search;
- a new persistent read-model/projection table;
- public bulk data API;
- price, market cap, volume, holders, or charts;
- arbitrary token metadata or social URLs;
- lifecycle/graduation projections not already persisted as reviewed facts;
- creator history;
- Pons V1;
- Trust Graph, reputation, Smart Money, alerts, or AI verdicts;
- wallet integration, signing, or trading.

A public developer/data API is a separate later product decision. If MP-004
keeps an HTTP endpoint for internal integration/testing, it must not be required
by the browser rendering path and must be protected as non-public access.

### MP-002B — Pons V1 historical adapter

Pons V1 remains a separate later compatibility task. V1 coverage is valuable for
origin and deployer history, but it must not delay MP-004.

### Later P1 slices

Potential slices after MP-004 include:

- minimal token directory/discovery;
- lifecycle projection from persisted verified facts;
- creator/deployer history;
- safely bounded metadata only after a dedicated security review;
- richer X-Ray enrichment.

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

Start when the MVP has visible direction:

- identity;
- domain;
- X;
- landing/launch page;
- canonical messaging.

A working MP-004 browser-visible X-Ray is the earliest sensible trigger for
starting public project communication. Public communication should describe the
working evidence-first product and roadmap without promising unavailable
features, token performance, or launch dates.

## L2 — Contact Pons

Trigger:

- Market Pigeon has a working demonstrable Passport/X-Ray slice;
- product direction is unlikely to change materially;
- a real product link or demo can be shared;
- launch access or collaboration has a concrete purpose.

Then contact Pons about integration, `$PIGEON`, V2 access if still required,
and relevant ecosystem collaboration. Earlier contact is limited to confirming
a deployed ABI or obtaining testnet access.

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
