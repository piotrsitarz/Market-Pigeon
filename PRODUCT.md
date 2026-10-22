# Market Pigeon — Product

Status: ACTIVE
Updated: 2026-10-22
Primary network: Robinhood Chain
Current delivery stage: MP-002A, MP-003A, MP-004 and MP-006 complete; Pigeon OS shell and persisted Discovery -> X-Ray validated on hosted staging; live indexing remains deferred

MP-007 foundations B1, B2A, B2B-A, B2B-B, B2B-C and B2C-A are merged and verified.
B2B-C ([PR #29](https://github.com/piotrsitarz/Market-Pigeon/pull/29)) adds internal
state-row locking, fencing and invalidation CAS through the existing bounded
connection owner. Reservation remains pure; these primitives do not deliver
durable claims, Tobs/Tconfirm, recovery, reusable metadata, a live metadata worker
or public metadata fields. B2C-A is **COMPLETE — MERGED / VERIFIED** in
[PR #31](https://github.com/piotrsitarz/Market-Pigeon/pull/31): internal, read-only
bounded persisted projection, preparation-only eligibility, exhaustive supported
persisted exclusions and pure history resolution with provenance preservation
and fail-closed behavior. See the [merged-delivery evidence](docs/architecture/MP-007B2C-A-PERSISTED-PROJECTIONS.md#merged-delivery-status--2026-10-22).
The next action is **MP-007 B2C-B — Persistence Protocol Readiness and Design Closure**,
planning only. **B2C-B implementation remains NO-GO pending separate design approval.**
B2D, B3, public metadata, staging metadata execution and unattended indexing remain gated.
Hosted Neon staging was not migrated for B2A metadata. See
[current engineering status](tasks/MP-007.md#current-delivery-status--2026-10-22).

## Vision

Market Pigeon is a memecoin-first intelligence and reputation platform for
Robinhood Chain.

It helps users answer three questions before they trust a token, creator,
trader, or protocol:

1. What is this asset and where did it actually come from?
2. What happened on-chain, and who is connected to it?
3. Is the observed activity credible, suspicious, or materially changing?

Market Pigeon is not a Pons-only screener. Pons V2 is the first technical source
adapter. Pons V1 is a valuable later source for historical and creator context,
with timing subject to product value and research. Future sources may include
DEX protocols, other launchpads, and generic ERC-20 discovery across Robinhood
Chain; no additional launchpad adapter is selected now.

## Problem

Memecoin markets are fast, fragmented, and easy to manipulate.

Users commonly see a name, symbol, logo, price chart, social post, or trending
ranking without reliable answers about:

- the canonical token address;
- the factory or protocol that created the token;
- the deployer, creator fee recipient, and related wallets;
- the token's current launch lifecycle;
- liquidity, fees, locks, buybacks, burns, or treasury flows;
- the creator's and protocol's previous projects;
- whether apparent adoption is organic or manufactured;
- whether metadata imitates another project;
- which claims are on-chain facts and which are unverified metadata.

Conventional screeners mainly rank tokens by price, volume, or market
capitalization. Market Pigeon aims to connect token identity, protocol
provenance, actor history, economic flows, and evidence-based risk signals.

## Positioning

Market Pigeon is:

- chain-wide in architecture, beginning with Robinhood Chain;
- memecoin-first in product focus;
- read-only and evidence-first in the initial release;
- address-first rather than name- or symbol-first;
- protocol-aware rather than limited to generic token balances;
- explicit about uncertainty, provenance, and unverified information.

Market Pigeon does not promise to predict the next 100x or 200x token. Its goal
is to detect and explain changes in adoption, risk, market structure, and
protocol quality earlier and more transparently than price-only tools.

Price, volume, FDV, liquidity, metadata, and trading links are important product
context, but none individually constitutes Market Pigeon's moat. The intended
differentiation combines canonical identity/provenance, protocol/admin authority,
creator/deployer history, lifecycle, market activity, transparent derived signals,
and historical/cohort outcomes. This is future intelligence direction, not a
claim that these capabilities are implemented.

## Target users

### Primary users

- memecoin traders researching newly launched tokens;
- early Robinhood Chain users looking for credible launch and lifecycle data;
- users checking whether a token, creator, or community may be impersonated;
- analysts comparing launchpads, protocols, and creator track records.

### Later users

- professional traders consuming alerts or structured data;
- token communities seeking transparent, verifiable project profiles;
- developers integrating normalized Robinhood Chain launch and risk data;
- ecosystem teams measuring protocol adoption and retention.

## Product principles

### Address-first identity

The canonical asset identity is:

```text
(chainId, tokenAddress)
```

Name, symbol, logo, slug, website, and launchpad are not identity. They can be
missing, copied, malformed, or misleading.

### Provenance before interpretation

Market Pigeon should preserve where every important fact came from, including:

- chain and block;
- transaction hash and log index;
- emitting contract;
- source protocol and deployment version;
- ABI provenance and verification status;
- derivation method for calculated metrics;
- source and timestamp for off-chain catalysts.

For runtime facts, the evidence hierarchy is:

```text
deployed bytecode
-> onchain calls / state / events
-> verified explorer source
-> official protocol documentation
-> repository candidate source
```

Lower tiers cannot override conflicting deployment evidence. Independent
assessments add attributed evidence, not runtime verification; see the dated
[Pons V2 security research](docs/research/PONS-V2-SECURITY.md).

### Trust / provenance classification

Future UI, ranking, and scoring must preserve these six classes, including when
several classes contribute to the same surface:

| Class                             | Meaning / presentation boundary                                                                                                              |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Canonical onchain fact            | Validated chain evidence with block/finality and immutable provenance; inclusion does not prove an underlying claim true.                    |
| Protocol/source fact              | Attributed protocol mechanics, policy, deployment relationships, or authority; distinguish documented intent from verified runtime behavior. |
| Creator-declared onchain metadata | Creator-supplied name, symbol, logo, description, or links recorded onchain; declaration does not verify external ownership/control.         |
| External/offchain data            | Attributed API, website, market feed, or other offchain observation with source, timestamp, and limitations.                                 |
| Market Pigeon derived signal      | Reproducible calculation or inference with inputs, method/version, uncertainty, and coverage.                                                |
| Community/user claim              | Attributed statement or opinion, with evidence and correction/dispute history where applicable.                                              |

A canonical fact that a creator declared a URL must retain the metadata's
creator-declared status. A website or social account declared onchain is not
ownership/control verification by Market Pigeon. Unknown/unavailable data is
explicit in every class. The first metadata capability must not automatically
fetch arbitrary website, social, or logo URLs server-side; documented read
surfaces still require deployed-contract verification before implementation.

Metadata enrichment is non-authoritative and non-blocking. A verified canonical
launch can exist without metadata; missing, invalid or unavailable declarations
cannot block launch ingestion/persistence or change launch verification. Metadata
retry/recovery remains independent. See
[ADR-003](docs/architecture/ADR-003-UNTRUSTED-ONCHAIN-DATA.md#non-blocking-metadata-enrichment).

### Protocol authority does not imply application trust

A verified factory can be authoritative for whether a launch belongs to a
protocol, which curve belongs to a token, or which lifecycle phase is current.
Its output is still untrusted input to the application and must be decoded,
bounded, validated, and handled safely.

### Evidence instead of verdicts

Market Pigeon should expose facts, relationships, risk flags, and confidence.
It should not label a person or wallet as malicious from one weak association.
Material risk labels must be evidence-based, versioned, attributable, and
correctable.

Market-integrity research must distinguish observed onchain facts, reproducible
Market Pigeon metrics and externally researched estimates. An external estimate
retains its source, measurement window, method/correction version and coverage
limits; it does not become a canonical fact or a Market Pigeon calculation.
Cross-pool swap surplus is neither verified trader profit nor end-user loss.
Price dispersion or arbitrage alone establishes no exploit, manipulation or intent.
Such claims need separate supporting evidence. The
[MP-R-004 research candidate](tasks/MP-R-004-PONS-V2-MARKET-INTEGRITY.md) explores
future X-Ray/Radar value without selecting a live capability or changing priorities.

### Read-only before transactional

The initial product reads and explains public data. Wallet signing, trading,
copy trading, token creation, and transaction submission are outside the first
MVP and require separate product, legal, and security decisions.

## Product intelligence pipeline

Market Pigeon's long-term product-intelligence flow is:

```text
raw chain data
-> normalized facts/events
-> X-Ray / Discovery
-> Trust Graph
-> Passport / Reputation
-> Smart Money / Alerts
```

This is a product-intelligence maturity pipeline, not a requirement that every
screen or implementation task must contain every stage before it can ship.

A useful evidence-first X-Ray or Passport surface may initially expose only
canonical identity, source, normalized facts, and provenance. Later layers add
relationships, reputation, expensive enrichment, and continuously evaluated
signals without invalidating the earlier factual layers.

The boundaries remain explicit:

- raw evidence is not a public product model;
- normalized facts are not automatically risk judgments;
- graph proximity is not proof of ownership or wrongdoing;
- reputation requires evidence and versioned methodology;
- alerts must be reproducible from their underlying facts and definitions.

## Progressive enrichment strategy

Market Pigeon must not run the same expensive analysis for every discovered
token merely because the token exists.

The intended enrichment model is:

### L0 — canonical ingestion

Cheap, deterministic facts for all supported tokens within reviewed source and
cost boundaries.

Examples include canonical identity, source deployment, immutable launch
evidence, and normalized protocol facts.

### L1 — cheap signals

Low-cost lifecycle, activity, deployer, and protocol signals that can be applied
to a broad supported set.

These signals help decide which assets deserve deeper analysis; they are not by
themselves reputation verdicts.

### L2 — X-Ray enrichment

Deeper analysis is performed only for a selected subset, for example based on:

- evidence-backed signals;
- meaningful activity;
- user/watchlist interest;
- community requests;
- operator/research prioritization.

### L3 — continuous intelligence

The most expensive relationship analysis, Trust Graph updates, Smart Money
analysis, continuous enrichment, and alerts are limited to the active or
valuable subset where recurring analysis provides product value.

Community demand may raise enrichment priority, but community popularity or a
request must never directly determine reputation, verification, or risk status.
Those outputs must continue to come from evidence and versioned methodology.

Progressive enrichment is both a product-quality and cost-control principle: it
allows broad canonical coverage without requiring expensive continuous analysis
for the full token universe.

## Product pillars

### 1. Market directory

A clear directory of discovered tokens and launches with:

- canonical token address and chain;
- verified source protocol when known;
- launch time and lifecycle phase;
- deployer and creator-related addresses;
- safe, clearly marked token metadata;
- links to supporting transactions and explorer evidence.

The directory begins with Pons V2. Later historical Pons V1 coverage, additional
source adapters, and generic discovery may extend it across the chain when
separately prioritized and reviewed.

### 2. Pigeon Passport

Pigeon Passport is the normalized identity and provenance layer for assets,
creators, wallets, and protocols.

For a token it may include:

- canonical identity;
- launch source and factory deployment;
- deployer and creator fee recipient;
- supply and quote asset;
- lifecycle and trading venue;
- verified contract relationships;
- related launches and creator history;
- metadata verification and impersonation warnings.

For an actor it may include previous launches, outcomes, linked roles, funding
relationships, and evidence-backed reputation signals.

### 3. Pigeon X-Ray

Pigeon X-Ray explains how a token or protocol works economically and where
value moves.

It may trace:

- bonding-curve reserves and progress;
- graduation and pool creation;
- liquidity location and lock conditions;
- protocol and creator fees;
- creator taxes;
- treasury flows;
- buybacks;
- burns;
- locked or vested tokens;
- holder concentration and suspicious transfer patterns.

`Protocol / admin authority` is a future Rich X-Ray category: explain who can
change fee routing, launch access, operators, recovery paths, and other controls,
with conditions, delays, deployment evidence, and observation dates. Individual
authority/control facts must not become SAFE / UNSAFE verdicts or an unexplained
safety score. This category is not implemented.

Buybacks, burns, locks, and vesting are distinct events and must never be
collapsed into one generic deflation signal.

Future economics metrics must distinguish:

- accrued / collected: fees charged at trade time, in their actual asset;
- pending: unswept fee inventory and creator tax, including memecoin inventory
  waiting for conversion;
- converted: quote amount actually obtained, with conversion evidence;
- swept / distributed: amounts moved and allocated under the applicable policy;
- realized / credited / claimable: evidenced creator credits and remaining
  claimable balances; withdrawals are a separate event and must not be counted twice.

Never flatten these stages into one generic `Creator revenue` metric.
Collection-value estimates are not realized creator revenue. Show asset, units,
valuation method/time, phase, and evidence; a conversion, sweep, credit, and claim
can be different amounts or occur at different times. See
[fee lifecycle research](docs/research/PONS-V1-V2.md#fee-lifecycle-and-settlement)
and the research-only [MP-R-003 task](tasks/MP-R-003-PONS-V2-FEE-LIFECYCLE.md).

### 4. Verified Community Reputation

Verified Community Reputation is a later layer combining on-chain evidence with
accountable community contributions.

Potential capabilities include:

- evidence-backed reports and corrections;
- contributor history;
- transparent review provenance;
- dispute and appeal mechanisms;
- reputation weighted by verified accuracy rather than popularity alone.

Anonymous accusations, unverifiable claims, and engagement-only voting are not
sufficient foundations for reputation labels.

### 5. Pigeon Radar — Protocol Intelligence

Pigeon Radar is the future market- and protocol-level intelligence layer. It
aims to detect when a token ecosystem or protocol enters a materially different
adoption regime.

It analyzes three connected levels:

1. token activity;
2. actors and wallet relationships;
3. protocol and ecosystem performance.

Potential signal groups include:

| Signal group      | Examples                                                                                           |
| ----------------- | -------------------------------------------------------------------------------------------------- |
| Adoption          | new and returning buyers, launch growth, user retention                                            |
| Ecosystem quality | graduation rate, time to graduation, token survival                                                |
| Economics         | collected/pending fees, conversion, distribution, creator credits/claims, buybacks, treasury flows |
| Market structure  | organic volume, liquidity depth, slippage, concentration                                           |
| Actors            | deployer history, creator history, wallet clusters, proven traders                                 |
| Catalysts         | releases, partnerships, CEX listings, social events                                                |

Pigeon Radar should look for confirmation across independent signal groups. A
single increase in volume, wallet count, launch count, or social engagement is
not enough to declare a protocol breakout.

The intended output is an evidence-backed explanation such as:

> Protocol adoption, retention, realized fees, and liquidity quality are
> accelerating together relative to comparable protocols and the protocol's
> own historical baseline.

It is not:

> This token will increase 200x.

#### Signal-quality requirements

Protocol Intelligence must account for:

- Sybil wallets and common funding sources;
- wash trading and circular flows;
- spam token creation;
- one-off whales and outliers;
- protocol age and market regime;
- differences between requested actions and executed on-chain outcomes;
- the distinction between deployer, founder, router, multisig, and fee
  recipient;
- off-chain source reliability.

"Smart money" must have a deterministic, forward-testable definition based on
documented historical behavior. It cannot be assigned retrospectively because
a wallet happened to buy a later winner.

#### Validation requirements

Pigeon Radar must be evaluated without look-ahead bias:

1. Reconstruct each historical decision point using only data available then.
2. Include failed, abandoned, and malicious projects, not only winners.
3. Compare protocols at similar ages and under comparable market conditions.
4. Measure false positives as well as forward returns.
5. Evaluate drawdown, liquidity, and exit feasibility, not price alone.
6. Version all metric definitions and scoring changes.

PONS may be used as a case study, but the model must not be tuned solely to
reproduce PONS after its success is already known.

## Initial MVP

The initial MVP is a read-only Robinhood Chain product.

### MVP v0.1 — Pons V2 evidence-first foundation

- discover and persist verified Pons V2 launches;
- show canonical token and curve addresses;
- show launch provenance and available persisted lifecycle/source evidence;
- expose deployer and available creator-related addresses when actually present;
- present transparent on-chain evidence;
- introduce metadata only in a separately reviewed bounded slice.

MP-004 delivered the first visible subset: a server-rendered token X-Ray from
persisted canonical facts. MP-006 now adds address-first persisted Discovery,
reviewed eligibility and ambiguity rules, evidence-keyset pagination, and links
to that X-Ray. Controlled hosted staging validation used 25 eligible real tokens.
The current pages read persisted data without live RPC and do not claim current
or full-chain coverage. Metadata, market data, creator history, Trust Graph and
Smart Money remain separately reviewed future capabilities.

### Later compatibility candidate — Pons V1

Valuable historical/creator context; not necessarily the immediate next slice:

- discover and backfill historical Pons V1 launches;
- normalize V1 and V2 into the same product concepts;
- preserve generation-specific mechanics and provenance;
- show the correct V3 versus curve-to-V4 lifecycle.

### Explicitly outside the initial MVP

- transaction submission or token trading;
- wallet signing beyond a separately reviewed authentication need;
- copy trading;
- automated investment recommendations;
- public reputation voting;
- complete trade-history indexing across the chain;
- AI-generated risk verdicts without attributable evidence;
- education courses, trading lessons, quizzes, or backtesting;
- launching a Market Pigeon token as a dependency of the product.

Trading education and backtesting belong to a separate product and repository.
A future `$PIGEON` token is a separate business, legal, tokenomics, and security
decision; Market Pigeon's MVP must provide value without it.

## Source expansion strategy

Market Pigeon expands through independent, versioned source adapters.

The Pons V2 connectivity, canonical persistence, and first persisted
Discovery/X-Ray slices are delivered. Recommended next capability sequence,
subject to separate selection and review:

```text
candidate MP-007 — On-chain Launch Identity
-> MP-003B freshness/live-ingestion research and, if approved, minimal ingestion
-> Market Context
-> Creator / Deployer Intelligence
-> Lifecycle enrichment
-> evidence-based ranking/signals
-> cohort/outcome intelligence
```

Metadata / Source Design research must finish before deciding whether to formally
select MP-007. MP-003B research can run in parallel: the launch scale described in
the 2026-10-11 research review increases the importance of freshness, but live
ingestion remains unimplemented and separately gated by ADR-004. MP-003C is not
selected. Market Context and later capabilities are not prematurely task-numbered.

Pons V1 remains a later historical/creator source. Other Robinhood Chain
launchpads remain WATCH / future SourceAdapter candidates; start no additional
launchpad adapter now. DEX, registry, and generic discovery expansion must be
justified by product value rather than a fixed adapter queue.

A discovered contract is not automatically a verified protocol integration.
New sources require documented factory addresses, deployment provenance,
minimal verified interfaces, lifecycle semantics, and explicit trust
boundaries.

## Developers / Data & Tools

A later public developer area may expose:

- Robinhood Chain configuration;
- versioned protocol deployment registry;
- adapter coverage and verification status;
- explorer and evidence links;
- canonical identity and provenance rules;
- normalized schemas and API documentation;
- methodology for derived metrics and risk flags.

It must not expose private RPC URLs, credentials, internal security controls, or
unverified contract addresses presented as trusted integrations.

Public structured access is not an implicit consequence of rendering a product
page. Bulk/export/developer APIs require separate authentication, rate-limit,
monitoring, abuse, and product decisions.

## Safety and integrity

All blockchain data, contract return values, events, token metadata, URLs,
images, social links, and off-chain catalyst data are untrusted application
input.

Market Pigeon must:

- validate chain, address, source contract, and contract relationships;
- fail closed when source verification mismatches;
- preserve reorg/finality and provenance information;
- safely bound and render strings and media;
- avoid automatic server-side fetching of arbitrary metadata URLs;
- keep historical facts while representing inactivity or risk through
  versioned statuses;
- distinguish observation, inference, community claim, and confirmed fact;
- communicate uncertainty and limitations to users.

Detailed technical requirements belong in the security ADR, architecture
documentation, and task acceptance criteria.

### Independent classification axes

Lifecycle, source verification, and risk must not share one status field. A
token can be graduated and malicious, active and unverified, or inactive while
still supported by an adapter.

Market Pigeon should model at least:

| Axis                | Example values                                                                                |
| ------------------- | --------------------------------------------------------------------------------------------- |
| Lifecycle           | `discovered`, `curve-active`, `graduating`, `graduated`, `inactive`, `abandoned`              |
| Source verification | `verified-source`, `unverified-source`, `unsupported-source`                                  |
| Risk assessment     | `not-assessed`, `no-material-flags`, `suspected-malicious`, `confirmed-malicious`, `disputed` |

Every non-neutral risk assessment must retain evidence, source, timestamp,
method version, confidence, and correction or dispute history.

## Success criteria

### Initial product success

- users can verify a token by chain and address;
- Pons launches are discovered reliably without relying on Pons frontend APIs;
- V1 and V2 provenance and lifecycle differences are represented correctly when
  both generations are supported;
- unsafe or malformed metadata cannot compromise the application;
- creator history and supporting evidence become understandable when those
  later slices are introduced;
- the product remains useful as a read-only tool.

### Later intelligence success

- alerts are reproducible from versioned data and definitions;
- protocol signals outperform simple price/volume rankings on agreed quality
  measures;
- false positives, drawdowns, and liquidity constraints are reported;
- risk flags are attributable and correctable;
- users can understand why an alert or warning was generated.

## Business model

The initial priority is validating data quality and recurring user value, not
forcing premature monetization.

Potential later revenue streams include:

- premium real-time alerts and advanced filters;
- professional protocol, wallet, and creator analytics;
- historical data exports;
- developer API access;
- community or protocol tooling that does not compromise rating independence.

Advertising, paid listings, token promotion, or sponsored rankings must never
silently influence verification status, risk labels, or ranking methodology.

## Product boundaries

Market Pigeon provides data, evidence, analytics, and research tooling. It does
not guarantee token legitimacy, future performance, liquidity, or the absence
of malicious behavior.

The product must preserve the six trust/provenance classes above. Derived
metrics and heuristic signals retain their methodology; off-chain catalysts
retain attribution; unknown or unavailable data must remain explicit.

Trust is earned through traceable evidence, not through a logo, symbol, social
profile, or marketing claim.
