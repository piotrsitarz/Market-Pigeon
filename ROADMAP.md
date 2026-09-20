# Market Pigeon — Roadmap

Status: APPROVED FOR FIRST PRODUCT SLICE
Updated: 2026-09-20

Two tracks run in parallel but at different speeds.

# Track A — Product

## P0 — Master / Architecture

Status: COMPLETE ENOUGH TO START

Decisions:

- chain-wide product architecture
- Pons V2 = first adapter; Pons V1 = separate historical adapter
- Pigeon Passport + X-Ray + Verified Community Reputation = target
- Next.js + TypeScript
- viem
- Prisma + PostgreSQL
- no required Docker
- low-cost/free infrastructure during development
- on-chain and external data are untrusted input
- live deployment evidence takes precedence for runtime facts

## P1 — MVP v0: Pigeon Passport foundation

Status: IN PROGRESS

Target product flow:

```text
Pons V2 -> indexer -> PostgreSQL -> token directory -> Passport token page -> creator history
```

Goal: prove that Market Pigeon can continuously transform raw Robinhood Chain
protocol data into understandable, normalized token intelligence.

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

Status: MP-003A NEXT IMPLEMENTATION

- MP-003A persists a finite, operator-invoked Pons V2 backfill with one worker,
  one archive-capable provider, hard per-run limits, and a restart-safe
  versioned checkpoint;
- MP-003A detects canonicality mismatch and stops; it does not run continuously
  or perform automatic reorg repair;
- MP-003B is a separate reviewed single-worker live slice with an isolated live
  cursor, persistent daily cap/alerts, circuit breaking, and bounded reorg
  reconciliation;
- MP-003C is deferred production hardening for concurrency, provider fallback,
  compression, shared multi-scope budgets, and version handover;
- all stages follow ADR-003 and the staged gates in ADR-004.

### MP-002B — Pons V1 historical adapter

Planned after the persistent Pons V2 foundation. V1 coverage is valuable for
origin and deployer history, but it must use its own V3 lifecycle semantics and
must not delay the first durable V2 product slice.

### Later P1 slices

- token lifecycle projection from persisted verified facts;
- token directory and Passport page;
- creator history;
- safely bounded metadata only after a dedicated security review.

Not in P1:

- reviews
- Pigeon Score
- custom contracts
- `$PIGEON` utility
- full charts/trade history
- transaction submission or trading

## P2 — Multi-source Passport

Add source adapter(s) based on ecosystem importance. Candidates are not
precommitted. Select them using `tasks/MP-R-001-ROBINHOOD-SOURCE-DISCOVERY.md`.

Possible categories:

- other launchpads
- Uniswap pools
- canonical Robinhood Stock Token registry
- relevant protocol registries

## P3 — Pigeon X-Ray

- supply classification
- known protocol wallets/contracts
- fee/value-flow visualization
- mutable vs immutable creator controls
- effective holder concentration

## P4 — Verified Community Reputation

- wallet authentication
- structured review model
- prove whether reviewer interacted/held/traded
- reviewer history
- moderation
- sybil/spam controls

## P5 — Reputation graph

Connect token, creator, deployer, reviewer, wallet, protocol/source, and related
launches without treating graph proximity as proof of ownership or wrongdoing.

## P6 — Proof of Pigeon

- verified trading source
- normalization
- public trader profile
- proof model
- versioned metrics

# Track B — `$PIGEON` Launch

## L0 — Observe and prepare

Status: NOW, LOW INTENSITY

- monitor Pons V2 launch gate and audit changes
- monitor launch mechanics and economics
- collect branding/tokenomics hypotheses
- do not request whitelist yet

## L1 — Brand / Launch package

Start when the MVP has visible direction:

- identity
- domain
- X
- landing/launch page
- canonical messaging

## L2 — Contact Pons

Trigger:

- Market Pigeon has a working demonstrable Passport/X-Ray slice;
- product direction is unlikely to change materially;
- launch access or collaboration has a concrete purpose.

Then contact Pons about integration, `$PIGEON`, V2 access if still required,
and relevant ecosystem collaboration. Earlier contact is limited to confirming
a deployed ABI or obtaining testnet access.

## L3 — Tokenomics / utility

Decide only after learning from Product Track and ecosystem usage.

## L4 — Launch

- final Pons access check
- current audit/security review
- current economics/config
- creator tax/buyback decision
- canonical contract publication
- monitoring/runbook

# Continuous Ecosystem Track

Robinhood Chain changes quickly.

Daily:

- scan new protocols/tools/APIs/launchpads/infrastructure
- scan official Robinhood Chain developer changes
- scan Pons changes
- note relevant new utility/value-capture patterns

Do not automatically change scope.

Weekly:

- triage findings
- compare against the current roadmap
- promote only high-value opportunities into product research, tasks, or ADRs
