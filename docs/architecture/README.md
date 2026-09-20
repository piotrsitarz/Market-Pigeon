# Market Pigeon Architecture

This document summarizes the current system boundaries. Accepted architecture
and security decisions are recorded in the ADR files in this directory.

## Decision records

- [`ADR-001-STACK.md`](ADR-001-STACK.md) — initial technical stack
- [`ADR-002-SOURCE-ADAPTERS.md`](ADR-002-SOURCE-ADAPTERS.md) — chain-wide source adapters
- [`ADR-003-UNTRUSTED-ONCHAIN-DATA.md`](ADR-003-UNTRUSTED-ONCHAIN-DATA.md) — trust boundary and data safety
- [`ADR-004-OBSERVABILITY-AND-COST-CONTROLS.md`](ADR-004-OBSERVABILITY-AND-COST-CONTROLS.md) — diagnostics, retry policy, and infrastructure budgets

## Chain source boundary

```text
JSON-RPC provider
  -> Chain Client
  -> Versioned Source Adapter
  -> Normalized Domain Facts
  -> Persistence and Derived Analytics
  -> API and UI
```

Robinhood Chain is not equivalent to Pons. Pons V2, Pons V1, DEX protocols,
other launchpads, and generic ERC-20 discovery are independent sources.

Each protocol deployment is represented by a versioned descriptor containing
chain ID, protocol, generation, factory address, deployment block, provenance,
verification status, verification date, and adapter version.

Discovery answers, "this contract or pool exists." Protocol verification
answers, "this asset was created by this verified source deployment." These
states must remain distinct.

## Deployment evidence precedence

For runtime facts, the configured chain, deployment address, bytecode, emitted
logs, and verified read-only calls take precedence over conflicting repository
or documentation claims. A source tree is associated with a deployment only
when exact provenance or equivalent verification supports that association.

Runtime authority does not make returned data trusted application input.
Unresolved required mismatches fail closed. See ADR-003.

## Independent classifications

- Lifecycle describes where the asset is in its protocol flow.
- Source verification describes whether origin is verified.
- Risk assessment describes evidence-backed security or integrity concerns.

These dimensions must not be implemented as one mutually exclusive status.

## Current implementation boundary

MP-002A implements the verified read path:

```text
Robinhood RPC -> Pons V2 deployment verification -> event/state cross-check -> PASS/FAIL
```

The next boundary is MP-003:

```text
bounded backfill/live runs -> verified adapter facts -> checkpointed persistence
```

Operational logs and metrics diagnose runs; PostgreSQL stores durable facts,
checkpoints, run summaries, quarantined evidence, reorg records, and aggregated
provider usage. It does not duplicate every log line or RPC response.

Metadata fetching, UI, signing, quoting, and trading remain separate later
boundaries with their own acceptance and security requirements.
