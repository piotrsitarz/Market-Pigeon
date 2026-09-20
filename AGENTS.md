# Market Pigeon — Codex Instructions

## Product direction

Market Pigeon is memecoin-first and Robinhood-Chain-wide.

Do not describe or architect Market Pigeon as a "Pons screener".

Pons V2 is only the **first source adapter** used to bootstrap real data.

The target product is:

1. Pigeon Passport
2. Pigeon X-Ray
3. Verified Community Reputation
4. creator/token reputation
5. Proof of Pigeon
6. Pigeon Score
7. `$PIGEON` utility only where product value genuinely requires or benefits from it

## MVP principle

Build the smallest real vertical slice using Pons V2, while keeping core domain
models source-agnostic.

Every protocol-specific implementation belongs behind a source/adapter
boundary.

## Engineering principles

- TypeScript strict mode.
- Prefer simple architecture over premature infrastructure.
- Use `viem` for EVM interaction.
- Use Prisma ORM with PostgreSQL.
- Do not require Docker for local development.
- Do not require paid infrastructure during early development.
- Keep blockchain integration isolated from UI/domain logic.
- Keep source/protocol-specific logic isolated behind adapters.
- All chain ingestion must be idempotent and restart-safe.
- Separate objective on-chain facts from subjective community opinions.
- Never invent a single unexplained "safety score".
- Do not add Redis, microservices or custom smart contracts unless a concrete
  requirement justifies them.
- Do not add token utility merely to manufacture demand for `$PIGEON`.

## Untrusted on-chain data

All on-chain data and externally retrieved token data is untrusted application
input. Protocol-authoritative does not mean application-trusted.

Always:

- identify assets by `(chainId, tokenAddress)`;
- validate chain ID, deployment address, versioned runtime-bytecode identity,
  log emitter, decoding, and required cross-contract relationships;
- pin reviewed runtime-code hashes and their block evidence to the deployment
  descriptor and adapter version; never learn a replacement baseline silently;
- resolve and verify proxy implementation identity at the same block when a
  configured deployment is upgradeable;
- use minimal ABI fragments verified for the configured live deployment;
- treat deployed bytecode, emitted logs, and verified read-only calls as the
  primary evidence of what is running when source or documentation conflicts;
- preserve deployment, block, transaction, log, finality, ABI, and derivation
  provenance;
- keep canonical asset identity `(chainId, tokenAddress)` separate from source
  deployment and adapter provenance;
- bound ranges, input sizes, retries, concurrency, quarantine volume, and
  resource consumption;
- validate complete immutable log provenance before constructing raw evidence:
  block number, block hash, transaction hash, and log index must be present,
  well-formed, and consistent with the requested confirmed range;
- treat missing, invalid, or conflicting required log provenance as a bounded
  provider-response failure; never quarantine it, invent an identity, or advance
  the checkpoint;
- atomically quarantine bounded evidence for an isolated malformed event that
  already has complete immutable provenance before
  advancing past it; never let one poison event block the stream forever;
- fail the run without advancing on deployment-wide source-verification
  mismatches;
- follow `docs/architecture/ADR-003-UNTRUSTED-ONCHAIN-DATA.md`.

Never:

- identify a token by name, symbol, logo, or slug;
- guess an ABI or assume a documented method exists on the deployment;
- render chain or metadata strings as HTML;
- automatically fetch arbitrary on-chain URLs from a privileged server;
- interpolate untrusted values into SQL, shell commands, paths, or dynamic
  imports;
- log credentials or private RPC URLs;
- propagate malicious attribution automatically across related wallets.

## Operational reliability and cost control

Continuous ingestion must be observable, bounded, and cost-aware.

Always:

- emit structured, sanitized logs with stable error codes, stage, retryability,
  adapter version, run ID, chain, and bounded block-range context;
- distinguish retryable provider failures from deterministic contract,
  validation, ABI, or configuration failures;
- apply a maximum request count, runtime, concurrency, retry count, log range,
  compressed-wire bytes, decoded response bytes, and total attempt budget per
  run;
- enforce bounded connect, time-to-first-byte, idle-read, and total request
  timeouts; abort every in-flight request at the earlier request or run deadline;
- disable HTTP content encoding by default; if compression is explicitly enabled,
  stream-decompress under separate wire and decoded-byte caps before buffering or
  JSON parsing;
- atomically reserve a per-run attempt slot before every initial, retry, and
  fallback dispatch; outstanding reservations count toward the run limit;
- use exponential backoff with jitter and honor valid `Retry-After` guidance
  only when the delay and another bounded attempt fit within the run deadline;
- key checkpoints by source deployment, ingestion mode, and immutable
  processing identity that includes deployment-descriptor, adapter, ABI,
  verification/finality-policy, and normalization/derivation-schema versions;
- treat every semantics-changing version update as a new stream or an explicit
  reviewed migration with bounded replay; never silently reuse an incompatible
  checkpoint or let backfill update the live cursor;
- allow exactly one active live processing identity per source deployment;
  perform version handover atomically after bounded replay and reject commits
  from superseded live writers;
- key every normalized outcome and quarantine disposition by immutable raw
  evidence plus the complete processing identity; share canonical assets and raw
  evidence across versions, but never overwrite or reuse incompatible outcomes;
- advance only the highest contiguous durably committed block, with single-writer
  or compare-and-swap protection per checkpoint stream;
- require every fact, anchor, and checkpoint mutation to participate in
  deployment-level canonicality coordination; ordinary writes use a shared lock
  or epoch CAS, while reconciliation uses an exclusive lock and epoch change;
- abort stale writers before mutation when their canonicality epoch changed;
- keep backfill and live ingestion as distinct modes with separate run budgets;
- retain bounded canonical block-hash anchors, enforce a maximum reorg lookback,
  and fail closed before mutation when no common ancestor is found;
- use a bounded circuit breaker and bounded provider fallback;
- atomically admit each RPC dispatch across the per-run attempt counter, global
  project budget, and provider/account budget; partial admission must roll back;
- bind each reservation to both the global project budget window and the
  provider billing window, persist both window identities and boundaries, use
  the earlier safe dispatch deadline, and revalidate both immediately before the
  first request byte;
- reserve every request against both the global project budget and the
  provider/account budget; if attribution may fall in either adjacent window in
  either scope, reserve both windows until attribution is reconciled;
- count committed plus reserved usage for alerts and hard-stop before exceeding a
  configured cost or request budget;
- follow `docs/architecture/ADR-004-OBSERVABILITY-AND-COST-CONTROLS.md`.

Never:

- retry deterministic ABI, contract-state, address, or source-verification
  failures;
- rotate providers indefinitely or reset the total attempt budget on fallback;
- send an RPC request before its run-attempt and shared-budget reservations
  succeed;
- release an uncertain reservation when the provider may have accepted or billed
  the request;
- commit facts, anchors, or checkpoints using a stale canonicality epoch;
- store one database row for every RPC call or duplicate the log stream in
  PostgreSQL;
- log raw provider payloads, credentials, API keys, or full private RPC URLs.

## Product boundaries

Not part of this repository:

- trading education
- quizzes
- strategy courses
- backtesting platform

Those may become a separate product/repository later.

## Before implementation

1. Read `PRODUCT.md`.
2. Read `ROADMAP.md`.
3. Read relevant ADR/product/research docs.
4. Read the task in `tasks/`.
5. State architectural deviations before implementing them.
6. Implement the smallest complete slice.
7. Run lint, typecheck, tests and build.
8. Update documentation when a decision changes.

## Documentation reporting

Every Markdown, ADR, task, Skill, or repository-instruction change must be
reported with the exact path, change type, what changed, and why.
