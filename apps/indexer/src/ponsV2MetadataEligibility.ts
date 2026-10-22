import { ponsV2AbiFragmentPayload, ponsV2Deployment } from "@market-pigeon/chain";
import { keccak256 } from "viem";
import { stableFingerprint } from "./backfillCore.js";
import {
  ponsV2MetadataAbiDescriptor,
  ponsV2RuntimeDescriptor,
  validatePonsV2RuntimeDescriptor,
} from "./ponsV2RuntimeDescriptor.js";
import {
  addressValue,
  canonicalJson,
  contentIdentity,
  contract,
  decimal,
  freezeContract,
  hashValue,
  identifier,
  METADATA_LIMITS,
  record,
  requireContract,
  type ContractResult,
} from "./metadataContracts.js";
import type { CanonicalMetadataAssurance } from "./metadataAssurance.js";

// Reviewed MP-003A interpretation, not a new ingestion processing identity.
// Regression tests compare these values with the existing ingestion exports.
export const ponsV2MetadataIngestionContract = freezeContract({
  adapterVersion: "mp-003a-1",
  abiVersion: "pons-v2-minimal-mp-003a-2",
  verificationPolicy: "mp-003a-source-verification-log-block-3",
  finalityPolicy: "robinhood-confirmation-depth-1",
  normalizationVersion: "pons-v2-launch-1",
  derivationSchema: "launch-fact-1",
} as const);

export const ponsV2MetadataProcessingFingerprint = stableFingerprint({
  chainId: "4663",
  factory: ponsV2Deployment.factory,
  runtimeHash: ponsV2Deployment.runtimeCodeHash,
  sourceAdapterVersion: ponsV2Deployment.adapterVersion,
  ingestionPipelineVersion: ponsV2MetadataIngestionContract.adapterVersion,
  abiVersion: ponsV2MetadataIngestionContract.abiVersion,
  verificationPolicy: ponsV2MetadataIngestionContract.verificationPolicy,
  normalizationVersion: ponsV2MetadataIngestionContract.normalizationVersion,
  derivationSchema: ponsV2MetadataIngestionContract.derivationSchema,
  finalityPolicy: ponsV2MetadataIngestionContract.finalityPolicy,
  confirmationDepth: "20",
});

export type LaunchEligibilityReceipt = Readonly<{
  version: "metadata-eligibility-v1";
  assetId: string;
  chainId: string;
  tokenAddress: string;
  factId: string;
  outcomeId: string;
  rawEvidenceId: string;
  sourceDeploymentId: string;
  processingIdentityId: string;
  abiFragmentSetId: string;
  processingFingerprint: string;
  descriptorContentHash: string;
  deployer: string;
  curve: string;
  factory: string;
  blockNumber: string;
  blockHash: string;
  transactionHash: string;
  logIndex: string;
  rawContentHash: string;
  quote:
    | { kind: "native"; rawPairToken: string }
    | {
        kind: "erc20";
        rawPairToken: string;
        assetId: string;
        chainId: string;
        tokenAddress: string;
      };
}>;

export type ValidatedLaunchInterpretation = Readonly<{
  receipt: LaunchEligibilityReceipt;
  receiptJson: string;
  receiptHash: string;
  authority: "supplied-content-only";
}>;

/** Expected B1 hash from independently validated relationships, never an observation. */
export function expectedPonsV2MetadataRuntimeHash(launch: ValidatedLaunchInterpretation): string {
  requireContract(validatePonsV2RuntimeDescriptor(), "ASSURANCE_INVALID");
  const r = launch.receipt;
  const runtime = Buffer.from(ponsV2RuntimeDescriptor.template.slice(2), "hex");
  const relationships = { deployer: r.deployer, curve: r.curve, launchFactory: r.factory };
  for (const ref of ponsV2RuntimeDescriptor.immutableReferences)
    runtime.set(Buffer.from(relationships[ref.field].slice(2).padStart(64, "0"), "hex"), ref.start);
  return keccak256(runtime);
}

export function validatePonsV2AssuranceBinding(assurance: CanonicalMetadataAssurance): void {
  const p = assurance.payload;
  requireContract(
    validatePonsV2RuntimeDescriptor() &&
      p.runtime.id === ponsV2RuntimeDescriptor.id &&
      p.runtime.fingerprint === ponsV2RuntimeDescriptor.fingerprint &&
      p.runtime.matcherVersion === ponsV2RuntimeDescriptor.matcherVersion &&
      p.metadataAbi.id === ponsV2MetadataAbiDescriptor.id &&
      p.metadataAbi.fingerprint === ponsV2MetadataAbiDescriptor.fingerprint &&
      canonicalJson(p.metadataAbi.signatures, 4096) ===
        canonicalJson(ponsV2MetadataAbiDescriptor.signatures, 4096),
    "ASSURANCE_INVALID",
  );
}

export function validateAssetProjection(input: unknown): {
  id: string;
  chainId: string;
  tokenAddress: string;
} {
  const asset = record(input, ["id", "chainId", "tokenAddress"]);
  const id = identifier(asset.id);
  requireContract(asset.chainId === "4663", "ASSET_INELIGIBLE");
  return { id, chainId: "4663", tokenAddress: addressValue(asset.tokenAddress) };
}

/** Serialized bounded projection: quantities are decimal strings, not JS numbers. */
export function validatePonsV2LaunchInterpretation(
  input: unknown,
): ContractResult<ValidatedLaunchInterpretation> {
  return contract(() => {
    // Bounds and detaches the entire projection before semantic validation.
    const json = canonicalJson(input, METADATA_LIMITS.projectionBytes);
    const p = record(JSON.parse(json), [
      "asset",
      "fact",
      "outcome",
      "evidence",
      "source",
      "processing",
      "abi",
      "quoteAsset",
    ]);
    const asset = validateAssetProjection(p.asset);
    const source = record(p.source, [
      "id",
      "chainId",
      "protocol",
      "generation",
      "factoryAddress",
      "descriptorVersion",
      "runtimeHash",
      "runtimeHashAlgorithm",
      "runtimeVerifiedBlock",
      "runtimeVerifiedHash",
      "proxyImplementation",
      "proxyImplementationHash",
      "deploymentProvenance",
      "deploymentSourceCommit",
      "deploymentReviewedAt",
    ]);
    const sourceId = identifier(source.id);
    const expectedSource = {
      chainId: "4663",
      protocol: "pons",
      generation: ponsV2Deployment.generation,
      factoryAddress: ponsV2Deployment.factory.toLowerCase(),
      descriptorVersion: ponsV2Deployment.adapterVersion,
      runtimeHash: ponsV2Deployment.runtimeCodeHash,
      runtimeHashAlgorithm: "keccak256",
      runtimeVerifiedBlock: ponsV2Deployment.runtimeVerifiedBlock.toString(),
      runtimeVerifiedHash: ponsV2Deployment.knownLaunch.blockHash,
      proxyImplementation: null,
      proxyImplementationHash: null,
      deploymentProvenance: ponsV2Deployment.deploymentProvenance,
      deploymentSourceCommit: ponsV2Deployment.candidateSourceCommit,
      deploymentReviewedAt: ponsV2Deployment.deploymentProvenanceReviewedAt,
    };
    const normalizedSource = { ...source, factoryAddress: addressValue(source.factoryAddress) };
    requireContract(
      Object.entries(expectedSource).every(
        ([key, value]) => normalizedSource[key as keyof typeof normalizedSource] === value,
      ),
      "SOURCE_IDENTITY_MISMATCH",
    );
    const abi = record(p.abi, [
      "id",
      "sourceDeploymentId",
      "version",
      "signatures",
      "sourceReference",
      "verifiedAt",
      "liveVerified",
    ]);
    const abiId = identifier(abi.id);
    requireContract(
      abi.sourceDeploymentId === sourceId &&
        abi.version === ponsV2MetadataIngestionContract.abiVersion &&
        abi.signatures === ponsV2AbiFragmentPayload &&
        abi.sourceReference === ponsV2Deployment.abiProvenance &&
        abi.verifiedAt === "2026-09-21T00:00:00.000Z" &&
        abi.liveVerified === true,
      "ABI_IDENTITY_MISMATCH",
    );
    const processing = record(p.processing, [
      "id",
      "fingerprint",
      "sourceDeploymentId",
      "abiFragmentSetId",
      "adapterVersion",
      "verificationPolicy",
      "finalityPolicy",
      "normalizationVersion",
      "derivationSchema",
    ]);
    const processingId = identifier(processing.id);
    requireContract(
      processing.fingerprint === ponsV2MetadataProcessingFingerprint &&
        processing.sourceDeploymentId === sourceId &&
        processing.abiFragmentSetId === abiId &&
        Object.entries(ponsV2MetadataIngestionContract)
          .filter(([key]) => key !== "abiVersion")
          .every(([key, value]) => processing[key] === value),
      "PROCESSING_IDENTITY_MISMATCH",
    );
    const outcome = record(p.outcome, [
      "id",
      "rawLogEvidenceId",
      "processingIdentityId",
      "disposition",
      "quarantineCode",
      "quarantineJson",
    ]);
    const outcomeId = identifier(outcome.id);
    const evidence = record(p.evidence, [
      "id",
      "chainId",
      "blockNumber",
      "blockHash",
      "transactionHash",
      "logIndex",
      "emitterAddress",
      "contentHash",
      "canonicalStatus",
    ]);
    const evidenceId = identifier(evidence.id);
    requireContract(
      outcome.rawLogEvidenceId === evidenceId &&
        outcome.processingIdentityId === processingId &&
        outcome.disposition === "verified" &&
        outcome.quarantineCode === null &&
        outcome.quarantineJson === null,
      "PROVENANCE_INVALID",
    );
    requireContract(
      evidence.chainId === asset.chainId &&
        evidence.canonicalStatus === "canonical_at_verification" &&
        addressValue(evidence.emitterAddress) === expectedSource.factoryAddress,
      "PROVENANCE_INVALID",
    );
    decimal(evidence.blockNumber);
    decimal(evidence.logIndex, METADATA_LIMITS.logIndex);
    const blockHash = hashValue(evidence.blockHash);
    const transactionHash = hashValue(evidence.transactionHash);
    requireContract(
      typeof evidence.contentHash === "string" && /^[0-9a-f]{64}$/.test(evidence.contentHash),
      "PROVENANCE_INVALID",
    );
    const fact = record(p.fact, [
      "id",
      "processingOutcomeId",
      "sourceDeploymentId",
      "tokenAssetId",
      "deployerAddress",
      "curveAddress",
      "rawPairToken",
      "quoteKind",
      "quoteAssetId",
      "launchConfigId",
      "graduationThreshold",
      "finalityPolicy",
      "adapterVersion",
      "abiVersion",
      "derivationVersion",
    ]);
    const factId = identifier(fact.id);
    requireContract(
      fact.processingOutcomeId === outcomeId &&
        fact.sourceDeploymentId === sourceId &&
        fact.tokenAssetId === asset.id,
      "RELATIONSHIP_CONTRADICTION",
    );
    requireContract(
      fact.finalityPolicy === processing.finalityPolicy &&
        fact.adapterVersion === source.descriptorVersion &&
        fact.abiVersion === abi.version &&
        fact.derivationVersion === processing.derivationSchema,
      "PROCESSING_IDENTITY_MISMATCH",
    );
    const deployer = addressValue(fact.deployerAddress);
    const curve = addressValue(fact.curveAddress);
    decimal(fact.launchConfigId, (1n << 256n) - 1n);
    decimal(fact.graduationThreshold, (1n << 256n) - 1n);
    const pair = addressValue(fact.rawPairToken, true);
    let quote: LaunchEligibilityReceipt["quote"];
    if (fact.quoteKind === "native") {
      requireContract(
        pair === `0x${"0".repeat(40)}` && fact.quoteAssetId === null && p.quoteAsset === null,
        "QUOTE_INVALID",
      );
      quote = { kind: "native", rawPairToken: pair };
    } else {
      requireContract(fact.quoteKind === "erc20" && p.quoteAsset !== null, "QUOTE_INVALID");
      const q = validateAssetProjection(p.quoteAsset);
      requireContract(q.id === fact.quoteAssetId && q.tokenAddress === pair, "QUOTE_INVALID");
      quote = {
        kind: "erc20",
        rawPairToken: pair,
        assetId: q.id,
        chainId: q.chainId,
        tokenAddress: q.tokenAddress,
      };
    }
    const descriptorContentHash = contentIdentity(
      "eligibility",
      canonicalJson({ source: normalizedSource, processing, abi }, 16384),
    );
    const receipt: LaunchEligibilityReceipt = {
      version: "metadata-eligibility-v1",
      assetId: asset.id,
      chainId: asset.chainId,
      tokenAddress: asset.tokenAddress,
      factId,
      outcomeId,
      rawEvidenceId: evidenceId,
      sourceDeploymentId: sourceId,
      processingIdentityId: processingId,
      abiFragmentSetId: abiId,
      processingFingerprint: ponsV2MetadataProcessingFingerprint,
      descriptorContentHash,
      deployer,
      curve,
      factory: expectedSource.factoryAddress,
      blockNumber: evidence.blockNumber as string,
      blockHash,
      transactionHash,
      logIndex: evidence.logIndex as string,
      rawContentHash: evidence.contentHash,
      quote,
    };
    const receiptJson = canonicalJson(receipt, 8192);
    return freezeContract({
      receipt,
      receiptJson,
      receiptHash: contentIdentity("eligibility", receiptJson),
      authority: "supplied-content-only" as const,
    });
  });
}
