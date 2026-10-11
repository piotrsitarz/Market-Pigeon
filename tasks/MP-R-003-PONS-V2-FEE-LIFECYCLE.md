# MP-R-003 — Pons V2 Fee Lifecycle Intelligence

- Status: Planned research; implementation not selected
- Type: Research only
- Updated: 2026-10-11
- Changes MP-003A: No
- Selects Prisma/schema changes: No

## Question and purpose

How can future Market Pigeon intelligence reconstruct accrual-to-settlement
flows and distinguish collection-value estimates from evidenced creator
credits/claims across Pons V2 lifecycle phases and quote assets?

Use [Pons V1/V2 research](../docs/research/PONS-V1-V2.md), the
[official V2 documentation](https://docs.ponsfamily.com/v2),
[open issue #18](https://github.com/ponsdotdev/pons-labs/issues/18), and
[security/admin-authority research](../docs/research/PONS-V2-SECURITY.md) as
attributed starting points. The October 9–10 VERDEX summary is supplied research,
with missing raw anchors identified in PONS-V1-V2; recover those before claiming
an independently reproduced sample. Do not assume the issue's cause is confirmed
or a sweep cadence is guaranteed.

## Research scope

Investigate future reconstruction/indexing of:

- `HookFeeCollected`: charged asset/amount, fee versus creator-tax components,
  policy snapshot, event emitter, and associated pool/trade;
- `PoolFeesSwept`: converted amounts, policy allocations, residual inventory,
  sweep timing, and relation to the relevant launch;
- `pendingFees` and `pendingCreatorTax`: per-pool/per-asset balances, separate
  bucket accounting, historical read availability, and snapshot reconciliation;
- `feeSweepOperator` changes: exact deployed change-event/read surface, authority,
  effective block, and coverage gaps; infer no operator behavior from address alone;
- conversion evidence: actual launch-token input and quote output, internal swap
  linkage, skipped conversion, price-impact/output limits, and remaining inventory;
- distribution / escrow credit evidence: creator/protocol/buyback allocations,
  native `Credited`/`Claimed` and ERC-20 `CreditedToken`/`ClaimedToken` candidates,
  recipient changes, and source-specific attribution;
- accrual-to-settlement latency: collection-to-conversion/sweep/credit times,
  partial settlement, aggregation assumptions, censored pending amounts, and
  uncertainty when fees cannot be uniquely assigned to a later sweep;
- pending backlog: token units, age/coverage, creator-tax versus shared-fee
  inventory, and separately labeled valuation estimates;
- creator credited/claimable amounts: cumulative credits, withdrawals, remaining
  balance, recipient/asset separation, and avoidance of credit/claim double counting;
- native and ERC-20 quote assets, including decimals and raw integer precision,
  the verified zero-address native sentinel, and non-standard asset behavior;
- pre-graduation curve collection/sweep versus post-graduation hook behavior,
  graduation transitions, buyback/vault flows, and unrelated escrow credits.

These names are candidate research surfaces, not approved ABI fragments. Verify
signatures, return shapes, deployment/runtime identity, emitter, and cross-contract
relationships at pinned blocks before any later implementation.

## Evidence and cost design

Use the existing precedence: deployed bytecode -> onchain calls/state/events ->
verified explorer source -> official docs -> repository candidate source.
Separate canonical facts, protocol/source facts, valuations/derived signals,
and reporter claims using the product trust taxonomy.

Define a finite, read-only reproduction plan before new RPC work: confirmed
block bounds, request/attempt/runtime/response-size/log-range limits, bounded
retries, provider alias, archive needs, and stop conditions. No open-ended
staging backfill or unattended indexing is authorized. Database inspection, if
separately necessary, must first verify the active DATABASE_URL under the staging
runbook; this research selects no database-affecting operator command.

Retain chain/deployment, runtime verification evidence, ABI provenance, block
numbers/hashes, transaction hashes, log indexes, finality, read blocks, decimals,
raw amounts, and derivation versions. Missing/conflicting immutable provenance
is a provider-response failure, never invented evidence. Follow ADR-003/004.

Compare event reconstruction with pinned state snapshots and escrow evidence.
Document archive availability, incomplete windows, backlog carried across window
boundaries, reorg/canonicality handling, and what cannot be inferred. Define
latency/cohort methodology without equating average sweep intervals with
per-trade settlement latency or service guarantees.

## Deliverables / completion criteria

- Deployment-supported candidate interface/evidence matrix with exact semantics,
  verification status, source dates, and unresolved gaps.
- Reproducible bounded VERDEX case study with original and later observation
  windows kept separate; raw anchors restored or explicitly unavailable.
- Fee lifecycle metric definitions separating charged, pending, converted,
  swept/distributed, credited, claimable, and withdrawn quantities by asset.
- Reconciliation and attribution method, latency/backlog methodology, uncertainty,
  and native/ERC-20 edge cases.
- Estimated historical/live RPC work and cost, archive requirements, and a minimal
  separately reviewable implementation recommendation if evidence supports one.
- Issue #18 watch status: maintainer response, root cause, operator/cadence,
  contract/docs changes, remediation, and closure; no causal conclusion without evidence.

## Scope boundaries

No application, adapter, DTO, Prisma/schema, test, infrastructure, or runtime
configuration changes. Do not modify MP-003A, enable MP-003B, or select MP-003C.
This task creates no scheduler, provider fallback, automatic reorg repair, trading
path, token utility, or generic `Creator revenue` metric. Any follow-up must be
formally selected and reviewed under the existing source and ingestion boundaries.
