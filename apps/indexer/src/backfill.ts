import { randomUUID } from "node:crypto";

import {
  createPublicClient,
  custom,
  getEventSelector,
  isAddress,
  toHex,
  type PublicClient,
} from "viem";

import {
  ponsV2Deployment,
  ponsV2AbiFragmentPayload,
  ponsV2Event,
  ROBINHOOD_CHAIN_ID,
  robinhoodChainIngestionConfirmationPolicy,
  robinhoodChain,
  assertPonsV2FactoryRuntime,
  verifyPonsV2SourceDeployment,
  verifyPonsV2Launch,
  ProofFailure,
  MalformedProviderResultFailure,
} from "@market-pigeon/chain";

import {
  BackfillFailure,
  MAX_PERSISTED_BLOCK_NUMBER,
  MAX_PERSISTED_LOG_INDEX,
  boundedJson,
  MP003A_LIMIT_DEFAULTS,
  normalizeQuoteAsset,
  parseBackfillArgs,
  stableFingerprint,
  streamKey,
  validateLogProvenance,
  type BackfillArgs,
  type BackfillFailureCode,
  type CompleteLog,
} from "./backfillCore.js";
import { IdentityRpc, MAX_RETRY_AFTER_MS } from "./identityRpc.js";

export const MP003A_PROCESSING = {
  // This is the MP-003A ingestion-pipeline version, not the Pons source-adapter version.
  adapterVersion: "mp-003a-1",
  abiVersion: "pons-v2-minimal-mp-003a-2",
  // Every launch is verified against its own immutable canonical event block.
  verificationPolicy: "mp-003a-source-verification-log-block-3",
  finalityPolicy: robinhoodChainIngestionConfirmationPolicy.version,
  normalizationVersion: "pons-v2-launch-1",
  derivationSchema: "launch-fact-1",
} as const;

const LEASE_SAFETY_MARGIN_MS = 5_000;
const COMMIT_SAFETY_MARGIN_MS = 1_000;
export const MAX_PERSISTENCE_POOL_WAIT_MS = 1_000;
export const FINAL_BATCH_COMMIT_RESERVE_MS = 1_000;
export const SUCCESSFUL_COMPLETION_RESERVE_MS = 5_000;
export const TERMINAL_PERSISTENCE_RESERVE_MS = 5_000;
const RPC_ATTEMPTS_PER_OPERATION = MP003A_LIMIT_DEFAULTS.maxRetriesPerOperation + 1;
const MALFORMED_PROVIDER_RESULT_LOGICAL_ATTEMPTS = MP003A_LIMIT_DEFAULTS.maxRetriesPerOperation + 1;
const RPC_OPERATIONS_PER_LAUNCH_VERIFICATION = 6;
const LAUNCH_VERIFICATION_ATTEMPT_COST =
  RPC_OPERATIONS_PER_LAUNCH_VERIFICATION *
  MALFORMED_PROVIDER_RESULT_LOGICAL_ATTEMPTS *
  RPC_ATTEMPTS_PER_OPERATION;
const FULL_OPERATION_RETRY_DELAYS =
  RPC_ATTEMPTS_PER_OPERATION * MP003A_LIMIT_DEFAULTS.maxRetriesPerOperation +
  MP003A_LIMIT_DEFAULTS.maxRetriesPerOperation;
const LAUNCH_VERIFICATION_RETRY_DELAYS =
  MALFORMED_PROVIDER_RESULT_LOGICAL_ATTEMPTS *
    RPC_OPERATIONS_PER_LAUNCH_VERIFICATION *
    MP003A_LIMIT_DEFAULTS.maxRetriesPerOperation +
  MP003A_LIMIT_DEFAULTS.maxRetriesPerOperation;
const PROVENANCE_FETCH_ATTEMPT_COST = RPC_ATTEMPTS_PER_OPERATION ** 2;
// A raw canonical header is independently retryable for malformed provenance;
// each nested IdentityRpc request remains independently bounded.
const CANONICAL_HEADER_ATTEMPT_COST = RPC_ATTEMPTS_PER_OPERATION ** 2;
const CANONICAL_HEADER_RETRY_DELAYS = FULL_OPERATION_RETRY_DELAYS;
// Chain ID and confirmed head each use IdentityRpc's transport retry. The
// standalone archive factory-code proof also uses the malformed-provider-result
// logical retry, while the archive canonical header remains separate.
const PREFLIGHT_DIRECT_RPC_OPERATIONS = 2;
const PREFLIGHT_FACTORY_CODE_ATTEMPT_COST =
  MALFORMED_PROVIDER_RESULT_LOGICAL_ATTEMPTS * RPC_ATTEMPTS_PER_OPERATION;
const PREFLIGHT_ATTEMPT_COST =
  PREFLIGHT_DIRECT_RPC_OPERATIONS * RPC_ATTEMPTS_PER_OPERATION +
  PREFLIGHT_FACTORY_CODE_ATTEMPT_COST +
  CANONICAL_HEADER_ATTEMPT_COST +
  PROVENANCE_FETCH_ATTEMPT_COST +
  LAUNCH_VERIFICATION_ATTEMPT_COST;
const RESUME_ATTEMPT_COST = CANONICAL_HEADER_ATTEMPT_COST;
export const MAX_BATCH_ATTEMPT_COST =
  2 * CANONICAL_HEADER_ATTEMPT_COST +
  PROVENANCE_FETCH_ATTEMPT_COST +
  MP003A_LIMIT_DEFAULTS.maxLogsPerCommit * LAUNCH_VERIFICATION_ATTEMPT_COST;
const MAX_BATCH_RETRY_DELAYS =
  FULL_OPERATION_RETRY_DELAYS +
  MP003A_LIMIT_DEFAULTS.maxLogsPerCommit * LAUNCH_VERIFICATION_RETRY_DELAYS +
  2 * CANONICAL_HEADER_RETRY_DELAYS;
export const MAX_BATCH_RUNTIME_MS =
  MAX_BATCH_ATTEMPT_COST * MP003A_LIMIT_DEFAULTS.requestTimeoutMs +
  MAX_BATCH_RETRY_DELAYS * MAX_RETRY_AFTER_MS +
  LEASE_SAFETY_MARGIN_MS +
  COMMIT_SAFETY_MARGIN_MS;
export const MAX_ADMITTED_RUN_ATTEMPT_COST =
  PREFLIGHT_ATTEMPT_COST + RESUME_ATTEMPT_COST + MAX_BATCH_ATTEMPT_COST;
const PREFLIGHT_RUNTIME_MS =
  PREFLIGHT_ATTEMPT_COST * MP003A_LIMIT_DEFAULTS.requestTimeoutMs +
  (PREFLIGHT_DIRECT_RPC_OPERATIONS * MP003A_LIMIT_DEFAULTS.maxRetriesPerOperation +
    FULL_OPERATION_RETRY_DELAYS +
    CANONICAL_HEADER_RETRY_DELAYS +
    FULL_OPERATION_RETRY_DELAYS +
    LAUNCH_VERIFICATION_RETRY_DELAYS) *
    MAX_RETRY_AFTER_MS;
const RESUME_RUNTIME_MS =
  RESUME_ATTEMPT_COST * MP003A_LIMIT_DEFAULTS.requestTimeoutMs +
  CANONICAL_HEADER_RETRY_DELAYS * MAX_RETRY_AFTER_MS;
export const MAX_ADMITTED_RUN_RUNTIME_MS =
  PREFLIGHT_RUNTIME_MS +
  RESUME_RUNTIME_MS +
  MAX_BATCH_RUNTIME_MS +
  FINAL_BATCH_COMMIT_RESERVE_MS +
  SUCCESSFUL_COMPLETION_RESERVE_MS;

if (MAX_ADMITTED_RUN_ATTEMPT_COST > MP003A_LIMIT_DEFAULTS.maxAttempts) {
  throw new Error("MP-003A attempt model exceeds its configured total budget");
}
if (
  MAX_ADMITTED_RUN_RUNTIME_MS + TERMINAL_PERSISTENCE_RESERVE_MS >
  MP003A_LIMIT_DEFAULTS.maxRuntimeMs
)
  throw new Error("MP-003A runtime model exceeds its configured total budget");
type RuntimeDeps = {
  prisma: typeof import("@market-pigeon/db").prisma;
  client: PublicClient;
  rpc: IdentityRpc;
  log: (event: Record<string, unknown>) => void;
};

type IngestionEvent = {
  event: "run_start" | "checkpoint_commit" | "run_finish";
  code: "OK" | BackfillFailureCode;
  stage: string;
  retryable: boolean;
  attempts?: number;
  fromBlock?: string;
  toBlock?: string;
  errorClass?: string;
  libraryCode?: string;
};

type CheckpointState = {
  highestCommittedBlock: bigint | null;
  highestCommittedHash: string | null;
  inProgressBlockNumber: bigint | null;
  inProgressBlockHash: string | null;
  inProgressLogIndex: number | null;
  inProgressRemainderJson: string | null;
};

type ClaimedStream = CheckpointState & {
  id: string;
  fromBlock: bigint;
  toBlock: bigint;
};

type BlockWork = {
  logs: CompleteLog[];
  complete: boolean;
  nextCursor: number | null;
  remainder: CompleteLog[];
};

type RawEvidenceSnapshot = {
  blockHash: string;
  transactionHash: string;
  logIndex: number;
  contentHash: string;
};

type ObservedRemainder = RawEvidenceSnapshot[];

type PartialBlockContract = {
  cursor: RawEvidenceSnapshot;
  remainder: ObservedRemainder;
};

const blockHashPattern = /^0x[0-9a-f]{64}$/;
const fingerprintPattern = /^[0-9a-f]{64}$/;
const canonicalBlockHashPattern = /^0x[0-9a-fA-F]{64}$/;

export function assertBatchAdmission(rpc: IdentityRpc): void {
  if (MP003A_LIMIT_DEFAULTS.maxAttempts - rpc.attempts < MAX_BATCH_ATTEMPT_COST)
    throw new BackfillFailure("RPC_ATTEMPT_LIMIT_EXCEEDED", "batch_admission");
  if (rpc.remainingRuntimeMs() < MAX_BATCH_RUNTIME_MS)
    throw new BackfillFailure("RUN_DEADLINE_EXCEEDED", "batch_admission");
}

export function assertFinalBatchAdmission(rpc: IdentityRpc): void {
  finalBatchCommitTimeoutMs(rpc);
}

function leaseDurationMs(): number {
  const retries = MP003A_LIMIT_DEFAULTS.maxRetriesPerOperation;
  // A valid Retry-After can replace ordinary exponential backoff on every retry.
  const retryBackoffMs = retries * MAX_RETRY_AFTER_MS;
  return (
    (retries + 1) * MP003A_LIMIT_DEFAULTS.requestTimeoutMs + retryBackoffMs + LEASE_SAFETY_MARGIN_MS
  );
}

function persistenceTimeoutMs(rpc: IdentityRpc, reservedCompletionMs = 0): number {
  const remaining = rpc.remainingRuntimeMs();
  if (remaining <= COMMIT_SAFETY_MARGIN_MS + reservedCompletionMs)
    throw new BackfillFailure("RUN_DEADLINE_EXCEEDED", "persistence_deadline");
  return remaining - COMMIT_SAFETY_MARGIN_MS - reservedCompletionMs;
}

function completionPersistenceTimeoutMs(rpc: IdentityRpc): number {
  const remaining = rpc.remainingRuntimeMs();
  if (remaining < SUCCESSFUL_COMPLETION_RESERVE_MS)
    throw new BackfillFailure("RUN_DEADLINE_EXCEEDED", "completion_deadline");
  return SUCCESSFUL_COMPLETION_RESERVE_MS;
}

export function finalBatchCommitTimeoutMs(rpc: IdentityRpc): number {
  const availableCommitWindow =
    rpc.remainingRuntimeMs() - SUCCESSFUL_COMPLETION_RESERVE_MS - COMMIT_SAFETY_MARGIN_MS;
  if (availableCommitWindow <= FINAL_BATCH_COMMIT_RESERVE_MS)
    throw new BackfillFailure("RUN_DEADLINE_EXCEEDED", "final_batch_admission");
  return availableCommitWindow;
}

function assertCompletionReserveAvailable(rpc: IdentityRpc): void {
  if (rpc.remainingRuntimeMs() < SUCCESSFUL_COMPLETION_RESERVE_MS + COMMIT_SAFETY_MARGIN_MS)
    throw new BackfillFailure("RUN_DEADLINE_EXCEEDED", "completion_reserve");
}

function terminalPersistenceTimeoutMs(rpc: IdentityRpc): number {
  const remaining = rpc.remainingTerminalPersistenceMs();
  if (remaining <= 0)
    throw new BackfillFailure("RUN_DEADLINE_EXCEEDED", "terminal_persistence_deadline");
  return remaining;
}

/**
 * Prisma accounts pool acquisition and interactive transaction execution
 * separately. Split one reviewed persistence window between them so their
 * maximum combined duration cannot consume a later runtime reserve.
 */
export function persistenceTransactionDeadline(windowMs: number): {
  maxWait: number;
  timeout: number;
} {
  const maxWait = Math.min(MAX_PERSISTENCE_POOL_WAIT_MS, Math.floor(windowMs / 2));
  return { maxWait, timeout: windowMs - maxWait };
}

function safeLog(event: Record<string, unknown>): void {
  // Values supplied here are controlled IDs, bounded numeric strings, and stable
  // codes. It never receives an RPC URL, body, or provider exception message.
  console.log(boundedJson(event, MP003A_LIMIT_DEFAULTS.maxLogBytes));
}

export function runLogger(
  deps: RuntimeDeps,
  args: BackfillArgs,
  runId: string,
  model?: Awaited<ReturnType<typeof ensureModel>>,
): (event: IngestionEvent) => void {
  const context = {
    runId,
    chainId: ROBINHOOD_CHAIN_ID,
    sourceDeploymentId: model?.sourceDeployment.id ?? null,
    processingIdentityId: model?.processingIdentity.id ?? null,
    adapterVersion: MP003A_PROCESSING.adapterVersion,
    verificationPolicy: MP003A_PROCESSING.verificationPolicy,
    providerAlias: args.providerAlias,
  };
  return (event) => deps.log({ ...context, ...event });
}

async function setTransactionStatementTimeout(
  tx: { $executeRaw: (query: TemplateStringsArray, ...values: unknown[]) => Promise<unknown> },
  rpc: IdentityRpc,
  phase: "work" | "final_commit" | "completion" | "terminal" = "work",
  fixedTimeoutMs?: number,
): Promise<void> {
  // SET LOCAL is released automatically when this transaction ends, so no
  // statement-timeout setting can leak into Prisma's pooled connections.
  const timeoutMs =
    fixedTimeoutMs ??
    (phase === "terminal"
      ? terminalPersistenceTimeoutMs(rpc)
      : phase === "final_commit"
        ? finalBatchCommitTimeoutMs(rpc)
        : phase === "completion"
          ? completionPersistenceTimeoutMs(rpc)
          : persistenceTimeoutMs(rpc));
  await tx.$executeRaw`SELECT set_config('statement_timeout', ${String(timeoutMs)}, true)`;
}

function rpcUrlFromEnv(env: NodeJS.ProcessEnv): string {
  const value = env.ROBINHOOD_RPC_URL;
  try {
    const url = new URL(value ?? "");
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error();
    return value as string;
  } catch {
    throw new BackfillFailure("CONFIG_INVALID", "environment");
  }
}

export function makeClient(rpc: IdentityRpc): PublicClient {
  return createPublicClient({
    chain: robinhoodChain,
    transport: custom(
      { request: ({ method, params }) => rpc.request(method, params ?? []) },
      { retryCount: 0 },
    ),
  });
}

export function processingFingerprint(
  confirmationPolicy: {
    version: string;
    confirmationDepth: bigint;
  } = robinhoodChainIngestionConfirmationPolicy,
  versions: {
    sourceAdapterVersion?: string;
    ingestionPipelineVersion?: string;
  } = {},
): string {
  return stableFingerprint({
    chainId: String(ROBINHOOD_CHAIN_ID),
    factory: ponsV2Deployment.factory,
    runtimeHash: ponsV2Deployment.runtimeCodeHash,
    sourceAdapterVersion: versions.sourceAdapterVersion ?? ponsV2Deployment.adapterVersion,
    ingestionPipelineVersion: versions.ingestionPipelineVersion ?? MP003A_PROCESSING.adapterVersion,
    abiVersion: MP003A_PROCESSING.abiVersion,
    verificationPolicy: MP003A_PROCESSING.verificationPolicy,
    normalizationVersion: MP003A_PROCESSING.normalizationVersion,
    derivationSchema: MP003A_PROCESSING.derivationSchema,
    finalityPolicy: confirmationPolicy.version,
    confirmationDepth: confirmationPolicy.confirmationDepth.toString(10),
  });
}

export type SourceDeploymentDescriptor = {
  chainId: number;
  protocol: string;
  generation: string;
  factoryAddress: string;
  descriptorVersion: string;
  runtimeHash: string;
  runtimeHashAlgorithm: string;
  runtimeVerifiedBlock: bigint;
  runtimeVerifiedHash: string;
  proxyImplementation: string | null;
  proxyImplementationHash: string | null;
  deploymentProvenance: string;
  deploymentSourceCommit: string;
  deploymentReviewedAt: Date;
};

export type AbiFragmentSetDescriptor = {
  sourceDeploymentId: string;
  version: string;
  signatures: string;
  sourceReference: string;
  verifiedAt: Date;
  liveVerified: boolean;
};

export function sourceDeploymentDescriptor(): SourceDeploymentDescriptor {
  return {
    chainId: ROBINHOOD_CHAIN_ID,
    protocol: "pons",
    generation: ponsV2Deployment.generation,
    factoryAddress: ponsV2Deployment.factory,
    descriptorVersion: ponsV2Deployment.adapterVersion,
    runtimeHash: ponsV2Deployment.runtimeCodeHash,
    runtimeHashAlgorithm: "keccak256",
    runtimeVerifiedBlock: ponsV2Deployment.runtimeVerifiedBlock,
    runtimeVerifiedHash: ponsV2Deployment.knownLaunch.blockHash,
    proxyImplementation: null,
    proxyImplementationHash: null,
    deploymentProvenance: ponsV2Deployment.deploymentProvenance,
    deploymentSourceCommit: ponsV2Deployment.candidateSourceCommit,
    deploymentReviewedAt: new Date(ponsV2Deployment.deploymentProvenanceReviewedAt),
  };
}

export function assertImmutableSourceDeployment(
  persisted: SourceDeploymentDescriptor,
  expected: SourceDeploymentDescriptor,
): void {
  if (
    persisted.deploymentReviewedAt.getTime() !== expected.deploymentReviewedAt.getTime() ||
    Object.entries(expected).some(
      ([key, value]) =>
        key !== "deploymentReviewedAt" &&
        persisted[key as keyof SourceDeploymentDescriptor] !== value,
    )
  )
    throw new BackfillFailure("SOURCE_DEPLOYMENT_CONFLICT", "source_deployment");
}

export function assertImmutableAbiFragmentSet(
  persisted: AbiFragmentSetDescriptor,
  expected: AbiFragmentSetDescriptor,
): void {
  if (
    persisted.sourceDeploymentId !== expected.sourceDeploymentId ||
    persisted.version !== expected.version ||
    persisted.signatures !== expected.signatures ||
    persisted.sourceReference !== expected.sourceReference ||
    persisted.verifiedAt.getTime() !== expected.verifiedAt.getTime() ||
    persisted.liveVerified !== expected.liveVerified
  )
    throw new BackfillFailure("ABI_FRAGMENT_SET_CONFLICT", "abi_fragment_set");
}

async function ensureModel(deps: RuntimeDeps) {
  const transactionDeadline = persistenceTransactionDeadline(persistenceTimeoutMs(deps.rpc));
  return deps.prisma.$transaction(async (prisma) => {
    await setTransactionStatementTimeout(prisma, deps.rpc, "work", transactionDeadline.timeout);
    const descriptor = sourceDeploymentDescriptor();
    const sourceDeployment = await prisma.sourceDeployment.upsert({
      where: {
        chainId_factoryAddress_descriptorVersion: {
          chainId: descriptor.chainId,
          factoryAddress: descriptor.factoryAddress,
          descriptorVersion: descriptor.descriptorVersion,
        },
      },
      create: descriptor,
      update: {},
    });
    assertImmutableSourceDeployment(sourceDeployment, descriptor);
    const abiDescriptor: AbiFragmentSetDescriptor = {
      sourceDeploymentId: sourceDeployment.id,
      version: MP003A_PROCESSING.abiVersion,
      signatures: ponsV2AbiFragmentPayload,
      sourceReference: ponsV2Deployment.abiProvenance,
      verifiedAt: new Date("2026-09-21T00:00:00.000Z"),
      liveVerified: true,
    };
    const abiFragmentSet = await prisma.abiFragmentSet.upsert({
      where: {
        sourceDeploymentId_version: {
          sourceDeploymentId: abiDescriptor.sourceDeploymentId,
          version: abiDescriptor.version,
        },
      },
      create: abiDescriptor,
      update: {},
    });
    assertImmutableAbiFragmentSet(abiFragmentSet, abiDescriptor);
    const fingerprint = processingFingerprint();
    const processingDescriptor = {
      fingerprint,
      sourceDeploymentId: sourceDeployment.id,
      abiFragmentSetId: abiFragmentSet.id,
      adapterVersion: MP003A_PROCESSING.adapterVersion,
      verificationPolicy: MP003A_PROCESSING.verificationPolicy,
      finalityPolicy: MP003A_PROCESSING.finalityPolicy,
      normalizationVersion: MP003A_PROCESSING.normalizationVersion,
      derivationSchema: MP003A_PROCESSING.derivationSchema,
    };
    const processingIdentity = await prisma.processingIdentity.upsert({
      where: { fingerprint },
      create: processingDescriptor,
      update: {},
    });
    if (
      Object.entries(processingDescriptor).some(
        ([key, value]) => processingIdentity[key as keyof typeof processingDescriptor] !== value,
      )
    )
      throw new BackfillFailure("PROCESSING_IDENTITY_CONFLICT", "processing_identity");
    return { sourceDeployment, abiFragmentSet, processingIdentity };
  }, transactionDeadline);
}

export async function claimStream(
  deps: RuntimeDeps,
  args: BackfillArgs,
  model: Awaited<ReturnType<typeof ensureModel>>,
  runId: string,
) {
  const key = streamKey({
    sourceDeploymentId: model.sourceDeployment.id,
    processingIdentityId: model.processingIdentity.id,
    fromBlock: args.fromBlock,
    toBlock: args.toBlock,
  });
  const transactionDeadline = persistenceTransactionDeadline(persistenceTimeoutMs(deps.rpc));
  return deps.prisma.$transaction(async (prisma) => {
    await setTransactionStatementTimeout(prisma, deps.rpc, "work", transactionDeadline.timeout);
    const stream = await prisma.checkpointStream.upsert({
      where: { streamKey: key },
      create: {
        streamKey: key,
        sourceDeploymentId: model.sourceDeployment.id,
        processingIdentityId: model.processingIdentity.id,
        mode: "backfill",
        fromBlock: args.fromBlock,
        toBlock: args.toBlock,
      },
      update: {},
    });
    if (
      stream.streamKey !== key ||
      stream.sourceDeploymentId !== model.sourceDeployment.id ||
      stream.processingIdentityId !== model.processingIdentity.id ||
      stream.mode !== "backfill" ||
      stream.fromBlock !== args.fromBlock ||
      stream.toBlock !== args.toBlock
    )
      throw new BackfillFailure("CHECKPOINT_STREAM_MISMATCH", "stream_identity");
    const claimed = await prisma.$queryRaw<ClaimedStream[]>`
      WITH candidate AS (
        SELECT id, "writerRunId", "leaseExpiresAt"
        FROM "CheckpointStream"
        WHERE id = ${stream.id} AND status = 'active'
        FOR UPDATE
      ), displaced AS (
        SELECT "writerRunId" AS "runId"
        FROM candidate
        WHERE "writerRunId" IS NOT NULL
          AND "writerRunId" <> ${runId}
          AND "leaseExpiresAt" <= clock_timestamp()
      ), terminalized AS (
        UPDATE "IngestionRun" AS run
        SET status = 'failed', "terminalCode" = 'CHECKPOINT_CLAIM_LOST',
            "finishedAt" = clock_timestamp()
        FROM displaced
        WHERE run.id = displaced."runId" AND run.status = 'running'
        RETURNING run.id
      )
      UPDATE "CheckpointStream" AS checkpoint
      SET "writerRunId" = ${runId},
          "leaseExpiresAt" = clock_timestamp() + ${leaseDurationMs()} * INTERVAL '1 millisecond'
      FROM candidate
      WHERE checkpoint.id = candidate.id
        AND checkpoint.status = 'active'
        AND checkpoint."writerRunId" IS NOT DISTINCT FROM candidate."writerRunId"
        AND checkpoint."leaseExpiresAt" IS NOT DISTINCT FROM candidate."leaseExpiresAt"
        AND (
          candidate."writerRunId" IS NULL
          OR (candidate."writerRunId" = ${runId} AND candidate."leaseExpiresAt" > clock_timestamp())
          OR (
            candidate."writerRunId" <> ${runId}
            AND candidate."leaseExpiresAt" <= clock_timestamp()
            AND EXISTS (
              SELECT 1 FROM "IngestionRun" AS displaced_run
              WHERE displaced_run.id = candidate."writerRunId"
            )
          )
        )
      RETURNING checkpoint.id, checkpoint."fromBlock", checkpoint."toBlock",
        checkpoint."highestCommittedBlock", checkpoint."highestCommittedHash",
        checkpoint."inProgressBlockNumber", checkpoint."inProgressBlockHash",
        checkpoint."inProgressLogIndex", checkpoint."inProgressRemainderJson"
      `;
    const current = claimed[0];
    if (!current) throw new BackfillFailure("CHECKPOINT_CLAIM_LOST", "stream_claim");
    if (current.fromBlock !== args.fromBlock || current.toBlock !== args.toBlock)
      throw new BackfillFailure("CHECKPOINT_STREAM_MISMATCH", "stream_identity");
    return current;
  }, transactionDeadline);
}

function checkpointState(stream: ClaimedStream): CheckpointState {
  return {
    highestCommittedBlock: stream.highestCommittedBlock,
    highestCommittedHash: stream.highestCommittedHash,
    inProgressBlockNumber: stream.inProgressBlockNumber,
    inProgressBlockHash: stream.inProgressBlockHash,
    inProgressLogIndex: stream.inProgressLogIndex,
    inProgressRemainderJson: stream.inProgressRemainderJson,
  };
}

function logContentHash(log: CompleteLog): string {
  return stableFingerprint({
    address: log.address,
    data: log.data,
    topics: log.topics.join(","),
    blockNumber: log.blockNumber.toString(10),
  });
}

function rawEvidenceSnapshot(log: CompleteLog): RawEvidenceSnapshot {
  return {
    blockHash: log.blockHash,
    transactionHash: log.transactionHash,
    logIndex: log.logIndex,
    contentHash: logContentHash(log),
  };
}

function canonicalLogOrder(logs: readonly CompleteLog[]): CompleteLog[] {
  const ordered = [...logs].sort((left, right) => left.logIndex - right.logIndex);
  if (ordered.some((log, index) => index > 0 && ordered[index - 1]?.logIndex === log.logIndex))
    throw new BackfillFailure("RPC_LOG_PROVENANCE_INCOMPLETE", "log_index", true);
  return ordered;
}

export function observedRemainder(cursor: CompleteLog, logs: CompleteLog[]): string {
  const value: PartialBlockContract = {
    cursor: rawEvidenceSnapshot(cursor),
    remainder: canonicalLogOrder(logs).map(rawEvidenceSnapshot),
  };
  const json = JSON.stringify(value);
  if (Buffer.byteLength(json) > MP003A_LIMIT_DEFAULTS.maxInProgressRemainderBytes)
    throw new BackfillFailure("RPC_RESPONSE_TOO_LARGE", "observed_remainder");
  return json;
}

function isRawEvidenceSnapshot(value: unknown): value is RawEvidenceSnapshot {
  return (
    !!value &&
    typeof value === "object" &&
    typeof (value as { blockHash?: unknown }).blockHash === "string" &&
    blockHashPattern.test((value as { blockHash: string }).blockHash) &&
    typeof (value as { transactionHash?: unknown }).transactionHash === "string" &&
    blockHashPattern.test((value as { transactionHash: string }).transactionHash) &&
    Number.isSafeInteger((value as { logIndex?: unknown }).logIndex) &&
    (value as { logIndex: number }).logIndex >= 0 &&
    (value as { logIndex: number }).logIndex <= MAX_PERSISTED_LOG_INDEX &&
    typeof (value as { contentHash?: unknown }).contentHash === "string" &&
    fingerprintPattern.test((value as { contentHash: string }).contentHash)
  );
}

export function parseObservedRemainder(value: string | null): PartialBlockContract | null {
  if (value === null) return null;
  if (Buffer.byteLength(value) > MP003A_LIMIT_DEFAULTS.maxInProgressRemainderBytes)
    throw new BackfillFailure("CHECKPOINT_STREAM_MISMATCH", "observed_remainder");
  try {
    const parsed: unknown = JSON.parse(value);
    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed) ||
      !isRawEvidenceSnapshot((parsed as { cursor?: unknown }).cursor) ||
      !Array.isArray((parsed as { remainder?: unknown }).remainder) ||
      (parsed as { remainder: unknown[] }).remainder.length === 0 ||
      (parsed as { remainder: unknown[] }).remainder.length > MP003A_LIMIT_DEFAULTS.maxLogs ||
      !(parsed as { remainder: unknown[] }).remainder.every(isRawEvidenceSnapshot)
    )
      throw new Error();
    const contract = parsed as PartialBlockContract;
    if (
      contract.remainder.some(
        (entry, index) => index > 0 && contract.remainder[index - 1]!.logIndex >= entry.logIndex,
      )
    )
      throw new Error();
    return contract;
  } catch {
    throw new BackfillFailure("CHECKPOINT_STREAM_MISMATCH", "observed_remainder");
  }
}

export function validateObservedRemainder(
  logs: CompleteLog[],
  checkpoint: Pick<
    CheckpointState,
    "inProgressBlockNumber" | "inProgressBlockHash" | "inProgressLogIndex"
  >,
  contract: PartialBlockContract | null,
): void {
  if (contract === null) return;
  if (
    checkpoint.inProgressBlockNumber === null ||
    checkpoint.inProgressBlockHash === null ||
    checkpoint.inProgressLogIndex === null
  )
    throw new BackfillFailure("CHECKPOINT_STREAM_MISMATCH", "in_progress_cursor");
  const cursorLogIndex = checkpoint.inProgressLogIndex;
  const ordered = canonicalLogOrder(logs);
  const cursor = ordered.find((log) => log.logIndex === cursorLogIndex);
  if (
    !cursor ||
    cursor.blockNumber !== checkpoint.inProgressBlockNumber ||
    cursor.blockHash !== checkpoint.inProgressBlockHash ||
    cursor.blockHash !== contract.cursor.blockHash ||
    cursor.transactionHash !== contract.cursor.transactionHash ||
    cursor.logIndex !== contract.cursor.logIndex ||
    logContentHash(cursor) !== contract.cursor.contentHash
  ) {
    throw new BackfillFailure("RPC_LOG_PROVENANCE_INCOMPLETE", "in_progress_cursor", true);
  }
  const remaining = ordered.filter((log) => log.logIndex > cursorLogIndex);
  if (
    contract.remainder.length !== remaining.length ||
    !contract.remainder.every((expected, index) => {
      const actual = remaining[index];
      return (
        actual?.blockHash === expected.blockHash &&
        actual.transactionHash === expected.transactionHash &&
        actual.logIndex === expected.logIndex &&
        logContentHash(actual) === expected.contentHash
      );
    })
  ) {
    throw new BackfillFailure("RPC_LOG_PROVENANCE_INCOMPLETE", "observed_remainder", true);
  }
}

/**
 * Validates the committed portion of an in-progress block before selecting its
 * suffix. Raw evidence joined to this processing identity is the durable
 * prefix contract: every returned log through the cursor must match it, and
 * every committed prefix entry must be present in the provider response.
 */
export function validateCommittedPrefix(
  logs: CompleteLog[],
  checkpoint: Pick<
    CheckpointState,
    "inProgressBlockNumber" | "inProgressBlockHash" | "inProgressLogIndex"
  >,
  committed: RawEvidenceSnapshot[],
): void {
  if (
    checkpoint.inProgressBlockNumber === null ||
    checkpoint.inProgressBlockHash === null ||
    checkpoint.inProgressLogIndex === null
  )
    throw new BackfillFailure("CHECKPOINT_STREAM_MISMATCH", "in_progress_cursor");

  const cursorLogIndex = checkpoint.inProgressLogIndex;
  const expectedByLogIndex = new Map<number, RawEvidenceSnapshot>();
  for (const entry of committed) {
    if (
      entry.blockHash !== checkpoint.inProgressBlockHash ||
      entry.logIndex > cursorLogIndex ||
      expectedByLogIndex.has(entry.logIndex)
    )
      throw new BackfillFailure("CHECKPOINT_STREAM_MISMATCH", "in_progress_prefix");
    expectedByLogIndex.set(entry.logIndex, entry);
  }

  const returnedByLogIndex = new Map<number, CompleteLog>();
  for (const log of canonicalLogOrder(logs)) {
    if (log.logIndex > cursorLogIndex) continue;
    if (returnedByLogIndex.has(log.logIndex))
      throw new BackfillFailure("RPC_LOG_PROVENANCE_INCOMPLETE", "in_progress_prefix", true);
    returnedByLogIndex.set(log.logIndex, log);
    const expected = expectedByLogIndex.get(log.logIndex);
    if (
      !expected ||
      log.blockNumber !== checkpoint.inProgressBlockNumber ||
      log.blockHash !== expected.blockHash ||
      log.transactionHash !== expected.transactionHash ||
      logContentHash(log) !== expected.contentHash
    )
      throw new BackfillFailure("RPC_LOG_PROVENANCE_INCOMPLETE", "in_progress_prefix", true);
  }

  if (returnedByLogIndex.size !== expectedByLogIndex.size)
    throw new BackfillFailure("RPC_LOG_PROVENANCE_INCOMPLETE", "in_progress_prefix", true);
}

async function readCommittedPrefix(
  deps: RuntimeDeps,
  model: Awaited<ReturnType<typeof ensureModel>>,
  checkpoint: Pick<
    CheckpointState,
    "inProgressBlockNumber" | "inProgressBlockHash" | "inProgressLogIndex"
  >,
): Promise<RawEvidenceSnapshot[]> {
  if (
    checkpoint.inProgressBlockNumber === null ||
    checkpoint.inProgressBlockHash === null ||
    checkpoint.inProgressLogIndex === null
  )
    throw new BackfillFailure("CHECKPOINT_STREAM_MISMATCH", "in_progress_cursor");
  const blockNumber = checkpoint.inProgressBlockNumber;
  const blockHash = checkpoint.inProgressBlockHash;
  const cursorLogIndex = checkpoint.inProgressLogIndex;
  const transactionDeadline = persistenceTransactionDeadline(persistenceTimeoutMs(deps.rpc));
  return deps.prisma.$transaction(async (tx) => {
    await setTransactionStatementTimeout(tx, deps.rpc, "work", transactionDeadline.timeout);
    return tx.rawLogEvidence.findMany({
      where: {
        chainId: ROBINHOOD_CHAIN_ID,
        blockNumber,
        blockHash,
        logIndex: { lte: cursorLogIndex },
        outcomes: { some: { processingIdentityId: model.processingIdentity.id } },
      },
      select: { blockHash: true, transactionHash: true, logIndex: true, contentHash: true },
    });
  }, transactionDeadline);
}

/**
 * Selects one transaction-sized prefix of a single block. A committed cursor is
 * an immutable raw-evidence snapshot from that block, so retries resume
 * strictly after its validated log index.
 */
export function selectBlockWork(logs: CompleteLog[], cursor: number | null): BlockWork {
  const ordered = canonicalLogOrder(logs);
  if (cursor !== null && !ordered.some((log) => log.logIndex === cursor))
    throw new BackfillFailure("RPC_LOG_PROVENANCE_INCOMPLETE", "in_progress_cursor", true);
  const remaining = cursor === null ? ordered : ordered.filter((log) => log.logIndex > cursor);
  const selected = remaining.slice(0, MP003A_LIMIT_DEFAULTS.maxLogsPerCommit);
  const remainder = remaining.slice(selected.length);
  return {
    logs: selected,
    complete: remainder.length === 0,
    nextCursor: selected.at(-1)?.logIndex ?? cursor,
    remainder,
  };
}

async function renewStreamLease(deps: RuntimeDeps, streamId: string, runId: string): Promise<void> {
  const transactionDeadline = persistenceTransactionDeadline(persistenceTimeoutMs(deps.rpc));
  await deps.prisma.$transaction(async (tx) => {
    await setTransactionStatementTimeout(tx, deps.rpc, "work", transactionDeadline.timeout);
    const renewed = await tx.$executeRaw`
    UPDATE "CheckpointStream"
    SET "leaseExpiresAt" = clock_timestamp() + ${leaseDurationMs()} * INTERVAL '1 millisecond'
    WHERE id = ${streamId} AND "writerRunId" = ${runId}
      AND "leaseExpiresAt" > clock_timestamp() AND status = 'active'
      `;
    if (renewed !== 1) throw new BackfillFailure("CHECKPOINT_CLAIM_LOST", "stream_renewal");
  }, transactionDeadline);
}

export async function assertCanonical(
  rpc: Pick<IdentityRpc, "request" | "retryProvenanceOperation">,
  blockNumber: bigint,
  expectedHash?: string,
): Promise<string> {
  const normalizedExpectedHash =
    expectedHash === undefined
      ? undefined
      : canonicalBlockHashPattern.test(expectedHash)
        ? expectedHash.toLowerCase()
        : undefined;
  if (expectedHash !== undefined && !normalizedExpectedHash)
    throw new BackfillFailure("CHECKPOINT_STREAM_MISMATCH", "canonicality");
  return rpc.retryProvenanceOperation(async () => {
    const raw = await rpc.request<unknown>("eth_getBlockByNumber", [toHex(blockNumber), false]);
    const block =
      raw && typeof raw === "object" && !Array.isArray(raw)
        ? (raw as Record<string, unknown>)
        : undefined;
    const returnedNumber = block && jsonRpcQuantity(block.number);
    const hash =
      block && typeof block.hash === "string" && canonicalBlockHashPattern.test(block.hash)
        ? block.hash.toLowerCase()
        : undefined;
    if (
      returnedNumber === undefined ||
      returnedNumber > MAX_PERSISTED_BLOCK_NUMBER ||
      returnedNumber !== blockNumber ||
      !hash
    ) {
      throw new BackfillFailure("RPC_LOG_PROVENANCE_INCOMPLETE", "canonical_header", true);
    }
    if (normalizedExpectedHash !== undefined && hash !== normalizedExpectedHash)
      throw new BackfillFailure("CANONICALITY_MISMATCH", "canonicality");
    return hash;
  });
}

export async function canonicalHeadersForLogs(
  rpc: Pick<IdentityRpc, "request" | "retryProvenanceOperation">,
  logs: CompleteLog[],
  endBlock: bigint,
  endBlockHash: string,
): Promise<Map<bigint, string>> {
  // This cache contains only header-derived hashes. Every log is compared on
  // every iteration, so a later matching log cannot overwrite an earlier
  // conflicting provider provenance value.
  if (!canonicalBlockHashPattern.test(endBlockHash))
    throw new BackfillFailure("RPC_LOG_PROVENANCE_INCOMPLETE", "canonical_header", true);
  const headers = new Map<bigint, string>([[endBlock, endBlockHash.toLowerCase()]]);
  for (const log of logs) {
    let canonicalHash = headers.get(log.blockNumber);
    if (canonicalHash === undefined) {
      canonicalHash = await assertCanonical(rpc, log.blockNumber);
      headers.set(log.blockNumber, canonicalHash);
    }
    if (log.blockHash.toLowerCase() !== canonicalHash.toLowerCase())
      throw new BackfillFailure("CANONICALITY_MISMATCH", "log_canonicality");
  }
  return headers;
}

export function assertReviewedAnchor(
  anchor: CompleteLog,
  reviewedBlockHash: string,
  canonicalBlockHash: string,
): void {
  if (
    !canonicalBlockHashPattern.test(reviewedBlockHash) ||
    !canonicalBlockHashPattern.test(canonicalBlockHash)
  )
    throw new BackfillFailure("CANONICALITY_MISMATCH", "archive_preflight");
  const reviewed = reviewedBlockHash.toLowerCase();
  const canonical = canonicalBlockHash.toLowerCase();
  if (anchor.blockHash !== reviewed || anchor.blockHash !== canonical)
    throw new BackfillFailure("CANONICALITY_MISMATCH", "archive_preflight");
}

export function reviewedArchiveAnchor(
  logs: CompleteLog[],
  knownLaunch: typeof ponsV2Deployment.knownLaunch,
): CompleteLog {
  const anchor = logs.find(
    (log) =>
      log.blockNumber === knownLaunch.blockNumber &&
      log.transactionHash === knownLaunch.transactionHash &&
      log.logIndex === knownLaunch.logIndex,
  );
  if (!anchor) throw new BackfillFailure("RPC_LOG_PROVENANCE_INCOMPLETE", "archive_anchor", true);
  return anchor;
}

function isQuarantinable(error: unknown): boolean {
  return (
    error instanceof ProofFailure &&
    (["ABI_DECODE_FAILED", "ONCHAIN_ADDRESS_INVALID", "CONTRACT_STATE_MISMATCH"].includes(
      error.code,
    ) ||
      (error.code === "CONTRACT_CODE_MISSING" && error.stage === "launch_code"))
  );
}

type VerifiedLaunch = Awaited<ReturnType<typeof verifyPonsV2Launch>>;
type LaunchVerifier = (
  client: PublicClient,
  log: CompleteLog,
  stateBlockNumber: bigint,
) => Promise<VerifiedLaunch>;
type SourceDeploymentVerifier = (
  client: PublicClient,
  log: Pick<CompleteLog, "address" | "blockNumber">,
) => Promise<void>;

type Disposition =
  | { kind: "verified"; log: CompleteLog; launch: VerifiedLaunch }
  | { kind: "quarantined"; log: CompleteLog; code: string; stage: string };

export async function processLogs(
  client: PublicClient,
  logs: CompleteLog[],
  verify: LaunchVerifier = verifyPonsV2Launch,
  verifySourceDeployment: SourceDeploymentVerifier = verifyPonsV2SourceDeployment,
): Promise<Disposition[]> {
  const processed: Disposition[] = [];
  for (const log of logs) {
    if (log.rawContentViolation) {
      // Establish the entire deployment identity at this immutable log block
      // before classifying bounded event content. A bad factory runtime is not
      // evidence for this source deployment and must never be quarantined.
      await verifySourceDeployment(client, log);
      processed.push({
        kind: "quarantined",
        log,
        code: "RAW_LOG_CONTENT_INVALID",
        stage: "raw_log",
      });
      continue;
    }
    try {
      processed.push({
        kind: "verified",
        log,
        launch: await verify(client, log, log.blockNumber),
      });
    } catch (error) {
      if (isQuarantinable(error)) {
        const failure = error as ProofFailure;
        processed.push({ kind: "quarantined", log, code: failure.code, stage: failure.stage });
      } else {
        throw error;
      }
    }
  }
  return processed;
}

type RawEvidenceData = {
  chainId: number;
  blockNumber: bigint;
  blockHash: string;
  transactionHash: string;
  logIndex: number;
  emitterAddress: string;
  topicsJson: string;
  data: string;
  contentHash: string;
  canonicalStatus: "canonical_at_verification";
};

type RawEvidenceRecord = RawEvidenceData & { id: string };

type RawEvidenceStore = {
  $queryRaw: <T>(query: TemplateStringsArray, ...values: unknown[]) => Promise<T>;
  rawLogEvidence: {
    findUnique: (input: {
      where: {
        chainId_blockHash_transactionHash_logIndex: {
          chainId: number;
          blockHash: string;
          transactionHash: string;
          logIndex: number;
        };
      };
    }) => Promise<RawEvidenceRecord | null>;
  };
};

function rawEvidenceMatches(persisted: RawEvidenceRecord, expected: RawEvidenceData): boolean {
  return (
    persisted.chainId === expected.chainId &&
    persisted.blockNumber === expected.blockNumber &&
    persisted.blockHash === expected.blockHash &&
    persisted.transactionHash === expected.transactionHash &&
    persisted.logIndex === expected.logIndex &&
    persisted.emitterAddress === expected.emitterAddress &&
    persisted.topicsJson === expected.topicsJson &&
    persisted.data === expected.data &&
    persisted.contentHash === expected.contentHash &&
    persisted.canonicalStatus === expected.canonicalStatus
  );
}

function rawEvidenceWhere(data: RawEvidenceData) {
  return {
    chainId_blockHash_transactionHash_logIndex: {
      chainId: data.chainId,
      blockHash: data.blockHash,
      transactionHash: data.transactionHash,
      logIndex: data.logIndex,
    },
  };
}

function rawEvidenceWhereLog(log: CompleteLog) {
  return {
    chainId_blockHash_transactionHash_logIndex: {
      chainId: ROBINHOOD_CHAIN_ID,
      blockHash: log.blockHash,
      transactionHash: log.transactionHash,
      logIndex: log.logIndex,
    },
  };
}

export async function persistImmutableRawEvidence(
  store: RawEvidenceStore,
  expected: RawEvidenceData,
): Promise<RawEvidenceRecord> {
  const inserted = await store.$queryRaw<RawEvidenceRecord[]>`
    INSERT INTO "RawLogEvidence" (
      "id", "chainId", "blockNumber", "blockHash", "transactionHash", "logIndex",
      "emitterAddress", "topicsJson", "data", "contentHash", "canonicalStatus"
    ) VALUES (
      ${randomUUID()}, ${expected.chainId}, ${expected.blockNumber}, ${expected.blockHash},
      ${expected.transactionHash}, ${expected.logIndex}, ${expected.emitterAddress},
      ${expected.topicsJson}, ${expected.data}, ${expected.contentHash},
      ${expected.canonicalStatus}::"CanonicalStatus"
    ) ON CONFLICT ("chainId", "blockHash", "transactionHash", "logIndex") DO NOTHING
    RETURNING "id", "chainId", "blockNumber", "blockHash", "transactionHash", "logIndex",
      "emitterAddress", "topicsJson", "data", "contentHash", "canonicalStatus"
  `;
  const persisted =
    inserted[0] ?? (await store.rawLogEvidence.findUnique({ where: rawEvidenceWhere(expected) }));
  if (!persisted || !rawEvidenceMatches(persisted, expected))
    throw new BackfillFailure("RAW_EVIDENCE_CONFLICT", "raw_evidence_replay");
  return persisted;
}

type QuarantineTotals = { records: number; bytes: number };

function quarantinePayload(
  disposition: Extract<Disposition, { kind: "quarantined" }>,
  limit: number,
): string {
  const rawContentViolation = disposition.log.rawContentViolation;
  return boundedJson(
    {
      code: disposition.code,
      stage: disposition.stage,
      ...(rawContentViolation
        ? {
            rawContentViolation,
            evidence: {
              blockNumber: disposition.log.blockNumber,
              blockHash: disposition.log.blockHash,
              transactionHash: disposition.log.transactionHash,
              logIndex: disposition.log.logIndex,
              emitterAddress: disposition.log.address,
              contentHash: logContentHash(disposition.log),
            },
          }
        : {}),
    },
    limit,
  );
}

type RunQuarantineStore = {
  ingestionRunQuarantine: {
    findUnique: (input: {
      where: {
        ingestionRunId_processingOutcomeId: {
          ingestionRunId: string;
          processingOutcomeId: string;
        };
      };
    }) => Promise<{ quarantineBytes: number } | null>;
    create: (input: {
      data: {
        ingestionRunId: string;
        processingOutcomeId: string;
        quarantineBytes: number;
      };
    }) => Promise<unknown>;
  };
};

type QuarantineAdmissionStore = RunQuarantineStore & {
  rawLogEvidence: {
    findUnique: (input: {
      where: ReturnType<typeof rawEvidenceWhereLog>;
    }) => Promise<{ id: string } | null>;
  };
  processingOutcome: {
    findUnique: (input: {
      where: {
        rawLogEvidenceId_processingIdentityId: {
          rawLogEvidenceId: string;
          processingIdentityId: string;
        };
      };
    }) => Promise<{ id: string } | null>;
  };
};

async function newQuarantineTotals(
  tx: QuarantineAdmissionStore,
  dispositions: Disposition[],
  ingestionRunId: string,
  processingIdentityId: string,
  limit: number,
): Promise<QuarantineTotals> {
  let total: QuarantineTotals = { records: 0, bytes: 0 };
  for (const disposition of dispositions) {
    if (disposition.kind !== "quarantined") continue;
    const existingEvidence = await tx.rawLogEvidence.findUnique({
      where: rawEvidenceWhereLog(disposition.log),
    });
    const existingOutcome =
      existingEvidence &&
      (await tx.processingOutcome.findUnique({
        where: {
          rawLogEvidenceId_processingIdentityId: {
            rawLogEvidenceId: existingEvidence.id,
            processingIdentityId,
          },
        },
      }));
    const payload = quarantinePayload(disposition, limit);
    const quarantineBytes = Buffer.byteLength(payload);
    if (existingOutcome) {
      const admission = await tx.ingestionRunQuarantine.findUnique({
        where: {
          ingestionRunId_processingOutcomeId: {
            ingestionRunId,
            processingOutcomeId: existingOutcome.id,
          },
        },
      });
      if (admission) {
        if (admission.quarantineBytes !== quarantineBytes)
          throw new BackfillFailure("PROCESSING_OUTCOME_CONFLICT", "quarantine_admission");
        continue;
      }
    }
    total = { records: total.records + 1, bytes: total.bytes + quarantineBytes };
  }
  return total;
}

function databaseTotal(value: bigint): number {
  return value > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(value);
}

export async function persistedQuarantineTotals(
  tx: { $queryRaw: <T>(query: TemplateStringsArray, ...values: unknown[]) => Promise<T> },
  ingestionRunId: string,
): Promise<QuarantineTotals> {
  const rows = await tx.$queryRaw<Array<{ records: bigint; bytes: bigint }>>`
    SELECT COUNT(*)::bigint AS "records",
           COALESCE(SUM(admission."quarantineBytes"), 0)::bigint AS "bytes"
    FROM "IngestionRunQuarantine" AS admission
    WHERE admission."ingestionRunId" = ${ingestionRunId}
  `;
  const totals = rows[0] ?? { records: 0n, bytes: 0n };
  return { records: databaseTotal(totals.records), bytes: databaseTotal(totals.bytes) };
}

export async function persistQuarantineAdmission(
  tx: RunQuarantineStore,
  input: { ingestionRunId: string; processingOutcomeId: string; quarantineBytes: number },
): Promise<void> {
  const existing = await tx.ingestionRunQuarantine.findUnique({
    where: {
      ingestionRunId_processingOutcomeId: {
        ingestionRunId: input.ingestionRunId,
        processingOutcomeId: input.processingOutcomeId,
      },
    },
  });
  if (existing) {
    if (existing.quarantineBytes !== input.quarantineBytes)
      throw new BackfillFailure("PROCESSING_OUTCOME_CONFLICT", "quarantine_admission");
    return;
  }
  await tx.ingestionRunQuarantine.create({ data: input });
}

export function assertCumulativeQuarantineBudget(
  existing: QuarantineTotals,
  proposed: QuarantineTotals,
): void {
  if (
    existing.records + proposed.records > MP003A_LIMIT_DEFAULTS.maxQuarantines ||
    existing.bytes + proposed.bytes > MP003A_LIMIT_DEFAULTS.maxQuarantineRunBytes
  ) {
    throw new BackfillFailure("QUARANTINE_LIMIT_EXCEEDED", "quarantine");
  }
}

export async function commitBatch(
  deps: RuntimeDeps,
  input: {
    streamId: string;
    runId: string;
    model: Awaited<ReturnType<typeof ensureModel>>;
    fromBlock: bigint;
    toBlock: bigint;
    toHash: string;
    canonicalBlocks: Map<bigint, string>;
    dispositions: Disposition[];
    quarantineBytes: number;
    checkpoint?: CheckpointState;
    completeBlock?: boolean;
    nextLogIndex?: number | null;
    nextRemainderJson?: string | null;
    finalBatch?: boolean;
  },
): Promise<CheckpointState> {
  const { prisma } = deps;
  const transactionDeadline = persistenceTransactionDeadline(
    input.finalBatch ? finalBatchCommitTimeoutMs(deps.rpc) : persistenceTimeoutMs(deps.rpc),
  );
  return prisma.$transaction(async (tx) => {
    await setTransactionStatementTimeout(
      tx,
      deps.rpc,
      input.finalBatch ? "final_commit" : "work",
      transactionDeadline.timeout,
    );
    const renewed = await tx.$executeRaw`
      UPDATE "CheckpointStream"
      SET "leaseExpiresAt" = clock_timestamp() + ${leaseDurationMs()} * INTERVAL '1 millisecond'
      WHERE id = ${input.streamId} AND "writerRunId" = ${input.runId}
        AND "leaseExpiresAt" > clock_timestamp() AND status = 'active'
    `;
    if (renewed !== 1) throw new BackfillFailure("CHECKPOINT_CLAIM_LOST", "checkpoint_commit");
    const batchQuarantines = await newQuarantineTotals(
      tx as unknown as QuarantineAdmissionStore,
      input.dispositions,
      input.runId,
      input.model.processingIdentity.id,
      input.quarantineBytes,
    );
    const existingQuarantines = await persistedQuarantineTotals(tx, input.runId);
    // Immutable outcomes capture the event result; admissions capture each
    // bounded run that durably consumed a quarantine allowance.
    assertCumulativeQuarantineBudget(existingQuarantines, batchQuarantines);
    for (const [blockNumber, blockHash] of input.canonicalBlocks) {
      await tx.canonicalBlockEvidence.upsert({
        where: {
          chainId_blockNumber_blockHash: { chainId: ROBINHOOD_CHAIN_ID, blockNumber, blockHash },
        },
        create: { chainId: ROBINHOOD_CHAIN_ID, blockNumber, blockHash },
        update: {},
      });
    }
    for (const disposition of input.dispositions) {
      const { log } = disposition;
      const raw = await persistImmutableRawEvidence(tx as unknown as RawEvidenceStore, {
        chainId: ROBINHOOD_CHAIN_ID,
        blockNumber: log.blockNumber,
        blockHash: log.blockHash,
        transactionHash: log.transactionHash,
        logIndex: log.logIndex,
        emitterAddress: log.address,
        topicsJson: JSON.stringify(log.topics),
        data: log.data,
        contentHash: logContentHash(log),
        canonicalStatus: "canonical_at_verification",
      });
      const outcomeWhere = {
        rawLogEvidenceId_processingIdentityId: {
          rawLogEvidenceId: raw.id,
          processingIdentityId: input.model.processingIdentity.id,
        },
      };
      const existingOutcome = await tx.processingOutcome.findUnique({ where: outcomeWhere });
      if (disposition.kind === "quarantined") {
        const quarantineJson = quarantinePayload(disposition, input.quarantineBytes);
        const quarantineBytes = Buffer.byteLength(quarantineJson);
        let outcomeId: string;
        if (existingOutcome) {
          if (
            existingOutcome.disposition !== "quarantined" ||
            existingOutcome.quarantineCode !== disposition.code ||
            existingOutcome.quarantineJson !== quarantineJson
          )
            throw new BackfillFailure("PROCESSING_OUTCOME_CONFLICT", "processing_outcome");
          outcomeId = existingOutcome.id;
        } else {
          const outcome = await tx.processingOutcome.create({
            data: {
              rawLogEvidenceId: raw.id,
              processingIdentityId: input.model.processingIdentity.id,
              disposition: "quarantined",
              quarantineCode: disposition.code,
              quarantineJson,
            },
          });
          outcomeId = outcome.id;
        }
        await persistQuarantineAdmission(tx as unknown as QuarantineAdmissionStore, {
          ingestionRunId: input.runId,
          processingOutcomeId: outcomeId,
          quarantineBytes,
        });
        continue;
      }
      if (existingOutcome && existingOutcome.disposition !== "verified")
        throw new BackfillFailure("PROCESSING_OUTCOME_CONFLICT", "processing_outcome");
      const quote = normalizeQuoteAsset(disposition.launch.pairToken);
      const tokenAsset = await tx.asset.upsert({
        where: {
          chainId_tokenAddress: {
            chainId: ROBINHOOD_CHAIN_ID,
            tokenAddress: disposition.launch.token,
          },
        },
        create: { chainId: ROBINHOOD_CHAIN_ID, tokenAddress: disposition.launch.token },
        update: {},
      });
      const quoteAsset =
        quote.kind === "erc20"
          ? await tx.asset.upsert({
              where: {
                chainId_tokenAddress: {
                  chainId: ROBINHOOD_CHAIN_ID,
                  tokenAddress: quote.address,
                },
              },
              create: { chainId: ROBINHOOD_CHAIN_ID, tokenAddress: quote.address },
              update: {},
            })
          : null;
      const factData = {
        sourceDeploymentId: input.model.sourceDeployment.id,
        tokenAssetId: tokenAsset.id,
        curveAddress: disposition.launch.curve,
        deployerAddress: disposition.launch.deployer,
        rawPairToken: quote.rawPairToken,
        quoteKind: quote.kind,
        quoteAssetId: quoteAsset?.id ?? null,
        launchConfigId: disposition.launch.launchConfigId.toString(10),
        graduationThreshold: disposition.launch.graduationThreshold.toString(10),
        finalityPolicy: MP003A_PROCESSING.finalityPolicy,
        adapterVersion: ponsV2Deployment.adapterVersion,
        abiVersion: MP003A_PROCESSING.abiVersion,
        derivationVersion: MP003A_PROCESSING.derivationSchema,
      };
      if (existingOutcome) {
        if (existingOutcome.quarantineCode !== null || existingOutcome.quarantineJson !== null)
          throw new BackfillFailure("PROCESSING_OUTCOME_CONFLICT", "processing_outcome");
        const existingFact = await tx.ponsV2LaunchFact.findUnique({
          where: { processingOutcomeId: existingOutcome.id },
        });
        if (
          !existingFact ||
          Object.entries(factData).some(
            ([key, value]) => existingFact[key as keyof typeof factData] !== value,
          )
        )
          throw new BackfillFailure("PROCESSING_OUTCOME_CONFLICT", "processing_outcome");
        continue;
      }
      const outcome = await tx.processingOutcome.create({
        data: {
          rawLogEvidenceId: raw.id,
          processingIdentityId: input.model.processingIdentity.id,
          disposition: "verified",
        },
      });
      await tx.ponsV2LaunchFact.create({
        data: {
          processingOutcomeId: outcome.id,
          ...factData,
        },
      });
    }
    if (input.finalBatch) assertCompletionReserveAvailable(deps.rpc);
    else persistenceTimeoutMs(deps.rpc);
    // Direct unit callers may omit the initial all-null state; production
    // always supplies the claim snapshot for an exact compare-and-swap.
    const expected: CheckpointState = input.checkpoint ?? {
      highestCommittedBlock: null,
      highestCommittedHash: null,
      inProgressBlockNumber: null,
      inProgressBlockHash: null,
      inProgressLogIndex: null,
      inProgressRemainderJson: null,
    };
    const completeBlock = input.completeBlock ?? true;
    const next: CheckpointState = completeBlock
      ? {
          highestCommittedBlock: input.toBlock,
          highestCommittedHash: input.toHash,
          inProgressBlockNumber: null,
          inProgressBlockHash: null,
          inProgressLogIndex: null,
          inProgressRemainderJson: null,
        }
      : {
          highestCommittedBlock: expected.highestCommittedBlock,
          highestCommittedHash: expected.highestCommittedHash,
          inProgressBlockNumber: input.toBlock,
          inProgressBlockHash: input.toHash,
          inProgressLogIndex: input.nextLogIndex ?? null,
          inProgressRemainderJson: input.nextRemainderJson ?? null,
        };
    if (!completeBlock) {
      const contract =
        next.inProgressRemainderJson === null
          ? null
          : parseObservedRemainder(next.inProgressRemainderJson);
      if (
        next.inProgressBlockHash === null ||
        next.inProgressLogIndex === null ||
        contract === null ||
        contract.cursor.blockHash !== next.inProgressBlockHash ||
        contract.cursor.logIndex !== next.inProgressLogIndex
      )
        throw new BackfillFailure("CHECKPOINT_STREAM_MISMATCH", "in_progress_cursor");
    }
    // This is deliberately a database-time compare-and-swap. PostgreSQL's
    // clock_timestamp() is evaluated at this final statement rather than at
    // transaction start. Earlier batch writes remain transactional, so a
    // zero-row result rolls them back with the failed checkpoint advance.
    const advanced = await tx.$executeRaw`
        UPDATE "CheckpointStream"
        SET "highestCommittedBlock" = ${next.highestCommittedBlock},
            "highestCommittedHash" = ${next.highestCommittedHash},
            "inProgressBlockNumber" = ${next.inProgressBlockNumber},
            "inProgressBlockHash" = ${next.inProgressBlockHash},
            "inProgressLogIndex" = ${next.inProgressLogIndex},
            "inProgressRemainderJson" = ${next.inProgressRemainderJson}
        WHERE id = ${input.streamId}
          AND "writerRunId" = ${input.runId}
          AND status = 'active'
          AND "leaseExpiresAt" > clock_timestamp()
          AND "highestCommittedBlock" IS NOT DISTINCT FROM ${expected.highestCommittedBlock}
          AND "highestCommittedHash" IS NOT DISTINCT FROM ${expected.highestCommittedHash}
          AND "inProgressBlockNumber" IS NOT DISTINCT FROM ${expected.inProgressBlockNumber}
          AND "inProgressBlockHash" IS NOT DISTINCT FROM ${expected.inProgressBlockHash}
          AND "inProgressLogIndex" IS NOT DISTINCT FROM ${expected.inProgressLogIndex}
          AND "inProgressRemainderJson" IS NOT DISTINCT FROM ${expected.inProgressRemainderJson}
      `;
    if (advanced !== 1) throw new BackfillFailure("CHECKPOINT_CLAIM_LOST", "checkpoint_commit");
    return next;
  }, transactionDeadline);
}

export async function blockStream(
  deps: RuntimeDeps,
  streamId: string,
  runId: string,
): Promise<void> {
  const transactionDeadline = persistenceTransactionDeadline(
    terminalPersistenceTimeoutMs(deps.rpc),
  );
  await deps.prisma.$transaction(async (tx) => {
    await setTransactionStatementTimeout(tx, deps.rpc, "terminal", transactionDeadline.timeout);
    const blocked = await tx.$executeRaw`
    UPDATE "CheckpointStream"
    SET status = 'blocked', "writerRunId" = NULL, "leaseExpiresAt" = NULL
    WHERE id = ${streamId} AND "writerRunId" = ${runId} AND "leaseExpiresAt" > clock_timestamp()
      `;
    if (blocked !== 1) throw new BackfillFailure("CHECKPOINT_CLAIM_LOST", "stream_block");
  }, transactionDeadline);
}

async function blockStreamAndFailRun(
  deps: RuntimeDeps,
  streamId: string,
  runId: string,
  failure: BackfillFailure,
): Promise<void> {
  const transactionDeadline = persistenceTransactionDeadline(
    terminalPersistenceTimeoutMs(deps.rpc),
  );
  await deps.prisma.$transaction(async (tx) => {
    await setTransactionStatementTimeout(tx, deps.rpc, "terminal", transactionDeadline.timeout);
    const blocked = await tx.$executeRaw`
        UPDATE "CheckpointStream"
        SET status = 'blocked', "writerRunId" = NULL, "leaseExpiresAt" = NULL
        WHERE id = ${streamId} AND "writerRunId" = ${runId}
          AND "leaseExpiresAt" > clock_timestamp()
      `;
    if (blocked !== 1) throw new BackfillFailure("CHECKPOINT_CLAIM_LOST", "stream_block");
    await tx.ingestionRun.update({
      where: { id: runId },
      data: {
        status: "failed",
        terminalCode: failure.code,
        finishedAt: new Date(),
        countersJson: boundedJson({ attempts: deps.rpc.attempts }, 1_024),
      },
    });
  }, transactionDeadline);
}

export async function releaseStreamClaim(
  deps: RuntimeDeps,
  streamId: string,
  runId: string,
): Promise<void> {
  const transactionDeadline = persistenceTransactionDeadline(persistenceTimeoutMs(deps.rpc));
  await deps.prisma.$transaction(async (tx) => {
    await setTransactionStatementTimeout(tx, deps.rpc, "work", transactionDeadline.timeout);
    const released = await tx.checkpointStream.updateMany({
      where: { id: streamId, writerRunId: runId, status: "active" },
      data: { writerRunId: null, leaseExpiresAt: null },
    });
    if (released.count !== 1) throw new BackfillFailure("CHECKPOINT_CLAIM_LOST", "stream_release");
  }, transactionDeadline);
}

export async function completeRun(
  deps: RuntimeDeps,
  streamId: string,
  runId: string,
): Promise<void> {
  const transactionDeadline = persistenceTransactionDeadline(
    completionPersistenceTimeoutMs(deps.rpc),
  );
  await deps.prisma.$transaction(async (tx) => {
    await setTransactionStatementTimeout(tx, deps.rpc, "completion", transactionDeadline.timeout);
    const released = await tx.checkpointStream.updateMany({
      where: { id: streamId, writerRunId: runId, status: "active" },
      data: { writerRunId: null, leaseExpiresAt: null },
    });
    if (released.count !== 1) throw new BackfillFailure("CHECKPOINT_CLAIM_LOST", "stream_release");
    await tx.ingestionRun.update({
      where: { id: runId },
      data: {
        status: "completed",
        finishedAt: new Date(),
        countersJson: boundedJson({ attempts: deps.rpc.attempts }, 1_024),
      },
    });
  }, transactionDeadline);
}

async function createRun(deps: RuntimeDeps, args: BackfillArgs, runId: string): Promise<void> {
  const transactionDeadline = persistenceTransactionDeadline(persistenceTimeoutMs(deps.rpc));
  await deps.prisma.$transaction(async (tx) => {
    await setTransactionStatementTimeout(tx, deps.rpc, "work", transactionDeadline.timeout);
    await tx.ingestionRun.create({
      data: {
        id: runId,
        mode: "backfill",
        fromBlock: args.fromBlock,
        toBlock: args.toBlock,
        status: "running",
        providerAlias: args.providerAlias,
        limitsJson: boundedJson(MP003A_LIMIT_DEFAULTS, 2_048),
        countersJson: "{}",
      },
    });
  }, transactionDeadline);
}

async function failRun(deps: RuntimeDeps, runId: string, failure: BackfillFailure): Promise<void> {
  const transactionDeadline = persistenceTransactionDeadline(
    terminalPersistenceTimeoutMs(deps.rpc),
  );
  await deps.prisma.$transaction(async (tx) => {
    await setTransactionStatementTimeout(tx, deps.rpc, "terminal", transactionDeadline.timeout);
    await tx.ingestionRun.update({
      where: { id: runId },
      data: {
        status: "failed",
        terminalCode: failure.code,
        finishedAt: new Date(),
        countersJson: boundedJson({ attempts: deps.rpc.attempts }, 1_024),
      },
    });
  }, transactionDeadline);
}

export function classifyPersistenceStartupFailure(error: unknown): BackfillFailure {
  if (error instanceof BackfillFailure) return error;
  return new BackfillFailure("PERSISTENCE_STARTUP_FAILED", "persistence_startup");
}

const missingDatabaseUrlMessage = "DATABASE_URL is required to create the Prisma Client";

/**
 * The database package constructs Prisma at module evaluation. Keep its narrow,
 * deterministic configuration/startup failures at this import boundary so an
 * arbitrary dynamic-import defect remains an implementation failure.
 */
export function classifyDatabaseImportFailure(error: unknown): BackfillFailure {
  if (error instanceof BackfillFailure) return error;
  if (
    error instanceof Error &&
    error.name === "Error" &&
    error.message === missingDatabaseUrlMessage
  ) {
    return new BackfillFailure("CONFIG_INVALID", "database_configuration");
  }
  if (isPersistenceError(error))
    return new BackfillFailure("PERSISTENCE_STARTUP_FAILED", "persistence_startup");
  return new BackfillFailure("INTERNAL_FAILURE", "run");
}

export function sanitizedFailureDiagnostic(error: unknown): Record<string, string> {
  if (!error || typeof error !== "object" || error instanceof BackfillFailure) return {};
  const value = error as Record<string, unknown>;
  const name =
    typeof value.name === "string" && /^[A-Za-z][A-Za-z0-9_]{0,79}$/.test(value.name)
      ? value.name
      : "UnknownError";
  const code =
    typeof value.code === "string" && /^[A-Z0-9_]{1,32}$/.test(value.code) ? value.code : undefined;
  return code ? { errorClass: name, libraryCode: code } : { errorClass: name };
}

const deterministicAdapterCodes = new Set<BackfillFailureCode>([
  "DEPLOYMENT_CODE_MISMATCH",
  "CHAIN_ID_MISMATCH",
  "CONTRACT_CODE_MISSING",
  "CONTRACT_STATE_MISMATCH",
  "ABI_DECODE_FAILED",
  "ONCHAIN_ADDRESS_INVALID",
  "LOG_EMITTER_MISMATCH",
]);

function safeAdapterStage(stage: unknown): string {
  return typeof stage === "string" && /^[a-z][a-z0-9_]{0,63}$/.test(stage) ? stage : "adapter";
}

function isPersistenceError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const value = error as { name?: unknown; code?: unknown };
  return (
    (typeof value.name === "string" && value.name.startsWith("Prisma")) ||
    (typeof value.code === "string" && /^P[0-9]{4}$/.test(value.code))
  );
}

const MAX_FAILURE_CAUSE_DEPTH = 8;

function failureCauseChain(error: unknown): unknown[] {
  const chain: unknown[] = [];
  const seen = new Set<object>();
  let current: unknown = error;
  for (
    let depth = 0;
    depth < MAX_FAILURE_CAUSE_DEPTH && current && typeof current === "object";
    depth += 1
  ) {
    if (seen.has(current)) break;
    seen.add(current);
    chain.push(current);
    current = (current as { cause?: unknown }).cause;
  }
  return chain;
}

function deterministicWrappedFailure(error: unknown): BackfillFailure | undefined {
  const chain = failureCauseChain(error);
  for (const item of chain) {
    if (item instanceof BackfillFailure) return item;
    if (
      item instanceof ProofFailure &&
      deterministicAdapterCodes.has(item.code as BackfillFailureCode)
    )
      return new BackfillFailure(
        item.code as BackfillFailureCode,
        safeAdapterStage(item.stage),
        false,
      );
  }
  let rateLimited = false;
  let timedOut = false;
  let abiDecodeFailed = false;
  let contractStateFailed = false;
  for (const item of chain) {
    if (isPersistenceError(item))
      return new BackfillFailure("PERSISTENCE_OPERATION_FAILED", "persistence_operation");
    if (item instanceof MalformedProviderResultFailure)
      return new BackfillFailure("RPC_REQUEST_FAILED", "rpc", true);
    const value = item as { name?: unknown; status?: unknown; code?: unknown };
    if (
      value.status === 429 ||
      value.code === 429 ||
      value.code === -32005 ||
      value.name === "LimitExceededRpcError"
    )
      rateLimited = true;
    if (value.name === "TimeoutError" || value.name === "HttpRequestTimeoutError") timedOut = true;
    if (
      typeof value.name === "string" &&
      /^(AbiDecoding|DecodeEventLog|DecodeLog)/.test(value.name)
    )
      abiDecodeFailed = true;
    if (value.name === "ContractFunctionRevertedError") contractStateFailed = true;
  }
  if (rateLimited) return new BackfillFailure("RPC_RATE_LIMITED", "rpc", true);
  if (timedOut) return new BackfillFailure("RPC_TIMEOUT", "rpc", true);
  if (abiDecodeFailed) return new BackfillFailure("ABI_DECODE_FAILED", "adapter");
  if (contractStateFailed) return new BackfillFailure("CONTRACT_STATE_MISMATCH", "adapter");
  return undefined;
}

export function classifyRunFailure(error: unknown): BackfillFailure {
  const wrapped = deterministicWrappedFailure(error);
  if (wrapped) return wrapped;
  return new BackfillFailure("INTERNAL_FAILURE", "run");
}

export async function assertConfirmedRange(
  rpc: Pick<IdentityRpc, "request">,
  toBlock: bigint,
): Promise<void> {
  const rawChainId = await rpc.request<unknown>("eth_chainId");
  const chainId = jsonRpcQuantity(rawChainId);
  if (chainId === undefined || chainId > BigInt(Number.MAX_SAFE_INTEGER))
    throw new BackfillFailure("RPC_REQUEST_FAILED", "chain_id");
  if (Number(chainId) !== ROBINHOOD_CHAIN_ID)
    throw new BackfillFailure("CHAIN_ID_MISMATCH", "preflight");

  const rawHead = await rpc.request<unknown>("eth_blockNumber");
  const head = jsonRpcQuantity(rawHead);
  if (head === undefined) throw new BackfillFailure("RPC_REQUEST_FAILED", "finality_head");

  const { confirmationDepth } = robinhoodChainIngestionConfirmationPolicy;
  if (head < confirmationDepth || toBlock > head - confirmationDepth)
    throw new BackfillFailure("RANGE_NOT_CONFIRMED", "range_finality");
}

export async function fetchValidatedLogs(
  rpc: IdentityRpc,
  fromBlock: bigint,
  toBlock: bigint,
  validateObserved?: (logs: CompleteLog[]) => void | Promise<void>,
): Promise<CompleteLog[]> {
  const logs = await rpc.retryProvenanceOperation(async () => {
    const providerLogs = await rpc.request<unknown>("eth_getLogs", [
      {
        address: ponsV2Deployment.factory,
        topics: [getEventSelector(ponsV2Event)],
        fromBlock: toHex(fromBlock),
        toBlock: toHex(toBlock),
      },
    ]);
    const validated = normalizeRawLogProvenance(providerLogs, fromBlock, toBlock);
    await validateObserved?.(validated);
    return validated;
  });
  if (logs.length > MP003A_LIMIT_DEFAULTS.maxLogs)
    throw new BackfillFailure("RPC_RESPONSE_TOO_LARGE", "log_count");
  return logs;
}

function jsonRpcQuantity(value: unknown): bigint | undefined {
  if (typeof value !== "string" || !/^0x(?:0|[1-9a-fA-F][0-9a-fA-F]*)$/.test(value))
    return undefined;
  try {
    return BigInt(value);
  } catch {
    return undefined;
  }
}

function normalizeRawLogProvenance(
  value: unknown,
  fromBlock: bigint,
  toBlock: bigint,
): CompleteLog[] {
  if (!Array.isArray(value))
    throw new BackfillFailure("RPC_LOG_PROVENANCE_INCOMPLETE", "log_provenance", true);
  if (value.length > MP003A_LIMIT_DEFAULTS.maxLogs)
    throw new BackfillFailure("RPC_RESPONSE_TOO_LARGE", "log_count");
  const logs = value.map((entry) => {
    if (!entry || typeof entry !== "object")
      throw new BackfillFailure("RPC_LOG_PROVENANCE_INCOMPLETE", "log_provenance", true);
    const raw = entry as Record<string, unknown>;
    const blockNumber = jsonRpcQuantity(raw.blockNumber);
    const logIndex = jsonRpcQuantity(raw.logIndex);
    if (
      blockNumber === undefined ||
      blockNumber > MAX_PERSISTED_BLOCK_NUMBER ||
      logIndex === undefined ||
      logIndex > BigInt(MAX_PERSISTED_LOG_INDEX)
    ) {
      throw new BackfillFailure("RPC_LOG_PROVENANCE_INCOMPLETE", "log_provenance", true);
    }
    validatePonsV2LogFilter(raw);
    return { ...raw, blockNumber, logIndex: Number(logIndex) } as CompleteLog;
  });
  return validateLogProvenance(logs, fromBlock, toBlock);
}

function validatePonsV2LogFilter(log: Record<string, unknown>): void {
  const factory = ponsV2Deployment.factory.toLowerCase();
  const selector = getEventSelector(ponsV2Event).toLowerCase();
  const topic0 = Array.isArray(log.topics) ? log.topics[0] : undefined;
  if (
    typeof log.address !== "string" ||
    !isAddress(log.address) ||
    log.address.toLowerCase() !== factory ||
    typeof topic0 !== "string" ||
    !canonicalBlockHashPattern.test(topic0) ||
    topic0.toLowerCase() !== selector
  )
    throw new BackfillFailure("RPC_LOG_PROVENANCE_INCOMPLETE", "log_filter", true);
}

export async function runBackfill(args: BackfillArgs, deps: RuntimeDeps): Promise<void> {
  const runId = randomUUID();
  let log = runLogger(deps, args, runId);
  let model: Awaited<ReturnType<typeof ensureModel>>;
  try {
    await assertConfirmedRange(deps.rpc, args.toBlock);
  } catch (error) {
    const failure = classifyRunFailure(error);
    log({
      event: "run_finish",
      code: failure.code,
      stage: failure.stage,
      retryable: failure.retryable,
      attempts: deps.rpc.attempts,
      ...sanitizedFailureDiagnostic(error),
    });
    throw failure;
  }
  try {
    model = await ensureModel(deps);
    log = runLogger(deps, args, runId, model);
    await createRun(deps, args, runId);
    log({
      event: "run_start",
      code: "OK",
      stage: "run_start",
      retryable: false,
      attempts: deps.rpc.attempts,
      fromBlock: args.fromBlock.toString(10),
      toBlock: args.toBlock.toString(10),
    });
  } catch (error) {
    const failure = classifyPersistenceStartupFailure(error);
    log({
      event: "run_finish",
      code: failure.code,
      stage: failure.stage,
      retryable: failure.retryable,
      attempts: deps.rpc.attempts,
      ...sanitizedFailureDiagnostic(error),
    });
    throw failure;
  }
  let stream: Awaited<ReturnType<typeof claimStream>> | undefined;
  try {
    stream = await claimStream(deps, args, model, runId);
    deps.rpc.setBeforeRequest(() => renewStreamLease(deps, stream!.id, runId));
    if (stream.highestCommittedBlock !== null && stream.highestCommittedHash) {
      await assertCanonical(deps.rpc, stream.highestCommittedBlock, stream.highestCommittedHash);
    }
    // Historical deployment code is checked by the adapter before every launch;
    // this archive anchor makes the preflight mandatory even for empty ranges.
    await verifyArchivePreflight(deps);
    let next =
      stream.highestCommittedBlock === null ? args.fromBlock : stream.highestCommittedBlock + 1n;
    let checkpoint = checkpointState(stream);
    if (
      (checkpoint.inProgressBlockNumber === null ||
        checkpoint.inProgressBlockHash === null ||
        checkpoint.inProgressLogIndex === null ||
        checkpoint.inProgressRemainderJson === null) &&
      !(
        checkpoint.inProgressBlockNumber === null &&
        checkpoint.inProgressBlockHash === null &&
        checkpoint.inProgressLogIndex === null &&
        checkpoint.inProgressRemainderJson === null
      )
    ) {
      throw new BackfillFailure("CHECKPOINT_STREAM_MISMATCH", "in_progress_cursor");
    }
    if (checkpoint.inProgressBlockNumber !== null && checkpoint.inProgressBlockNumber !== next)
      throw new BackfillFailure("CHECKPOINT_STREAM_MISMATCH", "in_progress_cursor");
    while (next <= args.toBlock) {
      assertBatchAdmission(deps.rpc);
      const end =
        next + BigInt(MP003A_LIMIT_DEFAULTS.maxBlockRange - 1) > args.toBlock
          ? args.toBlock
          : next + BigInt(MP003A_LIMIT_DEFAULTS.maxBlockRange - 1);
      const initialEndHash = await assertCanonical(deps.rpc, end);
      if (
        checkpoint.inProgressBlockHash !== null &&
        (!canonicalBlockHashPattern.test(checkpoint.inProgressBlockHash) ||
          checkpoint.inProgressBlockHash.toLowerCase() !== initialEndHash.toLowerCase())
      )
        throw new BackfillFailure(
          canonicalBlockHashPattern.test(checkpoint.inProgressBlockHash ?? "")
            ? "CANONICALITY_MISMATCH"
            : "CHECKPOINT_STREAM_MISMATCH",
          "in_progress_canonicality",
        );
      const observedContract = parseObservedRemainder(checkpoint.inProgressRemainderJson);
      const logs = await fetchValidatedLogs(deps.rpc, next, end, async (candidate) => {
        if (observedContract !== null) {
          const committed = await readCommittedPrefix(deps, model, checkpoint);
          validateCommittedPrefix(candidate, checkpoint, committed);
        }
        validateObservedRemainder(candidate, checkpoint, observedContract);
      });
      const canonicalHeaders = await canonicalHeadersForLogs(deps.rpc, logs, end, initialEndHash);
      const work = selectBlockWork(logs, checkpoint.inProgressLogIndex);
      const dispositions = await processLogs(
        deps.client,
        work.logs,
        (client, log, stateBlockNumber) =>
          deps.rpc.retryMalformedProviderResultOperation(() =>
            verifyPonsV2Launch(client, log, stateBlockNumber),
          ),
        (client, log) =>
          deps.rpc.retryMalformedProviderResultOperation(() =>
            verifyPonsV2SourceDeployment(client, log),
          ),
      );
      const canonicalBlocks = new Map<bigint, string>([[end, initialEndHash]]);
      for (const log of work.logs) {
        const canonicalHash = canonicalHeaders.get(log.blockNumber);
        if (canonicalHash === undefined)
          throw new BackfillFailure("CANONICALITY_MISMATCH", "log_canonicality");
        canonicalBlocks.set(log.blockNumber, canonicalHash);
      }
      for (const [blockNumber, expectedHash] of canonicalBlocks) {
        await assertCanonical(deps.rpc, blockNumber, expectedHash);
      }
      const completingRange = work.complete && end === args.toBlock;
      persistenceTimeoutMs(deps.rpc);
      await renewStreamLease(deps, stream.id, runId);
      if (completingRange) assertFinalBatchAdmission(deps.rpc);
      checkpoint = await commitBatch(deps, {
        streamId: stream.id,
        runId,
        model,
        fromBlock: args.fromBlock,
        toBlock: end,
        toHash: initialEndHash,
        canonicalBlocks,
        dispositions,
        quarantineBytes: MP003A_LIMIT_DEFAULTS.maxQuarantineBytes,
        checkpoint,
        completeBlock: work.complete,
        nextLogIndex: work.nextCursor,
        nextRemainderJson: work.complete
          ? null
          : observedRemainder(work.logs.at(-1)!, work.remainder),
        finalBatch: completingRange,
      });
      log({
        event: "checkpoint_commit",
        code: "OK",
        stage: "checkpoint_commit",
        retryable: false,
        fromBlock: next.toString(10),
        toBlock: end.toString(10),
        attempts: deps.rpc.attempts,
      });
      if (work.complete) next = end + 1n;
    }
    await completeRun(deps, stream.id, runId);
    log({
      event: "run_finish",
      code: "OK",
      stage: "run_complete",
      retryable: false,
      attempts: deps.rpc.attempts,
      fromBlock: args.fromBlock.toString(10),
      toBlock: args.toBlock.toString(10),
    });
  } catch (error) {
    const failure = classifyRunFailure(error);
    let terminalFailure = failure;
    let canonicalityFailurePersisted = false;
    try {
      if (failure.code === "CANONICALITY_MISMATCH" && stream) {
        await blockStreamAndFailRun(deps, stream.id, runId, failure);
        canonicalityFailurePersisted = true;
      } else if (stream) await releaseStreamClaim(deps, stream.id, runId);
    } catch (cleanupError) {
      const cleanupFailure = classifyRunFailure(cleanupError);
      if (failure.code === "CANONICALITY_MISMATCH") {
        // A canonicality failure is fail-closed only when this invocation
        // durably blocks its active stream. Preserve that context in the
        // stage while exposing the lease loss rather than falsely reporting a
        // successful block transition.
        terminalFailure = new BackfillFailure(
          cleanupFailure.code === "CHECKPOINT_CLAIM_LOST"
            ? "CHECKPOINT_CLAIM_LOST"
            : cleanupFailure.code,
          "canonicality_block",
          cleanupFailure.retryable,
        );
      }
      // Cleanup is conditional on this run's current lease. Its failure cannot
      // prevent durable persistence of a terminal run result.
    }
    try {
      if (!canonicalityFailurePersisted) await failRun(deps, runId, terminalFailure);
    } catch (persistenceError) {
      const persistenceFailure = classifyRunFailure(persistenceError);
      log({
        event: "run_finish",
        code: persistenceFailure.code,
        stage: persistenceFailure.stage,
        retryable: persistenceFailure.retryable,
        attempts: deps.rpc.attempts,
      });
      throw persistenceFailure;
    }
    log({
      event: "run_finish",
      code: terminalFailure.code,
      stage: terminalFailure.stage,
      retryable: terminalFailure.retryable,
      attempts: deps.rpc.attempts,
    });
    throw terminalFailure;
  } finally {
    deps.rpc.setBeforeRequest(undefined);
  }
}

async function verifyArchivePreflight(deps: RuntimeDeps): Promise<void> {
  const { client, rpc } = deps;
  const knownLaunch = ponsV2Deployment.knownLaunch;
  const canonicalKnownBlockHash = await assertCanonical(
    rpc,
    knownLaunch.blockNumber,
    knownLaunch.blockHash,
  );
  await rpc.retryMalformedProviderResultOperation(async () => {
    const code = await client.getCode({
      address: ponsV2Deployment.factory,
      blockNumber: ponsV2Deployment.runtimeVerifiedBlock,
    });
    assertPonsV2FactoryRuntime(code, ponsV2Deployment.runtimeVerifiedBlock);
  });
  // Reuse the adapter's normal launch verification by checking the reviewed
  // known launch; it proves archive log, code, state, and curve reads together.
  let anchor!: CompleteLog;
  await fetchValidatedLogs(rpc, knownLaunch.blockNumber, knownLaunch.blockNumber, (candidate) => {
    anchor = reviewedArchiveAnchor(candidate, knownLaunch);
  });
  assertReviewedAnchor(anchor, knownLaunch.blockHash, canonicalKnownBlockHash);
  await rpc.retryMalformedProviderResultOperation(() =>
    verifyPonsV2Launch(client, anchor, knownLaunch.blockNumber),
  );
}

export async function main(): Promise<void> {
  let args: BackfillArgs;
  let rpc: IdentityRpc;
  try {
    args = parseBackfillArgs(process.argv.slice(2));
    rpc = new IdentityRpc(
      rpcUrlFromEnv(process.env),
      MP003A_LIMIT_DEFAULTS,
      undefined,
      undefined,
      TERMINAL_PERSISTENCE_RESERVE_MS,
    );
  } catch (error) {
    const failure =
      error instanceof BackfillFailure ? error : new BackfillFailure("CONFIG_INVALID", "startup");
    safeLog({
      event: "run_finish",
      code: failure.code,
      stage: failure.stage,
      retryable: failure.retryable,
    });
    process.exitCode = 1;
    return;
  }
  let prisma: typeof import("@market-pigeon/db").prisma;
  try {
    ({ prisma } = await import("@market-pigeon/db"));
  } catch (error) {
    const failure = classifyDatabaseImportFailure(error);
    safeLog({
      event: "run_finish",
      code: failure.code,
      stage: failure.stage,
      retryable: failure.retryable,
      runId: null,
      chainId: ROBINHOOD_CHAIN_ID,
      sourceDeploymentId: null,
      processingIdentityId: null,
      adapterVersion: MP003A_PROCESSING.adapterVersion,
      verificationPolicy: MP003A_PROCESSING.verificationPolicy,
      providerAlias: args.providerAlias,
      ...sanitizedFailureDiagnostic(error),
    });
    process.exitCode = 1;
    return;
  }
  await runBackfillCli(args, rpc, prisma);
}

export async function runBackfillCli(
  args: BackfillArgs,
  rpc: IdentityRpc,
  prisma: typeof import("@market-pigeon/db").prisma,
  run: typeof runBackfill = runBackfill,
): Promise<void> {
  let runFailed = false;
  try {
    await run(args, { prisma, rpc, client: makeClient(rpc), log: safeLog });
  } catch {
    // runBackfill owns the terminal event once a run ID exists.
    runFailed = true;
    process.exitCode = 1;
  } finally {
    try {
      await prisma.$disconnect();
    } catch {
      // A disconnect failure cannot obscure a primary run failure. On an
      // otherwise successful invocation, surface a bounded CLI lifecycle error.
      if (!runFailed) {
        safeLog({
          event: "run_finish",
          code: "PERSISTENCE_OPERATION_FAILED",
          stage: "persistence_disconnect",
          retryable: false,
          runId: null,
          chainId: ROBINHOOD_CHAIN_ID,
          sourceDeploymentId: null,
          processingIdentityId: null,
          adapterVersion: MP003A_PROCESSING.adapterVersion,
          verificationPolicy: MP003A_PROCESSING.verificationPolicy,
          providerAlias: args.providerAlias,
        });
        process.exitCode = 1;
      }
    }
  }
}

if (process.env.VITEST !== "true") void main();
