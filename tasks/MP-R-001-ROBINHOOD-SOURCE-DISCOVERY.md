# MP-R-001 — Robinhood Chain Source Discovery

- Status: Planned research
- Type: Research only
- Blocks MP-002A: No

## Question

Which Robinhood Chain protocols and discovery sources should Market Pigeon
support after Pons V2 and Pons V1?

## Goal

Produce an evidence-based, prioritized source inventory without implementing
new adapters.

## Research scope

- token launchpads and token factories;
- Uniswap V3 and V4 deployments and pool discovery;
- other relevant DEX protocols;
- generic ERC-20 contract and transfer discovery;
- Robinhood stock-token and RWA contracts relevant to product boundaries;
- explorer, RPC, archive, websocket, and indexed-data availability;
- official repositories, verified contracts, audits, and upgrade patterns;
- event volume and likely infrastructure cost;
- protocol activity, user value, and overlap with Market Pigeon pillars.

## Required record for each source

- protocol and product name;
- official website, documentation, and source repository;
- chain ID;
- factory, registry, router, pool manager, or other discovery anchors;
- deployment blocks and version history;
- proxy or upgradeability model;
- verified source and audit status;
- key launch/pool/trade lifecycle events;
- token identity and provenance semantics;
- current activity and historical importance;
- metadata and external URL behavior;
- security risks and trust boundaries;
- estimated backfill and ongoing ingestion cost;
- recommended adapter priority;
- unresolved questions.

## Prioritization criteria

Score candidates using:

1. user and market activity;
2. product value for Passport, X-Ray, or Radar;
3. quality of verified technical sources;
4. uniqueness versus existing adapters;
5. implementation complexity;
6. historical and ongoing RPC cost;
7. security and upgrade risk;
8. likelihood of continued relevance.

## Deliverables

- verified source inventory;
- distinction between launchpad, DEX, generic discovery, and infrastructure;
- recommended next three adapters;
- source coverage matrix;
- cost and security notes;
- explicit unknown/unverified list;
- proposed follow-up tasks, without production code.

## Product use

The results may later support a public Launchpad and Protocol Directory showing:

- verified factory deployments;
- lifecycle mechanics;
- Market Pigeon adapter status;
- explorer and evidence links;
- protocol activity and risk methodology;
- supported, unsupported, historical, and unverified sources.

Paid promotion must not affect verification or risk status.
