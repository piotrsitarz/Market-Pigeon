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

## Hosted staging

The current hosted Market Pigeon environment is staging:

- web: Netlify, `https://marketpigeon.netlify.app`;
- database: Neon project `market-pigeon-staging`;
- Netlify runtime uses the Neon **pooled** `DATABASE_URL`;
- operator-controlled migrations, Prisma Studio, and MP-003A staging backfills
  use the Neon **direct** connection locally;
- staging does not run unattended continuous indexing.

Netlify may label the `main` deploy context as `production`; do not interpret
that provider label as authorization to treat the environment as Market Pigeon
product production.

Before any database-affecting operator command, verify which `DATABASE_URL` is
active. Starting Docker does not override a root `.env` that points at remote
Neon staging.

Follow `docs/operations/STAGING.md` for the current staging runbook.

Never:

- commit direct or pooled database credentials;
- expose database or RPC credentials to browser code;
- run an open-ended or unattended backfill against staging;
- silently switch a Netlify pooled runtime connection to a direct database
  connection;
- treat Prisma Studio as a read-only tool: edits there mutate the selected
  database.

## Untrusted on-chain data

All on-chain data and externally retrieved token data is untrusted application
input. Protocol-authoritative does not mean application-trusted.

Always:

- identify assets by `(chainId, tokenAddress)`;
- validate chain ID, deployment address, versioned runtime-bytecode identity,
  log emitter, decoding, and required cross-contract relationships;
- validate addresses by field-specific reviewed protocol semantics: reject zero
  for required contract identities, but preserve a verified zero-address sentinel
  as a typed domain value; Pons V2 `pairToken == zeroAddress` means native ETH
  and must never become an ERC-20 asset at `(chainId, zeroAddress)`;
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

Ingestion safeguards are staged. Apply the universal invariants below and the
controls required by the active task. Do not add dormant distributed execution
paths from a later stage to an earlier implementation.

Always:

- emit structured, sanitized logs with stable error code, stage, retryability,
  run ID, chain, source/deployment, adapter/processing identity, sanitized
  provider alias, and bounded range context where applicable;
- distinguish transient provider failures from deterministic configuration,
  deployment, ABI, contract-state, validation, and canonicality failures;
- give every run explicit work bounds and hard request/attempt, runtime,
  response-size, retry, log-range, and quarantine limits;
- actively abort every in-flight request at the earlier of its request
  completion deadline or run deadline;
- keep retries, backoff, and `Retry-After` inside the original run limits;
- validate complete immutable log provenance before creating raw evidence;
- key checkpoints by source deployment, ingestion mode, immutable processing
  identity, and finite range where the task requires one;
- advance only the highest contiguous durably committed block and protect each
  checkpoint stream with the task's single-writer or compare-and-swap rule;
- key normalized outcomes and quarantine dispositions by immutable raw evidence
  plus complete processing identity;
- follow `docs/architecture/ADR-004-OBSERVABILITY-AND-COST-CONTROLS.md`.

Stage gates:

- MP-003A is a manually started finite backfill with one worker, one provider,
  identity encoding, per-run limits, and detection-only canonicality handling.
  It has no live scheduler, fallback, compression, automatic reorg repair, or
  shared daily billing ledger.
- MP-003B may add single-worker live ingestion only with an isolated live
  cursor, one deployment-wide ingestion writer across live/backfill, persistent
  daily cap/alerts, circuit breaking, and reviewed bounded reorg behavior.
- MP-003C may add concurrency, provider fallback, compression, multi-scope
  shared budgets, and processing-version handover only with their atomic and
  load-tested coordination controls.

When automatic reorg reconciliation is enabled, one transaction must update the
reorg record, raw-evidence canonical/orphaned state, normalized outcomes/facts,
quarantine dispositions, canonical anchors, and all affected checkpoints. A
partial rewind is forbidden.

When shared billing-window admission is enabled, `dispatchBy` is only the latest
safe time to write the first request byte. It is checked immediately before
dispatch and is never an in-flight abort deadline. After dispatch, the request
uses a separate completion deadline bounded by the run deadline and request
total timeout.

Never:

- retry deterministic ABI, contract-state, address, source-verification, or
  canonicality failures as transport failures;
- rotate providers indefinitely or reset request, attempt, or cost counters on
  retry/fallback;
- enable unattended continuous indexing without a persistent daily cap, alerts,
  and hard stop;
- release a cost reservation when the provider may have accepted or billed the
  request;
- commit facts or checkpoints after losing the active stream claim or required
  canonicality guard;
- store one database row for every RPC call or duplicate the log stream in
  PostgreSQL;
- log raw provider payloads, credentials, API keys, or complete private RPC
  URLs.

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
