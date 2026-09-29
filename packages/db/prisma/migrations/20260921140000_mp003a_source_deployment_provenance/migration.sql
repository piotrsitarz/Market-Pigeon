-- MP-003A: durable reviewed provenance for the pinned Pons V2 deployment.
ALTER TABLE "SourceDeployment"
  ADD COLUMN "deploymentProvenance" TEXT,
  ADD COLUMN "deploymentSourceCommit" TEXT,
  ADD COLUMN "deploymentReviewedAt" TIMESTAMP(3);

-- Only the reviewed, pinned MP-003A Pons V2 descriptor can be populated from
-- static migration data. Never derive review time from database insertion time.
UPDATE "SourceDeployment"
SET
  "deploymentProvenance" = 'ponsdotdev/pons-labs README @ 162310fbd1217717e2f5e4cde794d6a11322b469 factory candidate; live eth_getCode and emitter check; exact deployment source and block unverified',
  "deploymentSourceCommit" = '162310fbd1217717e2f5e4cde794d6a11322b469',
  "deploymentReviewedAt" = TIMESTAMP '2026-09-21 00:00:00'
WHERE
  "chainId" = 4663
  AND "protocol" = 'pons'
  AND "generation" = 'pons-v2'
  AND "factoryAddress" = '0x7eD598BcEf8bd9Edd8C97A195C6d13f40801EC7e'
  AND "descriptorVersion" = 'mp-003a-1'
  AND "runtimeHash" = '0x89a27da6f703e0a7cdd4f233e7cb57604ff75b164530962d3ff7cf8483a67d84'
  AND "runtimeVerifiedBlock" = 67363698
  AND "runtimeVerifiedHash" = '0x56a939813643b19253a85381d23b5e33538150d5d00713aec619239be3f5a0ba';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "SourceDeployment"
    WHERE
      "deploymentProvenance" IS NULL
      OR "deploymentSourceCommit" IS NULL
      OR "deploymentReviewedAt" IS NULL
  ) THEN
    RAISE EXCEPTION
      'SourceDeployment rows without reviewed provenance cannot be backfilled safely';
  END IF;
END $$;

ALTER TABLE "SourceDeployment"
  ALTER COLUMN "deploymentProvenance" SET NOT NULL,
  ALTER COLUMN "deploymentSourceCommit" SET NOT NULL,
  ALTER COLUMN "deploymentReviewedAt" SET NOT NULL;
