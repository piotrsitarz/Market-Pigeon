-- MP-003A: immutable per-run quarantine admission. A processing outcome may be
-- exactly replayed by more than one run, so it cannot own a single run ID.
CREATE TABLE "IngestionRunQuarantine" (
  "id" TEXT NOT NULL,
  "ingestionRunId" TEXT NOT NULL,
  "processingOutcomeId" TEXT NOT NULL,
  "quarantineBytes" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "IngestionRunQuarantine_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "IngestionRunQuarantine_quarantineBytes_check" CHECK ("quarantineBytes" >= 0)
);

CREATE UNIQUE INDEX "IngestionRunQuarantine_ingestionRunId_processingOutcomeId_key"
  ON "IngestionRunQuarantine"("ingestionRunId", "processingOutcomeId");

ALTER TABLE "IngestionRunQuarantine"
  ADD CONSTRAINT "IngestionRunQuarantine_ingestionRunId_fkey"
  FOREIGN KEY ("ingestionRunId") REFERENCES "IngestionRun"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "IngestionRunQuarantine"
  ADD CONSTRAINT "IngestionRunQuarantine_processingOutcomeId_fkey"
  FOREIGN KEY ("processingOutcomeId") REFERENCES "ProcessingOutcome"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
