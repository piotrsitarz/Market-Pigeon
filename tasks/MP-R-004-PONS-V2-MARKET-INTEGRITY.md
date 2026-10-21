# MP-R-004 — Pons V2 Market Integrity

- Status: **RESEARCH / WATCH ONLY — implementation not approved**
- Updated: 2026-10-21
- Priority: future Market Context / X-Ray / Radar candidate, after MP-007 and the
  separately gated MP-003B freshness decision; no change to their priority.
- Runtime, schema, APIs, queries, workers or automated DEX ingestion selected: **No**

## Question and attribution

Could bounded, reproducible analysis of cross-pool liquidity fragmentation provide
useful token-level X-Ray context or protocol-level Radar signals without confusing
swap surplus, wallet profit, user loss or manipulation?

Start from [Bitquery's corrected research](https://bitquery.io/investigations/pons-token-arbitrage-robinhood-chain),
corrected October 18, 2026, and the
[attributed figures and limitations](../docs/research/PONS-V1-V2.md#market-integrity-research--bitquery-correction-2026-10-18).
This is independent external research, not a Pons security audit, exploit finding
or complete wallet-profit study. No dataset/query reproduction has been performed
by Market Pigeon. Preserve `swap surplus != verified trader profit != end-user loss`.

## Bounded future research scope

Any later acquisition needs a separately approved finite read-only plan. For a
first case study, propose one confirmed historical window of at most one day,
up to three canonically verified tokens, two routing examples per token and a
finite enumerated pool/venue set. Include a hook route and a non-hook comparison
where supported by retained evidence. If coverage cannot fit, report the gap or
seek a separately reviewed scope change; do not expand the window silently.
This cap is a research proposal, not authorization to execute queries now.

The future plan must cover:

- **Canonical identity:** `(chainId, tokenAddress)`, verified launch factory,
  deployment/runtime/ABI identity, event provenance and cross-contract
  relationships. External discovery does not establish Pons launch membership.
- **External pool discovery and coverage:** bound candidate enumeration; verify
  pool identifiers, venues, currencies, hooks and relationship semantics; record
  excluded/unknown pools. Keep v4-to-v4/v3-to-v4 route shares distinct from the
  share of trades touching hook pools. Include failed discovery and inactive tokens
  when describing selection bias; a small case study cannot establish market totals.
- **Routing and price dispersion:** reconstruct ordered same-transaction swap
  legs, intermediate assets, multi-token attribution and same-asset balance
  conservation. Define comparable quote assets, decimals and observation times;
  report stale prices, liquidity changes and gaps instead of filling them silently.
- **Hook fee deductions and token transfers:** reconcile swap records with raw
  transfers, v4 claims, fee-contract flows and donations where observable. Verify
  hook semantics per deployment/version and avoid double counting fee deductions.
  Preserve native ETH and WETH distinctions and raw integer precision.
- **Costs outside swaps:** distinguish sender fees from direct transfers,
  flash-loan repayments and builder payments where observable. State attribution
  limits for routers, beneficiaries and multiple wallets. Unknown offchain expenses
  and pseudonymous ownership prevent a verified wallet-profit claim.
- **Missing data and pricing:** identify archive/indexer availability, venue and
  hook gaps, unobserved liquidity changes, unsupported assets and unpriced balances.
  Version price sources, timing and stablecoin assumptions. Preserve excluded cases
  and sensitivity analysis; do not extrapolate from a priced subset to user losses.

## Evidence, reproduction and estimated cost

Before separately authorized execution, retain a manifest specifying chain,
deployment, runtime/ABI evidence, confirmed block numbers **and hashes**, transaction
hashes, log indexes, finality policy, pool/venue coverage and retrieval/source dates.
Keep raw amounts, decimals, ordered route evidence, exclusion reasons, derivation
version and correction history. Missing provenance stays unavailable; no synthetic
anchor or silently learned runtime baseline. Apply ADR-003/004 and adapter boundaries.

Produce a reproduction design with independent balance/transfer reconciliation,
hook/no-hook and missing-pool cases, negative balances, fee double counting,
liquidity-changing transactions and unknown outcomes. Do not validate a method only
by matching an external headline total. Market Pigeon findings must be separable
from external estimates and supported by retained inputs and reproducible methods.

Estimate data/indexing cost **before** proposing acquisition: archive RPC and
external API availability/entitlements, request/attempt/page counts, response bytes,
runtime, transfer/claim decoding work, retained bytes and maintenance/freshness cost.
Provide low/high scenarios with dated pricing/quotas and explicit unknowns; no cost
or free-coverage guarantee is established here. The later plan must set numeric
request, retry, concurrency, runtime and response-size caps, stop conditions and a
sanitized provider alias. No paid account, provider switch, infrastructure purchase
or ingestion task is authorized by this research record.

## Candidate outputs and promotion gate

Research candidates only:

- **X-Ray:** covered venues/pools, observed price-dispersion window, route evidence,
  hook/cost components and explicit unknown amounts/coverage. No profit leaderboard,
  exploit label or trading recommendation.
- **Protocol Radar:** coverage-qualified fragmentation, routing concentration and
  hook exposure across comparable cohorts/windows, with exclusion and pricing
  sensitivity. No unreviewed market-wide risk verdict or claim of organic activity.

Before product promotion, require independently reproduced examples, reviewed
canonical identity and venue/hook semantics, a versioned metric specification,
coverage/error bounds, fee/transfer reconciliation, adversarial/missing-data checks,
measured acquisition/storage costs and a demonstrated user question/value. Review
false positives, selection bias and legal/data-entitlement constraints. Then obtain
separate product, architecture and implementation approval for bounded acquisition,
storage, DTO/UI labels and operations. No existing schema or API is presumed adequate
or approved merely because this research names an output.

## Current authorization boundary

This task records a future research opportunity only. It executes no metric,
query, RPC, database connection, Docker action or automated DEX ingestion. It adds
no schema, API, worker, provider integration, token utility or launch schedule.
MP-007B2B-B and all later metadata stages remain separately gated; MP-003B remains
unimplemented. `$PIGEON` stays **PREPARE — DO NOT DEPLOY**. Neither an open factory
gate nor this external research supplies audit, regional-eligibility or legal GO.
