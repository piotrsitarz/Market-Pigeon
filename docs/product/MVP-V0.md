# MVP v0 — Pigeon Passport Foundation

Status: APPROVED
Updated: 2026-09-10

## Product goal

The first MVP is not a Pons screener.

It is the first implementation of **Pigeon Passport**, using Pons V2 as the initial data source.

## First vertical slice

`Pons V2 events/state -> source adapter -> indexer -> PostgreSQL -> Passport UI`

## Pages

### `/tokens`
Initial discovery surface for indexed Pons V2 assets.

- pagination
- search by name/symbol/address
- launch phase
- pair asset
- newest/oldest
- creator/deployer

### `/token/[address]`
First Pigeon Passport.

Clearly label fields as:
- ON-CHAIN FACT
- DERIVED BY MARKET PIGEON
- EXTERNAL DATA (when later introduced)

Initial facts:
- canonical contract address
- source: Pons V2
- deployer
- launch time
- curve
- pair asset
- launch config
- creator tax
- buyback enabled
- phase
- graduation progress
- metadata/socials
- creator's other launches

### `/creator/[address]`
Factual history only:
- all indexed launches
- phase counts
- launch dates

No subjective creator score in v0.

### `/methodology`
Explain data provenance and limitations.

## Architecture requirement

The Pons-specific implementation must be behind an adapter/source boundary so future sources do not require rewriting core Passport/domain code.

Conceptually:

```text
PonsV2Source ─┐
FutureSource ─┼─> Normalized Passport Domain -> DB/UI
FutureSource ─┘
```

## Out of scope

- reviews
- wallets
- full Pigeon X-Ray
- full market charts
- Pigeon Score
- Proof of Pigeon
- `$PIGEON` utility
- custom Market Pigeon contracts
