-- MP-003A: durable bounded progress within a valid block containing many launch logs.
ALTER TABLE "CheckpointStream"
  ADD COLUMN "inProgressBlockNumber" BIGINT,
  ADD COLUMN "inProgressBlockHash" TEXT,
  ADD COLUMN "inProgressLogIndex" INTEGER;

ALTER TABLE "CheckpointStream"
  ADD CONSTRAINT "CheckpointStream_in_progress_cursor_check"
  CHECK (
    (
      "inProgressBlockNumber" IS NULL
      AND "inProgressBlockHash" IS NULL
      AND "inProgressLogIndex" IS NULL
    )
    OR (
      "inProgressBlockNumber" IS NOT NULL
      AND "inProgressBlockHash" IS NOT NULL
      AND "inProgressLogIndex" IS NOT NULL
      AND "inProgressLogIndex" >= 0
    )
  );
