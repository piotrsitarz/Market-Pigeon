# Robinhood Chain — Ecosystem Watch

Purpose: continuously discover opportunities without causing roadmap thrash.

## Authoritative-source policy

Prefer official protocol documentation, official repositories, verified
contract source, deployed bytecode, emitted logs, and read-only contract state.

Repository source and documentation describe published intent. They do not
override conflicting deployment evidence. Record the source URL, commit or
version, verification date, and unresolved discrepancies.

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

Reviewed 2026-09-19:

- V2 source/documentation anti-snipe drift remains unresolved in
  [issue #10](https://github.com/ponsdotdev/pons-labs/issues/10).
- The fuller anti-snipe implementation in
  [PR #1](https://github.com/ponsdotdev/pons-labs/pull/1) is unmerged and lacks
  tests; it is not a production interface.
- Experimental modules are not promoted to adapters without a verified live
  deployment and stable interface.
- Read-only indexing does not require Pons launch whitelist access.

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
