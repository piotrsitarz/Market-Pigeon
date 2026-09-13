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

Build the smallest real vertical slice using Pons V2, while keeping core domain models source-agnostic.

Every protocol-specific implementation belongs behind a source/adapter boundary.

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
- Do not add Redis, microservices or custom smart contracts unless a concrete requirement justifies them.
- Do not add token utility merely to manufacture demand for `$PIGEON`.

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
3. Read relevant ADR/product docs.
4. Read the issue in `tasks/`.
5. State architectural deviations before implementing them.
6. Implement the smallest complete slice.
7. Run lint, typecheck, tests and build.
8. Update documentation when a decision changes.
