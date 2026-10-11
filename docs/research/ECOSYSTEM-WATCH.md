# Robinhood Chain — Ecosystem Watch

Purpose: continuously discover opportunities without causing roadmap thrash.

Updated: 2026-10-11. External statuses below are dated research observations,
not implementation selections or guarantees of current deployment behavior.

## Authoritative-source policy

For runtime facts, use this source-of-truth hierarchy:

```text
deployed bytecode
-> onchain calls / state / events
-> verified explorer source
-> official protocol documentation
-> repository candidate source
```

Repository source and documentation describe published intent. They do not
override conflicting deployment evidence. Record the source URL, commit or
version, verification date, and unresolved discrepancies.

Independent assessments are additional attributed evidence, not replacements
for deployment verification or official audit engagements.

## Daily scan

Look for meaningful changes in:

### Official Robinhood Chain

- developer docs and notices
- new protocol contracts/features
- stock-token/RWA APIs and registries
- account abstraction/gas sponsorship
- bridge integrations
- new official ecosystem partners
- RPC, sequencer-feed, data, and indexing infrastructure
- security/governance changes

### Pons

- V1/V2 deployment addresses and verified bytecode
- V2 public launch state and whitelist path
- audit publication and security policy
- factory, ABI, event, config, or economics changes
- quote assets and fees
- bonding-curve and graduation behavior
- stable integrations versus experimental/testing modules

Canonical contracts repository:
<https://github.com/ponsdotdev/pons-labs>

Detailed protocol notes:
[`PONS-V1-V2.md`](PONS-V1-V2.md)

### Ecosystem

- new launchpads
- DEX/liquidity protocols
- lending/perps/RWA utilities
- analytics/explorers
- wallet/reputation/security tooling
- identity/social/community products
- tokenomics/value-capture patterns

## Current Pons watch items

Earlier review retained (2026-09-19):

- V2 source/documentation anti-snipe drift remains unresolved in
  [issue #10](https://github.com/ponsdotdev/pons-labs/issues/10).
- The fuller anti-snipe implementation in
  [PR #1](https://github.com/ponsdotdev/pons-labs/pull/1) is unmerged and lacks
  tests; it is not a production interface.
- Experimental modules are not promoted to adapters without a verified live
  deployment and stable interface.
- Read-only indexing does not require Pons launch whitelist access.

### Security, identity, and launch eligibility — 2026-10-11

- RESEARCH: [security/admin-authority assessment](PONS-V2-SECURITY.md), including
  independent Hackerbane evidence of source/build drift. Do not count Hackerbane
  among the three official Pons audit engagements. Track official report
  publication, source-reported remediation, deployed changes, and independent
  verification separately.
- RESEARCH: [creator-declared onchain metadata](PONS-V1-V2.md#creator-declared-onchain-metadata)
  for candidate MP-007 — On-chain Launch Identity. Documented fields/read surfaces
  are not runtime ABI approval or external ownership/control verification.
- WATCH: public launch status and current creator eligibility. Reviewed Beta Terms
  research is corroborated by the public [Terms of Use](https://ponsfamily.com/terms),
  effective 2026-07-16, section 03: EU member states are restricted, including
  Poland. The linked page is currently titled Terms of Use. Clarify applicability
  before a creator launch; `$PIGEON` remains PREPARE — DO NOT DEPLOY pending all
  `ROADMAP.md` Track B gates and a separate legal go/no-go. This does not establish
  a prohibition on the read-only Market Pigeon analytics product in Poland.

### Issue #18 — active fee-settlement watch

As reviewed 2026-10-11, [pons-labs#18](https://github.com/ponsdotdev/pons-labs/issues/18)
is OPEN. Watch the reported VERDEX fee lifecycle/cadence discrepancy for:

- maintainer response;
- root-cause explanation supported by evidence;
- operator/cadence changes;
- contract changes;
- documentation changes;
- remediation and independent verification;
- issue closure and the evidence for resolution.

The original issue and repeated supplied read-only observations, including the
2026-10-09 -> 2026-10-10 sample, are recorded with evidence limitations in
[`PONS-V1-V2.md`](PONS-V1-V2.md#issue-18--dated-verdex-observations). They do not
establish a maintainer-confirmed cause or guaranteed cadence. Future fee
reconstruction is research-only
[`MP-R-003`](../../tasks/MP-R-003-PONS-V2-FEE-LIFECYCLE.md), with no MP-003A change.

## Ecosystem opportunities — 2026-10-11

All entries remain WATCH-only; no adapter, provider switch, or implementation
capability is selected.

| Opportunity                           | Reviewed source / evidence boundary                                                                                                                                                                                                                                                                                                                                                                            | Market Pigeon disposition                                                                                                                                                           |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Additional Robinhood Chain launchpads | [Noxa docs](https://fun.noxa.fi/docs) describe a Robinhood Chain launchpad. [Flap docs](https://docs.flap.sh/flap) provide another launchpad lead; its Robinhood deployment is not established by this review. Additional ecosystem leads need chain, factory, runtime, event, activity, and cost verification.                                                                                                | WATCH / future SourceAdapter candidates only. Start no additional launchpad adapter now; use MP-R-001 before promotion. Marketing safety claims are not adopted.                    |
| Pons Solana/Pump.fun work             | Official repository testing proposals [Warp](https://github.com/ponsdotdev/pons-labs/blob/main/contractsV2/src/v2/testing/warp/PonsWarp.md) and [MIGR](https://github.com/ponsdotdev/pons-labs/blob/main/contractsV2/src/v2/testing/migr/MIGR.md) discuss Solana and contain pump-suffixed test mint references; they do not establish live transport/migration capability or a verified Pump.fun integration. | WATCH only, including future Pump.fun-related changes. No Solana adapter, cross-chain identity merge, or scope expansion.                                                           |
| Robinhood Stock Token APIs            | [Official API docs](https://docs.robinhood.com/chain/stock-token-apis/) describe offchain read-only asset, price, and corporate-action surfaces.                                                                                                                                                                                                                                                               | WATCH / future source opportunity; preserve offchain provenance and verify canonical deployments separately.                                                                        |
| Robinhood / Chainlink Data Streams    | [Official Data Streams docs](https://docs.robinhood.com/chain/data-streams/) describe signed offchain market data with onchain verification.                                                                                                                                                                                                                                                                   | WATCH / future source opportunity; examine coverage, entitlement, verification, cost, and actual product value before selection. This is not a launch-event ingestion subscription. |
| Public Robinhood RPC                  | [Official connection docs](https://docs.robinhood.com/chain/connecting/) list the public mainnet RPC as rate-limited and recommend archive endpoints for historical indexing.                                                                                                                                                                                                                                  | Bounded read-only/cross-check option only; not a replacement for the archive-capable historical provider and not enabled automatic fallback.                                        |

The launch scale reviewed for this update increases the importance of freshness.
MP-003B research should compare bounded polling, WebSocket/subscription/event-driven,
and hybrid designs with the cost/recovery gates in `ROADMAP.md`. MP-003B remains
unimplemented; MP-003C is not selected. Keep future sources behind adapters and
prioritize metadata/freshness, then Market Context, before expanding launchpads.

## Opportunity questions

For each meaningful finding:

1. Does it solve a problem Market Pigeon currently has?
2. Can it improve Passport, X-Ray or verified reputation?
3. Is it a data source, integration, competitor or product opportunity?
4. Does it reveal a natural future `$PIGEON` utility?
5. Does it create a new risk/dependency?
6. Is the opportunity urgent or can it wait?

## Weekly triage

Classify interesting findings as:

- IGNORE
- WATCH
- RESEARCH
- ADD TO ROADMAP
- ARCHITECTURE DECISION

No product scope changes directly from the daily scan. Promote research through
an explicit task such as `tasks/MP-R-001-ROBINHOOD-SOURCE-DISCOVERY.md`.

## Utility rule

Do not add token utility because another project has it.

Study fee sharing, buybacks, burns, staking, access, curation, bonds, and
incentives, then ask whether the mechanism creates genuine Market Pigeon user
value and whether it is appropriate legally, economically, and technically.
