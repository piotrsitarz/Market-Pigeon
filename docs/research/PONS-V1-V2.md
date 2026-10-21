# Pons V1 and V2 — Market Pigeon Research

- Status: Working protocol research
- Last synchronized: 2026-10-21 (earlier review and deployment proof dates retained below)
- Network: Robinhood Chain, chain ID `4663`

## Purpose

This document records the protocol facts and open questions required to build
Pons source adapters without making Pons the core domain model of Market Pigeon.

## Primary sources

- Official contracts repository:
  <https://github.com/ponsdotdev/pons-labs>
- Official V2 documentation:
  <https://docs.ponsfamily.com/v2>
- Pons launchpad:
  <https://www.ponsfamily.com/launchpad>
- Robinhood Chain connection documentation:
  <https://docs.robinhood.com/chain/connecting/>
- Robinhood Chain explorer:
  <https://robinhoodchain.blockscout.com/>

All deployment addresses and ABI fragments must be rechecked against the live
chain before runtime use.

## Source-of-truth hierarchy

For runtime facts, apply this precedence:

```text
deployed bytecode
-> onchain calls / state / events
-> verified explorer source
-> official protocol documentation
-> repository candidate source
```

Preserve chain, deployment, block/hash, verification date, ABI, and adapter
provenance. Neither explorer verification nor an assessment substitutes for
the configured deployment's runtime evidence. Resolve proxy implementation
identity at the same block when applicable and fail closed on required mismatches.

## Known V2 source and documentation drift

As reviewed on 2026-09-19, the current Pons repository and public V2
documentation cannot be treated as a complete, reproducible description of the
deployed V2 contracts.

Open issue [pons-labs#10](https://github.com/ponsdotdev/pons-labs/issues/10)
documents that the checked-in `PonsV2LaunchFactory` calls
`exemptFromSnipeTax(...)`, while the checked-in `PonsV2BondingCurve` does not
contain that function or the related exemption state. The issue also records a
documentation/source mismatch around `currentSnipeTaxBps(...)` and the opening
window duration.

This proves drift between documentation and repository `main`. It does not by
itself prove that the deployed factory or curves contain the same defect.

The independent Hackerbane assessment provides further source/build-drift
evidence; see its review context, HACK-29, and limitations in
[`PONS-V2-SECURITY.md`](PONS-V2-SECURITY.md). It is not one of Pons's three
official audit engagements. Runtime facts still require deployment evidence.

The incomplete anti-snipe surface was introduced into the factory in commit
[`7ef2a3d`](https://github.com/ponsdotdev/pons-labs/commit/7ef2a3d60fdb96772e9a13e5d39cc6008c32c586)
without the corresponding curve implementation. A fuller implementation exists
in unmerged [PR #1](https://github.com/ponsdotdev/pons-labs/pull/1), but it has no
test suite and must not be treated as the deployed interface.

For Market Pigeon:

- deployed bytecode and observed read-only on-chain behavior determine what is
  actually running at a configured address;
- repository source and public documentation remain useful provenance and
  intent, but may not override conflicting deployment evidence;
- MP-002A must not import or compile the Pons contracts as an application
  dependency;
- MP-002A may use only minimal ABI fragments supported by live-deployment
  evidence;
- if an exact required signature or relationship cannot be verified, the proof
  must fail and report the mismatch rather than guess;
- snipe-tax quoting, trading, launch transactions, and other write paths remain
  outside MP-002A.

## MP-002A live deployment evidence

Verified on 2026-09-20 by the merged read-only connectivity proof:

- Robinhood Chain ID `4663`;
- factory `0x7eD598BcEf8bd9Edd8C97A195C6d13f40801EC7e`;
- reviewed `TokenLaunched` anchor at block `67,363,698`, transaction
  `0x404f86c1628162b3e7a491c84ce945e5c3d429f5a4da48940a2a71636c6fa4c7`,
  log index `6`;
- non-empty factory, token, and curve runtime code at the event block;
- the minimal `TokenLaunched` event signature;
- the minimal `getLaunchedToken(address)` return shape used by the adapter;
- curve `token()`, `pairToken()`, and `getReserves()` reads;
- event/factory/curve relationship consistency;
- canonical event and confirmed state block hashes;
- adapter generation `pons-v2` and version `mp-002a-1`.

The default durable proof requires an archive-capable RPC because it reads
runtime code at the historical event block. These checks support the minimal
read-only ABI fragments used by Market Pigeon; they do not establish a
bytecode-exact match between the full deployed contracts and the candidate
source commit.

## Confirmed factories

| Generation | Contract              | Address                                      | Repository status                |
| ---------- | --------------------- | -------------------------------------------- | -------------------------------- |
| V1         | `PonsLaunchFactory`   | `0xA5aAb3F0c6EeadF30Ef1D3Eb997108E976351feB` | listed and described as verified |
| V2         | `PonsV2LaunchFactory` | `0x7eD598BcEf8bd9Edd8C97A195C6d13f40801EC7e` | listed and described as verified |

These are Pons factory addresses, not a complete list of contracts on Robinhood
Chain and not a complete list of the Pons V2 stack.

The runtime deployment registry must also retain deployment block, source
commit, bytecode verification result, verification date, and active/historical
status. Unknown values must remain unknown rather than guessed.

## Launch access and partnerships

The checked-in V2 factory implements:

```text
canLaunch(launcher) = launchEnabled || whitelistedLaunchers[launcher]
```

This describes the access-control mechanism, not the current live value of
`launchEnabled`. Market Pigeon must read the configured deployment when that
state matters and must not infer it from repository defaults or marketing copy.

Read-only indexing does not require launch permission. Whitelist or partnership
access becomes relevant only for a future Market Pigeon token launch or a
formal protocol integration. The product should first deliver MP-002A and a
demonstrable Passport/X-Ray slice before applying, unless earlier contact is
needed to confirm a deployed ABI or obtain testnet access.

### Reported public launch gate and documentation discrepancy — 2026-10-21

A previous Watch review supplied the following observations for Robinhood Chain
`4663`, factory `0x7eD598BcEf8bd9Edd8C97A195C6d13f40801EC7e`. They are retained here
as **reported observations**, not independently reproduced RPC verification:

| Reported observation         | Coordinates / result                                                                                                                       |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Pinned factory state         | Block **89,868,300**, 2026-10-16 **08:33:10 CEST**                                                                                         |
| Public gate                  | `launchEnabled() = true`                                                                                                                   |
| Non-whitelisted test address | `canLaunch(0x0000000000000000000000000000000000000001) = true`; `whitelistedLaunchers(0x0000000000000000000000000000000000000001) = false` |
| Reported enable event        | `LaunchEnabledUpdated(bool)` with value `true`, block **27,823,665**, 2026-08-04 **20:01:30 CEST**                                         |
| Event transaction            | `0x621ac52646054e6f771ed3e3cd94409445b41ef8ce23ccb93a768078bcf72d75`                                                                       |
| Reported history coverage    | One enable and no later disable through block **89,868,300**                                                                               |

Provenance limit: this synchronization searched the checked-in documentation and
[retained research evidence](evidence/) for those block numbers and transaction.
No matching raw Watch record or exact block hash was found. Existing MP-007A/A.1
artifacts concern different observations; their hashes cannot anchor this report.
The enable event's block hash/log index, pinned-state block hash, runtime/ABI
verification and full-history range/response evidence have not been recovered.
The report therefore does not independently prove canonicality or completeness
of the claimed history. No fresh onchain RPC was performed. October 16 is the
reported observation date, not a new gate-toggle date; current state is unknown.

The official [V2 documentation, Audits section](https://docs.ponsfamily.com/v2#audits),
read on **2026-10-21**, still describes public launches as closed and restricted to
whitelisted addresses. This conflicts with the reported pinned factory state;
it does not establish which interface or route is available today. Record the
discrepancy rather than silently replacing runtime evidence with published text.

Keep five decisions separate: factory gate state; official interface availability;
platform Terms and regional eligibility; audit/security readiness; and legal
authorization for a future token launch. An open factory gate does not settle the
other four. `$PIGEON` remains **PREPARE — DO NOT DEPLOY** under
[ROADMAP Track B](../../ROADMAP.md#track-b--pigeon-launch). Any eventual launch needs
fresh deployment-state verification and separate audit, Terms/Poland/EU and legal
GO/NO-GO review. This record authorizes no launch or additional chain queries.

## Quote assets and fees

V1 launches trade through a configured Uniswap V3 pair asset and fee tier. The
factory launch fee and DEX profile are deployment/configuration state and must
not be hardcoded from repository examples.

V2 uses native ETH when `pairToken` is the zero address, or a factory-approved
ERC-20 quote asset otherwise. The source tree enforces ceilings of 10% for the
curve fee, 10% for creator tax, and 20% for their combined standing trade fee.
These are code limits, not proof of the current per-launch or deployed values.

Market Pigeon must preserve the quote asset, fee-policy snapshot, creator tax,
and relevant configuration provenance per launch. Current values must come
from verified deployment reads rather than copied documentation.

### Fee lifecycle and settlement

Research model reviewed 2026-10-11, informed by the official
[V2 fee/escrow documentation](https://docs.ponsfamily.com/v2) and
[open issue #18](https://github.com/ponsdotdev/pons-labs/issues/18):

```text
collected -> pending -> converted -> swept / distributed -> credited / claimable
```

This is a conceptual flow, not a guarantee that every fee follows every step.
Already-quote-denominated fees need no memecoin conversion; conversion,
distribution, and credit may happen within one transaction. Claim/withdrawal
remains distinct from credit.

| Quantity                                  | Evidence / interpretation to preserve                                                                                                     |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Fee amount charged at trade time          | Actual collected asset/amount and trade evidence; distinguish base fee, creator tax, and any documented opening-tax component.            |
| Pending fee inventory                     | Unswept per-asset fee balance; not an escrow credit.                                                                                      |
| Pending creator tax                       | Separate tax bucket and policy, not the whole fee inventory or realized creator payment.                                                  |
| Memecoin inventory waiting for conversion | Launch-token amount still held; collection-time quote valuation is only an estimate.                                                      |
| Converted quote amount                    | Quote actually received for evidenced converted inventory, with price/time and residual backlog.                                          |
| Swept / distributed amount                | Actual allocation among creator, protocol, and other policy legs; a sweep may leave inventory unconverted.                                |
| Creator credited / claimable revenue      | Evidenced escrow credits and current remaining claimable balance, by recipient/asset; credits and withdrawals must not be double-counted. |

Collection-value estimates must not be presented as realized creator revenue.
Keep native ETH and ERC-20 quotes distinct; never create an ERC-20 identity for
the verified zero-address native sentinel. Fee lifecycle research must verify
the curve, hook, conversion, escrow, and recipient relationships before choosing
runtime fragments. Future reconstruction belongs to the research-only
[`MP-R-003`](../../tasks/MP-R-003-PONS-V2-FEE-LIFECYCLE.md), not an MP-003A extension.

### Issue #18 — dated VERDEX observations

As reviewed 2026-10-11, [pons-labs#18](https://github.com/ponsdotdev/pons-labs/issues/18)
is open (opened 2026-09-29). The creator reports different post-graduation sweep
timing and a gap between collection-value estimates and creator credits. Its
causal/loss claims are the reporter's interpretation, not a maintainer finding.

Issue identifiers, retained as attributed reproduction coordinates:

- chain ID: `4663`;
- VERDEX token: `0x96f455a90a80dcf0c2df6703ea4ba3bedf286e43`;
- pool ID: `0xfd3020c84a9ab445186b3c7f4b30afdf7cb6d0ab2c720972511f8607d6e646d3`;
- hook: `0xE5e702641Ea86F4ae6cC3cDaeD2B886f976Be044`;
- escrow: `0xd3AFEB2a57f70eF218Aa82451c51B2fb0416Ac9e`;
- reported operator: `0xa1018c1D9655292A2dE0F7dEa9a0F848EaA8cA83`;
- quote asset: native ETH.

The issue's original 2026-09-28/29 observation and the subsequently supplied
read-only 2026-10-09 -> 2026-10-10 research sample are separate windows. The latest
reviewed sample, supplied with the 2026-10-11 documentation request, records:

| Observation               | Value                             |
| ------------------------- | --------------------------------- |
| `PoolFeesSwept` events    | 13                                |
| Consecutive intervals     | 12                                |
| Average interval          | 102.3 minutes                     |
| Interval range            | 57m39s–188m02s                    |
| Intervals over 90 minutes | Five                              |
| Pending VERDEX            | 764,980.444331399355065732 VERDEX |
| Pending native quote      | 0.015738450479633880 ETH          |
| `feeSweepOperator`        | Unchanged in the reviewed sample  |

These are dated reproducible observations associated with an open issue, not
current balances, a guaranteed cadence, or proof that Pons confirmed a cause.
The supplied pending amounts do not specify the split between `pendingFees`
and `pendingCreatorTax`; do not label the total as creator-claimable revenue.

Evidence limitation: the October sample's exact timestamp boundaries, block
range/hashes, event export, and state-read block were not included in the request
or found in this repository. This update transcribes the reviewed summary; it
does not claim a fresh RPC reproduction or invent missing anchors. Before using
it as runtime/product evidence, retain those original coordinates, verified ABI
and emitter identity, raw integer balances/decimals, operator reads at both
boundaries, provider alias, and derivation method.

Reproduction must use a finite confirmed range: filter the verified hook's
`PoolFeesSwept` logs to this pool, validate complete immutable provenance, order
by block/log, derive 12 adjacent intervals from block timestamps, and read the
pending buckets and operator at pinned blocks. Compare earlier and later
windows separately. Do not extrapolate the sample to all launches or infer an
operator-change absence beyond the sampled evidence. Watch maintainer response,
cadence/operator changes, contract/docs changes, remediation, and closure in
[`ECOSYSTEM-WATCH.md`](ECOSYSTEM-WATCH.md).

## Market-integrity research — Bitquery correction, 2026-10-18

The primary [Bitquery cross-pool arbitrage study](https://bitquery.io/investigations/pons-token-arbitrage-robinhood-chain),
read on **2026-10-21**, is independent research, not a Pons security audit, exploit
finding or complete wallet-profit study. Its corrected measurements are attributed
to Bitquery; Market Pigeon has not reproduced its queries or raw dataset.

| Bitquery window (2026, UTC) | Attributed result                                                                                                                      |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| August 3–September 15       | Gross swap-surplus estimate corrected from approximately **$2.48M** to **$4.41M** on October 18                                        |
| August 3–October 16         | **698,625** verified Pons V2 launches; **1,788,115** qualifying priced cross-pool trades; **7,484** tokens in the final qualifying set |
| August 3–October 16 surplus | Approximately **$5.29M** gross swap surplus, net of measured hook deductions; approximately **$4.96M** after sender fees               |

The correction accounts for Uniswap v4 hook deductions and previously excluded
valid trades. Bitquery excludes Pons curve pools and liquidity-changing transactions
from its qualifying cross-pool set. Pricing/venue coverage remains limited: gains
are priced in ETH/WETH or verified USDG, hook deductions cover Uniswap v4, and the
study cannot observe every liquidity change in non-swapped v2/v3 pools. It uses
daily median WETH/USDG pricing with USDG valued at one dollar. It does not establish
each token's graduation state at every trade.

Two different groupings must remain separate: **v4-to-v4 and v3-to-v4 routes**
together account for approximately **87% of trades / 95% of surplus**; separately,
**69% of corrected trades touch hook pools**, accounting for approximately **86%
of surplus**. Route classification and hook exposure are not equivalent statistics.

`swap surplus != verified trader profit != end-user loss`. The measure does not
deduct every direct transfer, flash-loan repayment, builder payment or offchain
expense. It cannot establish identity, intent, manipulation or an exploit by
itself, nor can its totals be treated as a market-wide loss estimate.

Cross-pool liquidity fragmentation is a **WATCH / RESEARCH ONLY** opportunity for
future Market Context, X-Ray and protocol-level Radar, tracked in
[MP-R-004](../../tasks/MP-R-004-PONS-V2-MARKET-INTEGRITY.md). It does not outrank MP-007
or MP-003B and selects no metrics, queries, schema, APIs, worker or DEX ingestion.

## Shared identity rule

The canonical token identity is:

```text
(chainId, tokenAddress)
```

`pons-v1` and `pons-v2` are provenance values. They are not token identity.

## Pons V1

### Lifecycle

V1 performs token deployment, Uniswap V3 pool initialization, one-sided
liquidity creation, liquidity-position locking, and an optional developer buy in
one launch transaction.

```text
launch transaction
  -> token deployed with CREATE2
  -> V3 pool initialized
  -> one-sided liquidity position created
  -> position locked
  -> optional atomic developer buy
  -> ongoing V3 trading
```

V1 does not use a per-token bonding curve before DEX trading. The pool exists
from launch.

### Product value

V1 coverage can provide:

- historical Pons launches;
- deployer and creator history;
- token origin verification;
- V3 pool and liquidity-lock provenance;
- earlier projects connected to actors later using V2.

### Migration

No automatic V1-to-V2 token migration has been confirmed in the official
repository.

The safe assumption is that existing V1 tokens retain their original token
addresses and V3 pools. A creator launching through V2 would create a different
contract and therefore a different canonical asset unless Pons documents an
explicit migration mechanism.

Market Pigeon must never merge V1 and V2 tokens solely because they share a
name, symbol, logo, creator claim, or social account.

## Pons V2

### Creator-declared onchain metadata

Reviewed 2026-10-11: the official [V2 documentation](https://docs.ponsfamily.com/v2)
describes name, symbol, logo, description, and five social fields: twitter,
telegram, discord, website, and farcaster. These are **creator-declared onchain
metadata**, separate from canonical `(chainId, tokenAddress)` identity.

| Read surface              | Documented / candidate-source meaning                                    | Runtime status                                               |
| ------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------ |
| `name()`, `symbol()`      | ERC-20 display name and ticker.                                          | Requires deployed-token verification before this capability. |
| `getTokenInfo()`          | Documentation groups deployer, logo, description, and social metadata.   | Not approved for runtime by this research.                   |
| `socials()`               | Candidate source returns twitter, telegram, discord, website, farcaster. | Not approved for runtime by this research.                   |
| `logo()`, `description()` | Candidate source's public string getters.                                | Not approved for runtime by this research.                   |

The individual getters and social ordering are visible in
[candidate `PonsV2LauncherToken.sol`](https://github.com/ponsdotdev/pons-labs/blob/main/contractsV2/src/v2/PonsV2LauncherToken.sol),
reviewed 2026-10-11. Documentation/repository evidence identifies surfaces to
investigate, not deployment-supported ABI fragments. Verify exact signatures,
return shapes, bytecode identity, anchored calls, and factory/token relationships
against the configured deployed contracts before implementation. The existing
MP-002A proof did not approve these metadata reads.

Declaring a website or social account onchain does not mean Market Pigeon has
verified ownership/control of the external resource. Neither a matching logo nor
a copied social link proves identity. Keep attribution, read block, verification
status, and malformed/unavailable results explicit.

For the first metadata capability, arbitrary website, social, and logo URLs must
not automatically be fetched server-side. Read values as bounded untrusted data,
render strings as plain text, and apply ADR-003. Any future fetching/media policy
requires its own security review; a URL declaration is not fetch authorization.

MP-007A live evidence on 2026-10-11: three reviewed Pons V2 tokens successfully
exposed all six metadata getters above and `deployer()`, `launchFactory()` and
`curve()` at their launch blocks and at confirmed block `85768689`. Combined
and individual getters agreed. The exact `getTokenInfo()` shape is four return
values `(address, string, string, (string, string, string, string, string))`;
candidate social order is twitter, telegram, discord, website, farcaster. `socials()`
returns five top-level strings. This supersedes the table's research-only status
for these sampled observations, without approving production adapter fragments.
The three always-empty social positions do not independently confirm their
semantic labels/order; exact source assurance remains partial.

All three 3,248-byte token runtimes were stable across the two observations.
A separate bounded 13-read code-only review confirmed identical differing regions
in every pair: inclusive zero-based bytes **391–410, 541–560** (deployer) and
**1106–1125** (curve), 60 changed bytes per pair. These are data inside PUSH32
words matching independently verified launch relationships. Their Solidity
immutable/compiler mapping remains unproven. A possible 51-byte CBOR trailer
plus its two-byte length suffix at **3195–3247** is identical and remains included
in hashes/comparisons; it is not parsed or assumed unreachable. See the separate
[runtime evidence](evidence/MP-007A-runtime-review-2026-10-11.json).

Masking is justified only as a derived similarity diagnostic, requiring matching
relationship fields and offsets in both runtimes. Original full hashes remain
the evidence identities; equal masked hashes or lengths cannot establish source
or executable equivalence. Embedded addresses themselves can affect behavior.
No delegatecall/callcode opcode or standard minimal proxy pattern was observed
by the full-blob linear scan; dead data, control flow, storage and deeper
upgradeability assurance remain inconclusive. Explorer source retrieval was
unavailable. The historical metadata artifact is unchanged.

Social ordering uncertainty is field-specific. Name/symbol have independently
named ERC-20 getter support; description/logo named getters agree with combined
positions. Website/twitter positions are plausible from nonempty values but
not independently labelled; telegram/discord/farcaster positions are empty and
unconfirmed. Withholding socials could permit a later reviewed minimum subset,
but **MP-007B remains full NO-GO** because source/runtime assurance independently
blocks even that subset. Exact deployed runtime/interface review and a reviewed
mutation/refresh policy are the smallest common unlock; distinguishable labelled
inputs or deployed-source/storage mapping are additionally required for socials.

The 72 proof calls reconcile to nine token getters plus three canonical
factory/curve reads, each across three samples and two blocks. A future three
metadata-call path (`name`, `symbol`, `getTokenInfo`) is conditional on approved
runtime/ABI and already verified eligible canonical provenance; total guarded
enrichment cost is not fixed. The revised CLI separates successful execution
(exit 0 with complete output) from downstream NO-GO; failed source/canonicality,
transport, incomplete observations or output loss remain nonzero. Full field
readiness, accounting, exact hashes and commands: [MP-007](../../tasks/MP-007.md).

### Lifecycle

V2 creates a fixed-supply token and a dedicated constant-product bonding curve.
The full supply is initially minted to the curve. Trading begins on that curve
using the future pool's quote asset.

```text
TokenLaunched
  -> token and curve exist
  -> curve-active trading
  -> graduation threshold reached
  -> curve reserves swept
  -> V4 pool created
  -> permanent full-range V4 liquidity position locked
  -> ongoing V4 trading
```

### Meaning of graduation

Graduation does not mean that the token only then becomes active. A V2 token can
already be bought and sold on its bonding curve.

Graduation means that the launch has completed the curve stage and transitions
to its permanent Uniswap V4 market.

Pons documents this as a retryable two-phase process:

1. `graduate` drains the completed curve into the factory;
2. `createGraduatedPool` creates and seeds the V4 pool.

The checked-in interface represents the factory phase as
`NotGraduated -> Swept -> PoolCreated`, with `Rescued` as a terminal recovery
state. Product lifecycle labels may be friendlier, but must preserve the
underlying protocol phase and evidence.

The UI must distinguish at least curve-active, graduating/intermediate, and
graduated states.

### Buybacks

Pons V2 launch buybacks are locked in `PonsV2BuybackVault` and vest over five
years. They are not equivalent to burns.

Market Pigeon must model buyback, burn, lock, and vesting separately.

## Source provenance shown to users

For each recognized launch, Market Pigeon should preserve and eventually show:

- chain and chain ID;
- protocol and generation;
- factory address and deployment version;
- token address;
- curve or pool address;
- launch transaction, block, and log index;
- deployer and creator-related addresses exposed by the protocol;
- quote asset;
- current lifecycle state;
- source-verification status;
- explorer evidence.

Example source labels:

- `Pons V2 — verified factory launch`;
- `Pons V1 — verified historical factory launch`;
- `Unknown launch source — token discovered from a DEX pool`;
- `Unsupported source — contract discovered but adapter unavailable`.

## Minimal ABI policy

MP-002A includes only the live-supported V2 fragments required for:

- `TokenLaunched`;
- `getLaunchedToken(address)`;
- the selected curve reserve read.

The included signatures are supported by the anchored live log, calls, runtime
code, and relationship checks described above. The repository root `abi.json`
describes V1 and must not be used as V2 ABI.

Each fragment requires provenance metadata in documentation or code comments.

## Adapter recommendation

### MP-002A

Complete. The V2 connectivity proof validates the adapter boundary using a
pinned launch and confirmed live state without claiming a full-source bytecode
match.

### MP-002B

Keep V1 as a separate later historical/creator-context adapter candidate. It did
not block the completed connectivity proof and is not necessarily the immediate
next implementation. The 2026-10-11 recommended metadata/freshness-first sequence
is in `PRODUCT.md`, `ROADMAP.md`, and `tasks/NEXT.md`.

V1 is recommended for historical completeness and deployer reputation, but its
priority should be confirmed using:

- number of historical V1 launches;
- current traffic to V1 pools;
- number of actors appearing in both generations;
- implementation and archive-RPC cost;
- user demand for legacy coverage.

Because V1 history is mostly static, it can be backfilled once and then updated
incrementally, limiting ongoing infrastructure cost.

## Open verification items

- exact deployment blocks for every configured factory;
- exact full-source-to-deployed-bytecode match, or a documented mismatch, for
  each configured deployment;
- whether deployed V2 curves expose any snipe-tax interface described by the
  public documentation;
- active versus historical status of the V1 launch path;
- current auxiliary V2 stack addresses;
- finality and safe confirmation depth for ingestion;
- provider limits for historical `getLogs` ranges.

These items must be resolved from live deployment evidence before production
indexing.
