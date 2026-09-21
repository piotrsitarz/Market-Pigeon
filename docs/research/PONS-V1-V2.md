# Pons V1 and V2 — Market Pigeon Research

- Status: Working protocol research
- Last reviewed: 2026-09-19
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

Add V1 as a separate adapter after MP-002A. V1 should not block the initial
connectivity proof.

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
