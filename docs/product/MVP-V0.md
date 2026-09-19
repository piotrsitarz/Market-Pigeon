# MVP v0 — Pigeon Passport Foundation

Status: APPROVED
Updated: 2026-09-19

## Product goal

The first MVP is not a Pons screener.

It is the first implementation of **Pigeon Passport**, using Pons V2 as the
initial data source and Pons V1 as a later historical compatibility source.

## Delivery sequence

1. MP-002A: read-only Pons V2 connectivity and provenance proof.
2. MP-002B: separately evaluated Pons V1 historical adapter.
3. Minimal persistent lifecycle indexer.
4. Token directory, Passport page, and creator history.

The connectivity proof deliberately does not add persistence, metadata
fetching, or UI.

## First product vertical slice

```text
Pons V2 events/state -> source adapter -> indexer -> PostgreSQL -> Passport UI
```

## Pages

### `/tokens`

Initial discovery surface for indexed Pons assets:

- pagination
- search by canonical address and safely processed name/symbol
- launch phase
- quote asset
- newest/oldest
- creator/deployer
- source-verification status

### `/token/[address]`

First Pigeon Passport.

Clearly label fields as:

- ON-CHAIN FACT
- DERIVED BY MARKET PIGEON
- EXTERNAL DATA (when later introduced)
- UNKNOWN OR UNVERIFIED

Initial facts may include:

- canonical `(chainId, tokenAddress)` identity
- source protocol and generation
- factory deployment and evidence
- deployer
- launch time
- curve or pool
- quote asset
- creator tax and fee-policy provenance
- buyback configuration
- lifecycle phase and graduation progress
- creator's other launches

Metadata and social links are added only after bounded retrieval and rendering
rules are implemented. They are never treated as identity.

### `/creator/[address]`

Factual history only:

- all indexed launches
- protocol generation and phase counts
- launch dates
- evidence-backed roles exposed by each protocol

No subjective creator score in v0. Wallet relationships are signals, not proof
of common ownership or wrongdoing.

### `/methodology`

Explain data provenance, source verification, derivation, uncertainty, and
limitations.

## Architecture and security requirements

The Pons-specific implementation must be behind an adapter/source boundary so
future sources do not require rewriting core Passport/domain code.

```text
PonsV2Source ─┐
PonsV1Source ─┼─> Normalized Passport Domain -> DB/UI
FutureSource ─┘
```

All chain and metadata values are untrusted input. Follow ADR-003, preserve
provenance, fail closed on source-verification mismatches, and keep lifecycle,
source verification, and risk as independent classifications.

## Out of scope

- reviews
- wallet graph attribution
- full Pigeon X-Ray
- full market charts
- Pigeon Score
- Proof of Pigeon
- `$PIGEON` utility
- custom Market Pigeon contracts
- signing, transaction submission, or trading
