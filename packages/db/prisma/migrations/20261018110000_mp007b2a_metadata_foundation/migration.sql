-- MP-007B2A: additive storage foundation only. No data backfill or writer.
-- Append-only content, monotonic transitions, cross-row eligibility and complete
-- incident coverage require the separately reviewed participating-writer protocol.
BEGIN;
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';

CREATE TYPE "MetadataPhase" AS ENUM ('idle', 'claimed', 'observation_pending', 'blocked');
CREATE TYPE "MetadataResolutionStatus" AS ENUM ('pending', 'complete', 'settled_partial', 'retryable_partial', 'retryable');
CREATE TYPE "MetadataHoldCode" AS ENUM ('source_incident', 'canonicality_mismatch', 'anchor_invalidated', 'assurance_revoked', 'relationship_contradiction', 'provenance_conflict', 'superseded', 'state_conflict');

CREATE TABLE "MetadataEnrichmentState" (
  "id" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "eligibilityOutcomeId" TEXT NOT NULL,
  "capability" VARCHAR(32) NOT NULL DEFAULT 'token-metadata',
  "assuranceId" VARCHAR(66) NOT NULL,
  "assurancePayload" TEXT NOT NULL,
  "operationKey" VARCHAR(64) NOT NULL DEFAULT 'initial-v1',
  "phase" "MetadataPhase" NOT NULL DEFAULT 'idle',
  "resolutionStatus" "MetadataResolutionStatus" NOT NULL DEFAULT 'pending',
  "acquisitionCount" INTEGER NOT NULL DEFAULT 0,
  "activeOrdinal" INTEGER,
  "pendingOrdinal" INTEGER,
  "ownerRunId" UUID,
  "generation" BIGINT NOT NULL DEFAULT 0,
  "revision" BIGINT NOT NULL DEFAULT 0,
  "leaseExpiresAt" TIMESTAMPTZ(3),
  "confirmedThroughOrdinal" INTEGER,
  "confirmingGeneration" BIGINT,
  "resolutionInputsJson" TEXT NOT NULL DEFAULT '{}',
  "holdCode" "MetadataHoldCode",
  "holdContextJson" TEXT,
  "heldAt" TIMESTAMPTZ(3),
  "cooldownUntil" TIMESTAMPTZ(3),
  "diagnosticsJson" TEXT NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "MetadataEnrichmentState_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MetadataEnrichmentState_identity_check" CHECK (
    "capability" = 'token-metadata' AND "operationKey" = 'initial-v1'
    AND "assuranceId" ~ '^0x[0-9a-f]{64}$'
  ),
  CONSTRAINT "MetadataEnrichmentState_bounds_check" CHECK (
    "acquisitionCount" BETWEEN 0 AND 3 AND "generation" >= "acquisitionCount"
    AND "revision" >= "generation"
    AND ("activeOrdinal" IS NULL OR "activeOrdinal" BETWEEN 1 AND "acquisitionCount")
    AND ("pendingOrdinal" IS NULL OR "pendingOrdinal" BETWEEN 1 AND "acquisitionCount")
    AND ("confirmedThroughOrdinal" IS NULL OR "confirmedThroughOrdinal" BETWEEN 1 AND "acquisitionCount")
    AND ("confirmingGeneration" IS NULL OR (
      "confirmedThroughOrdinal" IS NOT NULL
      AND "confirmingGeneration" BETWEEN "confirmedThroughOrdinal" AND "generation"
    ))
    AND ("activeOrdinal" IS NULL OR "confirmedThroughOrdinal" IS NULL
      OR "confirmedThroughOrdinal" < "activeOrdinal")
  ),
  CONSTRAINT "MetadataEnrichmentState_phase_check" CHECK (
    ("phase" IN ('idle', 'blocked') AND "ownerRunId" IS NULL
      AND "leaseExpiresAt" IS NULL AND "activeOrdinal" IS NULL AND "pendingOrdinal" IS NULL)
    OR ("phase" = 'claimed' AND "ownerRunId" IS NOT NULL AND "leaseExpiresAt" IS NOT NULL
      AND "generation" > 0 AND "activeOrdinal" IS NOT NULL
      AND "activeOrdinal" = "acquisitionCount" AND "pendingOrdinal" IS NULL)
    OR ("phase" = 'observation_pending' AND "ownerRunId" IS NOT NULL AND "leaseExpiresAt" IS NOT NULL
      AND "generation" > 0 AND "activeOrdinal" IS NOT NULL AND "pendingOrdinal" IS NOT NULL
      AND "activeOrdinal" = "acquisitionCount" AND "pendingOrdinal" = "activeOrdinal")
  ),
  CONSTRAINT "MetadataEnrichmentState_hold_check" CHECK (
    ("holdCode" IS NULL AND "holdContextJson" IS NULL AND "heldAt" IS NULL AND "phase" <> 'blocked')
    OR ("holdCode" IS NOT NULL AND "holdContextJson" IS NOT NULL AND "heldAt" IS NOT NULL
      AND "phase" = 'blocked' AND "confirmingGeneration" IS NULL)
  ),
  CONSTRAINT "MetadataEnrichmentState_payload_bytes_check" CHECK (
    octet_length("assurancePayload") BETWEEN 1 AND 65536
    AND octet_length("resolutionInputsJson") BETWEEN 2 AND 8192
    AND octet_length("diagnosticsJson") BETWEEN 2 AND 4096
    AND ("holdContextJson" IS NULL OR octet_length("holdContextJson") BETWEEN 2 AND 4096)
  )
);

CREATE TABLE "TokenMetadataSnapshot" (
  "id" TEXT NOT NULL,
  "stateId" TEXT NOT NULL,
  "acquisitionOrdinal" INTEGER NOT NULL,
  "producingRunId" UUID NOT NULL,
  "producingGeneration" BIGINT NOT NULL,
  "observationBlockNumber" BIGINT NOT NULL,
  "observationBlockHash" VARCHAR(66) NOT NULL,
  "startupHeadNumber" BIGINT NOT NULL,
  "confirmationDepth" INTEGER NOT NULL,
  "finalityPolicy" VARCHAR(64) NOT NULL,
  "observedRuntimeHash" VARCHAR(66) NOT NULL,
  "providerAlias" VARCHAR(64) NOT NULL,
  "payloadJson" TEXT NOT NULL,
  "contentHash" VARCHAR(66) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TokenMetadataSnapshot_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TokenMetadataSnapshot_bounds_check" CHECK (
    "acquisitionOrdinal" BETWEEN 1 AND 3 AND "producingGeneration" >= "acquisitionOrdinal"
    AND "observationBlockNumber" >= 0 AND "startupHeadNumber" >= "observationBlockNumber"
    AND "confirmationDepth" >= 0
    AND "startupHeadNumber" - "observationBlockNumber" = "confirmationDepth"
  ),
  CONSTRAINT "TokenMetadataSnapshot_shape_check" CHECK (
    "observationBlockHash" ~ '^0x[0-9a-f]{64}$'
    AND "observedRuntimeHash" ~ '^0x[0-9a-f]{64}$'
    AND "contentHash" ~ '^0x[0-9a-f]{64}$'
    AND "providerAlias" ~ '^[a-z0-9][a-z0-9_-]{0,63}$'
    AND "finalityPolicy" ~ '^[a-z0-9][a-z0-9_-]{0,63}$'
    AND octet_length("payloadJson") BETWEEN 2 AND 131072
  )
);

CREATE UNIQUE INDEX "MetadataEnrichmentState_identity_key"
  ON "MetadataEnrichmentState" ("assetId", "eligibilityOutcomeId", "assuranceId", "operationKey");
CREATE INDEX "MetadataEnrichmentState_history_idx"
  ON "MetadataEnrichmentState" ("assetId", "assuranceId");
CREATE UNIQUE INDEX "TokenMetadataSnapshot_slot_key"
  ON "TokenMetadataSnapshot" ("stateId", "acquisitionOrdinal");

ALTER TABLE "MetadataEnrichmentState" ADD CONSTRAINT "MetadataEnrichmentState_assetId_fkey"
  FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "MetadataEnrichmentState" ADD CONSTRAINT "MetadataEnrichmentState_eligibilityOutcomeId_fkey"
  FOREIGN KEY ("eligibilityOutcomeId") REFERENCES "ProcessingOutcome"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "TokenMetadataSnapshot" ADD CONSTRAINT "TokenMetadataSnapshot_stateId_fkey"
  FOREIGN KEY ("stateId") REFERENCES "MetadataEnrichmentState"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

COMMIT;
