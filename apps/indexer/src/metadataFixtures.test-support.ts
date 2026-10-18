// Synthetic offline fixtures only. Never imported by application entry points.
import { keccak256, toHex, zeroAddress } from "viem";
import { ponsV2AbiFragmentPayload, ponsV2Deployment } from "@market-pigeon/chain";
import { ponsV2MetadataAbiDescriptor, ponsV2RuntimeDescriptor } from "./ponsV2RuntimeDescriptor.js";
import {
  canonicalJson,
  contentIdentity,
  METADATA_LIMITS,
  type ContractResult,
} from "./metadataContracts.js";
import {
  metadataB2Policy,
  metadataDecoderContract,
  metadataFields,
  validateMetadataAssurance,
} from "./metadataAssurance.js";
import {
  ponsV2MetadataIngestionContract,
  ponsV2MetadataProcessingFingerprint,
  validatePonsV2LaunchInterpretation,
} from "./ponsV2MetadataEligibility.js";
import type { SnapshotValidationContext } from "./metadataSnapshot.js";

export const fixtureHash = (char = "a") => `0x${char.repeat(64)}` as `0x${string}`;
export const fixtureAddress = (char = "1") => `0x${char.repeat(40)}` as `0x${string}`;
export const fixtureRun = "00000000-0000-4000-8000-000000000001";
export function valid<T>(result: ContractResult<T>): T {
  if (result.kind !== "valid") throw new Error(result.code);
  return result.value;
}

export function changed<T>(input: T, path: string, value: unknown): T {
  const copy = structuredClone(input);
  const keys = path.split(".");
  let target = copy as Record<string, unknown>;
  for (const key of keys.slice(0, -1)) target = target[key] as Record<string, unknown>;
  target[keys.at(-1)!] = value;
  return copy;
}

export function seal(domain: "assurance" | "snapshot", payload: unknown) {
  const json = canonicalJson(
    payload,
    domain === "assurance" ? METADATA_LIMITS.assuranceBytes : METADATA_LIMITS.snapshotBytes,
  );
  return contentIdentity(domain, json);
}

export function assuranceFixture() {
  const payload = {
    version: "metadata-assurance-v1",
    serialization: "ascii-keys-utf8-decimal-strings-v1",
    purpose: "synthetic-test",
    capability: "token-metadata",
    runtime: {
      id: ponsV2RuntimeDescriptor.id,
      fingerprint: ponsV2RuntimeDescriptor.fingerprint,
      hashAlgorithm: "keccak256",
      serialization: "declared-property-order-json-v1",
      matcherVersion: ponsV2RuntimeDescriptor.matcherVersion,
    },
    metadataAbi: {
      id: ponsV2MetadataAbiDescriptor.id,
      fingerprint: ponsV2MetadataAbiDescriptor.fingerprint,
      signatures: [...ponsV2MetadataAbiDescriptor.signatures],
    },
    b2: structuredClone(metadataB2Policy),
    b3: {
      decoderVersion: "synthetic-decoder-fixture-v1",
      decoderImplementationHash: fixtureHash("d"),
      policy: structuredClone(metadataDecoderContract),
    },
  };
  return { assuranceId: seal("assurance", payload), payload };
}

export function interpretationFixture() {
  const asset = { id: "asset-1", chainId: "4663", tokenAddress: fixtureAddress() };
  return {
    asset,
    source: {
      id: "source-1",
      chainId: "4663",
      protocol: "pons",
      generation: ponsV2Deployment.generation,
      factoryAddress: ponsV2Deployment.factory,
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
    },
    abi: {
      id: "abi-1",
      sourceDeploymentId: "source-1",
      version: ponsV2MetadataIngestionContract.abiVersion,
      signatures: ponsV2AbiFragmentPayload,
      sourceReference: ponsV2Deployment.abiProvenance,
      verifiedAt: "2026-09-21T00:00:00.000Z",
      liveVerified: true,
    },
    processing: {
      id: "processing-1",
      fingerprint: ponsV2MetadataProcessingFingerprint,
      sourceDeploymentId: "source-1",
      abiFragmentSetId: "abi-1",
      adapterVersion: ponsV2MetadataIngestionContract.adapterVersion,
      verificationPolicy: ponsV2MetadataIngestionContract.verificationPolicy,
      finalityPolicy: ponsV2MetadataIngestionContract.finalityPolicy,
      normalizationVersion: ponsV2MetadataIngestionContract.normalizationVersion,
      derivationSchema: ponsV2MetadataIngestionContract.derivationSchema,
    },
    outcome: {
      id: "outcome-1",
      rawLogEvidenceId: "evidence-1",
      processingIdentityId: "processing-1",
      disposition: "verified",
      quarantineCode: null,
      quarantineJson: null,
    },
    evidence: {
      id: "evidence-1",
      chainId: "4663",
      blockNumber: ponsV2Deployment.knownLaunch.blockNumber.toString(),
      blockHash: ponsV2Deployment.knownLaunch.blockHash,
      transactionHash: ponsV2Deployment.knownLaunch.transactionHash,
      logIndex: "6",
      emitterAddress: ponsV2Deployment.factory,
      contentHash: "a".repeat(64),
      canonicalStatus: "canonical_at_verification",
    },
    fact: {
      id: "fact-1",
      processingOutcomeId: "outcome-1",
      sourceDeploymentId: "source-1",
      tokenAssetId: asset.id,
      deployerAddress: fixtureAddress("2"),
      curveAddress: fixtureAddress("3"),
      rawPairToken: zeroAddress,
      quoteKind: "native",
      quoteAssetId: null,
      launchConfigId: "1",
      graduationThreshold: "100000000000000000000000000",
      finalityPolicy: ponsV2MetadataIngestionContract.finalityPolicy,
      adapterVersion: ponsV2Deployment.adapterVersion,
      abiVersion: ponsV2MetadataIngestionContract.abiVersion,
      derivationVersion: ponsV2MetadataIngestionContract.derivationSchema,
    },
    quoteAsset: null,
  };
}

export function eligibilityFixture() {
  const interpretation = interpretationFixture();
  const assurance = assuranceFixture();
  return {
    purpose: "synthetic-test",
    requestedAsset: { chainId: "4663", tokenAddress: interpretation.asset.tokenAddress },
    assets: [interpretation.asset],
    interpretations: [interpretation],
    streams: [] as unknown[],
    databaseNow: "2026-10-18T10:00:00.000Z",
    assurance,
    holds: [] as unknown[],
    revokedAssuranceIds: [] as string[],
    anchors: [] as unknown[],
    coverage: {
      version: "metadata-coverage-receipt-v1",
      authority: "synthetic-test",
      scope: "finite-state-set",
      assetId: interpretation.asset.id,
      eligibilityOutcomeId: interpretation.outcome.id,
      assuranceId: assurance.assuranceId,
      anchors: [
        {
          chainId: "4663",
          blockNumber: interpretation.evidence.blockNumber,
          blockHash: interpretation.evidence.blockHash,
        },
      ],
      affectedStateIds: [] as string[],
      heldStateIds: [] as string[],
    },
  };
}

export function streamFixture() {
  return {
    id: "stream-1",
    sourceDeploymentId: "source-1",
    processingIdentityId: "processing-1",
    mode: "backfill",
    fromBlock: "67363698",
    toBlock: "67363698",
    status: "completed",
    writerRunId: null,
    leaseExpiresAt: null,
  };
}

export function snapshotContext(): SnapshotValidationContext {
  const launch = valid(validatePonsV2LaunchInterpretation(interpretationFixture()));
  const assurance = valid(validateMetadataAssurance(assuranceFixture()));
  // Independent expected relationships from the validated persisted fixture.
  const relationships = {
    deployer: launch.receipt.deployer,
    curve: launch.receipt.curve,
    launchFactory: launch.receipt.factory,
  };
  const runtime = Buffer.from(ponsV2RuntimeDescriptor.template.slice(2), "hex");
  for (const ref of ponsV2RuntimeDescriptor.immutableReferences) {
    runtime.set(Buffer.from(relationships[ref.field].slice(2).padStart(64, "0"), "hex"), ref.start);
  }
  return {
    purpose: "synthetic-test",
    stateId: "state-1",
    acquisitionOrdinal: "1",
    producingRunId: fixtureRun,
    producingGeneration: "1",
    launch,
    assurance,
    expectedRuntimeHash: keccak256(runtime),
    historicalSnapshots: [],
  };
}

export function snapshotFixture(context = snapshotContext()) {
  const observation = {
    chainId: "4663",
    blockNumber: "67363700",
    blockHash: fixtureHash("b"),
    startupHeadNumber: "67363720",
    confirmationDepth: "20",
    finalityPolicy: metadataB2Policy.finalityPolicy,
    observedRuntimeHash: context.expectedRuntimeHash,
    providerAlias: "offline-fixture",
  };
  const strings: Record<string, string> = {
    name: "Pigeon",
    symbol: "PGN",
    description: "Plain\ntext\t☃",
    logoReference: "javascript:inert",
    twitter: "",
    telegram: "data:inert",
    discord: "",
    website: "http://127.0.0.1/inert",
    farcaster: "",
  };
  const fields: Record<string, unknown> = {};
  for (const field of metadataFields) {
    const text = strings[field];
    fields[field] = {
      getter: field === "name" || field === "symbol" ? field : "getTokenInfo",
      status: text === "" ? "empty" : "valid",
      value: text,
      reason: null,
      retryable: false,
      rawHash: keccak256(toHex(text)),
      rawBytes: Buffer.byteLength(text).toString(),
      flags: {
        nfcDiffers: text.normalize("NFC") !== text,
        invisible: /\p{Cf}/u.test(text),
        nonAscii: /[^\u0000-\u007f]/u.test(text),
      },
      provenance: {
        snapshotId: "snapshot-1",
        acquisitionOrdinal: context.acquisitionOrdinal,
        blockNumber: observation.blockNumber,
        blockHash: observation.blockHash,
      },
    };
  }
  const header = (number: string, hash: string) => {
    const h = {
      blockNumber: number,
      blockHash: hash,
      parentHash: fixtureHash("c"),
      stateRoot: fixtureHash("e"),
    };
    return {
      chainId: "4663",
      blockNumber: number,
      expectedHash: hash,
      opening: { ...h },
      closing: { ...h },
    };
  };
  const payload = {
    version: "metadata-snapshot-v1",
    snapshotId: "snapshot-1",
    stateId: context.stateId,
    assetId: context.launch.receipt.assetId,
    eligibilityOutcomeId: context.launch.receipt.outcomeId,
    assuranceId: context.assurance.assuranceId,
    acquisitionOrdinal: context.acquisitionOrdinal,
    producingRunId: context.producingRunId,
    producingGeneration: context.producingGeneration,
    eligibilityReceiptHash: context.launch.receiptHash,
    observation,
    acquisition: {
      startedAt: "2026-10-18T10:00:00.000Z",
      finishedAt: "2026-10-18T10:00:02.000Z",
      closingStartedAt: "2026-10-18T10:00:01.000Z",
      closingFinishedAt: "2026-10-18T10:00:02.000Z",
      closingAgeAtAdmissionMs: "1000",
      runtimeFamilyId: context.assurance.payload.runtime.id,
      runtimeDescriptorFingerprint: context.assurance.payload.runtime.fingerprint,
      historicalContributors: [] as unknown[],
      headers: [
        header(context.launch.receipt.blockNumber, context.launch.receipt.blockHash),
        header(observation.blockNumber, observation.blockHash),
      ],
    },
    getters: {
      name: {
        blockNumber: observation.blockNumber,
        targetAddress: context.launch.receipt.tokenAddress,
        signature: context.assurance.payload.metadataAbi.signatures[0],
        status: "returned",
        returnHash: fixtureHash("f"),
        returnBytes: "96",
        reason: null,
        retryable: false,
        tokenDeployer: null,
      },
      symbol: {
        blockNumber: observation.blockNumber,
        targetAddress: context.launch.receipt.tokenAddress,
        signature: context.assurance.payload.metadataAbi.signatures[1],
        status: "returned",
        returnHash: fixtureHash("f"),
        returnBytes: "96",
        reason: null,
        retryable: false,
        tokenDeployer: null,
      },
      getTokenInfo: {
        blockNumber: observation.blockNumber,
        targetAddress: context.launch.receipt.tokenAddress,
        signature: context.assurance.payload.metadataAbi.signatures[2],
        status: "returned",
        returnHash: fixtureHash("f"),
        returnBytes: "1024",
        reason: null,
        retryable: false,
        tokenDeployer: context.launch.receipt.deployer,
      },
    },
    fields,
  };
  return { contentHash: seal("snapshot", payload), payload };
}

export function stateFixture() {
  const assurance = assuranceFixture();
  return {
    id: "state-1",
    assetId: "asset-1",
    eligibilityOutcomeId: "outcome-1",
    capability: "token-metadata",
    assuranceId: assurance.assuranceId,
    assurancePayload: canonicalJson(assurance.payload, METADATA_LIMITS.assuranceBytes),
    operationKey: "initial-v1",
    phase: "idle",
    resolutionStatus: "pending",
    acquisitionCount: "0",
    activeOrdinal: null,
    pendingOrdinal: null,
    ownerRunId: null,
    generation: "0",
    revision: "0",
    leaseExpiresAt: null,
    confirmedThroughOrdinal: null,
    confirmingGeneration: null,
    resolutionInputsJson: "{}",
    holdCode: null,
    holdContextJson: null,
    heldAt: null,
    cooldownUntil: null,
    diagnosticsJson: "{}",
  };
}
