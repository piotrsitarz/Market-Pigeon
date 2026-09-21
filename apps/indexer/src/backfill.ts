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
  type CompleteLog,
} from "./backfillCore.js";
import { IdentityRpc } from "./identityRpc.js";

const PROCESSING = {
  adapterVersion: "mp-003a-1",
  abiVersion: "pons-v2-minimal-mp-002a-1",
  verificationPolicy: "mp-003a-source-verification-1",
  finalityPolicy: "operator-explicit-range-1",
  normalizationVersion: "pons-v2-launch-1",
  derivationSchema: "launch-fact-1",
} as const;
type RuntimeDeps = {
  prisma: typeof import("@market-pigeon/db").prisma;
  client: PublicClient;
  rpc: IdentityRpc;
  log: (event: Record<string, unknown>) => void;
};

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
    ...PROCESSING,
  });
}

async function ensureModel(deps: RuntimeDeps) {
  const { prisma } = deps;
  const sourceDeployment = await prisma.sourceDeployment.upsert({
    where: {
      chainId_factoryAddress_descriptorVersion: {
        chainId: ROBINHOOD_CHAIN_ID,
        factoryAddress: ponsV2Deployment.factory,
        descriptorVersion: PROCESSING.adapterVersion,
      },
    },
    create: {
      chainId: ROBINHOOD_CHAIN_ID,
      protocol: "pons",
      generation: ponsV2Deployment.generation,
      factoryAddress: ponsV2Deployment.factory,
      descriptorVersion: PROCESSING.adapterVersion,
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
        version: PROCESSING.abiVersion,
      },
    },
    create: {
      sourceDeploymentId: sourceDeployment.id,
      version: PROCESSING.abiVersion,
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
      adapterVersion: PROCESSING.adapterVersion,
      verificationPolicy: PROCESSING.verificationPolicy,
      finalityPolicy: PROCESSING.finalityPolicy,
      normalizationVersion: PROCESSING.normalizationVersion,
      derivationSchema: PROCESSING.derivationSchema,
    },
    update: {},
  });
  return { sourceDeployment, abiFragmentSet, processingIdentity };
}

async function claimStream(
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
  const claimed = await deps.prisma.$executeRaw`
    UPDATE "CheckpointStream"
    SET "writerRunId" = ${runId}, "leaseExpiresAt" = CURRENT_TIMESTAMP + INTERVAL '60 seconds'
    WHERE id = ${stream.id} AND status = 'active'
      AND ("writerRunId" IS NULL OR "writerRunId" = ${runId} OR "leaseExpiresAt" <= CURRENT_TIMESTAMP)
  `;
  if (claimed !== 1) throw new BackfillFailure("CHECKPOINT_CLAIM_LOST", "stream_claim");
  return stream;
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
    ["ABI_DECODE_FAILED", "ONCHAIN_ADDRESS_INVALID", "CONTRACT_STATE_MISMATCH"].includes(error.code)
  );
}

type Disposition =
  | { kind: "verified"; log: CompleteLog; launch: Awaited<ReturnType<typeof verifyPonsV2Launch>> }
  | { kind: "quarantined"; log: CompleteLog; code: string; stage: string };

async function processLogs(
  client: PublicClient,
  logs: CompleteLog[],
  stateBlockNumber: bigint,
): Promise<Disposition[]> {
  const processed: Disposition[] = [];
  for (const log of logs) {
    try {
      processed.push({
        kind: "verified",
        log,
        launch: await verifyPonsV2Launch(client, log, stateBlockNumber),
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

async function commitBatch(
  deps: RuntimeDeps,
  input: {
    streamId: string;
    runId: string;
    model: Awaited<ReturnType<typeof ensureModel>>;
    toBlock: bigint;
    toHash: string;
    canonicalBlocks: Map<bigint, string>;
    dispositions: Disposition[];
    quarantineBytes: number;
  },
): Promise<void> {
  const { prisma } = deps;
  await prisma.$transaction(async (tx) => {
    const renewed = await tx.$executeRaw`
      UPDATE "CheckpointStream"
      SET "leaseExpiresAt" = CURRENT_TIMESTAMP + INTERVAL '60 seconds'
      WHERE id = ${input.streamId} AND "writerRunId" = ${input.runId}
        AND "leaseExpiresAt" > CURRENT_TIMESTAMP AND status = 'active'
    `;
    if (renewed !== 1) throw new BackfillFailure("CHECKPOINT_CLAIM_LOST", "checkpoint_commit");
    for (const [blockNumber, blockHash] of input.canonicalBlocks) {
      await tx.canonicalBlockEvidence.upsert({
        where: {
          chainId_blockNumber_blockHash: { chainId: ROBINHOOD_CHAIN_ID, blockNumber, blockHash },
        },
        create: { chainId: ROBINHOOD_CHAIN_ID, blockNumber, blockHash },
        update: {},
      });
    }
    let quarantines = 0;
    for (const disposition of input.dispositions) {
      const { log } = disposition;
      const contentHash = stableFingerprint({
        address: log.address,
        data: log.data,
        topics: log.topics.join(","),
        blockNumber: log.blockNumber.toString(10),
      });
      const raw = await tx.rawLogEvidence.upsert({
        where: {
          chainId_blockHash_transactionHash_logIndex: {
            chainId: ROBINHOOD_CHAIN_ID,
            blockHash: log.blockHash,
            transactionHash: log.transactionHash,
            logIndex: log.logIndex,
          },
        },
        create: {
          chainId: ROBINHOOD_CHAIN_ID,
          blockNumber: log.blockNumber,
          blockHash: log.blockHash,
          transactionHash: log.transactionHash,
          logIndex: log.logIndex,
          emitterAddress: log.address,
          topicsJson: boundedJson(log.topics, 8_192),
          data: log.data,
          contentHash,
          sourceDeploymentId: input.model.sourceDeployment.id,
          canonicalStatus: "canonical_at_verification",
        },
        update: {},
      });
      if (disposition.kind === "quarantined") {
        quarantines += 1;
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
            quarantineJson: boundedJson(
              { code: disposition.code, stage: disposition.stage },
              input.quarantineBytes,
            ),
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
                chainId_tokenAddress: { chainId: ROBINHOOD_CHAIN_ID, tokenAddress: quote.address },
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
          finalityPolicy: PROCESSING.finalityPolicy,
          adapterVersion: PROCESSING.adapterVersion,
          abiVersion: PROCESSING.abiVersion,
          derivationVersion: PROCESSING.derivationSchema,
        },
        update: {},
      });
    }
    if (quarantines > MP003A_LIMIT_DEFAULTS.maxQuarantines)
      throw new BackfillFailure("QUARANTINE_LIMIT_EXCEEDED", "quarantine");
    const advanced = await tx.checkpointStream.updateMany({
      where: { id: input.streamId, writerRunId: input.runId, status: "active" },
      data: { highestCommittedBlock: input.toBlock, highestCommittedHash: input.toHash },
    });
    if (advanced.count !== 1)
      throw new BackfillFailure("CHECKPOINT_CLAIM_LOST", "checkpoint_commit");
  });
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
  await deps.prisma.$transaction(async (tx) => {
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
  });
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
    if (stream.highestCommittedBlock !== null && stream.highestCommittedHash) {
      await assertCanonical(deps.client, stream.highestCommittedBlock, stream.highestCommittedHash);
    }
    const chainId = await deps.client.getChainId();
    if (chainId !== ROBINHOOD_CHAIN_ID) throw new BackfillFailure("CHAIN_ID_MISMATCH", "preflight");
    // Historical deployment code is checked by the adapter before every launch;
    // this archive anchor makes the preflight mandatory even for empty ranges.
    await verifyArchivePreflight(deps.client);
    let next =
      stream.highestCommittedBlock === null ? args.fromBlock : stream.highestCommittedBlock + 1n;
    while (next <= args.toBlock) {
      const end =
        next + BigInt(MP003A_LIMIT_DEFAULTS.maxBlockRange - 1) > args.toBlock
          ? args.toBlock
          : next + BigInt(MP003A_LIMIT_DEFAULTS.maxBlockRange - 1);
      const initialEndHash = await assertCanonical(deps.client, end);
      const providerLogs = await deps.client.getLogs({
        address: ponsV2Deployment.factory,
        event: ponsV2Event,
        fromBlock: next,
        toBlock: end,
      });
      const logs = validateLogProvenance(providerLogs, next, end);
      if (logs.length > MP003A_LIMIT_DEFAULTS.maxLogs)
        throw new BackfillFailure("RPC_RESPONSE_TOO_LARGE", "log_count");
      const dispositions = await processLogs(deps.client, logs, end);
      const canonicalBlocks = new Map<bigint, string>([[end, initialEndHash]]);
      for (const log of logs) canonicalBlocks.set(log.blockNumber, log.blockHash);
      for (const [blockNumber, expectedHash] of canonicalBlocks) {
        await assertCanonical(deps.client, blockNumber, expectedHash);
      }
      await commitBatch(deps, {
        streamId: stream.id,
        runId,
        model,
        toBlock: end,
        toHash: initialEndHash,
        canonicalBlocks,
        dispositions,
        quarantineBytes: MP003A_LIMIT_DEFAULTS.maxQuarantineBytes,
      });
      deps.log({
        event: "checkpoint_commit",
        code: "OK",
        runId,
        fromBlock: next,
        toBlock: end,
        attempts: deps.rpc.attempts,
      });
      next = end + 1n;
    }
    await completeRun(deps, stream.id, runId);
  } catch (error) {
    const failure =
      error instanceof BackfillFailure ? error : new BackfillFailure("RPC_REQUEST_FAILED", "run");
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
    deps.log({
      event: "run_finish",
      code: failure.code,
      stage: failure.stage,
      retryable: failure.retryable,
      runId,
      attempts: deps.rpc.attempts,
    });
    throw failure;
  }
}

async function verifyArchivePreflight(client: PublicClient): Promise<void> {
  const code = await client.getCode({
    address: ponsV2Deployment.factory,
    blockNumber: ponsV2Deployment.runtimeVerifiedBlock,
  });
  // Reuse the adapter's normal launch verification by checking the reviewed
  // known launch; it proves archive log, code, state, and curve reads together.
  if (!code || code === "0x")
    throw new BackfillFailure("DEPLOYMENT_CODE_MISMATCH", "archive_preflight");
  const logs = await client.getLogs({
    address: ponsV2Deployment.factory,
    event: ponsV2Event,
    fromBlock: ponsV2Deployment.knownLaunch.blockNumber,
    toBlock: ponsV2Deployment.knownLaunch.blockNumber,
  });
  const checked = validateLogProvenance(
    logs,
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
    const failure = classifyPersistenceStartupFailure(error);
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
