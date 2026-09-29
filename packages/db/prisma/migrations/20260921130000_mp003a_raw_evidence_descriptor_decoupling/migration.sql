-- RawLogEvidence is immutable chain provenance. Versioned source interpretation
-- remains attached through ProcessingOutcome -> ProcessingIdentity.
ALTER TABLE "RawLogEvidence" DROP CONSTRAINT "RawLogEvidence_sourceDeploymentId_fkey";
ALTER TABLE "RawLogEvidence" DROP COLUMN "sourceDeploymentId";
