-- MP-003A: retain the immutable observed remainder of a partial block.
ALTER TABLE "CheckpointStream"
  ADD COLUMN "inProgressRemainderJson" TEXT;

ALTER TABLE "CheckpointStream"
  DROP CONSTRAINT "CheckpointStream_in_progress_cursor_check";

ALTER TABLE "CheckpointStream"
  ADD CONSTRAINT "CheckpointStream_in_progress_cursor_check"
  CHECK (
    (
      "inProgressBlockNumber" IS NULL
      AND "inProgressBlockHash" IS NULL
      AND "inProgressLogIndex" IS NULL
      AND "inProgressRemainderJson" IS NULL
    )
    OR (
      "inProgressBlockNumber" IS NOT NULL
      AND "inProgressBlockHash" IS NOT NULL
      AND "inProgressLogIndex" IS NOT NULL
      AND "inProgressLogIndex" >= 0
      AND "inProgressRemainderJson" IS NOT NULL
      AND octet_length("inProgressRemainderJson") <= 1048576
    )
  );
