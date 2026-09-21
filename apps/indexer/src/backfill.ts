import { randomUUID } from "node:crypto";

import { createPublicClient, custom, type PublicClient } from "viem";

import {
  ponsV2Deployment,
  ponsV2Event,
  ROBINHOOD_CHAIN_ID,
  robinhoodChain,
  verifyPonsV2Launch,
  ProofFailure,
} from "@market-pigeon/chain";

import {
  BackfillFailure,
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
  adapterVersion: "mp-003a-1",
  abiVersion: "pons-v2-minimal-mp-002a-1",
  // Every launch is verified against its own immutable canonical event block.
  verificationPolicy: "mp-003a-source-verification-log-block-2",
  finalityPolicy: "operator-explicit-range-1",
  normalizationVersion: "pons-v2-launch-1",
  derivationSchema: "launch-fact-1",
} as const;

const LEASE_SAFETY_MARGIN_MS = 5_000;
const COMMIT_SAFETY_MARGIN_MS = 1_000;
const RPC_ATTEMPTS_PER_OPERATION = MP003A_LIMIT_DEFAULTS.maxRetriesPerOperation + 1;
const RPC_OPERATIONS_PER_LAUNCH_VERIFICATION = 6;
const PROVENANCE_FETCH_ATTEMPT_COST = RPC_ATTEMPTS_PER_OPERATION ** 2;
const PREFLIGHT_ATTEMPT_COST =
  2 * RPC_ATTEMPTS_PER_OPERATION +
  PROVENANCE_FETCH_ATTEMPT_COST +
  RPC_OPERATIONS_PER_LAUNCH_VERIFICATION * RPC_ATTEMPTS_PER_OPERATION;
const RESUME_ATTEMPT_COST = RPC_ATTEMPTS_PER_OPERATION;
export const MAX_BATCH_ATTEMPT_COST =
  2 * RPC_ATTEMPTS_PER_OPERATION +
  PROVENANCE_FETCH_ATTEMPT_COST +
  MP003A_LIMIT_DEFAULTS.maxLogsPerCommit *
    RPC_OPERATIONS_PER_LAUNCH_VERIFICATION *
    RPC_ATTEMPTS_PER_OPERATION;
const MAX_BATCH_RETRY_DELAYS =
  3 + MP003A_LIMIT_DEFAULTS.maxLogsPerCommit * RPC_OPERATIONS_PER_LAUNCH_VERIFICATION + 2;
export const MAX_BATCH_RUNTIME_MS =
  MAX_BATCH_ATTEMPT_COST * MP003A_LIMIT_DEFAULTS.requestTimeoutMs +
  MAX_BATCH_RETRY_DELAYS * MAX_RETRY_AFTER_MS +
  LEASE_SAFETY_MARGIN_MS +
  COMMIT_SAFETY_MARGIN_MS;
export const MAX_ADMITTED_RUN_ATTEMPT_COST =
  PREFLIGHT_ATTEMPT_COST + RESUME_ATTEMPT_COST + MAX_BATCH_ATTEMPT_COST;
const PREFLIGHT_RUNTIME_MS =
  PREFLIGHT_ATTEMPT_COST * MP003A_LIMIT_DEFAULTS.requestTimeoutMs +
  (1 + 1 + 2 + RPC_OPERATIONS_PER_LAUNCH_VERIFICATION + 1) * MAX_RETRY_AFTER_MS;
const RESUME_RUNTIME_MS =
  RESUME_ATTEMPT_COST * MP003A_LIMIT_DEFAULTS.requestTimeoutMs + MAX_RETRY_AFTER_MS;
export const MAX_ADMITTED_RUN_RUNTIME_MS =
  PREFLIGHT_RUNTIME_MS + RESUME_RUNTIME_MS + MAX_BATCH_RUNTIME_MS;

if (MAX_ADMITTED_RUN_ATTEMPT_COST > MP003A_LIMIT_DEFAULTS.maxAttempts) {
  throw new Error("MP-003A attempt model exceeds its configured total budget");
}
if (MAX_ADMITTED_RUN_RUNTIME_MS > MP003A_LIMIT_DEFAULTS.maxRuntimeMs)
  throw new Error("MP-003A runtime model exceeds its configured total budget");
type RuntimeDeps = {
  prisma: typeof import("@market-pigeon/db").prisma;
  client: PublicClient;
  rpc: IdentityRpc;
  log: (event: Record<string, unknown>) => void;
};

type CheckpointState = {
  highestCommittedBlock: bigint | null;
  highestCommittedHash: string | null;
  inProgressBlockNumber: bigint | null;
  inProgressBlockHash: string | null;
  inProgressLogIndex: number | null;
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
};

export function assertBatchAdmission(rpc: IdentityRpc): void {
  if (MP003A_LIMIT_DEFAULTS.maxAttempts - rpc.attempts < MAX_BATCH_ATTEMPT_COST)
    throw new BackfillFailure("RPC_ATTEMPT_LIMIT_EXCEEDED", "batch_admission");
  if (rpc.remainingRuntimeMs() < MAX_BATCH_RUNTIME_MS)
    throw new BackfillFailure("RUN_DEADLINE_EXCEEDED", "batch_admission");
}

function leaseDurationMs(): number {
  const retries = MP003A_LIMIT_DEFAULTS.maxRetriesPerOperation;
  // A valid Retry-After can replace ordinary exponential backoff on every retry.
  const retryBackoffMs = retries * MAX_RETRY_AFTER_MS;
  return (
    (retries + 1) * MP003A_LIMIT_DEFAULTS.requestTimeoutMs + retryBackoffMs + LEASE_SAFETY_MARGIN_MS
  );
}

function persistenceTimeoutMs(rpc: IdentityRpc): number {
  const remaining = rpc.remainingRuntimeMs();
  if (remaining <= COMMIT_SAFETY_MARGIN_MS)
    throw new BackfillFailure("RUN_DEADLINE_EXCEEDED", "persistence_deadline");
  return remaining - COMMIT_SAFETY_MARGIN_MS;
}

function safeLog(event: Record<string, unknown>): void {
  // Values supplied here are controlled IDs, bounded numeric strings, and stable
  // codes. It never receives an RPC URL, body, or provider exception message.
  console.log(boundedJson(event, MP003A_LIMIT_DEFAULTS.maxLogBytes));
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

function makeClient(rpc: IdentityRpc): PublicClient {
  return createPublicClient({
    chain: robinhoodChain,
    transport: custom({ request: ({ method, params }) => rpc.request(method, params ?? []) }),
  });
}

function processingFingerprint(): string {
  return stableFingerprint({
    chainId: String(ROBINHOOD_CHAIN_ID),
    factory: ponsV2Deployment.factory,
    runtimeHash: ponsV2Deployment.runtimeCodeHash,
    ...MP003A_PROCESSING,
  });
}

async function ensureModel(deps: RuntimeDeps) {
  const { prisma } = deps;
  const sourceDeployment = await prisma.sourceDeployment.upsert({
    where: {
      chainId_factoryAddress_descriptorVersion: {
        chainId: ROBINHOOD_CHAIN_ID,
        factoryAddress: ponsV2Deployment.factory,
        descriptorVersion: MP003A_PROCESSING.adapterVersion,
      },
    },
    create: {
      chainId: ROBINHOOD_CHAIN_ID,
      protocol: "pons",
      generation: ponsV2Deployment.generation,
      factoryAddress: ponsV2Deployment.factory,
      descriptorVersion: MP003A_PROCESSING.adapterVersion,
      runtimeHash: ponsV2Deployment.runtimeCodeHash,
      runtimeHashAlgorithm: "keccak256",
      runtimeVerifiedBlock: ponsV2Deployment.runtimeVerifiedBlock,
      runtimeVerifiedHash: ponsV2Deployment.knownLaunch.blockHash,
    },
    update: {},
  });
  const abiFragmentSet = await prisma.abiFragmentSet.upsert({
    where: {
      sourceDeploymentId_version: {
        sourceDeploymentId: sourceDeployment.id,
        version: MP003A_PROCESSING.abiVersion,
      },
    },
    create: {
      sourceDeploymentId: sourceDeployment.id,
      version: MP003A_PROCESSING.abiVersion,
      signatures: "TokenLaunched;getLaunchedToken(address);token();pairToken();getReserves()",
      sourceReference: ponsV2Deployment.abiProvenance,
      verifiedAt: new Date("2026-09-21T00:00:00.000Z"),
      liveVerified: true,
    },
    update: {},
  });
  const fingerprint = processingFingerprint();
  const processingIdentity = await prisma.processingIdentity.upsert({
    where: { fingerprint },
    create: {
      fingerprint,
      sourceDeploymentId: sourceDeployment.id,
      abiFragmentSetId: abiFragmentSet.id,
      adapterVersion: MP003A_PROCESSING.adapterVersion,
      verificationPolicy: MP003A_PROCESSING.verificationPolicy,
      finalityPolicy: MP003A_PROCESSING.finalityPolicy,
      normalizationVersion: MP003A_PROCESSING.normalizationVersion,
      derivationSchema: MP003A_PROCESSING.derivationSchema,
    },
    update: {},
  });
  return { sourceDeployment, abiFragmentSet, processingIdentity };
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
  const stream = await deps.prisma.checkpointStream.upsert({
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
  if (stream.fromBlock !== args.fromBlock || stream.toBlock !== args.toBlock)
    throw new BackfillFailure("CHECKPOINT_STREAM_MISMATCH", "stream_identity");
  const claimed = await deps.prisma.$queryRaw<ClaimedStream[]>`
    UPDATE "CheckpointStream"
    SET "writerRunId" = ${runId},
        "leaseExpiresAt" = CURRENT_TIMESTAMP + ${leaseDurationMs()} * INTERVAL '1 millisecond'
    WHERE id = ${stream.id} AND status = 'active'
      AND ("writerRunId" IS NULL OR "writerRunId" = ${runId} OR "leaseExpiresAt" <= CURRENT_TIMESTAMP)
    RETURNING id, "fromBlock", "toBlock", "highestCommittedBlock", "highestCommittedHash",
      "inProgressBlockNumber", "inProgressBlockHash", "inProgressLogIndex"
  `;
  const current = claimed[0];
  if (!current) throw new BackfillFailure("CHECKPOINT_CLAIM_LOST", "stream_claim");
  if (current.fromBlock !== args.fromBlock || current.toBlock !== args.toBlock)
    throw new BackfillFailure("CHECKPOINT_STREAM_MISMATCH", "stream_identity");
  return current;
}

function checkpointState(stream: ClaimedStream): CheckpointState {
  return {
    highestCommittedBlock: stream.highestCommittedBlock,
    highestCommittedHash: stream.highestCommittedHash,
    inProgressBlockNumber: stream.inProgressBlockNumber,
    inProgressBlockHash: stream.inProgressBlockHash,
    inProgressLogIndex: stream.inProgressLogIndex,
  };
}

/**
 * Selects one transaction-sized prefix of a single block. A committed cursor is
 * an immutable log index from that block, so retries resume strictly after it.
 */
export function selectBlockWork(logs: CompleteLog[], cursor: number | null): BlockWork {
  const ordered = [...logs].sort((left, right) => left.logIndex - right.logIndex);
  if (ordered.some((log, index) => index > 0 && ordered[index - 1]?.logIndex === log.logIndex))
    throw new BackfillFailure("RPC_LOG_PROVENANCE_INCOMPLETE", "log_index", true);
  if (cursor !== null && !ordered.some((log) => log.logIndex === cursor))
    throw new BackfillFailure("RPC_LOG_PROVENANCE_INCOMPLETE", "in_progress_cursor", true);
  const remaining = cursor === null ? ordered : ordered.filter((log) => log.logIndex > cursor);
  const selected = remaining.slice(0, MP003A_LIMIT_DEFAULTS.maxLogsPerCommit);
  return {
    logs: selected,
    complete: selected.length === remaining.length,
    nextCursor: selected.at(-1)?.logIndex ?? cursor,
  };
}

async function renewStreamLease(deps: RuntimeDeps, streamId: string, runId: string): Promise<void> {
  if (deps.rpc.remainingRuntimeMs() <= 0)
    throw new BackfillFailure("RUN_DEADLINE_EXCEEDED", "rpc_deadline");
  const renewed = await deps.prisma.$executeRaw`
    UPDATE "CheckpointStream"
    SET "leaseExpiresAt" = CURRENT_TIMESTAMP + ${leaseDurationMs()} * INTERVAL '1 millisecond'
    WHERE id = ${streamId} AND "writerRunId" = ${runId}
      AND "leaseExpiresAt" > CURRENT_TIMESTAMP AND status = 'active'
  `;
  if (renewed !== 1) throw new BackfillFailure("CHECKPOINT_CLAIM_LOST", "stream_renewal");
}

async function assertCanonical(
  client: PublicClient,
  blockNumber: bigint,
  expectedHash?: string,
): Promise<string> {
  const block = await client.getBlock({ blockNumber });
  const hash = block.hash?.toLowerCase();
  if (!hash || (expectedHash && hash !== expectedHash.toLowerCase()))
    throw new BackfillFailure("CANONICALITY_MISMATCH", "canonicality");
  return hash;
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

type Disposition =
  | { kind: "verified"; log: CompleteLog; launch: VerifiedLaunch }
  | { kind: "quarantined"; log: CompleteLog; code: string; stage: string };

export async function processLogs(
  client: PublicClient,
  logs: CompleteLog[],
  verify: LaunchVerifier = verifyPonsV2Launch,
): Promise<Disposition[]> {
  const processed: Disposition[] = [];
  for (const log of logs) {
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
  sourceDeploymentId: string;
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
    persisted.sourceDeploymentId === expected.sourceDeploymentId &&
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
      "emitterAddress", "topicsJson", "data", "contentHash", "sourceDeploymentId", "canonicalStatus"
    ) VALUES (
      ${randomUUID()}, ${expected.chainId}, ${expected.blockNumber}, ${expected.blockHash},
      ${expected.transactionHash}, ${expected.logIndex}, ${expected.emitterAddress},
      ${expected.topicsJson}, ${expected.data}, ${expected.contentHash},
      ${expected.sourceDeploymentId}, ${expected.canonicalStatus}::"CanonicalStatus"
    ) ON CONFLICT ("chainId", "blockHash", "transactionHash", "logIndex") DO NOTHING
    RETURNING "id", "chainId", "blockNumber", "blockHash", "transactionHash", "logIndex",
      "emitterAddress", "topicsJson", "data", "contentHash", "sourceDeploymentId", "canonicalStatus"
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
  return boundedJson({ code: disposition.code, stage: disposition.stage }, limit);
}

type QuarantineAdmissionStore = {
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
    }) => Promise<unknown>;
  };
};

async function newQuarantineTotals(
  tx: QuarantineAdmissionStore,
  dispositions: Disposition[],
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
    if (existingOutcome) continue;
    const payload = quarantinePayload(disposition, limit);
    total = { records: total.records + 1, bytes: total.bytes + Buffer.byteLength(payload) };
  }
  return total;
}

function databaseTotal(value: bigint): number {
  return value > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(value);
}

async function persistedQuarantineTotals(
  tx: { $queryRaw: <T>(query: TemplateStringsArray, ...values: unknown[]) => Promise<T> },
  input: {
    sourceDeploymentId: string;
    processingIdentityId: string;
    fromBlock: bigint;
    toBlock: bigint;
  },
): Promise<QuarantineTotals> {
  const rows = await tx.$queryRaw<Array<{ records: bigint; bytes: bigint }>>`
    SELECT COUNT(*)::bigint AS "records",
           COALESCE(SUM(octet_length(outcome."quarantineJson")), 0)::bigint AS "bytes"
    FROM "ProcessingOutcome" AS outcome
    INNER JOIN "RawLogEvidence" AS evidence ON evidence.id = outcome."rawLogEvidenceId"
    WHERE outcome."processingIdentityId" = ${input.processingIdentityId}
      AND outcome.disposition = 'quarantined'
      AND evidence."sourceDeploymentId" = ${input.sourceDeploymentId}
      AND evidence."blockNumber" >= ${input.fromBlock}
      AND evidence."blockNumber" <= ${input.toBlock}
  `;
  const totals = rows[0] ?? { records: 0n, bytes: 0n };
  return { records: databaseTotal(totals.records), bytes: databaseTotal(totals.bytes) };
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
  },
): Promise<CheckpointState> {
  const { prisma } = deps;
  const transactionTimeoutMs = persistenceTimeoutMs(deps.rpc);
  return prisma.$transaction(
    async (tx) => {
      persistenceTimeoutMs(deps.rpc);
      const renewed = await tx.$executeRaw`
      UPDATE "CheckpointStream"
      SET "leaseExpiresAt" = CURRENT_TIMESTAMP + ${leaseDurationMs()} * INTERVAL '1 millisecond'
      WHERE id = ${input.streamId} AND "writerRunId" = ${input.runId}
        AND "leaseExpiresAt" > CURRENT_TIMESTAMP AND status = 'active'
    `;
      if (renewed !== 1) throw new BackfillFailure("CHECKPOINT_CLAIM_LOST", "checkpoint_commit");
      const batchQuarantines = await newQuarantineTotals(
        tx,
        input.dispositions,
        input.model.processingIdentity.id,
        input.quarantineBytes,
      );
      const existingQuarantines = await persistedQuarantineTotals(tx, {
        sourceDeploymentId: input.model.sourceDeployment.id,
        processingIdentityId: input.model.processingIdentity.id,
        fromBlock: input.fromBlock,
        toBlock: input.toBlock,
      });
      // Outcomes are the durable stream-level source of truth across resumes and replays.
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
          topicsJson: boundedJson(log.topics, 8_192),
          data: log.data,
          contentHash: stableFingerprint({
            address: log.address,
            data: log.data,
            topics: log.topics.join(","),
            blockNumber: log.blockNumber.toString(10),
          }),
          sourceDeploymentId: input.model.sourceDeployment.id,
          canonicalStatus: "canonical_at_verification",
        });
        if (disposition.kind === "quarantined") {
          await tx.processingOutcome.upsert({
            where: {
              rawLogEvidenceId_processingIdentityId: {
                rawLogEvidenceId: raw.id,
                processingIdentityId: input.model.processingIdentity.id,
              },
            },
            create: {
              rawLogEvidenceId: raw.id,
              processingIdentityId: input.model.processingIdentity.id,
              disposition: "quarantined",
              quarantineCode: disposition.code,
              quarantineJson: quarantinePayload(disposition, input.quarantineBytes),
            },
            update: {},
          });
          continue;
        }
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
        const outcome = await tx.processingOutcome.upsert({
          where: {
            rawLogEvidenceId_processingIdentityId: {
              rawLogEvidenceId: raw.id,
              processingIdentityId: input.model.processingIdentity.id,
            },
          },
          create: {
            rawLogEvidenceId: raw.id,
            processingIdentityId: input.model.processingIdentity.id,
            disposition: "verified",
          },
          update: {},
        });
        await tx.ponsV2LaunchFact.upsert({
          where: { processingOutcomeId: outcome.id },
          create: {
            processingOutcomeId: outcome.id,
            sourceDeploymentId: input.model.sourceDeployment.id,
            tokenAssetId: tokenAsset.id,
            curveAddress: disposition.launch.curve,
            deployerAddress: disposition.launch.deployer,
            rawPairToken: quote.rawPairToken,
            quoteKind: quote.kind,
            quoteAssetId: quoteAsset?.id,
            launchConfigId: disposition.launch.launchConfigId.toString(10),
            graduationThreshold: disposition.launch.graduationThreshold.toString(10),
            finalityPolicy: MP003A_PROCESSING.finalityPolicy,
            adapterVersion: MP003A_PROCESSING.adapterVersion,
            abiVersion: MP003A_PROCESSING.abiVersion,
            derivationVersion: MP003A_PROCESSING.derivationSchema,
          },
          update: {},
        });
      }
      persistenceTimeoutMs(deps.rpc);
      // Direct unit callers may omit the initial all-null state; production
      // always supplies the claim snapshot for an exact compare-and-swap.
      const expected: CheckpointState = input.checkpoint ?? {
        highestCommittedBlock: null,
        highestCommittedHash: null,
        inProgressBlockNumber: null,
        inProgressBlockHash: null,
        inProgressLogIndex: null,
      };
      const completeBlock = input.completeBlock ?? true;
      const next: CheckpointState = completeBlock
        ? {
            highestCommittedBlock: input.toBlock,
            highestCommittedHash: input.toHash,
            inProgressBlockNumber: null,
            inProgressBlockHash: null,
            inProgressLogIndex: null,
          }
        : {
            highestCommittedBlock: expected.highestCommittedBlock,
            highestCommittedHash: expected.highestCommittedHash,
            inProgressBlockNumber: input.toBlock,
            inProgressBlockHash: input.toHash,
            inProgressLogIndex: input.nextLogIndex ?? null,
          };
      if (!completeBlock && next.inProgressLogIndex === null)
        throw new BackfillFailure("CHECKPOINT_STREAM_MISMATCH", "in_progress_cursor");
      const advanced = await tx.checkpointStream.updateMany({
        where: {
          id: input.streamId,
          writerRunId: input.runId,
          status: "active",
          highestCommittedBlock: expected.highestCommittedBlock,
          highestCommittedHash: expected.highestCommittedHash,
          inProgressBlockNumber: expected.inProgressBlockNumber,
          inProgressBlockHash: expected.inProgressBlockHash,
          inProgressLogIndex: expected.inProgressLogIndex,
        },
        data: next,
      });
      if (advanced.count !== 1)
        throw new BackfillFailure("CHECKPOINT_CLAIM_LOST", "checkpoint_commit");
      return next;
    },
    { timeout: transactionTimeoutMs },
  );
}

async function blockStream(deps: RuntimeDeps, streamId: string, runId: string): Promise<void> {
  await deps.prisma.$executeRaw`
    UPDATE "CheckpointStream"
    SET status = 'blocked', "writerRunId" = NULL, "leaseExpiresAt" = NULL
    WHERE id = ${streamId} AND "writerRunId" = ${runId} AND "leaseExpiresAt" > CURRENT_TIMESTAMP
  `;
}

export async function releaseStreamClaim(
  deps: RuntimeDeps,
  streamId: string,
  runId: string,
): Promise<void> {
  const released = await deps.prisma.checkpointStream.updateMany({
    where: { id: streamId, writerRunId: runId, status: "active" },
    data: { writerRunId: null, leaseExpiresAt: null },
  });
  if (released.count !== 1) throw new BackfillFailure("CHECKPOINT_CLAIM_LOST", "stream_release");
}

async function completeRun(deps: RuntimeDeps, streamId: string, runId: string): Promise<void> {
  const transactionTimeoutMs = persistenceTimeoutMs(deps.rpc);
  await deps.prisma.$transaction(
    async (tx) => {
      persistenceTimeoutMs(deps.rpc);
      const released = await tx.checkpointStream.updateMany({
        where: { id: streamId, writerRunId: runId, status: "active" },
        data: { writerRunId: null, leaseExpiresAt: null },
      });
      if (released.count !== 1)
        throw new BackfillFailure("CHECKPOINT_CLAIM_LOST", "stream_release");
      persistenceTimeoutMs(deps.rpc);
      await tx.ingestionRun.update({
        where: { id: runId },
        data: {
          status: "completed",
          finishedAt: new Date(),
          countersJson: boundedJson({ attempts: deps.rpc.attempts }, 1_024),
        },
      });
    },
    { timeout: transactionTimeoutMs },
  );
}

export function classifyPersistenceStartupFailure(error: unknown): BackfillFailure {
  if (error instanceof BackfillFailure) return error;
  return new BackfillFailure("PERSISTENCE_STARTUP_FAILED", "persistence_startup");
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

export function classifyRunFailure(error: unknown): BackfillFailure {
  if (error instanceof BackfillFailure) return error;
  if (
    error instanceof ProofFailure &&
    deterministicAdapterCodes.has(error.code as BackfillFailureCode)
  )
    return new BackfillFailure(
      error.code as BackfillFailureCode,
      safeAdapterStage(error.stage),
      false,
    );
  if (isPersistenceError(error))
    return new BackfillFailure("PERSISTENCE_OPERATION_FAILED", "persistence_operation");
  return new BackfillFailure("INTERNAL_FAILURE", "run");
}

export async function fetchValidatedLogs(
  client: PublicClient,
  rpc: IdentityRpc,
  fromBlock: bigint,
  toBlock: bigint,
): Promise<CompleteLog[]> {
  const logs = await rpc.retryProvenanceOperation(async () => {
    const providerLogs = await client.getLogs({
      address: ponsV2Deployment.factory,
      event: ponsV2Event,
      fromBlock,
      toBlock,
    });
    return validateLogProvenance(providerLogs, fromBlock, toBlock);
  });
  if (logs.length > MP003A_LIMIT_DEFAULTS.maxLogs)
    throw new BackfillFailure("RPC_RESPONSE_TOO_LARGE", "log_count");
  return logs;
}

export async function runBackfill(args: BackfillArgs, deps: RuntimeDeps): Promise<void> {
  const runId = randomUUID();
  let model: Awaited<ReturnType<typeof ensureModel>>;
  try {
    model = await ensureModel(deps);
    await deps.prisma.ingestionRun.create({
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
  } catch (error) {
    const failure = classifyPersistenceStartupFailure(error);
    deps.log({
      event: "run_finish",
      code: failure.code,
      stage: failure.stage,
      retryable: failure.retryable,
      runId,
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
      await assertCanonical(deps.client, stream.highestCommittedBlock, stream.highestCommittedHash);
    }
    const chainId = await deps.client.getChainId();
    if (chainId !== ROBINHOOD_CHAIN_ID) throw new BackfillFailure("CHAIN_ID_MISMATCH", "preflight");
    // Historical deployment code is checked by the adapter before every launch;
    // this archive anchor makes the preflight mandatory even for empty ranges.
    await verifyArchivePreflight(deps);
    let next =
      stream.highestCommittedBlock === null ? args.fromBlock : stream.highestCommittedBlock + 1n;
    let checkpoint = checkpointState(stream);
    if (
      (checkpoint.inProgressBlockNumber === null ||
        checkpoint.inProgressBlockHash === null ||
        checkpoint.inProgressLogIndex === null) &&
      !(
        checkpoint.inProgressBlockNumber === null &&
        checkpoint.inProgressBlockHash === null &&
        checkpoint.inProgressLogIndex === null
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
      const initialEndHash = await assertCanonical(deps.client, end);
      if (
        checkpoint.inProgressBlockHash !== null &&
        checkpoint.inProgressBlockHash.toLowerCase() !== initialEndHash.toLowerCase()
      )
        throw new BackfillFailure("CANONICALITY_MISMATCH", "in_progress_canonicality");
      const logs = await fetchValidatedLogs(deps.client, deps.rpc, next, end);
      const work = selectBlockWork(logs, checkpoint.inProgressLogIndex);
      const dispositions = await processLogs(deps.client, work.logs);
      const canonicalBlocks = new Map<bigint, string>([[end, initialEndHash]]);
      for (const log of work.logs) canonicalBlocks.set(log.blockNumber, log.blockHash);
      for (const [blockNumber, expectedHash] of canonicalBlocks) {
        await assertCanonical(deps.client, blockNumber, expectedHash);
      }
      persistenceTimeoutMs(deps.rpc);
      await renewStreamLease(deps, stream.id, runId);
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
      });
      deps.log({
        event: "checkpoint_commit",
        code: "OK",
        runId,
        fromBlock: next,
        toBlock: end,
        attempts: deps.rpc.attempts,
      });
      if (work.complete) next = end + 1n;
    }
    persistenceTimeoutMs(deps.rpc);
    await completeRun(deps, stream.id, runId);
  } catch (error) {
    let failure = classifyRunFailure(error);
    try {
      if (failure.code === "CANONICALITY_MISMATCH" && stream)
        await blockStream(deps, stream.id, runId);
      else if (stream) await releaseStreamClaim(deps, stream.id, runId);
      await deps.prisma.ingestionRun.update({
        where: { id: runId },
        data: {
          status: "failed",
          terminalCode: failure.code,
          finishedAt: new Date(),
          countersJson: boundedJson({ attempts: deps.rpc.attempts }, 1_024),
        },
      });
    } catch (persistenceError) {
      failure = classifyRunFailure(persistenceError);
    }
    deps.log({
      event: "run_finish",
      code: failure.code,
      stage: failure.stage,
      retryable: failure.retryable,
      runId,
      attempts: deps.rpc.attempts,
    });
    throw failure;
  } finally {
    deps.rpc.setBeforeRequest(undefined);
  }
}

async function verifyArchivePreflight(deps: RuntimeDeps): Promise<void> {
  const { client, rpc } = deps;
  const code = await client.getCode({
    address: ponsV2Deployment.factory,
    blockNumber: ponsV2Deployment.runtimeVerifiedBlock,
  });
  // Reuse the adapter's normal launch verification by checking the reviewed
  // known launch; it proves archive log, code, state, and curve reads together.
  if (!code || code === "0x")
    throw new BackfillFailure("DEPLOYMENT_CODE_MISMATCH", "archive_preflight");
  const checked = await fetchValidatedLogs(
    client,
    rpc,
    ponsV2Deployment.knownLaunch.blockNumber,
    ponsV2Deployment.knownLaunch.blockNumber,
  );
  const anchor = checked.find(
    (log) =>
      log.transactionHash === ponsV2Deployment.knownLaunch.transactionHash &&
      log.logIndex === ponsV2Deployment.knownLaunch.logIndex,
  );
  if (!anchor) throw new BackfillFailure("DEPLOYMENT_CODE_MISMATCH", "archive_preflight");
  await verifyPonsV2Launch(client, anchor, ponsV2Deployment.knownLaunch.blockNumber);
}

export async function main(): Promise<void> {
  let args: BackfillArgs;
  let rpc: IdentityRpc;
  try {
    args = parseBackfillArgs(process.argv.slice(2));
    rpc = new IdentityRpc(rpcUrlFromEnv(process.env), MP003A_LIMIT_DEFAULTS);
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
  try {
    const { prisma } = await import("@market-pigeon/db");
    await runBackfill(args, { prisma, rpc, client: makeClient(rpc), log: safeLog });
    safeLog({ event: "run_finish", code: "OK" });
  } catch (error) {
    const failure = classifyRunFailure(error);
    safeLog({
      event: "run_finish",
      code: failure.code,
      stage: failure.stage,
      retryable: failure.retryable,
      ...sanitizedFailureDiagnostic(error),
    });
    process.exitCode = 1;
  }
}

if (process.env.VITEST !== "true") void main();
