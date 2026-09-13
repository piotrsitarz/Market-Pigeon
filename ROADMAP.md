# Market Pigeon — Roadmap

Status: APPROVED FOR FIRST SPRINT
Updated: 2026-09-10

Two tracks run in parallel but at different speeds.

# Track A — Product

## P0 — Master / Architecture
Status: COMPLETE ENOUGH TO START

Decisions:
- chain-wide product architecture
- Pons V2 = first adapter
- Pigeon Passport + X-Ray + Verified Community Reputation = target
- Next.js + TypeScript
- viem
- Prisma + PostgreSQL
- no required Docker
- low-cost/free infrastructure during development

## P1 — MVP v0: Pigeon Passport foundation
Status: NEXT

Build:
`Pons V2 -> indexer -> PostgreSQL -> token directory -> Passport token page -> creator history`

Goal:
prove that Market Pigeon can continuously transform raw Robinhood Chain protocol data into understandable, normalized token intelligence.

Not in P1:
- reviews
- Pigeon Score
- custom contracts
- `$PIGEON` utility
- full charts/trade history

## P2 — Multi-source Passport
Add source adapter(s) based on ecosystem importance.

Candidates are not precommitted. Select using ecosystem research:
- other launchpads
- Uniswap pools
- canonical Robinhood Stock Token registry
- relevant protocol registries

## P3 — Pigeon X-Ray
Start with the highest-value explainability primitives:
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
Connect:
- token
- creator
- deployer
- reviewer
- wallet
- protocol/source
- related launches

## P6 — Proof of Pigeon
- verified trading source
- normalization
- public trader profile
- proof model
- versioned metrics

# Track B — `$PIGEON` Launch

## L0 — Observe and prepare
Status: NOW, LOW INTENSITY

- monitor Pons V2 launch-gate/audit changes
- monitor launch mechanics
- collect branding/tokenomics hypotheses
- do not request whitelist yet

## L1 — Brand / Launch package
Start when MVP has visible direction:
- identity
- domain
- X
- landing/launch page
- canonical messaging

## L2 — Contact Pons
Trigger:
- Market Pigeon has a working demonstrable Pigeon Passport/MVP
- product direction is unlikely to change materially

Then contact Pons about:
- integration
- `$PIGEON`
- V2 launch access/whitelist if still required
- relevant ecosystem collaboration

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

Do NOT automatically change scope.

Weekly:
- triage findings
- compare against current roadmap
- promote only high-value opportunities into product research/ADRs
