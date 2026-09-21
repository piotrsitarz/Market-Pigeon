-- MP-003A: finite Pons V2 backfill evidence, outcomes, and restart checkpoint.
CREATE TYPE "IngestionMode" AS ENUM ('backfill');
CREATE TYPE "IngestionRunStatus" AS ENUM ('running', 'completed', 'failed');
CREATE TYPE "CheckpointStreamStatus" AS ENUM ('active', 'completed', 'blocked');
CREATE TYPE "CanonicalStatus" AS ENUM ('canonical_at_verification', 'orphaned');
CREATE TYPE "ProcessingDisposition" AS ENUM ('verified', 'quarantined');
CREATE TYPE "QuoteAssetKind" AS ENUM ('native', 'erc20');

CREATE TABLE "SourceDeployment" (
  "id" TEXT NOT NULL, "chainId" INTEGER NOT NULL, "protocol" TEXT NOT NULL,
  "generation" TEXT NOT NULL, "factoryAddress" TEXT NOT NULL, "descriptorVersion" TEXT NOT NULL,
  "runtimeHash" TEXT NOT NULL, "runtimeHashAlgorithm" TEXT NOT NULL,
  "runtimeVerifiedBlock" BIGINT NOT NULL, "runtimeVerifiedHash" TEXT NOT NULL,
  "proxyImplementation" TEXT, "proxyImplementationHash" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SourceDeployment_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "AbiFragmentSet" (
  "id" TEXT NOT NULL, "sourceDeploymentId" TEXT NOT NULL, "version" TEXT NOT NULL,
  "signatures" TEXT NOT NULL, "sourceReference" TEXT NOT NULL, "verifiedAt" TIMESTAMP(3) NOT NULL,
  "liveVerified" BOOLEAN NOT NULL, CONSTRAINT "AbiFragmentSet_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ProcessingIdentity" (
  "id" TEXT NOT NULL, "fingerprint" TEXT NOT NULL, "sourceDeploymentId" TEXT NOT NULL,
  "abiFragmentSetId" TEXT NOT NULL, "adapterVersion" TEXT NOT NULL, "verificationPolicy" TEXT NOT NULL,
  "finalityPolicy" TEXT NOT NULL, "normalizationVersion" TEXT NOT NULL, "derivationSchema" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "ProcessingIdentity_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "IngestionRun" (
  "id" TEXT NOT NULL, "mode" "IngestionMode" NOT NULL, "fromBlock" BIGINT NOT NULL, "toBlock" BIGINT NOT NULL,
  "status" "IngestionRunStatus" NOT NULL, "providerAlias" TEXT NOT NULL, "limitsJson" TEXT NOT NULL,
  "countersJson" TEXT NOT NULL, "terminalCode" TEXT, "summaryJson" TEXT, "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3), CONSTRAINT "IngestionRun_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "CheckpointStream" (
  "id" TEXT NOT NULL, "streamKey" TEXT NOT NULL, "sourceDeploymentId" TEXT NOT NULL,
  "processingIdentityId" TEXT NOT NULL, "mode" "IngestionMode" NOT NULL, "fromBlock" BIGINT NOT NULL,
  "toBlock" BIGINT NOT NULL, "highestCommittedBlock" BIGINT, "highestCommittedHash" TEXT,
  "status" "CheckpointStreamStatus" NOT NULL DEFAULT 'active', "writerRunId" TEXT,
  "leaseExpiresAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "CheckpointStream_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "CanonicalBlockEvidence" (
  "id" TEXT NOT NULL, "chainId" INTEGER NOT NULL, "blockNumber" BIGINT NOT NULL, "blockHash" TEXT NOT NULL,
  "observedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "CanonicalBlockEvidence_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "RawLogEvidence" (
  "id" TEXT NOT NULL, "chainId" INTEGER NOT NULL, "blockNumber" BIGINT NOT NULL, "blockHash" TEXT NOT NULL,
  "transactionHash" TEXT NOT NULL, "logIndex" INTEGER NOT NULL, "emitterAddress" TEXT NOT NULL,
  "topicsJson" TEXT NOT NULL, "data" TEXT NOT NULL, "contentHash" TEXT NOT NULL, "sourceDeploymentId" TEXT NOT NULL,
  "canonicalStatus" "CanonicalStatus" NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RawLogEvidence_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ProcessingOutcome" (
  "id" TEXT NOT NULL, "rawLogEvidenceId" TEXT NOT NULL, "processingIdentityId" TEXT NOT NULL,
  "disposition" "ProcessingDisposition" NOT NULL, "quarantineCode" TEXT, "quarantineJson" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "ProcessingOutcome_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Asset" (
  "id" TEXT NOT NULL, "chainId" INTEGER NOT NULL, "tokenAddress" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "Asset_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "PonsV2LaunchFact" (
  "id" TEXT NOT NULL, "processingOutcomeId" TEXT NOT NULL, "sourceDeploymentId" TEXT NOT NULL,
  "tokenAssetId" TEXT NOT NULL, "curveAddress" TEXT NOT NULL, "deployerAddress" TEXT NOT NULL,
  "rawPairToken" TEXT NOT NULL, "quoteKind" "QuoteAssetKind" NOT NULL, "quoteAssetId" TEXT,
  "launchConfigId" TEXT NOT NULL, "graduationThreshold" TEXT NOT NULL, "finalityPolicy" TEXT NOT NULL,
  "adapterVersion" TEXT NOT NULL, "abiVersion" TEXT NOT NULL, "derivationVersion" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "PonsV2LaunchFact_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SourceDeployment_chainId_factoryAddress_descriptorVersion_key" ON "SourceDeployment"("chainId", "factoryAddress", "descriptorVersion");
CREATE UNIQUE INDEX "AbiFragmentSet_sourceDeploymentId_version_key" ON "AbiFragmentSet"("sourceDeploymentId", "version");
CREATE UNIQUE INDEX "ProcessingIdentity_fingerprint_key" ON "ProcessingIdentity"("fingerprint");
CREATE UNIQUE INDEX "CheckpointStream_streamKey_key" ON "CheckpointStream"("streamKey");
CREATE UNIQUE INDEX "CheckpointStream_sourceDeploymentId_processingIdentityId_mode_fromBlock_toBlock_key" ON "CheckpointStream"("sourceDeploymentId", "processingIdentityId", "mode", "fromBlock", "toBlock");
CREATE UNIQUE INDEX "CanonicalBlockEvidence_chainId_blockNumber_blockHash_key" ON "CanonicalBlockEvidence"("chainId", "blockNumber", "blockHash");
CREATE UNIQUE INDEX "RawLogEvidence_chainId_blockHash_transactionHash_logIndex_key" ON "RawLogEvidence"("chainId", "blockHash", "transactionHash", "logIndex");
CREATE UNIQUE INDEX "ProcessingOutcome_rawLogEvidenceId_processingIdentityId_key" ON "ProcessingOutcome"("rawLogEvidenceId", "processingIdentityId");
CREATE UNIQUE INDEX "Asset_chainId_tokenAddress_key" ON "Asset"("chainId", "tokenAddress");
CREATE UNIQUE INDEX "PonsV2LaunchFact_processingOutcomeId_key" ON "PonsV2LaunchFact"("processingOutcomeId");

ALTER TABLE "AbiFragmentSet" ADD CONSTRAINT "AbiFragmentSet_sourceDeploymentId_fkey" FOREIGN KEY ("sourceDeploymentId") REFERENCES "SourceDeployment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcessingIdentity" ADD CONSTRAINT "ProcessingIdentity_sourceDeploymentId_fkey" FOREIGN KEY ("sourceDeploymentId") REFERENCES "SourceDeployment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcessingIdentity" ADD CONSTRAINT "ProcessingIdentity_abiFragmentSetId_fkey" FOREIGN KEY ("abiFragmentSetId") REFERENCES "AbiFragmentSet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CheckpointStream" ADD CONSTRAINT "CheckpointStream_sourceDeploymentId_fkey" FOREIGN KEY ("sourceDeploymentId") REFERENCES "SourceDeployment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CheckpointStream" ADD CONSTRAINT "CheckpointStream_processingIdentityId_fkey" FOREIGN KEY ("processingIdentityId") REFERENCES "ProcessingIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CheckpointStream" ADD CONSTRAINT "CheckpointStream_writerRunId_fkey" FOREIGN KEY ("writerRunId") REFERENCES "IngestionRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "RawLogEvidence" ADD CONSTRAINT "RawLogEvidence_sourceDeploymentId_fkey" FOREIGN KEY ("sourceDeploymentId") REFERENCES "SourceDeployment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcessingOutcome" ADD CONSTRAINT "ProcessingOutcome_rawLogEvidenceId_fkey" FOREIGN KEY ("rawLogEvidenceId") REFERENCES "RawLogEvidence"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcessingOutcome" ADD CONSTRAINT "ProcessingOutcome_processingIdentityId_fkey" FOREIGN KEY ("processingIdentityId") REFERENCES "ProcessingIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PonsV2LaunchFact" ADD CONSTRAINT "PonsV2LaunchFact_processingOutcomeId_fkey" FOREIGN KEY ("processingOutcomeId") REFERENCES "ProcessingOutcome"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PonsV2LaunchFact" ADD CONSTRAINT "PonsV2LaunchFact_sourceDeploymentId_fkey" FOREIGN KEY ("sourceDeploymentId") REFERENCES "SourceDeployment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PonsV2LaunchFact" ADD CONSTRAINT "PonsV2LaunchFact_tokenAssetId_fkey" FOREIGN KEY ("tokenAssetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PonsV2LaunchFact" ADD CONSTRAINT "PonsV2LaunchFact_quoteAssetId_fkey" FOREIGN KEY ("quoteAssetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;
