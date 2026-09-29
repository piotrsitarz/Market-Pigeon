# ADR-002 — Chain-wide Source Adapter Architecture

Status: ACCEPTED
Updated: 2026-09-10

## Problem

MVP begins with Pons V2, but Market Pigeon must not become coupled to one launchpad.

## Decision

Normalize protocol-specific data through source adapters.

Concept:

```ts
interface TokenSourceAdapter {
  source: string;

  discoverTokens(cursor?: unknown): Promise<DiscoveredToken[]>;
  getTokenFacts(address: `0x${string}`): Promise<SourceTokenFacts>;
}
```

Exact interface is intentionally deferred until MP-002 so it follows actual Pons data rather than speculative abstraction.

## Initial adapter

`PonsV2SourceAdapter`

Uses:

- Robinhood Chain JSON-RPC
- viem
- Pons V2 factory/events/contracts

## Domain output

Protocol-specific data is normalized into Market Pigeon concepts such as:

- TokenIdentity
- LaunchOrigin
- CreatorIdentity
- SupplyFacts
- FeeFacts
- ControlFacts
- LiquidityFacts
- DataProvenance

Do not pretend all protocols expose identical mechanics.

Protocol-specific facts may coexist alongside normalized common facts.

## Future sources

Add only when product value justifies them.

Possible categories:

- another launchpad
- Uniswap
- official Robinhood asset registry
- bridges
- protocol-specific registries

No future integration is considered committed merely because it is listed here.
