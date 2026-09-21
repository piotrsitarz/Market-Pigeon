# MP-DEV-001 — Local PostgreSQL Docker Compose development environment

- Status: NEXT
- Scope: Separate developer-environment task; explicitly excluded from MP-003A
  and its PR.

## Objective

Provide an opt-in persistent local PostgreSQL Docker Compose environment for
development.

## Scope

- Pin an explicit compatible PostgreSQL major version.
- Use a named local volume for durable development data.
- Bind PostgreSQL only to a loopback interface and local port.
- Provide a health check.
- Provide secret-safe local environment guidance.
- Document explicit Prisma migration and client-generation instructions.

## Exclusions

- No production or shared database use.
- No indexer scheduling.
- No live-ingestion features.
- No schema or migration changes.
- No MP-003A behavior change.
