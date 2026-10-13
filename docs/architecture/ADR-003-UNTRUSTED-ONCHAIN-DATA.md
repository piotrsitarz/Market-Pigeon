# ADR-003 — Treat All On-chain Data as Untrusted Input

Status: ACCEPTED
Updated: 2026-10-11
Scope: Market Pigeon repository
Decision type: Security and data integrity

## Context

Market Pigeon reads events, contract state, token metadata, addresses, URLs,
images, and economic values from public blockchains and external sources.

Blockchain immutability proves that particular bytes were included in chain
state. It does not prove that those bytes are safe, truthful, bounded,
well-formed, unique, or suitable for direct rendering and persistence.

Attackers can intentionally deploy contracts that:

- return malformed or extremely large values;
- revert selectively;
- imitate trusted names, symbols, logos, and websites;
- expose URLs targeting private infrastructure;
- emit misleading events from unrelated contracts;
- exploit incorrect ABI assumptions;
- create Sybil wallets, wash volume, or deceptive transfer graphs;
- attempt XSS, SSRF, injection, denial of service, or resource exhaustion.

Market Pigeon is designed to analyze potentially malicious assets. Its trust
boundary must therefore be stricter than the assumptions made by any one
launchpad.

## Decision

All on-chain and externally retrieved data is untrusted application input.

This includes:

- event topics and data;
- contract return values;
- addresses and numeric values;
- arbitrary `bytes` and strings;
- ERC-20 name and symbol;
- descriptions, logos, images, and social links;
- metadata and content URIs;
- deployer and creator relationships;
- prices, reserves, fees, and lifecycle fields;
- explorer labels, community reports, and off-chain catalysts.

Protocol-authoritative does not mean application-trusted.

A verified Pons factory may be semantically authoritative for whether a token
is a Pons launch, which curve belongs to it, and which phase it is in. The data
returned by that factory still requires decoding, validation, bounds, failure
handling, and provenance.

## Canonical identity

An asset is identified by:

```text
(chainId, tokenAddress)
```

Names, symbols, logos, URLs, slugs, launch IDs, and source protocols are not
identity.

Addresses must be parsed and normalized by the chain library. Identity keys
must never be constructed from display strings.

Address validation is field-specific. The zero address is rejected for required
contract identities, but it may be a legitimate sentinel when that meaning is
verified for the configured protocol deployment. Preserve the raw sentinel and
normalize its meaning into a typed domain value. A sentinel is not an ERC-20
identity and must never create an asset keyed as `(chainId, zeroAddress)`. For
Pons V2, `pairToken == zeroAddress` means the native ETH quote asset.

## Source verification

Before Market Pigeon marks a protocol source as verified, it must validate:

1. expected chain ID;
2. configured deployment address;
3. non-empty bytecode at the indexed block and a match against the reviewed,
   versioned runtime-code identity for that deployment;
4. proxy implementation address and runtime-code identity at the same block when
   the deployment is upgradeable;
5. event emitter address;
6. successful decoding with a minimal verified ABI;
7. field-specific address invariants: required contract identities are non-zero,
   while zero is accepted only as a reviewed protocol sentinel;
8. typed sentinel interpretation without manufacturing a contract or asset
   identity;
9. consistency between the event and authoritative contract state;
10. expected token, curve, factory, pair asset, and deployer relationships where
    the protocol exposes them;
11. deployment provenance and adapter version.

Any source-verification mismatch fails closed. The record may remain visible as
unverified evidence, but it must not be presented as a verified protocol launch.

## Runtime source-of-truth precedence

For questions about what is actually deployed, Market Pigeon treats the
configured chain, deployment address, bytecode, emitted logs, and successful
read-only runtime calls as primary evidence.

Official documentation and repository source describe intended or published
behavior. They do not override a conflicting live deployment and must not be
assumed to match it unless bytecode provenance or equivalent deployment
evidence establishes that relationship.

When repository source, documentation, explorer metadata, ABI, and observed
on-chain behavior disagree, an adapter must:

1. record the conflicting sources and verification date;
2. avoid guessing which undocumented interface is present;
3. use only minimal ABI fragments supported by live-deployment evidence;
4. fail closed for any required verification that cannot be established;
5. keep write, quoting, signing, and trading paths disabled until separately
   reviewed.

Deployed bytecode proves what code exists at an address, not what that code
means, whether it is safe, or which source commit produced it. Runtime evidence
therefore takes precedence for deployment facts while all returned data remains
untrusted application input.

A deployment descriptor must pin a reviewed runtime-code fingerprint, hash
algorithm, chain, address, verification block number/hash, verification date,
and adapter version. Upgradeable deployments also pin the implementation
address and implementation runtime-code fingerprint observed at that block.
A different fingerprint fails closed as `DEPLOYMENT_CODE_MISMATCH` until
reviewed under a new deployment or adapter version. Runtime code must never
silently replace its own expected baseline.

## ABI policy

Market Pigeon uses minimal ABI fragments containing only the functions and
events required by an adapter.

Each fragment must preserve:

- contract and deployment generation;
- exact signature;
- official or verified source URL;
- source commit or version when available;
- date verified;
- live deployment verification status.

Minimal ABI reduces review and compatibility risk but is not itself a security
boundary. Runtime address, bytecode, emitter, decoding, and state consistency
must still be verified.

## Decoding and numeric validation

Adapters must:

- handle reverts, timeouts, malformed responses, and missing methods;
- reject impossible or inconsistent values;
- use bounded block ranges and result counts;
- serialize large integers without precision loss;
- avoid unchecked conversions between `bigint`, number, and decimal strings;
- require and validate block number, block hash, transaction hash, and log index
  before constructing raw evidence or a quarantine identity;
- reject missing, malformed, out-of-range, or internally conflicting required
  log provenance as a provider-response failure without inventing coordinates;
- handle chain reorganizations and confirmation/finality policy;
- avoid logging credentials or private RPC URLs.

One malformed contract or event with complete immutable provenance must not
crash or permanently poison the ingestion process. An item without the
coordinates required for stable identity is not a quarantinable event; it is an
untrusted provider-response failure and the checkpoint remains unchanged.

## Metadata and rendering

On-chain text must be treated as plain text.

Market Pigeon must never:

- render on-chain strings as HTML;
- use `dangerouslySetInnerHTML` with chain or community data;
- trust MIME type or file extension supplied by a metadata source;
- execute scripts, inline SVG, or active content from token metadata;
- automatically follow arbitrary URLs from a privileged server context.

The application must apply independent limits for string length, response size,
redirects, processing time, and supported media types.

The UI may display safely processed names, symbols, descriptions, logos, and
social links, but must keep the token address prominent and label metadata as
unverified unless separately verified.

## Non-blocking metadata enrichment

Metadata enrichment is non-authoritative and non-blocking. Canonical launch
ingestion, verification and persistence must never depend on metadata
availability, validity or enrichment success.

A canonical launch can exist and remain verified without metadata. Enrichment is
a separate capability: getter reverts, invalid/malformed values and unavailable
metadata cannot corrupt canonical facts, block ingestion/persistence, or turn a
verified launch into a failed launch. Metadata retries and recovery remain
separate from canonical ingestion recovery. Creator-declared onchain metadata
does not establish external ownership or control.

MP-007A is an independent read-only proof of candidate interfaces. It changes no
MP-003A processing identity, checkpoint, quarantine, verification or persistence
behavior. MP-007B/C require separate review and authorization.

## URL fetching and SSRF

A URL found on-chain is data, not permission to fetch it.

Any future metadata fetcher requires a separate reviewed policy covering:

- allowed schemes;
- DNS resolution and re-resolution;
- loopback, private, link-local, metadata-service, and reserved-address blocks;
- redirect limits and redirect target revalidation;
- timeouts and maximum response size;
- content-type verification and safe transcoding;
- caching and rate limits;
- isolation from credentials and internal networks.

MP-002A does not fetch metadata URLs.

## Persistence

Untrusted input must never be interpolated into raw SQL, shell commands, file
paths, templates, or log formats.

Persistence must use parameterized queries or the approved ORM. Raw source facts
and derived classifications must remain distinguishable.

Historical facts are not deleted because a token becomes inactive, abandoned,
or malicious. Corrections create a new version or status history.

## Classification model

Lifecycle, source verification, and risk are independent axes.

Examples:

- lifecycle: `discovered`, `curve-active`, `graduating`, `graduated`,
  `inactive`, `abandoned`;
- source verification: `verified-source`, `unverified-source`,
  `unsupported-source`;
- risk: `not-assessed`, `no-material-flags`, `suspected-malicious`,
  `confirmed-malicious`, `disputed`.

A token can be both graduated and suspected malicious. These values must not be
implemented as one mutually exclusive enum.

Risk labels require evidence, source, timestamp, method version, confidence, and
correction or dispute history.

Deployer, creator, fee-recipient, funder, and wallet-cluster relationships are
signals, not proof of common ownership or wrongdoing. Risk must not propagate
automatically across an address graph.

## Failure policy

- Source-verification mismatch: fail closed and do not mark verified.
- Malformed optional metadata: store a bounded error/null result and continue.
- Malformed required protocol state: reject the normalized record and preserve
  diagnostic provenance.
- Provider timeout or rate limit: retry with bounded backoff according to the
  ingestion policy; do not create duplicate facts.
- Missing, invalid, out-of-range, or conflicting required log provenance:
  classify as stable `RPC_LOG_PROVENANCE_INCOMPLETE`, retain only bounded
  sanitized run diagnostics, perform bounded provider retry, and leave raw
  evidence, quarantine, facts, and checkpoint unchanged. Exhaustion requires
  provider/operator recovery.
- Reorg: reconcile by block hash and log identity according to finality policy.
- Unknown contract generation: classify as unsupported or unverified rather
  than guessing an ABI.

## Security gates

- Threat modeling before persistent ingestion of arbitrary metadata.
- Security acceptance criteria in every task that introduces a new untrusted
  source or rendering path.
- Application security review before public beta.
- External application security audit before wallet signing, transaction
  submission, trading, or privileged metadata fetching.
- Smart-contract audit only if Market Pigeon deploys its own contracts.

## Consequences

### Positive

- Protocol adapters fail predictably against malformed or changed contracts.
- UI and persistence remain safe while showing useful metadata.
- Source and risk claims are explainable and correctable.
- New launchpads inherit the same security baseline.

### Negative

- More validation, provenance, and failure-handling code is required.
- Some tokens will show partial or unavailable metadata.
- New sources take longer to mark as verified.
- Media fetching requires dedicated infrastructure and review.

## Rejected alternatives

### Trust all data from a verified contract

Rejected because verified bytecode can intentionally contain arbitrary metadata
and adversarial behavior.

### Identify tokens by symbol or name

Rejected because both are non-unique and trivially imitated.

### Copy complete upstream ABIs

Rejected because large, stale, or generation-mismatched ABIs increase review and
compatibility risk without proving the live deployment.

### Delete scams or inactive projects

Rejected because deletion removes evidence and prevents future deployer and
ecosystem analysis.

### Treat every connected wallet as the same actor

Rejected because graph relationships are probabilistic and can create damaging
false attribution.
