import { describe, expect, it, vi } from "vitest";
import { getEventSelector } from "viem";
import {
  assertPonsV2LogEmitter,
  canonicalAbiFragmentPayload,
  ponsV2AbiFragmentPayload,
  ponsV2Deployment,
  ponsV2Event,
  MalformedProviderResultFailure,
  ProofFailure,
  robinhoodChainIngestionConfirmationPolicy,
} from "@market-pigeon/chain";

import {
  BackfillFailure,
  MAX_PERSISTED_BLOCK_NUMBER,
  MAX_PERSISTED_LOG_INDEX,
  MP003A_LIMIT_DEFAULTS,
  parseBackfillArgs,
  stableFingerprint,
  streamKey,
  validateLogProvenance,
  type CompleteLog,
} from "./backfillCore.js";
import {
  assertBatchAdmission,
  assertFinalBatchAdmission,
  assertConfirmedRange,
  assertCanonical,
  canonicalHeadersForLogs,
  assertCumulativeQuarantineBudget,
  assertImmutableAbiFragmentSet,
  assertImmutableSourceDeployment,
  assertReviewedAnchor,
  reviewedArchiveAnchor,
  blockStream,
  claimStream,
  classifyDatabaseImportFailure,
  classifyRunFailure,
  completeRun,
  commitBatch,
  fetchValidatedLogs,
  FINAL_BATCH_COMMIT_RESERVE_MS,
  finalBatchCommitTimeoutMs,
  MAX_PERSISTENCE_POOL_WAIT_MS,
  MAX_ADMITTED_RUN_ATTEMPT_COST,
  MAX_ADMITTED_RUN_RUNTIME_MS,
  MAX_BATCH_ATTEMPT_COST,
  MAX_BATCH_RUNTIME_MS,
  makeClient,
  MP003A_PROCESSING,
  persistImmutableRawEvidence,
  persistQuarantineAdmission,
  persistenceTransactionDeadline,
  persistedQuarantineTotals,
  observedRemainder,
  parseObservedRemainder,
  processLogs,
  processingFingerprint,
  releaseStreamClaim,
  runLogger,
  runBackfill,
  runBackfillCli,
  sanitizedFailureDiagnostic,
  selectBlockWork,
  sourceDeploymentDescriptor,
  SUCCESSFUL_COMPLETION_RESERVE_MS,
  TERMINAL_PERSISTENCE_RESERVE_MS,
  validateCommittedPrefix,
  validateObservedRemainder,
} from "./backfill.js";

const eventLog: CompleteLog = {
  address: ponsV2Deployment.factory,
  data: "0x12",
  topics: [getEventSelector(ponsV2Event)],
  blockNumber: 10n,
  blockHash: `0x${"b".repeat(64)}`,
  transactionHash: `0x${"c".repeat(64)}`,
  logIndex: 1,
};

function transactionPrisma<T extends object>(tx: T) {
  const transactionTx = { $executeRaw: vi.fn().mockResolvedValue(1), ...tx };
  return {
    ...tx,
    $transaction: vi.fn(
      async (callback: (value: typeof transactionTx) => Promise<unknown>, _options?: unknown) =>
        callback(transactionTx),
    ),
  };
}

const liveDeadline = {
  attempts: 0,
  remainingRuntimeMs: () => 10_000,
  remainingTerminalPersistenceMs: () => 5_000,
  request: async (method: string): Promise<unknown> => {
    if (method === "eth_chainId") return "0x1237";
    if (method === "eth_blockNumber") return "0x64";
    throw new Error(`unexpected RPC method: ${method}`);
  },
  retryProvenanceOperation: async <T>(operation: () => Promise<T>): Promise<T> => operation(),
  retryMalformedProviderResultOperation: async <T>(operation: () => Promise<T>): Promise<T> =>
    operation(),
};

function confirmedRangeRpc(head = "0x64") {
  return {
    request: vi.fn(async (method: string): Promise<unknown> => {
      if (method === "eth_chainId") return "0x1237";
      if (method === "eth_blockNumber") return head;
      throw new Error(`unexpected RPC method: ${method}`);
    }),
  };
}

function verifiedSourceDeployment() {
  return vi.fn().mockResolvedValue(undefined);
}

function rawLog(log: CompleteLog, overrides: Record<string, unknown> = {}) {
  return {
    address: log.address,
    data: log.data,
    topics: log.topics,
    blockNumber: `0x${log.blockNumber.toString(16)}`,
    blockHash: log.blockHash,
    transactionHash: log.transactionHash,
    logIndex: `0x${log.logIndex.toString(16)}`,
    ...overrides,
  };
}

function provenanceRpc(responses: readonly unknown[]) {
  let responseIndex = 0;
  const request = vi.fn(async () => {
    const response = responses[responseIndex++];
    if (response instanceof Error) throw response;
    return response;
  });
  const retryProvenanceOperation = async <T>(operation: () => Promise<T>): Promise<T> => {
    let retried = false;
    for (;;) {
      try {
        return await operation();
      } catch (error) {
        if (
          !(error instanceof BackfillFailure) ||
          error.code !== "RPC_LOG_PROVENANCE_INCOMPLETE" ||
          !error.retryable
        ) {
          throw error;
        }
        if (retried) throw new BackfillFailure(error.code, error.stage, false);
        retried = true;
      }
    }
  };
  return { rpc: { request, retryProvenanceOperation } as never, request };
}

function namedError(name: string, cause?: unknown): Error {
  return Object.assign(new Error("provider details must not become a public failure message"), {
    name,
    cause,
  });
}

function sourceDeploymentRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: "deployment-id",
    chainId: 4663,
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
    ...overrides,
  };
}

function abiFragmentSetRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: "abi-id",
    sourceDeploymentId: "deployment-id",
    version: MP003A_PROCESSING.abiVersion,
    signatures: ponsV2AbiFragmentPayload,
    sourceReference: ponsV2Deployment.abiProvenance,
    verifiedAt: new Date("2026-09-21T00:00:00.000Z"),
    liveVerified: true,
    ...overrides,
  };
}

describe("MP-003A runtime persistence contracts", () => {
  it("disables viem transport retries so getCode and readContract use IdentityRpc once", async () => {
    const request = vi.fn().mockRejectedValue(new Error("transient provider failure"));
    const client = makeClient({ request } as never);

    expect(client.transport.retryCount).toBe(0);
    await expect(client.getCode({ address: ponsV2Deployment.factory })).rejects.toBeDefined();
    await expect(
      client.readContract({
        address: ponsV2Deployment.factory,
        abi: [
          {
            type: "function",
            name: "token",
            stateMutability: "view",
            inputs: [],
            outputs: [{ type: "address" }],
          },
        ] as const,
        functionName: "token",
      }),
    ).rejects.toBeDefined();

    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls.map(([method]) => method)).toEqual(["eth_getCode", "eth_call"]);
  });

  it("admits a range ending exactly at the reviewed confirmed upper bound", async () => {
    const rpc = confirmedRangeRpc();

    await expect(assertConfirmedRange(rpc as never, 80n)).resolves.toBeUndefined();
    await expect(assertConfirmedRange(rpc as never, 79n)).resolves.toBeUndefined();
    expect(rpc.request).toHaveBeenCalledWith("eth_chainId");
    expect(rpc.request).toHaveBeenCalledWith("eth_blockNumber");
  });

  it("rejects an unconfirmed range before durable ingestion work", async () => {
    const transaction = vi.fn();
    const getLogs = vi.fn();
    await expect(
      runBackfill(parseBackfillArgs(["--from-block", "10", "--to-block", "81"]), {
        prisma: { $transaction: transaction },
        rpc: { attempts: 0, ...confirmedRangeRpc("0x64") },
        client: {
          getChainId: vi.fn().mockResolvedValue(4663),
          getBlockNumber: vi.fn().mockResolvedValue(100n),
          getLogs,
        },
        log: vi.fn(),
      } as never),
    ).rejects.toMatchObject({ code: "RANGE_NOT_CONFIRMED", stage: "range_finality" });

    expect(transaction).not.toHaveBeenCalled();
    expect(getLogs).not.toHaveBeenCalled();
  });

  it("fails closed when chain height is below the reviewed confirmation depth", async () => {
    await expect(
      assertConfirmedRange(
        confirmedRangeRpc(
          `0x${(robinhoodChainIngestionConfirmationPolicy.confirmationDepth - 1n).toString(16)}`,
        ) as never,
        0n,
      ),
    ).rejects.toMatchObject({ code: "RANGE_NOT_CONFIRMED", stage: "range_finality" });
  });

  it("preserves chain and head-read failure taxonomy before finality admission", async () => {
    const wrongChain = confirmedRangeRpc();
    wrongChain.request.mockImplementation(async (method: string): Promise<unknown> => {
      if (method === "eth_chainId") return "0x1";
      throw new Error(`unexpected RPC method: ${method}`);
    });
    await expect(assertConfirmedRange(wrongChain as never, 0n)).rejects.toMatchObject({
      code: "CHAIN_ID_MISMATCH",
      stage: "preflight",
    });
    expect(wrongChain.request).toHaveBeenCalledTimes(1);
  });

  it("validates raw chain-ID and head quantities before viem can format them", async () => {
    for (const [method, result, stage] of [
      ["eth_chainId", "0x00", "chain_id"],
      ["eth_chainId", "4663", "chain_id"],
      ["eth_chainId", null, "chain_id"],
      ["eth_blockNumber", "0x00", "finality_head"],
      ["eth_blockNumber", "100", "finality_head"],
      ["eth_blockNumber", null, "finality_head"],
    ] as const) {
      const rpc = confirmedRangeRpc();
      rpc.request.mockImplementation(async (requestedMethod: string): Promise<unknown> => {
        if (requestedMethod === method) return result;
        if (requestedMethod === "eth_chainId") return "0x1237";
        return "0x64";
      });
      await expect(assertConfirmedRange(rpc as never, 0n)).rejects.toMatchObject({
        code: "RPC_REQUEST_FAILED",
        stage,
      });
    }
  });

  it("preserves a raw wrong-chain result as CHAIN_ID_MISMATCH", async () => {
    const rpc = confirmedRangeRpc();
    rpc.request.mockImplementation(async (method: string): Promise<unknown> =>
      method === "eth_chainId" ? "0x1" : "0x64",
    );

    await expect(assertConfirmedRange(rpc as never, 0n)).rejects.toMatchObject({
      code: "CHAIN_ID_MISMATCH",
      stage: "preflight",
    });
  });

  it("disconnects the CLI-owned Prisma client after a successful backfill invocation", async () => {
    const disconnect = vi.fn().mockResolvedValue(undefined);
    const run = vi.fn().mockResolvedValue(undefined);
    const previousExitCode = process.exitCode;
    process.exitCode = undefined;
    try {
      await runBackfillCli(
        parseBackfillArgs(["--from-block", "10", "--to-block", "10"]),
        {} as never,
        { $disconnect: disconnect } as never,
        run,
      );
      expect(run).toHaveBeenCalledTimes(1);
      expect(disconnect).toHaveBeenCalledTimes(1);
    } finally {
      process.exitCode = previousExitCode;
    }
  });

  it("disconnects the CLI-owned Prisma client after a failed backfill invocation", async () => {
    const disconnect = vi.fn().mockResolvedValue(undefined);
    const run = vi.fn().mockRejectedValue(new BackfillFailure("RPC_REQUEST_FAILED", "rpc"));
    const previousExitCode = process.exitCode;
    process.exitCode = undefined;
    try {
      await runBackfillCli(
        parseBackfillArgs(["--from-block", "10", "--to-block", "10"]),
        {} as never,
        { $disconnect: disconnect } as never,
        run,
      );
      expect(disconnect).toHaveBeenCalledTimes(1);
      expect(process.exitCode).toBe(1);
    } finally {
      process.exitCode = previousExitCode;
    }
  });

  it("does not let a disconnect failure mask a primary backfill failure", async () => {
    const disconnect = vi.fn().mockRejectedValue(new Error("disconnect failure"));
    const run = vi.fn().mockRejectedValue(new BackfillFailure("CHAIN_ID_MISMATCH", "preflight"));
    const previousExitCode = process.exitCode;
    process.exitCode = undefined;
    try {
      await expect(
        runBackfillCli(
          parseBackfillArgs(["--from-block", "10", "--to-block", "10"]),
          {} as never,
          { $disconnect: disconnect } as never,
          run,
        ),
      ).resolves.toBeUndefined();
      expect(disconnect).toHaveBeenCalledTimes(1);
      expect(process.exitCode).toBe(1);
    } finally {
      process.exitCode = previousExitCode;
    }
  });

  it("reports a disconnect failure after an otherwise successful CLI invocation", async () => {
    const disconnect = vi.fn().mockRejectedValue(new Error("disconnect failure"));
    const previousExitCode = process.exitCode;
    process.exitCode = undefined;
    try {
      await runBackfillCli(
        parseBackfillArgs(["--from-block", "10", "--to-block", "10"]),
        {} as never,
        { $disconnect: disconnect } as never,
        vi.fn().mockResolvedValue(undefined),
      );
      expect(disconnect).toHaveBeenCalledTimes(1);
      expect(process.exitCode).toBe(1);
    } finally {
      process.exitCode = previousExitCode;
    }
  });

  it("does not disconnect an injected Prisma client from runBackfill", async () => {
    const disconnect = vi.fn().mockResolvedValue(undefined);
    await expect(
      runBackfill(parseBackfillArgs(["--from-block", "10", "--to-block", "81"]), {
        prisma: { $disconnect: disconnect },
        rpc: { attempts: 0, ...confirmedRangeRpc("0x64") },
        client: {},
        log: vi.fn(),
      } as never),
    ).rejects.toMatchObject({ code: "RANGE_NOT_CONFIRMED", stage: "range_finality" });
    expect(disconnect).not.toHaveBeenCalled();
  });

  it("disconnects exactly once after a normal CLI-owned run", async () => {
    const disconnect = vi.fn().mockResolvedValue(undefined);
    await runBackfillCli(
      parseBackfillArgs(["--from-block", "10", "--to-block", "10"]),
      {} as never,
      { $disconnect: disconnect } as never,
      vi.fn().mockResolvedValue(undefined),
    );
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it("includes reviewed finality policy version and depth in processing identity", () => {
    const baseline = processingFingerprint();
    expect(MP003A_PROCESSING.finalityPolicy).toBe(
      robinhoodChainIngestionConfirmationPolicy.version,
    );
    expect(
      processingFingerprint({
        version: robinhoodChainIngestionConfirmationPolicy.version,
        confirmationDepth: robinhoodChainIngestionConfirmationPolicy.confirmationDepth + 1n,
      }),
    ).not.toBe(baseline);
    expect(
      processingFingerprint({
        version: "robinhood-confirmation-depth-2",
        confirmationDepth: robinhoodChainIngestionConfirmationPolicy.confirmationDepth,
      }),
    ).not.toBe(baseline);
  });

  it("separates Pons adapter and MP-003A pipeline versions in processing identity", () => {
    const baseline = processingFingerprint();
    const sourceAdapterChanged = processingFingerprint(undefined, {
      sourceAdapterVersion: "pons-v2-source-adapter-next",
    });
    const pipelineChanged = processingFingerprint(undefined, {
      ingestionPipelineVersion: "mp-003a-pipeline-next",
    });

    expect(sourceAdapterChanged).not.toBe(baseline);
    expect(pipelineChanged).not.toBe(baseline);
    expect(processingFingerprint()).toBe(baseline);
    expect(
      streamKey({
        sourceDeploymentId: "pons-v2-source-adapter-next",
        processingIdentityId: sourceAdapterChanged,
        fromBlock: 10n,
        toBlock: 10n,
      }),
    ).not.toBe(
      streamKey({
        sourceDeploymentId: ponsV2Deployment.adapterVersion,
        processingIdentityId: baseline,
        fromBlock: 10n,
        toBlock: 10n,
      }),
    );
  });

  it("rejects a canonical header returned for a different requested block height", async () => {
    const { rpc } = provenanceRpc([
      { number: "0xb", hash: `0x${"a".repeat(64)}` },
      { number: "0xb", hash: `0x${"a".repeat(64)}` },
    ]);
    await expect(assertCanonical(rpc, 10n, `0x${"a".repeat(64)}`)).rejects.toMatchObject({
      code: "RPC_LOG_PROVENANCE_INCOMPLETE",
      stage: "canonical_header",
      retryable: false,
    });
  });

  it("keeps a valid conflicting canonical header distinct from malformed provenance", async () => {
    await expect(
      assertCanonical(
        provenanceRpc([{ number: "0xa", hash: `0x${"b".repeat(64)}` }]).rpc,
        10n,
        `0x${"a".repeat(64)}`,
      ),
    ).rejects.toMatchObject({
      code: "CANONICALITY_MISMATCH",
      stage: "canonicality",
    });
  });

  it("accepts only an exact 32-byte hexadecimal canonical header hash", async () => {
    const validHash = `0x${"a".repeat(64)}`;
    await expect(
      assertCanonical(provenanceRpc([{ number: "0xa", hash: validHash }]).rpc, 10n),
    ).resolves.toBe(validHash);
    await expect(
      assertCanonical(
        provenanceRpc([{ number: "0xa", hash: `0x${validHash.slice(2).toUpperCase()}` }]).rpc,
        10n,
      ),
    ).resolves.toBe(validHash);

    for (const hash of [
      "0x01",
      `0x${"a".repeat(62)}`,
      `0x${"a".repeat(66)}`,
      `0x${"g".repeat(64)}`,
    ]) {
      await expect(
        assertCanonical(
          provenanceRpc([
            { number: "0xa", hash },
            { number: "0xa", hash },
          ]).rpc,
          10n,
        ),
      ).rejects.toMatchObject({
        code: "RPC_LOG_PROVENANCE_INCOMPLETE",
        stage: "canonical_header",
      });
    }
  });

  it("rejects an earlier conflicting log hash even when a later same-block log is canonical", async () => {
    const canonicalHash = eventLog.blockHash;
    await expect(
      canonicalHeadersForLogs(
        provenanceRpc([{ number: "0xa", hash: canonicalHash }]).rpc,
        [
          { ...eventLog, logIndex: 1, blockHash: `0x${"d".repeat(64)}` as `0x${string}` },
          { ...eventLog, logIndex: 2, blockHash: canonicalHash },
        ],
        10n,
        canonicalHash,
      ),
    ).rejects.toMatchObject({ code: "CANONICALITY_MISMATCH", stage: "log_canonicality" });
  });

  it("validates raw canonical headers before library formatting", async () => {
    const validHash = `0x${"a".repeat(64)}`;
    await expect(
      assertCanonical(
        provenanceRpc([{ number: "0xa", hash: validHash, timestamp: "not-a-quantity" }]).rpc,
        10n,
      ),
    ).resolves.toBe(validHash);

    for (const raw of [null, {}, { number: "0xa" }]) {
      await expect(assertCanonical(provenanceRpc([raw, raw]).rpc, 10n)).rejects.toMatchObject({
        code: "RPC_LOG_PROVENANCE_INCOMPLETE",
        stage: "canonical_header",
        retryable: false,
      });
    }

    for (const number of ["0xzz", "10", "0x", "0x8000000000000000"]) {
      await expect(
        assertCanonical(
          provenanceRpc([
            { number, hash: validHash },
            { number, hash: validHash },
          ]).rpc,
          10n,
        ),
      ).rejects.toMatchObject({
        code: "RPC_LOG_PROVENANCE_INCOMPLETE",
        stage: "canonical_header",
      });
    }

    const { rpc, request } = provenanceRpc([
      { number: "0xzz", hash: validHash },
      { number: "0xa", hash: validHash },
    ]);
    await expect(assertCanonical(rpc, 10n)).resolves.toBe(validHash);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("rejects a reviewed anchor whose log hash differs from reviewed canonical evidence", () => {
    const reviewedHash = ponsV2Deployment.knownLaunch.blockHash;
    const knownAnchor = {
      ...eventLog,
      blockNumber: ponsV2Deployment.knownLaunch.blockNumber,
      blockHash: reviewedHash,
      transactionHash: ponsV2Deployment.knownLaunch.transactionHash,
      logIndex: ponsV2Deployment.knownLaunch.logIndex,
    };
    expect(() =>
      assertReviewedAnchor(
        reviewedArchiveAnchor(
          [{ ...knownAnchor, blockHash: `0x${"d".repeat(64)}` as `0x${string}` }],
          ponsV2Deployment.knownLaunch,
        ),
        reviewedHash,
        reviewedHash,
      ),
    ).toThrow("CANONICALITY_MISMATCH");
    expect(() =>
      assertReviewedAnchor(
        reviewedArchiveAnchor([knownAnchor], ponsV2Deployment.knownLaunch),
        reviewedHash,
        reviewedHash,
      ),
    ).not.toThrow();
  });

  it("retries a missing reviewed archive anchor before accepting the exact response", async () => {
    const anchor = {
      ...eventLog,
      blockNumber: ponsV2Deployment.knownLaunch.blockNumber,
      blockHash: ponsV2Deployment.knownLaunch.blockHash,
      transactionHash: ponsV2Deployment.knownLaunch.transactionHash,
      logIndex: ponsV2Deployment.knownLaunch.logIndex,
    };
    const { rpc, request } = provenanceRpc([[], [rawLog(anchor)]]);

    await expect(
      fetchValidatedLogs(rpc, anchor.blockNumber, anchor.blockNumber, (candidate) => {
        reviewedArchiveAnchor(candidate, ponsV2Deployment.knownLaunch);
      }),
    ).resolves.toEqual([anchor]);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("exhausts a missing reviewed archive anchor as provenance without persistence", async () => {
    const blockNumber = ponsV2Deployment.knownLaunch.blockNumber;
    const nonAnchorLogs = [
      {
        ...eventLog,
        blockNumber,
        blockHash: ponsV2Deployment.knownLaunch.blockHash,
        transactionHash: `0x${"e".repeat(64)}` as `0x${string}`,
        logIndex: ponsV2Deployment.knownLaunch.logIndex,
      },
      {
        ...eventLog,
        blockNumber,
        blockHash: ponsV2Deployment.knownLaunch.blockHash,
        transactionHash: ponsV2Deployment.knownLaunch.transactionHash,
        logIndex: ponsV2Deployment.knownLaunch.logIndex + 1,
      },
    ];
    const { rpc, request } = provenanceRpc([
      nonAnchorLogs.map((log) => rawLog(log)),
      nonAnchorLogs.map((log) => rawLog(log)),
    ]);
    const persist = vi.fn();

    await expect(
      (async () => {
        const logs = await fetchValidatedLogs(rpc, blockNumber, blockNumber, (candidate) => {
          reviewedArchiveAnchor(candidate, ponsV2Deployment.knownLaunch);
        });
        await persist(logs);
      })(),
    ).rejects.toMatchObject({
      code: "RPC_LOG_PROVENANCE_INCOMPLETE",
      stage: "archive_anchor",
      retryable: false,
    });
    expect(request).toHaveBeenCalledTimes(2);
    expect(persist).not.toHaveBeenCalled();
  });

  it("rejects immutable deployment descriptor conflicts and accepts exact replay", async () => {
    const expected = {
      chainId: 4663,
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
    expect(() => assertImmutableSourceDeployment(expected, expected)).not.toThrow();
    for (const conflictingDescriptor of [
      { protocol: "other" },
      { generation: "other" },
      { descriptorVersion: "other" },
      { runtimeHash: `0x${"f".repeat(64)}` },
      { runtimeHashAlgorithm: "other" },
      { runtimeVerifiedBlock: expected.runtimeVerifiedBlock + 1n },
      { runtimeVerifiedHash: `0x${"e".repeat(64)}` },
      { proxyImplementation: "0x1111111111111111111111111111111111111111" },
      { deploymentProvenance: "different reviewed source" },
      { deploymentReviewedAt: new Date("2026-09-22T00:00:00.000Z") },
    ]) {
      expect(() =>
        assertImmutableSourceDeployment({ ...expected, ...conflictingDescriptor }, expected),
      ).toThrow("SOURCE_DEPLOYMENT_CONFLICT");
    }
  });

  it("uses reviewed deployment provenance rather than SourceDeployment insertion time", () => {
    const descriptor = sourceDeploymentDescriptor();

    expect(descriptor).toMatchObject({
      descriptorVersion: ponsV2Deployment.adapterVersion,
      deploymentProvenance: ponsV2Deployment.deploymentProvenance,
      deploymentSourceCommit: ponsV2Deployment.candidateSourceCommit,
      deploymentReviewedAt: new Date(ponsV2Deployment.deploymentProvenanceReviewedAt),
    });
    expect(descriptor).not.toHaveProperty("createdAt");
  });

  it("creates SourceDeployment with exact reviewed provenance", async () => {
    const sourceDeployment = {
      upsert: vi.fn().mockImplementation(({ create }: { create: Record<string, unknown> }) => ({
        id: "deployment-id",
        ...create,
      })),
    };
    const abiFragmentSet = {
      upsert: vi.fn().mockImplementation(({ create }: { create: Record<string, unknown> }) => ({
        id: "abi-id",
        ...create,
      })),
    };
    const processingIdentity = {
      upsert: vi.fn().mockImplementation(({ create }: { create: Record<string, unknown> }) => ({
        id: "identity-id",
        ...create,
      })),
    };
    const ingestionRun = {
      create: vi.fn().mockRejectedValue(new Error("expected setup stop")),
      update: vi.fn(),
    };

    await runBackfill(parseBackfillArgs(["--from-block", "10", "--to-block", "10"]), {
      prisma: transactionPrisma({
        sourceDeployment,
        abiFragmentSet,
        processingIdentity,
        ingestionRun,
      }),
      rpc: liveDeadline,
      log: vi.fn(),
    } as never).catch(() => undefined);

    expect(sourceDeployment.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          deploymentProvenance: ponsV2Deployment.deploymentProvenance,
          deploymentSourceCommit: ponsV2Deployment.candidateSourceCommit,
          deploymentReviewedAt: new Date(ponsV2Deployment.deploymentProvenanceReviewedAt),
        }),
      }),
    );
    expect(processingIdentity.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ adapterVersion: MP003A_PROCESSING.adapterVersion }),
      }),
    );
  });

  it("keeps launch facts linked to SourceDeployment without duplicating deployment provenance", async () => {
    const factCreate = vi.fn();
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
        if (strings.join("").includes("SELECT COUNT")) return [{ records: 0n, bytes: 0n }];
        return [
          {
            id: values[0],
            chainId: values[1],
            blockNumber: values[2],
            blockHash: values[3],
            transactionHash: values[4],
            logIndex: values[5],
            emitterAddress: values[6],
            topicsJson: values[7],
            data: values[8],
            contentHash: values[9],
            canonicalStatus: values[10],
          },
        ];
      }),
      canonicalBlockEvidence: { upsert: vi.fn() },
      rawLogEvidence: { findUnique: vi.fn().mockResolvedValue(null) },
      processingOutcome: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: "outcome-id" }),
      },
      asset: {
        upsert: vi.fn().mockImplementation(({ create }: { create: Record<string, unknown> }) => ({
          id: `asset-${String(create.tokenAddress)}`,
          ...create,
        })),
      },
      ponsV2LaunchFact: { create: factCreate },
    };
    const transaction = vi.fn(async (callback: (value: typeof tx) => Promise<unknown>) =>
      callback(tx),
    );

    await commitBatch(
      { prisma: { $transaction: transaction }, rpc: liveDeadline } as never,
      {
        streamId: "stream-id",
        runId: "run-id",
        model: {
          sourceDeployment: { id: "deployment-id" },
          processingIdentity: { id: "identity-id" },
        },
        fromBlock: eventLog.blockNumber,
        toBlock: eventLog.blockNumber,
        toHash: eventLog.blockHash,
        canonicalBlocks: new Map([[eventLog.blockNumber, eventLog.blockHash]]),
        dispositions: [
          {
            kind: "verified",
            log: eventLog,
            launch: {
              token: "0x2222222222222222222222222222222222222222",
              curve: "0x3333333333333333333333333333333333333333",
              deployer: "0x4444444444444444444444444444444444444444",
              pairToken: "0x5555555555555555555555555555555555555555",
              launchConfigId: 1n,
              graduationThreshold: 2n,
            },
          },
        ],
        quarantineBytes: 1_024,
      } as never,
    );

    const fact = factCreate.mock.calls[0]?.[0].data as Record<string, unknown>;
    expect(fact).toMatchObject({
      sourceDeploymentId: "deployment-id",
      adapterVersion: ponsV2Deployment.adapterVersion,
      derivationVersion: MP003A_PROCESSING.derivationSchema,
    });
    expect(fact).not.toHaveProperty("deploymentProvenance");
    expect(fact).not.toHaveProperty("deploymentSourceCommit");
    expect(fact).not.toHaveProperty("deploymentReviewedAt");
  });

  it("persists the exact canonical MP-003A ABI fragment payload and rejects layout conflicts", () => {
    const exact = abiFragmentSetRecord();
    expect(() => assertImmutableAbiFragmentSet(exact, exact)).not.toThrow();

    const parsed = JSON.parse(ponsV2AbiFragmentPayload) as Array<Record<string, unknown>>;
    expect(parsed).toHaveLength(5);
    expect(parsed.map((fragment) => fragment.name).sort()).toEqual([
      "TokenLaunched",
      "getLaunchedToken",
      "getReserves",
      "pairToken",
      "token",
    ]);
    const event = parsed.find(
      (fragment) => fragment.type === "event" && fragment.name === "TokenLaunched",
    );
    expect(event).toMatchObject({ type: "event", name: "TokenLaunched" });
    expect(
      (event?.inputs as Array<Record<string, unknown>>).map((input) => [
        input.name,
        input.type,
        input.indexed === true,
      ]),
    ).toEqual([
      ["token", "address", true],
      ["curve", "address", true],
      ["deployer", "address", true],
      ["pairToken", "address", false],
      ["launchConfigId", "uint256", false],
      ["graduationThreshold", "uint256", false],
    ]);
    expect(parsed).toContainEqual(
      expect.objectContaining({
        type: "function",
        name: "getReserves",
        outputs: [
          expect.objectContaining({ name: "quoteReserve", type: "uint256" }),
          expect.objectContaining({ name: "tokenReserve", type: "uint256" }),
        ],
      }),
    );

    const indexedEvent = canonicalAbiFragmentPayload([
      "event TokenLaunched(address indexed token, address indexed curve, address indexed deployer, address pairToken, uint256 launchConfigId, uint256 graduationThreshold)",
    ]);
    const unindexedEvent = canonicalAbiFragmentPayload([
      "event TokenLaunched(address token, address indexed curve, address indexed deployer, address pairToken, uint256 launchConfigId, uint256 graduationThreshold)",
    ]);
    const changedEventType = canonicalAbiFragmentPayload([
      "event TokenLaunched(address indexed token, address indexed curve, address indexed deployer, address pairToken, uint128 launchConfigId, uint256 graduationThreshold)",
    ]);
    const reserveReturns = canonicalAbiFragmentPayload([
      "function getReserves() view returns (uint256 quoteReserve, uint256 tokenReserve)",
    ]);
    const changedReserveReturns = canonicalAbiFragmentPayload([
      "function getReserves() view returns (uint256 tokenReserve, uint256 quoteReserve)",
    ]);
    const canonicalOrder = canonicalAbiFragmentPayload([
      "function token() view returns (address)",
      "function pairToken() view returns (address)",
    ]);
    const reorderedFormatting = canonicalAbiFragmentPayload([
      "function pairToken() view returns(address)",
      "function token() view returns ( address )",
    ]);

    expect(unindexedEvent).not.toBe(indexedEvent);
    expect(changedEventType).not.toBe(indexedEvent);
    expect(changedReserveReturns).not.toBe(reserveReturns);
    expect(reorderedFormatting).toBe(canonicalOrder);
    expect(() =>
      assertImmutableAbiFragmentSet({ ...exact, signatures: unindexedEvent }, exact),
    ).toThrow("ABI_FRAGMENT_SET_CONFLICT");
    expect(() =>
      assertImmutableAbiFragmentSet({ ...exact, signatures: changedReserveReturns }, exact),
    ).toThrow("ABI_FRAGMENT_SET_CONFLICT");
  });

  it("applies deployment descriptor conflict rejection before dependent startup persistence", async () => {
    const sourceDeployment = {
      upsert: vi
        .fn()
        .mockResolvedValue(sourceDeploymentRecord({ runtimeHash: `0x${"f".repeat(64)}` })),
    };
    const abiFragmentSet = { upsert: vi.fn() };
    await expect(
      runBackfill(parseBackfillArgs(["--from-block", "10", "--to-block", "10"]), {
        prisma: transactionPrisma({ sourceDeployment, abiFragmentSet }),
        rpc: liveDeadline,
        client: {
          getChainId: vi.fn().mockResolvedValue(4663),
          getBlockNumber: vi.fn().mockResolvedValue(100n),
        },
        log: vi.fn(),
      } as never),
    ).rejects.toMatchObject({ code: "SOURCE_DEPLOYMENT_CONFLICT", stage: "source_deployment" });
    expect(abiFragmentSet.upsert).not.toHaveBeenCalled();
  });

  it("classifies bounded wrapped deterministic viem and adapter failures without provider text", () => {
    const cases = [
      [
        namedError(
          "ContractFunctionExecutionError",
          namedError("Error", new ProofFailure("CONTRACT_STATE_MISMATCH", "factory_state")),
        ),
        "CONTRACT_STATE_MISMATCH",
        "factory_state",
      ],
      [
        namedError("ContractFunctionExecutionError", namedError("AbiDecodingError")),
        "ABI_DECODE_FAILED",
        "adapter",
      ],
      [
        namedError(
          "ContractFunctionExecutionError",
          new BackfillFailure("RPC_RATE_LIMITED", "rpc", true),
        ),
        "RPC_RATE_LIMITED",
        "rpc",
      ],
    ] as const;
    for (const [error, code, stage] of cases) {
      const failure = classifyRunFailure(error);
      expect(failure).toMatchObject({ code, stage });
      expect(failure.message).not.toContain("provider details");
    }
    const cyclic = namedError("Error");
    Object.assign(cyclic, { cause: cyclic });
    expect(classifyRunFailure(cyclic)).toMatchObject({ code: "INTERNAL_FAILURE" });
  });

  it("classifies an initial persistence failure without creating a run or leaking error text", async () => {
    const secret = "postgresql://private-user:private-password@example.invalid/private";
    const persistenceError = Object.assign(new Error(secret), {
      name: "PrismaClientKnownRequestError",
      code: "P1001",
    });
    const sourceDeployment = { upsert: vi.fn().mockRejectedValue(persistenceError) };
    const ingestionRun = { create: vi.fn() };
    const events: Record<string, unknown>[] = [];

    await expect(
      runBackfill(parseBackfillArgs(["--from-block", "10", "--to-block", "10"]), {
        prisma: transactionPrisma({ sourceDeployment, ingestionRun }),
        rpc: liveDeadline,
        client: {
          getChainId: vi.fn().mockResolvedValue(4663),
          getBlockNumber: vi.fn().mockResolvedValue(100n),
        },
        log: (event: Record<string, unknown>) => events.push(event),
      } as never),
    ).rejects.toMatchObject({
      code: "PERSISTENCE_STARTUP_FAILED",
      stage: "persistence_startup",
    });

    expect(ingestionRun.create).not.toHaveBeenCalled();
    expect(events).toEqual([
      expect.objectContaining({
        code: "PERSISTENCE_STARTUP_FAILED",
        stage: "persistence_startup",
        errorClass: "PrismaClientKnownRequestError",
        libraryCode: "P1001",
      }),
    ]);
    expect(JSON.stringify(events)).not.toContain(secret);
  });

  it("classifies database package import failures narrowly without leaking configuration", () => {
    const secret = "postgresql://private-user:private-password@example.invalid/private";
    const missingConfiguration = new Error("DATABASE_URL is required to create the Prisma Client");
    const initializationFailure = Object.assign(new Error(secret), {
      name: "PrismaClientInitializationError",
      code: "P1012",
    });
    const unexpectedImportDefect = new Error(secret);

    const cases = [
      [missingConfiguration, "CONFIG_INVALID", "database_configuration"],
      [initializationFailure, "PERSISTENCE_STARTUP_FAILED", "persistence_startup"],
      [unexpectedImportDefect, "INTERNAL_FAILURE", "run"],
    ] as const;
    for (const [error, code, stage] of cases) {
      const failure = classifyDatabaseImportFailure(error);
      expect(failure).toMatchObject({ code, stage });
      expect(
        JSON.stringify({ failure, diagnostic: sanitizedFailureDiagnostic(error) }),
      ).not.toContain(secret);
    }
  });

  it("exports every MP-003A Prisma delegate through the indexer runtime package path", async () => {
    const originalDatabaseUrl = process.env.DATABASE_URL;
    process.env.DATABASE_URL = "postgresql://probe:probe@127.0.0.1:1/probe";
    try {
      const { prisma } = await import("@market-pigeon/db");
      const delegateNames = [
        "sourceDeployment",
        "abiFragmentSet",
        "processingIdentity",
        "ingestionRun",
        "checkpointStream",
        "canonicalBlockEvidence",
        "rawLogEvidence",
        "processingOutcome",
        "ingestionRunQuarantine",
        "asset",
        "ponsV2LaunchFact",
      ] as const;

      expect(
        Object.fromEntries(delegateNames.map((name) => [name, Boolean(prisma[name])])),
      ).toEqual(Object.fromEntries(delegateNames.map((name) => [name, true])));
      await prisma.$disconnect();
    } finally {
      if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = originalDatabaseUrl;
    }
  });

  it("attaches the complete safe ingestion identity to start, checkpoint, and terminal events", () => {
    const events: Record<string, unknown>[] = [];
    const emit = runLogger(
      { log: (event: Record<string, unknown>) => events.push(event) } as never,
      parseBackfillArgs(["--from-block", "10", "--to-block", "10", "--provider-alias", "archive"]),
      "run-id",
      {
        sourceDeployment: { id: "deployment-id" },
        processingIdentity: { id: "identity-id" },
      } as never,
    );
    emit({ event: "run_start", code: "OK", stage: "run_start", retryable: false });
    emit({ event: "checkpoint_commit", code: "OK", stage: "checkpoint_commit", retryable: false });
    emit({
      event: "run_finish",
      code: "RUN_DEADLINE_EXCEEDED",
      stage: "persistence_deadline",
      retryable: false,
    });
    for (const event of events) {
      expect(event).toMatchObject({
        runId: "run-id",
        chainId: 4663,
        sourceDeploymentId: "deployment-id",
        processingIdentityId: "identity-id",
        adapterVersion: MP003A_PROCESSING.adapterVersion,
        verificationPolicy: MP003A_PROCESSING.verificationPolicy,
        providerAlias: "archive",
      });
    }
  });

  it("releases an active writer claim before a finite stream can be rerun", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });

    await expect(
      releaseStreamClaim(
        {
          prisma: transactionPrisma({ checkpointStream: { updateMany } }),
          rpc: liveDeadline,
        } as never,
        "stream-id",
        "run-id",
      ),
    ).resolves.toBeUndefined();

    expect(updateMany).toHaveBeenCalledWith({
      where: { id: "stream-id", writerRunId: "run-id", status: "active" },
      data: { writerRunId: null, leaseExpiresAt: null },
    });
  });

  it("durably blocks a canonicality-failed stream only while this run owns a live statement-time lease", async () => {
    const execute = vi.fn().mockResolvedValue(1);

    await expect(
      blockStream(
        { prisma: transactionPrisma({ $executeRaw: execute }), rpc: liveDeadline } as never,
        "stream-id",
        "run-id",
      ),
    ).resolves.toBeUndefined();

    expect(execute.mock.calls[1]?.[0]?.join("")).toContain("SET status = 'blocked'");
    expect(execute.mock.calls[1]?.[0]?.join("?")).toContain(
      'WHERE id = ? AND "writerRunId" = ? AND "leaseExpiresAt" > clock_timestamp()',
    );
    expect(execute.mock.calls[1]?.slice(1)).toEqual(["stream-id", "run-id"]);
  });

  it("rejects a canonicality block when statement-time lease evaluation observes expiry", async () => {
    const transactionStartedAt = 1_000;
    const statementExecutedAt = 2_000;
    const leaseExpiresAt = 1_500;
    let blocked = false;
    const execute = vi.fn((strings: TemplateStringsArray) => {
      const sql = strings.join("");
      if (!sql.includes("SET status = 'blocked'")) return 1;
      if (!sql.includes('"leaseExpiresAt" > clock_timestamp()')) return 1;
      if (leaseExpiresAt > statementExecutedAt) {
        blocked = true;
        return 1;
      }
      return 0;
    });
    expect(transactionStartedAt).toBeLessThan(leaseExpiresAt);
    expect(leaseExpiresAt).toBeLessThan(statementExecutedAt);

    await expect(
      blockStream(
        { prisma: transactionPrisma({ $executeRaw: execute }), rpc: liveDeadline } as never,
        "stream-id",
        "run-id",
      ),
    ).rejects.toMatchObject({ code: "CHECKPOINT_CLAIM_LOST", stage: "stream_block" });

    // A statement delayed past expiry affects zero rows rather than blocking the stream.
    expect(execute.mock.calls[1]?.[0]?.join("?")).toContain(
      'WHERE id = ? AND "writerRunId" = ? AND "leaseExpiresAt" > clock_timestamp()',
    );
    expect(execute.mock.calls[1]?.slice(1)).toEqual(["stream-id", "run-id"]);
    expect(blocked).toBe(false);
  });

  it("never blocks a claim owned by another writer", async () => {
    const otherRunId = "other-run-id";
    let blocked = false;
    const execute = vi.fn((strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join("");
      if (!sql.includes("SET status = 'blocked'")) return 1;
      if (values[0] === "stream-id" && values[1] === otherRunId) {
        blocked = true;
        return 1;
      }
      return 0;
    });

    await expect(
      blockStream(
        { prisma: transactionPrisma({ $executeRaw: execute }), rpc: liveDeadline } as never,
        "stream-id",
        "run-id",
      ),
    ).rejects.toMatchObject({ code: "CHECKPOINT_CLAIM_LOST", stage: "stream_block" });

    expect(execute.mock.calls[1]?.slice(1)).toEqual(["stream-id", "run-id"]);
    expect(blocked).toBe(false);
  });

  it("persists a failed run after conditional claim cleanup reports ownership loss", async () => {
    const args = parseBackfillArgs(["--from-block", "10", "--to-block", "10"]);
    const stream = {
      id: "stream-id",
      streamKey: streamKey({
        sourceDeploymentId: "deployment-id",
        processingIdentityId: "identity-id",
        fromBlock: 10n,
        toBlock: 10n,
      }),
      sourceDeploymentId: "deployment-id",
      processingIdentityId: "identity-id",
      mode: "backfill",
      fromBlock: 10n,
      toBlock: 10n,
      highestCommittedBlock: null,
      highestCommittedHash: null,
      inProgressBlockNumber: null,
      inProgressBlockHash: null,
      inProgressLogIndex: null,
      inProgressRemainderJson: null,
    };
    const runCreate = vi.fn();
    const runUpdate = vi.fn();
    const release = vi.fn().mockResolvedValue({ count: 0 });
    const prisma = transactionPrisma({
      sourceDeployment: { upsert: vi.fn().mockResolvedValue(sourceDeploymentRecord()) },
      abiFragmentSet: { upsert: vi.fn().mockResolvedValue(abiFragmentSetRecord()) },
      processingIdentity: {
        upsert: vi.fn().mockImplementation(({ create }: { create: Record<string, unknown> }) => ({
          id: "identity-id",
          ...create,
        })),
      },
      ingestionRun: { create: runCreate, update: runUpdate },
      checkpointStream: { upsert: vi.fn().mockResolvedValue(stream), updateMany: release },
      $queryRaw: vi.fn().mockResolvedValue([stream]),
    });

    await expect(
      runBackfill(args, {
        prisma,
        rpc: {
          ...liveDeadline,
          setBeforeRequest: vi.fn(),
          request: vi.fn(async (method: string) => {
            if (method === "eth_chainId") return "0x1237";
            if (method === "eth_blockNumber") return "0x64";
            throw new ProofFailure("CHAIN_ID_MISMATCH", "preflight");
          }),
        },
        client: {
          getChainId: vi.fn().mockResolvedValue(4663),
          getBlockNumber: vi.fn().mockResolvedValue(100n),
        },
        log: vi.fn(),
      } as never),
    ).rejects.toMatchObject({ code: "CHAIN_ID_MISMATCH", stage: "preflight" });

    expect(release).toHaveBeenCalledWith({
      where: {
        id: "stream-id",
        writerRunId: expect.any(String),
        status: "active",
      },
      data: { writerRunId: null, leaseExpiresAt: null },
    });
    expect(runUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "failed", terminalCode: "CHAIN_ID_MISMATCH" }),
      }),
    );
    expect(runUpdate.mock.calls[0]?.[0].where.id).toBe(runCreate.mock.calls[0]?.[0].data.id);
  });

  it("records canonicality claim loss when the conditional stream block affects no rows", async () => {
    const args = parseBackfillArgs(["--from-block", "10", "--to-block", "10"]);
    const stream = {
      id: "stream-id",
      streamKey: streamKey({
        sourceDeploymentId: "deployment-id",
        processingIdentityId: "identity-id",
        fromBlock: 10n,
        toBlock: 10n,
      }),
      sourceDeploymentId: "deployment-id",
      processingIdentityId: "identity-id",
      mode: "backfill",
      fromBlock: 10n,
      toBlock: 10n,
      highestCommittedBlock: null,
      highestCommittedHash: null,
      inProgressBlockNumber: null,
      inProgressBlockHash: null,
      inProgressLogIndex: null,
      inProgressRemainderJson: null,
    };
    const runCreate = vi.fn();
    const runUpdate = vi.fn();
    const execute = vi.fn(async (strings: TemplateStringsArray) =>
      strings.join("").includes('UPDATE "CheckpointStream"') ? 0 : 1,
    );
    const prisma = transactionPrisma({
      $executeRaw: execute,
      sourceDeployment: { upsert: vi.fn().mockResolvedValue(sourceDeploymentRecord()) },
      abiFragmentSet: { upsert: vi.fn().mockResolvedValue(abiFragmentSetRecord()) },
      processingIdentity: {
        upsert: vi.fn().mockImplementation(({ create }: { create: Record<string, unknown> }) => ({
          id: "identity-id",
          ...create,
        })),
      },
      ingestionRun: { create: runCreate, update: runUpdate },
      checkpointStream: { upsert: vi.fn().mockResolvedValue(stream) },
      $queryRaw: vi.fn().mockResolvedValue([stream]),
    });

    await expect(
      runBackfill(args, {
        prisma,
        rpc: {
          ...liveDeadline,
          setBeforeRequest: vi.fn(),
          request: vi.fn(async (method: string) => {
            if (method === "eth_chainId") return "0x1237";
            if (method === "eth_blockNumber") return "0x64";
            return {
              number: `0x${ponsV2Deployment.knownLaunch.blockNumber.toString(16)}`,
              hash: `0x${"d".repeat(64)}`,
            };
          }),
        },
        client: {
          getChainId: vi.fn().mockResolvedValue(4663),
          getBlockNumber: vi.fn().mockResolvedValue(100n),
        },
        log: vi.fn(),
      } as never),
    ).rejects.toMatchObject({ code: "CHECKPOINT_CLAIM_LOST", stage: "canonicality_block" });

    expect(
      execute.mock.calls.some(([strings]) => strings.join("").includes("status = 'blocked'")),
    ).toBe(true);
    expect(runUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "failed", terminalCode: "CHECKPOINT_CLAIM_LOST" }),
      }),
    );
    expect(runUpdate.mock.calls[0]?.[0].where.id).toBe(runCreate.mock.calls[0]?.[0].data.id);
  });

  it("uses the terminal reserve to atomically block and fail after canonicality is detected at work expiry", async () => {
    const args = parseBackfillArgs(["--from-block", "10", "--to-block", "10"]);
    const stream = {
      id: "stream-id",
      streamKey: streamKey({
        sourceDeploymentId: "deployment-id",
        processingIdentityId: "identity-id",
        fromBlock: 10n,
        toBlock: 10n,
      }),
      sourceDeploymentId: "deployment-id",
      processingIdentityId: "identity-id",
      mode: "backfill",
      fromBlock: 10n,
      toBlock: 10n,
      highestCommittedBlock: null,
      highestCommittedHash: null,
      inProgressBlockNumber: null,
      inProgressBlockHash: null,
      inProgressLogIndex: null,
      inProgressRemainderJson: null,
    };
    let workRemaining = 10_000;
    const runCreate = vi.fn();
    const runUpdate = vi.fn();
    const execute = vi.fn().mockResolvedValue(1);
    const prisma = transactionPrisma({
      $executeRaw: execute,
      sourceDeployment: { upsert: vi.fn().mockResolvedValue(sourceDeploymentRecord()) },
      abiFragmentSet: { upsert: vi.fn().mockResolvedValue(abiFragmentSetRecord()) },
      processingIdentity: {
        upsert: vi.fn().mockImplementation(({ create }: { create: Record<string, unknown> }) => ({
          id: "identity-id",
          ...create,
        })),
      },
      ingestionRun: { create: runCreate, update: runUpdate },
      checkpointStream: { upsert: vi.fn().mockResolvedValue(stream) },
      $queryRaw: vi.fn().mockResolvedValue([stream]),
    });

    await expect(
      runBackfill(args, {
        prisma,
        rpc: {
          ...liveDeadline,
          remainingRuntimeMs: () => workRemaining,
          remainingTerminalPersistenceMs: () => TERMINAL_PERSISTENCE_RESERVE_MS,
          setBeforeRequest: vi.fn(),
          request: vi.fn(async (method: string) => {
            if (method === "eth_chainId") return "0x1237";
            if (method === "eth_blockNumber") return "0x64";
            workRemaining = 0;
            return {
              number: `0x${ponsV2Deployment.knownLaunch.blockNumber.toString(16)}`,
              hash: `0x${"d".repeat(64)}`,
            };
          }),
        },
        client: {
          getChainId: vi.fn().mockResolvedValue(4663),
          getBlockNumber: vi.fn().mockResolvedValue(100n),
        },
        log: vi.fn(),
      } as never),
    ).rejects.toMatchObject({ code: "CANONICALITY_MISMATCH" });

    expect(
      execute.mock.calls.some(([strings]) => strings.join("").includes("status = 'blocked'")),
    ).toBe(true);
    expect(runUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "failed", terminalCode: "CANONICALITY_MISMATCH" }),
      }),
    );
    expect(prisma.$transaction.mock.calls.at(-1)?.[1]).toEqual({
      maxWait: MAX_PERSISTENCE_POOL_WAIT_MS,
      timeout: TERMINAL_PERSISTENCE_RESERVE_MS - MAX_PERSISTENCE_POOL_WAIT_MS,
    });
  });

  it("releases, rather than blocks, a stream after malformed canonical-header provenance", async () => {
    const args = parseBackfillArgs(["--from-block", "10", "--to-block", "10"]);
    const stream = {
      id: "stream-id",
      streamKey: streamKey({
        sourceDeploymentId: "deployment-id",
        processingIdentityId: "identity-id",
        fromBlock: 10n,
        toBlock: 10n,
      }),
      sourceDeploymentId: "deployment-id",
      processingIdentityId: "identity-id",
      mode: "backfill",
      fromBlock: 10n,
      toBlock: 10n,
      highestCommittedBlock: null,
      highestCommittedHash: null,
      inProgressBlockNumber: null,
      inProgressBlockHash: null,
      inProgressLogIndex: null,
      inProgressRemainderJson: null,
    };
    const runCreate = vi.fn();
    const runUpdate = vi.fn();
    const release = vi.fn().mockResolvedValue({ count: 1 });
    const execute = vi.fn().mockResolvedValue(1);
    const prisma = transactionPrisma({
      $executeRaw: execute,
      sourceDeployment: { upsert: vi.fn().mockResolvedValue(sourceDeploymentRecord()) },
      abiFragmentSet: { upsert: vi.fn().mockResolvedValue(abiFragmentSetRecord()) },
      processingIdentity: {
        upsert: vi.fn().mockImplementation(({ create }: { create: Record<string, unknown> }) => ({
          id: "identity-id",
          ...create,
        })),
      },
      ingestionRun: { create: runCreate, update: runUpdate },
      checkpointStream: { upsert: vi.fn().mockResolvedValue(stream), updateMany: release },
      $queryRaw: vi.fn().mockResolvedValue([stream]),
    });

    await expect(
      runBackfill(args, {
        prisma,
        rpc: {
          ...liveDeadline,
          setBeforeRequest: vi.fn(),
          request: vi.fn(async (method: string) => {
            if (method === "eth_chainId") return "0x1237";
            if (method === "eth_blockNumber") return "0x64";
            return { number: "0xzz", hash: eventLog.blockHash };
          }),
        },
        client: {
          getChainId: vi.fn().mockResolvedValue(4663),
          getBlockNumber: vi.fn().mockResolvedValue(100n),
        },
        log: vi.fn(),
      } as never),
    ).rejects.toMatchObject({
      code: "RPC_LOG_PROVENANCE_INCOMPLETE",
      stage: "canonical_header",
    });

    expect(release).toHaveBeenCalledWith({
      where: { id: "stream-id", writerRunId: expect.any(String), status: "active" },
      data: { writerRunId: null, leaseExpiresAt: null },
    });
    expect(
      execute.mock.calls.some(([strings]) => strings.join("").includes("status = 'blocked'")),
    ).toBe(false);
    expect(runUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "failed",
          terminalCode: "RPC_LOG_PROVENANCE_INCOMPLETE",
        }),
      }),
    );
    expect(runUpdate.mock.calls[0]?.[0].where.id).toBe(runCreate.mock.calls[0]?.[0].data.id);
  });

  it("reserves bounded terminal persistence after the work deadline and cleanup loss", async () => {
    const args = parseBackfillArgs(["--from-block", "10", "--to-block", "10"]);
    const stream = {
      id: "stream-id",
      streamKey: streamKey({
        sourceDeploymentId: "deployment-id",
        processingIdentityId: "identity-id",
        fromBlock: 10n,
        toBlock: 10n,
      }),
      sourceDeploymentId: "deployment-id",
      processingIdentityId: "identity-id",
      mode: "backfill",
      fromBlock: 10n,
      toBlock: 10n,
      highestCommittedBlock: null,
      highestCommittedHash: null,
      inProgressBlockNumber: null,
      inProgressBlockHash: null,
      inProgressLogIndex: null,
      inProgressRemainderJson: null,
    };
    let workRemaining = 10_000;
    const runCreate = vi.fn();
    const runUpdate = vi.fn();
    const prisma = transactionPrisma({
      sourceDeployment: { upsert: vi.fn().mockResolvedValue(sourceDeploymentRecord()) },
      abiFragmentSet: { upsert: vi.fn().mockResolvedValue(abiFragmentSetRecord()) },
      processingIdentity: {
        upsert: vi.fn().mockImplementation(({ create }: { create: Record<string, unknown> }) => ({
          id: "identity-id",
          ...create,
        })),
      },
      ingestionRun: { create: runCreate, update: runUpdate },
      checkpointStream: { upsert: vi.fn().mockResolvedValue(stream) },
      $queryRaw: vi.fn().mockResolvedValue([stream]),
    });

    await expect(
      runBackfill(args, {
        prisma,
        rpc: {
          attempts: 0,
          remainingRuntimeMs: () => workRemaining,
          remainingTerminalPersistenceMs: () => TERMINAL_PERSISTENCE_RESERVE_MS,
          setBeforeRequest: vi.fn(),
          retryProvenanceOperation: async <T>(operation: () => Promise<T>): Promise<T> =>
            operation(),
          request: vi.fn().mockImplementation((method: string) => {
            if (method === "eth_chainId") return "0x1237";
            if (method === "eth_blockNumber") return "0x64";
            workRemaining = 0;
            throw new BackfillFailure("RUN_DEADLINE_EXCEEDED", "rpc_deadline");
          }),
        },
        client: {
          getChainId: vi.fn().mockResolvedValue(4663),
          getBlockNumber: vi.fn().mockResolvedValue(100n),
        },
        log: vi.fn(),
      } as never),
    ).rejects.toMatchObject({ code: "RUN_DEADLINE_EXCEEDED", stage: "rpc_deadline" });

    expect(runUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "failed", terminalCode: "RUN_DEADLINE_EXCEEDED" }),
      }),
    );
    expect(prisma.$transaction.mock.calls.at(-1)?.[1]).toEqual({
      maxWait: MAX_PERSISTENCE_POOL_WAIT_MS,
      timeout: TERMINAL_PERSISTENCE_RESERVE_MS - MAX_PERSISTENCE_POOL_WAIT_MS,
    });
  });

  it("accepts exact replayed immutable raw evidence and rejects every material mismatch", async () => {
    const expected = {
      chainId: 4663,
      blockNumber: 10n,
      blockHash: `0x${"a".repeat(64)}`,
      transactionHash: `0x${"b".repeat(64)}`,
      logIndex: 1,
      emitterAddress: "0x1111111111111111111111111111111111111111",
      topicsJson: '["0xaaa"]',
      data: "0x12",
      contentHash: "content-hash",
      canonicalStatus: "canonical_at_verification" as const,
    };
    const exact = { ...expected, id: "raw-id" };
    const exactStore = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      rawLogEvidence: { findUnique: vi.fn().mockResolvedValue(exact) },
    };

    await expect(persistImmutableRawEvidence(exactStore, expected)).resolves.toEqual(exact);

    for (const mismatch of [
      { blockNumber: 11n },
      { emitterAddress: "0x2222222222222222222222222222222222222222" },
      { topicsJson: '["0xbbb"]' },
      { data: "0x34" },
      { contentHash: "other-content-hash" },
      { canonicalStatus: "orphaned" },
    ]) {
      const store = {
        $queryRaw: vi.fn().mockResolvedValue([]),
        rawLogEvidence: { findUnique: vi.fn().mockResolvedValue({ ...exact, ...mismatch }) },
      };
      await expect(persistImmutableRawEvidence(store, expected)).rejects.toMatchObject({
        code: "RAW_EVIDENCE_CONFLICT",
      });
    }
  });

  it("persists byte-equivalent hexadecimal logs as one immutable raw-evidence payload", async () => {
    const [lower] = validateLogProvenance(
      [
        {
          ...eventLog,
          data: "0xabcd",
          topics: [`0x${"ab".repeat(32)}`],
        },
      ],
      10n,
      10n,
    );
    const [upper] = validateLogProvenance(
      [
        {
          ...eventLog,
          data: "0xABCD",
          topics: [`0x${"AB".repeat(32)}`],
        },
      ],
      10n,
      10n,
    );
    const rawData = (log: CompleteLog) => ({
      chainId: 4663,
      blockNumber: log.blockNumber,
      blockHash: log.blockHash,
      transactionHash: log.transactionHash,
      logIndex: log.logIndex,
      emitterAddress: log.address,
      topicsJson: JSON.stringify(log.topics),
      data: log.data,
      contentHash: stableFingerprint({
        address: log.address,
        data: log.data,
        topics: log.topics.join(","),
        blockNumber: log.blockNumber.toString(10),
      }),
      canonicalStatus: "canonical_at_verification" as const,
    });
    const expected = rawData(lower!);
    const store = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      rawLogEvidence: { findUnique: vi.fn().mockResolvedValue({ ...expected, id: "raw-id" }) },
    };

    await expect(persistImmutableRawEvidence(store, rawData(upper!))).resolves.toMatchObject({
      id: "raw-id",
    });
  });

  it("reuses immutable raw evidence across descriptor identities while creating one outcome per processing identity", async () => {
    let raw:
      | {
          id: string;
          chainId: number;
          blockNumber: bigint;
          blockHash: string;
          transactionHash: string;
          logIndex: number;
          emitterAddress: string;
          topicsJson: string;
          data: string;
          contentHash: string;
          canonicalStatus: string;
        }
      | undefined;
    const outcomes = new Map<string, Record<string, unknown>>();
    const admissions = new Map<string, { quarantineBytes: number }>();
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
        const sql = strings.join("");
        if (sql.includes("SELECT COUNT")) return [{ records: 0n, bytes: 0n }];
        if (!raw) {
          raw = {
            id: "raw-id",
            chainId: values[1] as number,
            blockNumber: values[2] as bigint,
            blockHash: values[3] as string,
            transactionHash: values[4] as string,
            logIndex: values[5] as number,
            emitterAddress: values[6] as string,
            topicsJson: values[7] as string,
            data: values[8] as string,
            contentHash: values[9] as string,
            canonicalStatus: values[10] as string,
          };
          return [raw];
        }
        return [];
      }),
      canonicalBlockEvidence: { upsert: vi.fn() },
      rawLogEvidence: { findUnique: vi.fn().mockImplementation(async () => raw ?? null) },
      processingOutcome: {
        findUnique: vi
          .fn()
          .mockImplementation(
            async ({
              where,
            }: {
              where: Record<string, { rawLogEvidenceId: string; processingIdentityId: string }>;
            }) => {
              const key = where.rawLogEvidenceId_processingIdentityId;
              return outcomes.get(`${key.rawLogEvidenceId}:${key.processingIdentityId}`) ?? null;
            },
          ),
        create: vi
          .fn()
          .mockImplementation(
            async ({
              data,
            }: {
              data: { rawLogEvidenceId: string; processingIdentityId: string };
            }) => {
              const outcome = { id: `outcome-${data.processingIdentityId}`, ...data };
              outcomes.set(`${data.rawLogEvidenceId}:${data.processingIdentityId}`, outcome);
              return outcome;
            },
          ),
      },
      ingestionRunQuarantine: {
        findUnique: vi
          .fn()
          .mockImplementation(
            async ({
              where,
            }: {
              where: Record<string, { ingestionRunId: string; processingOutcomeId: string }>;
            }) => {
              const key = where.ingestionRunId_processingOutcomeId;
              return admissions.get(`${key.ingestionRunId}:${key.processingOutcomeId}`) ?? null;
            },
          ),
        create: vi.fn().mockImplementation(
          async ({
            data,
          }: {
            data: {
              ingestionRunId: string;
              processingOutcomeId: string;
              quarantineBytes: number;
            };
          }) => {
            admissions.set(`${data.ingestionRunId}:${data.processingOutcomeId}`, {
              quarantineBytes: data.quarantineBytes,
            });
          },
        ),
      },
    };
    const transaction = vi.fn(async (callback: (value: typeof tx) => Promise<unknown>) =>
      callback(tx),
    );
    const batch = (sourceDeploymentId: string, processingIdentityId: string, runId: string) =>
      commitBatch(
        { prisma: { $transaction: transaction }, rpc: liveDeadline } as never,
        {
          streamId: `stream-${processingIdentityId}`,
          runId,
          model: {
            sourceDeployment: { id: sourceDeploymentId },
            processingIdentity: { id: processingIdentityId },
          },
          fromBlock: 10n,
          toBlock: 10n,
          toHash: eventLog.blockHash,
          canonicalBlocks: new Map([[10n, eventLog.blockHash]]),
          dispositions: [
            { kind: "quarantined", code: "ABI_DECODE_FAILED", stage: "decode", log: eventLog },
          ],
          quarantineBytes: 1_024,
        } as never,
      );

    const previousProcessingIdentity = processingFingerprint();
    const sourceAdapterChangedProcessingIdentity = processingFingerprint(undefined, {
      sourceAdapterVersion: "pons-v2-source-adapter-next",
    });
    await expect(
      batch(`deployment-${ponsV2Deployment.adapterVersion}`, previousProcessingIdentity, "run-v1"),
    ).resolves.toBeDefined();
    await expect(
      batch(
        "deployment-pons-v2-source-adapter-next",
        sourceAdapterChangedProcessingIdentity,
        "run-v2",
      ),
    ).resolves.toBeDefined();
    await expect(
      batch(
        "deployment-pons-v2-source-adapter-next",
        sourceAdapterChangedProcessingIdentity,
        "run-v2",
      ),
    ).resolves.toBeDefined();

    expect(raw).toMatchObject({ id: "raw-id", blockHash: eventLog.blockHash });
    expect(outcomes.size).toBe(2);
    expect(admissions.size).toBe(2);
    expect(tx.processingOutcome.create).toHaveBeenCalledTimes(2);
    expect(tx.ingestionRunQuarantine.create).toHaveBeenCalledTimes(2);
  });

  it.each([
    {
      name: "quarantined then verified",
      persisted: {
        id: "outcome-id",
        disposition: "quarantined",
        quarantineCode: "ABI_DECODE_FAILED",
        quarantineJson: "{}",
      },
      proposed: "verified",
    },
    {
      name: "verified then quarantined",
      persisted: {
        id: "outcome-id",
        disposition: "verified",
        quarantineCode: null,
        quarantineJson: null,
      },
      proposed: "quarantined",
    },
  ])(
    "rejects contradictory immutable processing disposition: $name",
    async ({ persisted, proposed }) => {
      const asset = vi.fn();
      const outcomeCreate = vi.fn();
      const factCreate = vi.fn();
      const exactRaw = (values: unknown[]) => ({
        id: "raw-id",
        chainId: values[1],
        blockNumber: values[2],
        blockHash: values[3],
        transactionHash: values[4],
        logIndex: values[5],
        emitterAddress: values[6],
        topicsJson: values[7],
        data: values[8],
        contentHash: values[9],
        canonicalStatus: values[10],
      });
      const tx = {
        $executeRaw: vi.fn().mockResolvedValue(1),
        $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) =>
          strings[0].includes("SELECT") ? [{ records: 0n, bytes: 0n }] : [exactRaw(values)],
        ),
        rawLogEvidence: { findUnique: vi.fn().mockResolvedValue(null) },
        processingOutcome: {
          findUnique: vi.fn().mockResolvedValue(persisted),
          create: outcomeCreate,
        },
        canonicalBlockEvidence: { upsert: vi.fn() },
        checkpointStream: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
        asset: { upsert: asset },
        ponsV2LaunchFact: { findUnique: vi.fn(), create: factCreate },
      };
      const transaction = vi.fn(async (callback: (value: typeof tx) => Promise<unknown>) =>
        callback(tx),
      );
      const disposition =
        proposed === "quarantined"
          ? {
              kind: "quarantined" as const,
              log: eventLog,
              code: "ABI_DECODE_FAILED",
              stage: "decode",
            }
          : {
              kind: "verified" as const,
              log: eventLog,
              launch: {
                token: "0x2222222222222222222222222222222222222222",
                curve: "0x3333333333333333333333333333333333333333",
                deployer: "0x4444444444444444444444444444444444444444",
                pairToken: "0x5555555555555555555555555555555555555555",
                launchConfigId: 1n,
                graduationThreshold: 2n,
              },
            };
      await expect(
        commitBatch(
          { prisma: { $transaction: transaction }, rpc: liveDeadline } as never,
          {
            streamId: "stream-id",
            runId: "run-id",
            model: {
              sourceDeployment: { id: "deployment-id" },
              processingIdentity: { id: "identity-id" },
            },
            fromBlock: 10n,
            toBlock: 10n,
            toHash: eventLog.blockHash,
            canonicalBlocks: new Map([[10n, eventLog.blockHash]]),
            dispositions: [disposition],
            quarantineBytes: 1_024,
          } as never,
        ),
      ).rejects.toMatchObject({ code: "PROCESSING_OUTCOME_CONFLICT" });
      expect(outcomeCreate).not.toHaveBeenCalled();
      expect(factCreate).not.toHaveBeenCalled();
      expect(asset).not.toHaveBeenCalled();
    },
  );

  it("enforces quarantine records and bytes cumulatively from durable earlier batches", () => {
    expect(() =>
      assertCumulativeQuarantineBudget({ records: 25, bytes: 0 }, { records: 1, bytes: 1 }),
    ).toThrow("QUARANTINE_LIMIT_EXCEEDED");
    expect(() =>
      assertCumulativeQuarantineBudget({ records: 1, bytes: 16 * 1024 }, { records: 0, bytes: 1 }),
    ).toThrow("QUARANTINE_LIMIT_EXCEEDED");
    expect(() =>
      assertCumulativeQuarantineBudget({ records: 1, bytes: 100 }, { records: 1, bytes: 100 }),
    ).not.toThrow();
  });

  it("scopes durable quarantine totals to the active ingestion run", async () => {
    const query = vi.fn(async (_strings: TemplateStringsArray, ...values: unknown[]) => {
      const runId = values[0];
      return runId === "current-run" ? [{ records: 2n, bytes: 48n }] : [{ records: 0n, bytes: 0n }];
    });
    await expect(
      persistedQuarantineTotals({ $queryRaw: query } as never, "current-run"),
    ).resolves.toEqual({ records: 2, bytes: 48 });
    await expect(
      persistedQuarantineTotals({ $queryRaw: query } as never, "later-run"),
    ).resolves.toEqual({ records: 0, bytes: 0 });

    expect(query.mock.calls[0]?.[0]?.[0]).toContain('FROM "IngestionRunQuarantine"');
    expect(query.mock.calls[0]?.[0]?.[0]).not.toContain('FROM "ProcessingOutcome"');
    expect(query.mock.calls.map((call) => call[1])).toEqual(["current-run", "later-run"]);
  });

  it("persists one immutable admission per run/outcome and rejects byte conflicts", async () => {
    const admissions = new Map<string, { quarantineBytes: number }>();
    const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      admissions.set(`${data.ingestionRunId}:${data.processingOutcomeId}`, {
        quarantineBytes: data.quarantineBytes as number,
      });
    });
    const store = {
      ingestionRunQuarantine: {
        findUnique: vi.fn(
          async ({
            where,
          }: {
            where: Record<string, { ingestionRunId: string; processingOutcomeId: string }>;
          }) => {
            const key = where.ingestionRunId_processingOutcomeId;
            return admissions.get(`${key.ingestionRunId}:${key.processingOutcomeId}`) ?? null;
          },
        ),
        create,
      },
    };
    const runA = { ingestionRunId: "run-a", processingOutcomeId: "outcome-x", quarantineBytes: 48 };

    await persistQuarantineAdmission(store, runA);
    await persistQuarantineAdmission(store, runA);
    await persistQuarantineAdmission(store, { ...runA, ingestionRunId: "run-b" });

    expect(create).toHaveBeenCalledTimes(2);
    expect(admissions).toEqual(
      new Map([
        ["run-a:outcome-x", { quarantineBytes: 48 }],
        ["run-b:outcome-x", { quarantineBytes: 48 }],
      ]),
    );
    await expect(
      persistQuarantineAdmission(store, { ...runA, quarantineBytes: 49 }),
    ).rejects.toMatchObject({
      code: "PROCESSING_OUTCOME_CONFLICT",
      stage: "quarantine_admission",
    });
  });

  it("persists a new quarantine outcome and its active-run admission atomically", async () => {
    const outcomeCreate = vi.fn();
    outcomeCreate.mockResolvedValue({ id: "outcome-id" });
    const admissionCreate = vi.fn();
    const checkpoint = vi.fn().mockResolvedValue({ count: 1 });
    const exactRaw = (values: unknown[]) => ({
      id: "raw-id",
      chainId: values[1],
      blockNumber: values[2],
      blockHash: values[3],
      transactionHash: values[4],
      logIndex: values[5],
      emitterAddress: values[6],
      topicsJson: values[7],
      data: values[8],
      contentHash: values[9],
      canonicalStatus: values[10],
    });
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) =>
        strings[0].includes("SELECT COUNT") ? [{ records: 0n, bytes: 0n }] : [exactRaw(values)],
      ),
      rawLogEvidence: { findUnique: vi.fn().mockResolvedValue(null) },
      processingOutcome: { findUnique: vi.fn().mockResolvedValue(null), create: outcomeCreate },
      ingestionRunQuarantine: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: admissionCreate,
      },
      canonicalBlockEvidence: { upsert: vi.fn() },
      checkpointStream: { updateMany: checkpoint },
    };
    const transaction = vi.fn(async (callback: (value: typeof tx) => Promise<unknown>) =>
      callback(tx),
    );

    await expect(
      commitBatch(
        { prisma: { $transaction: transaction }, rpc: liveDeadline } as never,
        {
          streamId: "stream-id",
          runId: "current-run",
          model: {
            sourceDeployment: { id: "deployment-id" },
            processingIdentity: { id: "identity-id" },
          },
          fromBlock: 10n,
          toBlock: 10n,
          toHash: eventLog.blockHash,
          canonicalBlocks: new Map([[10n, eventLog.blockHash]]),
          dispositions: [
            {
              kind: "quarantined",
              code: "ABI_DECODE_FAILED",
              stage: "decode",
              log: eventLog,
            },
          ],
          quarantineBytes: 1_024,
        } as never,
      ),
    ).resolves.toMatchObject({ highestCommittedBlock: 10n });

    expect(outcomeCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ disposition: "quarantined" }),
    });
    expect(admissionCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        ingestionRunId: "current-run",
        processingOutcomeId: "outcome-id",
      }),
    });
  });

  it.each([
    { records: 25n, bytes: 0n, reason: "records" },
    { records: 1n, bytes: 16n * 1024n, reason: "bytes" },
  ])("rejects a later quarantine batch when durable %s totals are exhausted", async (totals) => {
    const canonical = vi.fn();
    const checkpoint = vi.fn();
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      $queryRaw: vi.fn().mockResolvedValue([totals]),
      rawLogEvidence: { findUnique: vi.fn().mockResolvedValue(null) },
      processingOutcome: { findUnique: vi.fn().mockResolvedValue(null) },
      canonicalBlockEvidence: { upsert: canonical },
      checkpointStream: { updateMany: checkpoint },
    };
    const transaction = vi.fn(async (callback: (value: typeof tx) => Promise<void>) =>
      callback(tx),
    );

    await expect(
      commitBatch(
        {
          prisma: { $transaction: transaction },
          rpc: { remainingRuntimeMs: () => 10_000 },
        } as never,
        {
          streamId: "stream-id",
          runId: "run-id",
          model: {
            sourceDeployment: { id: "deployment-id" },
            processingIdentity: { id: "identity-id" },
          },
          fromBlock: 10n,
          toBlock: 11n,
          toHash: `0x${"a".repeat(64)}`,
          canonicalBlocks: new Map([[11n, `0x${"a".repeat(64)}`]]),
          dispositions: [
            {
              kind: "quarantined",
              code: "ABI_DECODE_FAILED",
              stage: "decode",
              log: {
                address: "0x1111111111111111111111111111111111111111",
                data: "0x12",
                topics: ["0xaaa"],
                blockNumber: 11n,
                blockHash: `0x${"a".repeat(64)}`,
                transactionHash: `0x${"b".repeat(64)}`,
                logIndex: 1,
              },
            },
          ],
          quarantineBytes: 1_024,
        } as never,
      ),
    ).rejects.toMatchObject({ code: "QUARANTINE_LIMIT_EXCEEDED" });
    expect(canonical).not.toHaveBeenCalled();
    expect(checkpoint).not.toHaveBeenCalled();
  });

  it("rolls back a conflicting raw-evidence batch before outcomes or checkpoint advancement", async () => {
    const checkpoint = vi.fn();
    const outcomes = vi.fn();
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ records: 0n, bytes: 0n }])
        .mockResolvedValueOnce([]),
      canonicalBlockEvidence: { upsert: vi.fn() },
      rawLogEvidence: {
        findUnique: vi.fn().mockResolvedValue({
          id: "raw-id",
          chainId: 4663,
          blockNumber: 10n,
          blockHash: `0x${"a".repeat(64)}`,
          transactionHash: `0x${"b".repeat(64)}`,
          logIndex: 1,
          emitterAddress: "0x2222222222222222222222222222222222222222",
          topicsJson: '["0xaaa"]',
          data: "0x12",
          contentHash: "content-hash",
          canonicalStatus: "canonical_at_verification",
        }),
      },
      processingOutcome: { findUnique: vi.fn().mockResolvedValue(null), upsert: outcomes },
      checkpointStream: { updateMany: checkpoint },
    };
    const transaction = vi.fn(async (callback: (value: typeof tx) => Promise<void>) =>
      callback(tx),
    );

    await expect(
      commitBatch(
        {
          prisma: { $transaction: transaction },
          rpc: { remainingRuntimeMs: () => 10_000 },
        } as never,
        {
          streamId: "stream-id",
          runId: "run-id",
          model: {
            sourceDeployment: { id: "deployment-id" },
            processingIdentity: { id: "identity-id" },
          },
          fromBlock: 10n,
          toBlock: 10n,
          toHash: `0x${"a".repeat(64)}`,
          canonicalBlocks: new Map([[10n, `0x${"a".repeat(64)}`]]),
          dispositions: [
            {
              kind: "quarantined",
              code: "ABI_DECODE_FAILED",
              stage: "decode",
              log: {
                address: "0x1111111111111111111111111111111111111111",
                data: "0x12",
                topics: ["0xaaa"],
                blockNumber: 10n,
                blockHash: `0x${"a".repeat(64)}`,
                transactionHash: `0x${"b".repeat(64)}`,
                logIndex: 1,
              },
            },
          ],
          quarantineBytes: 1_024,
        } as never,
      ),
    ).rejects.toMatchObject({ code: "RAW_EVIDENCE_CONFLICT" });
    expect(outcomes).not.toHaveBeenCalled();
    expect(checkpoint).not.toHaveBeenCalled();
  });

  it("does not count an already persisted quarantine again when replaying at the quota", async () => {
    const canonical = vi.fn();
    const checkpoint = vi.fn().mockResolvedValue({ count: 1 });
    const exactRaw = (values: unknown[]) => ({
      id: "raw-id",
      chainId: values[1],
      blockNumber: values[2],
      blockHash: values[3],
      transactionHash: values[4],
      logIndex: values[5],
      emitterAddress: values[6],
      topicsJson: values[7],
      data: values[8],
      contentHash: values[9],
      canonicalStatus: values[10],
    });
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) =>
        strings[0].includes("SELECT") ? [{ records: 25n, bytes: 0n }] : [exactRaw(values)],
      ),
      rawLogEvidence: { findUnique: vi.fn().mockResolvedValue({ id: "raw-id" }) },
      processingOutcome: {
        findUnique: vi.fn().mockResolvedValue({
          id: "outcome-id",
          disposition: "quarantined",
          quarantineCode: "ABI_DECODE_FAILED",
          quarantineJson: '{"code":"ABI_DECODE_FAILED","stage":"decode"}',
        }),
        upsert: vi.fn(),
      },
      ingestionRunQuarantine: {
        findUnique: vi.fn().mockResolvedValue({
          quarantineBytes: Buffer.byteLength('{"code":"ABI_DECODE_FAILED","stage":"decode"}'),
        }),
        create: vi.fn(),
      },
      canonicalBlockEvidence: { upsert: canonical },
      checkpointStream: { updateMany: checkpoint },
    };
    const transaction = vi.fn(async (callback: (value: typeof tx) => Promise<void>) =>
      callback(tx),
    );

    await expect(
      commitBatch(
        {
          prisma: { $transaction: transaction },
          rpc: { remainingRuntimeMs: () => 10_000 },
        } as never,
        {
          streamId: "stream-id",
          runId: "run-id",
          model: {
            sourceDeployment: { id: "deployment-id" },
            processingIdentity: { id: "identity-id" },
          },
          fromBlock: 10n,
          toBlock: 10n,
          toHash: `0x${"a".repeat(64)}`,
          canonicalBlocks: new Map([[10n, `0x${"a".repeat(64)}`]]),
          dispositions: [
            {
              kind: "quarantined",
              code: "ABI_DECODE_FAILED",
              stage: "decode",
              log: {
                address: "0x1111111111111111111111111111111111111111",
                data: "0x12",
                topics: ["0xaaa"],
                blockNumber: 10n,
                blockHash: `0x${"a".repeat(64)}`,
                transactionHash: `0x${"b".repeat(64)}`,
                logIndex: 1,
              },
            },
          ],
          quarantineBytes: 1_024,
        } as never,
      ),
    ).resolves.toMatchObject({
      highestCommittedBlock: 10n,
      highestCommittedHash: `0x${"a".repeat(64)}`,
      inProgressBlockNumber: null,
    });
    expect(canonical).toHaveBeenCalledTimes(1);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(3);
    expect(tx.$executeRaw.mock.calls[2]?.[0]?.join("")).toContain(
      'AND "leaseExpiresAt" > clock_timestamp()',
    );
  });

  it("stops a batch before any persistence after lease renewal reports claim loss", async () => {
    const checkpoint = vi.fn();
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(0),
      checkpointStream: { updateMany: checkpoint },
    };
    const transaction = vi.fn(async (callback: (value: typeof tx) => Promise<void>) =>
      callback(tx),
    );
    await expect(
      commitBatch(
        {
          prisma: { $transaction: transaction },
          rpc: { remainingRuntimeMs: () => 10_000 },
        } as never,
        {
          streamId: "stream-id",
          runId: "run-id",
          model: {
            sourceDeployment: { id: "deployment-id" },
            processingIdentity: { id: "identity-id" },
          },
          fromBlock: 10n,
          toBlock: 10n,
          toHash: `0x${"a".repeat(64)}`,
          canonicalBlocks: new Map(),
          dispositions: [],
          quarantineBytes: 1_024,
        } as never,
      ),
    ).rejects.toMatchObject({ code: "CHECKPOINT_CLAIM_LOST", stage: "checkpoint_commit" });
    expect(checkpoint).not.toHaveBeenCalled();
  });

  it("refuses to overwrite a higher or hash-conflicting checkpoint cursor", async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(0);
    const tx = {
      $executeRaw: execute,
      $queryRaw: vi.fn().mockResolvedValue([{ records: 0n, bytes: 0n }]),
      canonicalBlockEvidence: { upsert: vi.fn() },
    };
    const transaction = vi.fn(async (callback: (value: typeof tx) => Promise<void>) =>
      callback(tx),
    );

    await expect(
      commitBatch(
        {
          prisma: { $transaction: transaction },
          rpc: { remainingRuntimeMs: () => 10_000 },
        } as never,
        {
          streamId: "stream-id",
          runId: "run-id",
          model: {
            sourceDeployment: { id: "deployment-id" },
            processingIdentity: { id: "identity-id" },
          },
          fromBlock: 10n,
          toBlock: 10n,
          toHash: `0x${"a".repeat(64)}`,
          canonicalBlocks: new Map(),
          dispositions: [],
          quarantineBytes: 1_024,
        } as never,
      ),
    ).rejects.toMatchObject({ code: "CHECKPOINT_CLAIM_LOST" });
    expect(execute.mock.calls[2]?.[0]?.join("")).toContain(
      'AND "leaseExpiresAt" > clock_timestamp()',
    );
    expect(execute.mock.calls[2]?.[0]?.join("")).toContain("IS NOT DISTINCT FROM");
  });

  it("rolls back staged batch evidence when the final database-time lease CAS has expired", async () => {
    const committed = { canonical: 0, evidence: 0, outcome: 0, admission: 0, checkpoint: 0 };
    let staged = { canonical: 0, evidence: 0, outcome: 0, admission: 0, checkpoint: 0 };
    const execute = vi.fn(async (strings: TemplateStringsArray) => {
      const sql = strings.join("");
      if (sql.includes('UPDATE "CheckpointStream"') && sql.includes("IS NOT DISTINCT FROM")) {
        staged.checkpoint += 1;
        return 0; // The database-time lease predicate failed after slow writes.
      }
      return 1;
    });
    const tx = {
      $executeRaw: execute,
      $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
        if (strings.join("").includes("SELECT COUNT")) return [{ records: 0n, bytes: 0n }];
        staged.evidence += 1;
        return [
          {
            id: "raw-id",
            chainId: values[1],
            blockNumber: values[2],
            blockHash: values[3],
            transactionHash: values[4],
            logIndex: values[5],
            emitterAddress: values[6],
            topicsJson: values[7],
            data: values[8],
            contentHash: values[9],
            canonicalStatus: values[10],
          },
        ];
      }),
      canonicalBlockEvidence: { upsert: vi.fn(async () => (staged.canonical += 1)) },
      rawLogEvidence: { findUnique: vi.fn().mockResolvedValue(null) },
      processingOutcome: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn(async () => {
          staged.outcome += 1;
          return { id: "outcome-id" };
        }),
      },
      ingestionRunQuarantine: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn(async () => (staged.admission += 1)),
      },
    };
    const transaction = vi.fn(async (callback: (value: typeof tx) => Promise<unknown>) => {
      staged = { canonical: 0, evidence: 0, outcome: 0, admission: 0, checkpoint: 0 };
      try {
        const result = await callback(tx);
        Object.assign(committed, staged);
        return result;
      } catch (error) {
        // Emulate PostgreSQL transaction rollback: staged writes never publish.
        throw error;
      }
    });

    await expect(
      commitBatch(
        { prisma: { $transaction: transaction }, rpc: liveDeadline } as never,
        {
          streamId: "stream-id",
          runId: "run-id",
          model: {
            sourceDeployment: { id: "deployment-id" },
            processingIdentity: { id: "identity-id" },
          },
          fromBlock: 10n,
          toBlock: 10n,
          toHash: eventLog.blockHash,
          canonicalBlocks: new Map([[10n, eventLog.blockHash]]),
          dispositions: [
            { kind: "quarantined", code: "ABI_DECODE_FAILED", stage: "decode", log: eventLog },
          ],
          quarantineBytes: 1_024,
        } as never,
      ),
    ).rejects.toMatchObject({ code: "CHECKPOINT_CLAIM_LOST", stage: "checkpoint_commit" });
    expect(staged).toEqual({ canonical: 1, evidence: 1, outcome: 1, admission: 1, checkpoint: 1 });
    expect(committed).toEqual({
      canonical: 0,
      evidence: 0,
      outcome: 0,
      admission: 0,
      checkpoint: 0,
    });
  });

  it("persists a partial block cursor atomically before the contiguous block checkpoint", async () => {
    const cursorLog = {
      ...eventLog,
      blockHash: `0x${"a".repeat(64)}` as `0x${string}`,
      logIndex: 2,
    };
    const remainderLog = { ...cursorLog, logIndex: 3 };
    const remainderJson = observedRemainder(cursorLog, [remainderLog]);
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      $queryRaw: vi.fn().mockResolvedValue([{ records: 0n, bytes: 0n }]),
      canonicalBlockEvidence: { upsert: vi.fn() },
    };
    const transaction = vi.fn(async (callback: (value: typeof tx) => Promise<unknown>) =>
      callback(tx),
    );
    const state = await commitBatch(
      { prisma: { $transaction: transaction }, rpc: { remainingRuntimeMs: () => 10_000 } } as never,
      {
        streamId: "stream-id",
        runId: "run-id",
        model: {
          sourceDeployment: { id: "deployment-id" },
          processingIdentity: { id: "identity-id" },
        },
        fromBlock: 10n,
        toBlock: 10n,
        toHash: `0x${"a".repeat(64)}`,
        canonicalBlocks: new Map([[10n, `0x${"a".repeat(64)}`]]),
        dispositions: [],
        quarantineBytes: 1_024,
        checkpoint: {
          highestCommittedBlock: null,
          highestCommittedHash: null,
          inProgressBlockNumber: null,
          inProgressBlockHash: null,
          inProgressLogIndex: null,
          inProgressRemainderJson: null,
        },
        completeBlock: false,
        nextLogIndex: 2,
        nextRemainderJson: remainderJson,
      } as never,
    );
    expect(state).toEqual({
      highestCommittedBlock: null,
      highestCommittedHash: null,
      inProgressBlockNumber: 10n,
      inProgressBlockHash: `0x${"a".repeat(64)}`,
      inProgressLogIndex: 2,
      inProgressRemainderJson: remainderJson,
    });
    expect(tx.$executeRaw.mock.calls[2]?.[0]?.join("")).toContain(
      'AND "leaseExpiresAt" > clock_timestamp()',
    );
    const completed = await commitBatch(
      { prisma: { $transaction: transaction }, rpc: { remainingRuntimeMs: () => 10_000 } } as never,
      {
        streamId: "stream-id",
        runId: "run-id",
        model: {
          sourceDeployment: { id: "deployment-id" },
          processingIdentity: { id: "identity-id" },
        },
        fromBlock: 10n,
        toBlock: 10n,
        toHash: `0x${"a".repeat(64)}`,
        canonicalBlocks: new Map([[10n, `0x${"a".repeat(64)}`]]),
        dispositions: [],
        quarantineBytes: 1_024,
        checkpoint: state,
        completeBlock: true,
        nextLogIndex: 3,
      } as never,
    );
    expect(completed).toEqual({
      highestCommittedBlock: 10n,
      highestCommittedHash: `0x${"a".repeat(64)}`,
      inProgressBlockNumber: null,
      inProgressBlockHash: null,
      inProgressLogIndex: null,
      inProgressRemainderJson: null,
    });
  });

  it("does not start batch persistence after the run deadline leaves no commit margin", async () => {
    const transaction = vi.fn();
    await expect(
      commitBatch(
        {
          prisma: { $transaction: transaction },
          rpc: { remainingRuntimeMs: () => 1_000 },
        } as never,
        {
          streamId: "stream-id",
          runId: "run-id",
          model: {
            sourceDeployment: { id: "deployment-id" },
            processingIdentity: { id: "identity-id" },
          },
          fromBlock: 10n,
          toBlock: 10n,
          toHash: `0x${"a".repeat(64)}`,
          canonicalBlocks: new Map(),
          dispositions: [],
          quarantineBytes: 1_024,
        } as never,
      ),
    ).rejects.toMatchObject({ code: "RUN_DEADLINE_EXCEEDED", stage: "persistence_deadline" });
    expect(transaction).not.toHaveBeenCalled();
  });

  it("returns the current checkpoint row from a successful lease claim", async () => {
    const snapshot = {
      id: "stream-id",
      streamKey: streamKey({
        sourceDeploymentId: "deployment-id",
        processingIdentityId: "identity-id",
        fromBlock: 10n,
        toBlock: 10n,
      }),
      sourceDeploymentId: "deployment-id",
      processingIdentityId: "identity-id",
      mode: "backfill",
      fromBlock: 10n,
      toBlock: 10n,
      highestCommittedBlock: 10n,
      highestCommittedHash: `0x${"a".repeat(64)}`,
    };
    const current = {
      ...snapshot,
      highestCommittedBlock: 12n,
      highestCommittedHash: `0x${"b".repeat(64)}`,
    };
    const upsert = vi.fn().mockResolvedValue(snapshot);
    const query = vi.fn().mockResolvedValue([current]);

    await expect(
      claimStream(
        {
          prisma: transactionPrisma({ checkpointStream: { upsert }, $queryRaw: query }),
          rpc: liveDeadline,
        } as never,
        parseBackfillArgs(["--from-block", "10", "--to-block", "10"]),
        {
          sourceDeployment: { id: "deployment-id" },
          processingIdentity: { id: "identity-id" },
        } as never,
        "run-id",
      ),
    ).resolves.toEqual(current);
  });

  it("atomically terminalizes only a displaced running writer during expired-lease takeover", async () => {
    const snapshot = {
      id: "stream-id",
      streamKey: streamKey({
        sourceDeploymentId: "deployment-id",
        processingIdentityId: "identity-id",
        fromBlock: 10n,
        toBlock: 10n,
      }),
      sourceDeploymentId: "deployment-id",
      processingIdentityId: "identity-id",
      mode: "backfill",
      fromBlock: 10n,
      toBlock: 10n,
      writerRunId: "displaced-run-id",
      leaseExpiresAt: new Date(0),
    };
    const current = { ...snapshot, writerRunId: "successor-run-id" };
    const query = vi.fn().mockResolvedValue([current]);

    await expect(
      claimStream(
        {
          prisma: transactionPrisma({
            checkpointStream: { upsert: vi.fn().mockResolvedValue(snapshot) },
            $queryRaw: query,
          }),
          rpc: liveDeadline,
        } as never,
        parseBackfillArgs(["--from-block", "10", "--to-block", "10"]),
        {
          sourceDeployment: { id: "deployment-id" },
          processingIdentity: { id: "identity-id" },
        } as never,
        "successor-run-id",
      ),
    ).resolves.toEqual(current);

    const sql = query.mock.calls[0]?.[0]?.join("?") as string;
    expect(sql).toContain('FROM "CheckpointStream"');
    expect(sql).toContain("FOR UPDATE");
    expect(sql).toContain('UPDATE "IngestionRun" AS run');
    expect(sql).toContain("run.status = 'running'");
    expect(sql).toContain("'CHECKPOINT_CLAIM_LOST'");
    expect(sql).toContain('UPDATE "CheckpointStream" AS checkpoint');
    expect(sql).toContain('"leaseExpiresAt" <= clock_timestamp()');
    expect(sql).toContain('"writerRunId" IS NOT DISTINCT FROM candidate."writerRunId"');
  });

  it("does not start setup, claim, or release persistence after the run deadline margin", async () => {
    const transaction = vi.fn();
    const expired = {
      attempts: 0,
      remainingRuntimeMs: () => 1_000,
      ...confirmedRangeRpc("0x64"),
    };
    const args = parseBackfillArgs(["--from-block", "10", "--to-block", "10"]);
    await expect(
      runBackfill(args, {
        prisma: { $transaction: transaction },
        rpc: expired,
        client: {
          getChainId: vi.fn().mockResolvedValue(4663),
          getBlockNumber: vi.fn().mockResolvedValue(100n),
        },
        log: vi.fn(),
      } as never),
    ).rejects.toMatchObject({ code: "RUN_DEADLINE_EXCEEDED", stage: "persistence_deadline" });
    await expect(
      claimStream(
        { prisma: { $transaction: transaction }, rpc: expired } as never,
        args,
        {
          sourceDeployment: { id: "deployment-id" },
          processingIdentity: { id: "identity-id" },
        } as never,
        "run-id",
      ),
    ).rejects.toMatchObject({ code: "RUN_DEADLINE_EXCEEDED", stage: "persistence_deadline" });
    await expect(
      releaseStreamClaim(
        { prisma: { $transaction: transaction }, rpc: expired } as never,
        "stream-id",
        "run-id",
      ),
    ).rejects.toMatchObject({ code: "RUN_DEADLINE_EXCEEDED", stage: "persistence_deadline" });
    expect(transaction).not.toHaveBeenCalled();
  });

  it("uses each raw log block as its immutable verification snapshot across overlapping ranges", async () => {
    const snapshots: bigint[] = [];
    const verify = vi.fn(async (_client, _log, stateBlockNumber: bigint) => {
      snapshots.push(stateBlockNumber);
      return { stateBlockNumber };
    });

    const first = await processLogs({} as never, [eventLog], verify as never);
    const second = await processLogs({} as never, [eventLog], verify as never);

    expect(snapshots).toEqual([10n, 10n]);
    expect(first).toEqual(second);
    expect(first[0]).toMatchObject({ kind: "verified", launch: { stateBlockNumber: 10n } });
    expect(MP003A_PROCESSING.verificationPolicy).toBe("mp-003a-source-verification-log-block-3");
  });

  it("quarantines only a launch-local missing-code adapter failure", async () => {
    const curveState = vi
      .fn()
      .mockRejectedValue(new ProofFailure("CONTRACT_STATE_MISMATCH", "curve_state"));
    await expect(processLogs({} as never, [eventLog], curveState as never)).resolves.toEqual([
      expect.objectContaining({
        kind: "quarantined",
        code: "CONTRACT_STATE_MISMATCH",
        stage: "curve_state",
      }),
    ]);

    const launchCode = vi
      .fn()
      .mockRejectedValue(new ProofFailure("CONTRACT_CODE_MISSING", "launch_code"));
    await expect(processLogs({} as never, [eventLog], launchCode as never)).resolves.toEqual([
      expect.objectContaining({
        kind: "quarantined",
        code: "CONTRACT_CODE_MISSING",
        stage: "launch_code",
      }),
    ]);

    const factoryCode = vi
      .fn()
      .mockRejectedValue(new ProofFailure("CONTRACT_CODE_MISSING", "factory_code"));
    await expect(processLogs({} as never, [eventLog], factoryCode as never)).rejects.toMatchObject({
      code: "CONTRACT_CODE_MISSING",
      stage: "factory_code",
    });

    const providerFailure = Object.assign(new Error("provider details"), {
      name: "HttpRequestError",
    });
    const providerRead = vi.fn().mockRejectedValue(providerFailure);
    await expect(processLogs({} as never, [eventLog], providerRead as never)).rejects.toBe(
      providerFailure,
    );
  });

  it("does not quarantine or advance for a malformed-provider RPC failure", async () => {
    const malformedProviderFailure = new MalformedProviderResultFailure("eth_call");
    const verify = vi.fn().mockRejectedValue(malformedProviderFailure);
    const checkpoint = vi.fn();

    await expect(
      (async () => {
        const dispositions = await processLogs({} as never, [eventLog], verify as never);
        await checkpoint(dispositions);
      })(),
    ).rejects.toBe(malformedProviderFailure);

    expect(checkpoint).not.toHaveBeenCalled();
    expect(classifyRunFailure(malformedProviderFailure)).toMatchObject({
      code: "RPC_REQUEST_FAILED",
      stage: "rpc",
      retryable: true,
    });
  });

  it("retries a malformed provider launch verification before producing a disposition", async () => {
    const malformedProviderFailure = new MalformedProviderResultFailure("eth_call");
    const verify = vi
      .fn()
      .mockRejectedValueOnce(malformedProviderFailure)
      .mockResolvedValueOnce({ stateBlockNumber: eventLog.blockNumber });
    const retryMalformedProviderResultOperation = vi.fn();
    const retryMalformed = async <T>(operation: () => Promise<T>): Promise<T> => {
      retryMalformedProviderResultOperation();
      try {
        return await operation();
      } catch (error) {
        if (
          !(error instanceof MalformedProviderResultFailure) ||
          (error.method !== "eth_call" && error.method !== "eth_getCode")
        )
          throw error;
        return operation();
      }
    };

    await expect(
      processLogs({} as never, [eventLog], (client, log, stateBlockNumber) =>
        retryMalformed(() => verify(client, log, stateBlockNumber)),
      ),
    ).resolves.toEqual([expect.objectContaining({ kind: "verified" })]);
    expect(retryMalformedProviderResultOperation).toHaveBeenCalledTimes(1);
    expect(verify).toHaveBeenCalledTimes(2);
  });

  it("quarantines bounded malformed raw content and continues with valid launches", async () => {
    const [tooManyTopics] = validateLogProvenance(
      [
        {
          ...eventLog,
          topics: Array.from(
            { length: MP003A_LIMIT_DEFAULTS.maxRawLogTopics + 1 },
            () => eventLog.topics[0]!,
          ),
        },
      ],
      10n,
      10n,
    );
    const [oversizedData] = validateLogProvenance(
      [
        {
          ...eventLog,
          logIndex: 2,
          data: `0x${"ab".repeat(MP003A_LIMIT_DEFAULTS.maxRawLogDataBytes + 1)}`,
        },
      ],
      10n,
      10n,
    );
    const verify = vi.fn().mockResolvedValue({ stateBlockNumber: 10n });
    const verifySource = verifiedSourceDeployment();

    await expect(
      processLogs(
        {} as never,
        [tooManyTopics!, oversizedData!, eventLog],
        verify as never,
        verifySource as never,
      ),
    ).resolves.toEqual([
      expect.objectContaining({
        kind: "quarantined",
        code: "RAW_LOG_CONTENT_INVALID",
        stage: "raw_log",
        log: expect.objectContaining({ rawContentViolation: "topic_count" }),
      }),
      expect.objectContaining({
        kind: "quarantined",
        code: "RAW_LOG_CONTENT_INVALID",
        stage: "raw_log",
        log: expect.objectContaining({ rawContentViolation: "data_size" }),
      }),
      expect.objectContaining({ kind: "verified", log: eventLog }),
    ]);
    expect(verify).toHaveBeenCalledTimes(1);
    expect(verifySource).toHaveBeenCalledTimes(2);
  });

  it("establishes the configured factory emitter before quarantining malformed content", async () => {
    const [correctEmitter] = validateLogProvenance(
      [
        {
          ...eventLog,
          topics: Array.from(
            { length: MP003A_LIMIT_DEFAULTS.maxRawLogTopics + 1 },
            () => eventLog.topics[0]!,
          ),
        },
      ],
      10n,
      10n,
    );
    const [wrongEmitter] = validateLogProvenance(
      [
        {
          ...correctEmitter!,
          address: "0x2222222222222222222222222222222222222222",
          logIndex: 2,
        },
      ],
      10n,
      10n,
    );
    const verify = vi.fn().mockResolvedValue({ stateBlockNumber: 10n });
    const verifySource = vi.fn(async (_client, log: CompleteLog) => {
      assertPonsV2LogEmitter(log.address, log.blockNumber);
    });
    const persistEvidence = vi.fn();
    const advanceCheckpoint = vi.fn();

    await expect(
      processLogs({} as never, [correctEmitter!, eventLog], verify as never, verifySource as never),
    ).resolves.toEqual([
      expect.objectContaining({ kind: "quarantined", code: "RAW_LOG_CONTENT_INVALID" }),
      expect.objectContaining({ kind: "verified", log: eventLog }),
    ]);
    await expect(
      (async () => {
        const dispositions = await processLogs(
          {} as never,
          [wrongEmitter!],
          verify as never,
          verifySource as never,
        );
        await persistEvidence(dispositions);
        await advanceCheckpoint();
      })(),
    ).rejects.toMatchObject({ code: "LOG_EMITTER_MISMATCH", stage: "event_lookup" });
    expect(verify).toHaveBeenCalledTimes(1);
    expect(persistEvidence).not.toHaveBeenCalled();
    expect(advanceCheckpoint).not.toHaveBeenCalled();
  });

  it("does not downgrade a block-scoped factory runtime mismatch into malformed-content quarantine", async () => {
    const [malformed] = validateLogProvenance(
      [
        {
          ...eventLog,
          topics: Array.from(
            { length: MP003A_LIMIT_DEFAULTS.maxRawLogTopics + 1 },
            () => eventLog.topics[0]!,
          ),
        },
      ],
      10n,
      10n,
    );
    const verifySource = vi
      .fn()
      .mockRejectedValue(new ProofFailure("DEPLOYMENT_CODE_MISMATCH", "factory_code"));
    const verify = vi.fn();
    const persistEvidence = vi.fn();
    const advanceCheckpoint = vi.fn();

    await expect(
      (async () => {
        const dispositions = await processLogs(
          {} as never,
          [malformed!],
          verify as never,
          verifySource as never,
        );
        await persistEvidence(dispositions);
        await advanceCheckpoint();
      })(),
    ).rejects.toMatchObject({ code: "DEPLOYMENT_CODE_MISMATCH", stage: "factory_code" });

    expect(verifySource).toHaveBeenCalledWith(expect.anything(), malformed!);
    expect(verify).not.toHaveBeenCalled();
    expect(persistEvidence).not.toHaveBeenCalled();
    expect(advanceCheckpoint).not.toHaveBeenCalled();
  });

  it("accepts representation-only factory-address casing before malformed-content quarantine", async () => {
    const [casedEmitter] = validateLogProvenance(
      [
        {
          ...eventLog,
          address: `0x${ponsV2Deployment.factory.slice(2).toLowerCase()}`,
          topics: Array.from(
            { length: MP003A_LIMIT_DEFAULTS.maxRawLogTopics + 1 },
            () => eventLog.topics[0]!,
          ),
        },
      ],
      10n,
      10n,
    );
    const verifySource = verifiedSourceDeployment();

    await expect(
      processLogs({} as never, [casedEmitter!], undefined, verifySource as never),
    ).resolves.toEqual([
      expect.objectContaining({ kind: "quarantined", code: "RAW_LOG_CONTENT_INVALID" }),
    ]);
  });

  it("applies the existing per-run quarantine budget to every malformed raw event", async () => {
    const malformed = validateLogProvenance(
      [
        {
          ...eventLog,
          logIndex: 1,
          topics: Array.from(
            { length: MP003A_LIMIT_DEFAULTS.maxRawLogTopics + 1 },
            () => eventLog.topics[0]!,
          ),
        },
        {
          ...eventLog,
          logIndex: 2,
          data: `0x${"ab".repeat(MP003A_LIMIT_DEFAULTS.maxRawLogDataBytes + 1)}`,
        },
      ],
      10n,
      10n,
    );
    const dispositions = await processLogs(
      {} as never,
      malformed,
      undefined,
      verifiedSourceDeployment() as never,
    );
    const quarantines = dispositions.filter((disposition) => disposition.kind === "quarantined");

    expect(quarantines).toHaveLength(2);
    expect(() =>
      assertCumulativeQuarantineBudget(
        { records: MP003A_LIMIT_DEFAULTS.maxQuarantines - 1, bytes: 0 },
        { records: quarantines.length, bytes: 1 },
      ),
    ).toThrow("QUARANTINE_LIMIT_EXCEEDED");
  });

  it("persists bounded malformed evidence atomically and replays one quarantine admission", async () => {
    const [malformed] = validateLogProvenance(
      [
        {
          ...eventLog,
          data: `0x${"ab".repeat(MP003A_LIMIT_DEFAULTS.maxRawLogDataBytes + 1)}`,
        },
      ],
      10n,
      10n,
    );
    const [disposition] = await processLogs(
      {} as never,
      [malformed!],
      undefined,
      verifiedSourceDeployment() as never,
    );
    let outcome: Record<string, unknown> | null = null;
    const admissions = new Map<string, { quarantineBytes: number }>();
    const outcomeCreate = vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      outcome = { id: "outcome-id", ...data };
      return outcome;
    });
    const admissionCreate = vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      admissions.set(`${data.ingestionRunId}:${data.processingOutcomeId}`, {
        quarantineBytes: data.quarantineBytes as number,
      });
    });
    const rawRecord = (values: unknown[]) => ({
      id: "raw-id",
      chainId: values[1],
      blockNumber: values[2],
      blockHash: values[3],
      transactionHash: values[4],
      logIndex: values[5],
      emitterAddress: values[6],
      topicsJson: values[7],
      data: values[8],
      contentHash: values[9],
      canonicalStatus: values[10],
    });
    const query = vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      if (strings[0].includes("SELECT COUNT")) {
        return [
          {
            records: BigInt(admissions.size),
            bytes: BigInt(
              [...admissions.values()].reduce((sum, item) => sum + item.quarantineBytes, 0),
            ),
          },
        ];
      }
      return [rawRecord(values)];
    });
    const checkpoint = vi.fn().mockResolvedValue({ count: 1 });
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      $queryRaw: query,
      rawLogEvidence: { findUnique: vi.fn().mockResolvedValue({ id: "raw-id" }) },
      processingOutcome: {
        findUnique: vi.fn(async () => outcome),
        create: outcomeCreate,
      },
      ingestionRunQuarantine: {
        findUnique: vi.fn(async ({ where }: { where: Record<string, Record<string, string>> }) => {
          const key = where.ingestionRunId_processingOutcomeId;
          return admissions.get(`${key.ingestionRunId}:${key.processingOutcomeId}`) ?? null;
        }),
        create: admissionCreate,
      },
      canonicalBlockEvidence: { upsert: vi.fn() },
      checkpointStream: { updateMany: checkpoint },
    };
    const transaction = vi.fn(async (callback: (value: typeof tx) => Promise<unknown>) =>
      callback(tx),
    );
    const input = {
      streamId: "stream-id",
      runId: "run-id",
      model: {
        sourceDeployment: { id: "deployment-id" },
        processingIdentity: { id: "identity-id" },
      },
      fromBlock: 10n,
      toBlock: 10n,
      toHash: eventLog.blockHash,
      canonicalBlocks: new Map([[10n, eventLog.blockHash]]),
      dispositions: [disposition!],
      quarantineBytes: MP003A_LIMIT_DEFAULTS.maxQuarantineBytes,
    };

    await expect(
      commitBatch(
        { prisma: { $transaction: transaction }, rpc: liveDeadline } as never,
        input as never,
      ),
    ).resolves.toMatchObject({ highestCommittedBlock: 10n });
    await expect(
      commitBatch(
        { prisma: { $transaction: transaction }, rpc: liveDeadline } as never,
        input as never,
      ),
    ).resolves.toMatchObject({ highestCommittedBlock: 10n });

    expect(outcomeCreate).toHaveBeenCalledTimes(1);
    expect(admissionCreate).toHaveBeenCalledTimes(1);
    const quarantineJson = outcomeCreate.mock.calls[0]?.[0].data.quarantineJson as string;
    expect(JSON.parse(quarantineJson)).toMatchObject({
      code: "RAW_LOG_CONTENT_INVALID",
      rawContentViolation: "data_size",
      evidence: expect.objectContaining({ transactionHash: eventLog.transactionHash }),
    });
    expect(quarantineJson).not.toContain('"truncated":true');
    const rawInsert = query.mock.calls.find(([strings]) =>
      (strings as TemplateStringsArray)[0].includes('INSERT INTO "RawLogEvidence"'),
    );
    expect(JSON.parse(rawInsert?.slice(1)[7] as string)).toEqual(malformed!.topics);
    expect(rawInsert?.slice(1)[8]).toBe(malformed!.data);
  });

  it("admits only a largest batch with a complete attempt and runtime budget", () => {
    expect(MP003A_LIMIT_DEFAULTS.maxLogsPerCommit).toBe(1);
    expect(MAX_BATCH_ATTEMPT_COST).toBe(36);
    expect(MAX_BATCH_RUNTIME_MS).toBe(132_400);
    expect(MAX_ADMITTED_RUN_ATTEMPT_COST).toBe(80);
    expect(MAX_ADMITTED_RUN_RUNTIME_MS).toBe(293_000);
    expect(MAX_ADMITTED_RUN_RUNTIME_MS + TERMINAL_PERSISTENCE_RESERVE_MS).toBeLessThanOrEqual(
      5 * 60_000,
    );
    expect(() =>
      assertBatchAdmission({
        attempts: 80 - MAX_BATCH_ATTEMPT_COST,
        remainingRuntimeMs: () => MAX_BATCH_RUNTIME_MS,
      } as never),
    ).not.toThrow();
    expect(() =>
      assertBatchAdmission({
        attempts: 81 - MAX_BATCH_ATTEMPT_COST,
        remainingRuntimeMs: () => MAX_BATCH_RUNTIME_MS,
      } as never),
    ).toThrow("RPC_ATTEMPT_LIMIT_EXCEEDED");
    expect(() =>
      assertFinalBatchAdmission({
        remainingRuntimeMs: () =>
          SUCCESSFUL_COMPLETION_RESERVE_MS + FINAL_BATCH_COMMIT_RESERVE_MS + 1_001,
      } as never),
    ).not.toThrow();
    expect(() =>
      assertFinalBatchAdmission({
        remainingRuntimeMs: () =>
          SUCCESSFUL_COMPLETION_RESERVE_MS + FINAL_BATCH_COMMIT_RESERVE_MS + 1_000,
      } as never),
    ).toThrow("RUN_DEADLINE_EXCEEDED");
  });

  it("uses the reserved successful-completion window after a final batch admission", async () => {
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      checkpointStream: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      ingestionRun: { update: vi.fn().mockResolvedValue(undefined) },
    };
    const transaction = vi.fn(
      async (callback: (value: typeof tx) => Promise<void>, _options?: unknown) => callback(tx),
    );
    const rpc = {
      attempts: 7,
      remainingRuntimeMs: () => SUCCESSFUL_COMPLETION_RESERVE_MS,
    };

    assertFinalBatchAdmission({
      remainingRuntimeMs: () =>
        SUCCESSFUL_COMPLETION_RESERVE_MS + FINAL_BATCH_COMMIT_RESERVE_MS + 1_001,
    } as never);
    await completeRun(
      { prisma: { $transaction: transaction }, rpc } as never,
      "stream-id",
      "run-id",
    );

    expect(transaction.mock.calls[0]?.[1]).toEqual({
      maxWait: MAX_PERSISTENCE_POOL_WAIT_MS,
      timeout: SUCCESSFUL_COMPLETION_RESERVE_MS - MAX_PERSISTENCE_POOL_WAIT_MS,
    });
    expect(tx.$executeRaw.mock.calls[0]?.[1]).toBe(
      String(SUCCESSFUL_COMPLETION_RESERVE_MS - MAX_PERSISTENCE_POOL_WAIT_MS),
    );
    expect(tx.ingestionRun.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "completed" }) }),
    );
  });

  it("uses the admitted completion window after stream release consumes part of it", async () => {
    let remainingRuntimeMs = SUCCESSFUL_COMPLETION_RESERVE_MS;
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      checkpointStream: {
        updateMany: vi.fn().mockImplementation(async () => {
          remainingRuntimeMs = 1;
          return { count: 1 };
        }),
      },
      ingestionRun: { update: vi.fn().mockResolvedValue(undefined) },
    };
    const transaction = vi.fn(
      async (callback: (value: typeof tx) => Promise<void>, _options?: unknown) => callback(tx),
    );
    const remaining = vi.fn(() => remainingRuntimeMs);

    await completeRun(
      {
        prisma: { $transaction: transaction },
        rpc: { attempts: 7, remainingRuntimeMs: remaining },
      } as never,
      "stream-id",
      "run-id",
    );

    expect(remaining).toHaveBeenCalledTimes(1);
    expect(transaction.mock.calls[0]?.[1]).toEqual({
      maxWait: MAX_PERSISTENCE_POOL_WAIT_MS,
      timeout: SUCCESSFUL_COMPLETION_RESERVE_MS - MAX_PERSISTENCE_POOL_WAIT_MS,
    });
    expect(tx.ingestionRun.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "completed" }) }),
    );
  });

  it("rejects completion before transaction admission without borrowing the terminal reserve", async () => {
    const transaction = vi.fn();

    await expect(
      completeRun(
        {
          prisma: { $transaction: transaction },
          rpc: {
            attempts: 7,
            remainingRuntimeMs: () => SUCCESSFUL_COMPLETION_RESERVE_MS - 1,
            remainingTerminalPersistenceMs: () => TERMINAL_PERSISTENCE_RESERVE_MS,
          },
        } as never,
        "stream-id",
        "run-id",
      ),
    ).rejects.toMatchObject({ code: "RUN_DEADLINE_EXCEEDED", stage: "completion_deadline" });
    expect(transaction).not.toHaveBeenCalled();
  });

  it("rolls back stream release with run completion when the completion transaction fails", async () => {
    let streamClaimed = true;
    let runCompleted = false;
    const completionFailure = new Error("completion write failed");
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      checkpointStream: {
        updateMany: vi.fn().mockImplementation(async () => {
          streamClaimed = false;
          return { count: 1 };
        }),
      },
      ingestionRun: {
        update: vi.fn().mockImplementation(async () => {
          runCompleted = true;
          throw completionFailure;
        }),
      },
    };
    const transaction = vi.fn(async (callback: (value: typeof tx) => Promise<void>) => {
      const originalStreamClaim = streamClaimed;
      const originalRunStatus = runCompleted;
      try {
        await callback(tx);
      } catch (error) {
        streamClaimed = originalStreamClaim;
        runCompleted = originalRunStatus;
        throw error;
      }
    });

    await expect(
      completeRun(
        {
          prisma: { $transaction: transaction },
          rpc: { attempts: 7, remainingRuntimeMs: () => SUCCESSFUL_COMPLETION_RESERVE_MS },
        } as never,
        "stream-id",
        "run-id",
      ),
    ).rejects.toBe(completionFailure);
    expect(streamClaimed).toBe(true);
    expect(runCompleted).toBe(false);
  });

  it("shares one persistence window between pool acquisition and transaction execution", () => {
    const finalCommitWindow = 24_000;
    expect(persistenceTransactionDeadline(finalCommitWindow)).toEqual({
      maxWait: MAX_PERSISTENCE_POOL_WAIT_MS,
      timeout: finalCommitWindow - MAX_PERSISTENCE_POOL_WAIT_MS,
    });
    expect(
      persistenceTransactionDeadline(finalCommitWindow).maxWait +
        persistenceTransactionDeadline(finalCommitWindow).timeout,
    ).toBe(finalCommitWindow);
    expect(persistenceTransactionDeadline(1_500)).toEqual({ maxWait: 750, timeout: 750 });
  });

  it("gives a final batch its bounded available commit window rather than a fixed one-second timeout", async () => {
    const remainingRuntimeMs = 30_000;
    const expectedCommitWindow = remainingRuntimeMs - SUCCESSFUL_COMPLETION_RESERVE_MS - 1_000;
    const expectedPoolWait = Math.min(
      MAX_PERSISTENCE_POOL_WAIT_MS,
      Math.floor(expectedCommitWindow / 2),
    );
    const expectedExecutionWindow = expectedCommitWindow - expectedPoolWait;
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      $queryRaw: vi.fn().mockResolvedValue([{ records: 0n, bytes: 0n }]),
    };
    const transaction = vi.fn(
      async (callback: (value: typeof tx) => Promise<unknown>, _options?: unknown) => callback(tx),
    );
    const rpc = {
      remainingRuntimeMs: () => remainingRuntimeMs,
      remainingTerminalPersistenceMs: () => TERMINAL_PERSISTENCE_RESERVE_MS,
    };

    expect(finalBatchCommitTimeoutMs(rpc as never)).toBe(expectedCommitWindow);
    expect(finalBatchCommitTimeoutMs(rpc as never)).toBeGreaterThan(FINAL_BATCH_COMMIT_RESERVE_MS);
    await expect(
      commitBatch(
        { prisma: { $transaction: transaction }, rpc } as never,
        {
          streamId: "stream-id",
          runId: "run-id",
          model: {
            sourceDeployment: { id: "deployment-id" },
            processingIdentity: { id: "identity-id" },
          },
          fromBlock: 10n,
          toBlock: 10n,
          toHash: eventLog.blockHash,
          canonicalBlocks: new Map(),
          dispositions: [],
          quarantineBytes: 1_024,
          finalBatch: true,
        } as never,
      ),
    ).resolves.toBeDefined();

    expect(transaction.mock.calls[0]?.[1]).toEqual({
      maxWait: expectedPoolWait,
      timeout: expectedExecutionWindow,
    });
    expect(tx.$executeRaw.mock.calls[0]?.[1]).toBe(String(expectedExecutionWindow));
    expect(rpc.remainingRuntimeMs()).toBe(
      expectedCommitWindow + SUCCESSFUL_COMPLETION_RESERVE_MS + 1_000,
    );
    expect(rpc.remainingTerminalPersistenceMs()).toBe(TERMINAL_PERSISTENCE_RESERVE_MS);

    const ordinaryTx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      $queryRaw: vi.fn().mockResolvedValue([{ records: 0n, bytes: 0n }]),
    };
    const ordinaryTransaction = vi.fn(
      async (callback: (value: typeof ordinaryTx) => Promise<unknown>, _options?: unknown) =>
        callback(ordinaryTx),
    );
    await commitBatch(
      { prisma: { $transaction: ordinaryTransaction }, rpc } as never,
      {
        streamId: "stream-id",
        runId: "run-id",
        model: {
          sourceDeployment: { id: "deployment-id" },
          processingIdentity: { id: "identity-id" },
        },
        fromBlock: 10n,
        toBlock: 10n,
        toHash: eventLog.blockHash,
        canonicalBlocks: new Map(),
        dispositions: [],
        quarantineBytes: 1_024,
      } as never,
    );
    expect(ordinaryTransaction.mock.calls[0]?.[1]).toEqual({
      maxWait: MAX_PERSISTENCE_POOL_WAIT_MS,
      timeout: remainingRuntimeMs - 1_000 - MAX_PERSISTENCE_POOL_WAIT_MS,
    });
  });

  it("rejects an undersized final commit window before checkpoint persistence", async () => {
    const transaction = vi.fn();
    const rpc = {
      remainingRuntimeMs: () =>
        SUCCESSFUL_COMPLETION_RESERVE_MS + FINAL_BATCH_COMMIT_RESERVE_MS + 1_000,
      remainingTerminalPersistenceMs: () => TERMINAL_PERSISTENCE_RESERVE_MS,
    };

    await expect(
      commitBatch(
        { prisma: { $transaction: transaction }, rpc } as never,
        {
          streamId: "stream-id",
          runId: "run-id",
          model: {
            sourceDeployment: { id: "deployment-id" },
            processingIdentity: { id: "identity-id" },
          },
          fromBlock: 10n,
          toBlock: 10n,
          toHash: eventLog.blockHash,
          canonicalBlocks: new Map(),
          dispositions: [],
          quarantineBytes: 1_024,
          finalBatch: true,
        } as never,
      ),
    ).rejects.toMatchObject({ code: "RUN_DEADLINE_EXCEEDED", stage: "final_batch_admission" });

    expect(transaction).not.toHaveBeenCalled();
    expect(rpc.remainingTerminalPersistenceMs()).toBe(TERMINAL_PERSISTENCE_RESERVE_MS);
  });

  it("uses an immutable in-block cursor to complete three valid launches without replaying them", () => {
    const logs = [
      { ...eventLog, logIndex: 1 },
      { ...eventLog, logIndex: 2 },
      { ...eventLog, logIndex: 3 },
    ];

    const first = selectBlockWork(logs, null);
    expect(first).toMatchObject({ complete: false, nextCursor: 1 });
    expect(first.logs.map((log) => log.logIndex)).toEqual([1]);

    const second = selectBlockWork(logs, first.nextCursor);
    expect(second).toMatchObject({ complete: false, nextCursor: 2 });
    expect(second.logs.map((log) => log.logIndex)).toEqual([2]);
    const third = selectBlockWork(logs, second.nextCursor);
    expect(third).toMatchObject({ complete: true, nextCursor: 3 });
    expect(third.logs.map((log) => log.logIndex)).toEqual([3]);
    expect([...first.logs, ...second.logs, ...third.logs].map((log) => log.logIndex)).toEqual([
      1, 2, 3,
    ]);
  });

  it("uses canonical log-index ordering for persisted and replayed partial-block remainder", () => {
    const ordered = [1, 2, 3, 4].map((logIndex) => ({
      ...eventLog,
      logIndex,
      transactionHash: `0x${logIndex.toString(16).padStart(64, "0")}` as `0x${string}`,
    }));
    const outOfOrder = [ordered[3]!, ordered[2]!, ordered[0]!, ordered[1]!];
    const first = selectBlockWork(outOfOrder, null);
    const checkpoint = {
      inProgressBlockNumber: 10n,
      inProgressBlockHash: eventLog.blockHash,
      inProgressLogIndex: first.nextCursor,
    };
    const contract = parseObservedRemainder(observedRemainder(first.logs.at(-1)!, first.remainder));

    expect(first.logs.map((log) => log.logIndex)).toEqual([1]);
    expect(contract?.remainder.map((entry) => entry.logIndex)).toEqual([2, 3, 4]);
    expect(() => validateObservedRemainder(outOfOrder, checkpoint, contract)).not.toThrow();
    expect(() =>
      validateObservedRemainder(
        [ordered[1]!, ordered[3]!, ordered[0]!, ordered[2]!],
        checkpoint,
        contract,
      ),
    ).not.toThrow();
    expect(() =>
      validateObservedRemainder(
        [...ordered, { ...ordered[3]!, logIndex: 5 }],
        checkpoint,
        contract,
      ),
    ).toThrow("RPC_LOG_PROVENANCE_INCOMPLETE");
    expect(() =>
      selectBlockWork(
        [...outOfOrder, { ...ordered[2]!, transactionHash: `0x${"d".repeat(64)}` }],
        null,
      ),
    ).toThrow("RPC_LOG_PROVENANCE_INCOMPLETE");

    const second = selectBlockWork(
      [ordered[2]!, ordered[3]!, ordered[1]!, ordered[0]!],
      first.nextCursor,
    );
    expect(second).toMatchObject({ complete: false, nextCursor: 2 });
    expect(second.logs.map((log) => log.logIndex)).toEqual([2]);
    const third = selectBlockWork(ordered, second.nextCursor);
    expect(third).toMatchObject({ complete: false, nextCursor: 3 });
    expect(third.logs.map((log) => log.logIndex)).toEqual([3]);
    const final = selectBlockWork(ordered, third.nextCursor);
    expect(final).toMatchObject({ complete: true, nextCursor: 4 });
    expect(final.logs.map((log) => log.logIndex)).toEqual([4]);
  });

  it("rejects a newly returned pre-cursor log before suffix processing or checkpoint advance", () => {
    const logs = [1, 3, 4].map((logIndex) => ({
      ...eventLog,
      logIndex,
      transactionHash: `0x${logIndex.toString(16).padStart(64, "0")}` as `0x${string}`,
    }));
    const checkpoint = {
      inProgressBlockNumber: 10n,
      inProgressBlockHash: eventLog.blockHash,
      inProgressLogIndex: 3,
    };
    const committed = logs
      .slice(0, 2)
      .map((log) => parseObservedRemainder(observedRemainder(log, [logs[2]!]))!.cursor);
    const newlyReturned = {
      ...eventLog,
      logIndex: 2,
      transactionHash: `0x${"2".repeat(64)}` as `0x${string}`,
    };
    const processSuffix = vi.fn();
    const advanceCheckpoint = vi.fn();

    expect(() => {
      validateCommittedPrefix([logs[0]!, newlyReturned, logs[1]!, logs[2]!], checkpoint, committed);
      processSuffix();
      advanceCheckpoint();
    }).toThrow("RPC_LOG_PROVENANCE_INCOMPLETE");
    expect(processSuffix).not.toHaveBeenCalled();
    expect(advanceCheckpoint).not.toHaveBeenCalled();
  });

  it("retries an incomplete durable prefix once before accepting the exact response", async () => {
    const logs = [1, 3, 4].map((logIndex) => ({
      ...eventLog,
      logIndex,
      transactionHash: `0x${logIndex.toString(16).padStart(64, "0")}` as `0x${string}`,
    }));
    const checkpoint = {
      inProgressBlockNumber: 10n,
      inProgressBlockHash: eventLog.blockHash,
      inProgressLogIndex: 3,
    };
    const committed = logs
      .slice(0, 2)
      .map((log) => parseObservedRemainder(observedRemainder(log, [logs[2]!]))!.cursor);
    const newlyReturned = {
      ...eventLog,
      logIndex: 2,
      transactionHash: `0x${"2".repeat(64)}` as `0x${string}`,
    };
    const { rpc, request } = provenanceRpc([
      [logs[0]!, newlyReturned, logs[1]!, logs[2]!].map((log) => rawLog(log)),
      logs.map((log) => rawLog(log)),
    ]);

    await expect(
      fetchValidatedLogs(rpc, 10n, 10n, (candidate) =>
        validateCommittedPrefix(candidate, checkpoint, committed),
      ),
    ).resolves.toEqual(logs);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("accepts an exact durable pre-cursor prefix and rejects omitted or conflicting entries", () => {
    const logs = [1, 3, 4].map((logIndex) => ({
      ...eventLog,
      logIndex,
      transactionHash: `0x${logIndex.toString(16).padStart(64, "0")}` as `0x${string}`,
    }));
    const checkpoint = {
      inProgressBlockNumber: 10n,
      inProgressBlockHash: eventLog.blockHash,
      inProgressLogIndex: 3,
    };
    const committed = logs
      .slice(0, 2)
      .map((log) => parseObservedRemainder(observedRemainder(log, [logs[2]!]))!.cursor);

    expect(() => validateCommittedPrefix(logs, checkpoint, committed)).not.toThrow();
    expect(() => validateCommittedPrefix([logs[0]!, logs[2]!], checkpoint, committed)).toThrow(
      "RPC_LOG_PROVENANCE_INCOMPLETE",
    );
    for (const conflicting of [
      { ...logs[0]!, transactionHash: `0x${"d".repeat(64)}` as `0x${string}` },
      { ...logs[0]!, data: "0x34" as `0x${string}` },
      { ...logs[0]!, topics: [`0x${"e".repeat(64)}`] as `0x${string}`[] },
    ]) {
      expect(() =>
        validateCommittedPrefix([conflicting, logs[1]!, logs[2]!], checkpoint, committed),
      ).toThrow("RPC_LOG_PROVENANCE_INCOMPLETE");
    }
  });

  it("accepts representation-only hexadecimal casing in the durable pre-cursor prefix", () => {
    const uppercaseHex = (value: `0x${string}`) =>
      `0x${value.slice(2).toUpperCase()}` as `0x${string}`;
    const logs = [1, 3, 4].map((logIndex) => ({
      ...eventLog,
      logIndex,
      transactionHash: `0x${logIndex.toString(16).padStart(64, "0")}` as `0x${string}`,
    }));
    const checkpoint = {
      inProgressBlockNumber: 10n,
      inProgressBlockHash: eventLog.blockHash,
      inProgressLogIndex: 3,
    };
    const committed = logs
      .slice(0, 2)
      .map((log) => parseObservedRemainder(observedRemainder(log, [logs[2]!]))!.cursor);
    const replay = validateLogProvenance(
      logs.map((log) => ({
        ...log,
        data: uppercaseHex(log.data),
        topics: log.topics.map(uppercaseHex),
        blockHash: uppercaseHex(log.blockHash),
        transactionHash: uppercaseHex(log.transactionHash),
      })),
      10n,
      10n,
    );

    expect(() => validateCommittedPrefix(replay, checkpoint, committed)).not.toThrow();
  });

  it("retains and validates the canonical observed partial-block remainder before final checkpoint advance", () => {
    const logs = [1, 2, 3, 4].map((logIndex) => ({
      ...eventLog,
      logIndex,
      transactionHash: `0x${logIndex.toString(16).padStart(64, "0")}` as `0x${string}`,
    }));
    const first = selectBlockWork(logs, null);
    const checkpoint = {
      inProgressBlockNumber: 10n,
      inProgressBlockHash: eventLog.blockHash,
      inProgressLogIndex: first.nextCursor,
    };
    const persistedRemainder = observedRemainder(first.logs.at(-1)!, first.remainder);
    const contract = parseObservedRemainder(persistedRemainder);

    expect(first.logs.map((log) => log.logIndex)).toEqual([1]);
    expect(first.remainder.map((log) => log.logIndex)).toEqual([2, 3, 4]);
    expect(() => validateObservedRemainder(logs, checkpoint, contract)).not.toThrow();
    const appendedRemainder = parseObservedRemainder(
      observedRemainder(first.logs.at(-1)!, [logs[2]!]),
    );
    const processSuffix = vi.fn();
    const advanceCheckpoint = vi.fn();
    expect(() => {
      validateObservedRemainder(logs, checkpoint, appendedRemainder);
      processSuffix();
      advanceCheckpoint();
    }).toThrow("RPC_LOG_PROVENANCE_INCOMPLETE");
    expect(processSuffix).not.toHaveBeenCalled();
    expect(advanceCheckpoint).not.toHaveBeenCalled();
    expect(() => validateObservedRemainder(logs.slice(0, 2), checkpoint, contract)).toThrow(
      "RPC_LOG_PROVENANCE_INCOMPLETE",
    );
    expect(() => validateObservedRemainder(logs.slice(0, 3), checkpoint, contract)).toThrow(
      "RPC_LOG_PROVENANCE_INCOMPLETE",
    );
    for (const changed of [
      { ...logs[1], transactionHash: `0x${"d".repeat(64)}` as `0x${string}` },
      { ...logs[1], address: "0x2222222222222222222222222222222222222222" as `0x${string}` },
      { ...logs[1], topics: [`0x${"e".repeat(64)}`] as `0x${string}`[] },
      { ...logs[1], data: "0x34" as `0x${string}` },
    ]) {
      expect(() =>
        validateObservedRemainder([logs[0]!, changed, logs[2]!, logs[3]!], checkpoint, contract),
      ).toThrow("RPC_LOG_PROVENANCE_INCOMPLETE");
    }
    expect(() =>
      validateObservedRemainder([logs[0], logs[1], logs[3], logs[2]], checkpoint, contract),
    ).not.toThrow();

    const second = selectBlockWork(logs, first.nextCursor);
    const third = selectBlockWork(logs, second.nextCursor);
    const final = selectBlockWork(logs, third.nextCursor);
    expect(final).toMatchObject({ complete: true, nextCursor: 4 });
    expect(final.logs.map((log) => log.logIndex)).toEqual([4]);
  });

  it("rejects a conflicting persisted cursor before processing its unchanged suffix", () => {
    const logs = [1, 2, 3].map((logIndex) => ({
      ...eventLog,
      logIndex,
      transactionHash: `0x${logIndex.toString(16).padStart(64, "0")}` as `0x${string}`,
    }));
    const first = selectBlockWork(logs, null);
    const checkpoint = {
      inProgressBlockNumber: 10n,
      inProgressBlockHash: eventLog.blockHash,
      inProgressLogIndex: first.nextCursor,
    };
    const contract = parseObservedRemainder(observedRemainder(first.logs.at(-1)!, first.remainder));
    const processSuffix = vi.fn();

    for (const changedCursor of [
      { ...logs[1], transactionHash: `0x${"d".repeat(64)}` as `0x${string}` },
      { ...logs[1], address: "0x2222222222222222222222222222222222222222" as `0x${string}` },
      { ...logs[1], data: "0x34" as `0x${string}` },
      { ...logs[1], topics: [`0x${"b".repeat(64)}`] as `0x${string}`[] },
    ]) {
      expect(() => {
        validateObservedRemainder([logs[0]!, changedCursor, logs[2]!], checkpoint, contract);
        processSuffix();
      }).toThrow("RPC_LOG_PROVENANCE_INCOMPLETE");
    }
    expect(processSuffix).not.toHaveBeenCalled();
  });

  it("accepts byte-equivalent casing for a persisted cursor and observed suffix", () => {
    const uppercaseHex = (value: `0x${string}`) =>
      `0x${value.slice(2).toUpperCase()}` as `0x${string}`;
    const logs = [1, 2, 3].map((logIndex) => ({
      ...eventLog,
      logIndex,
      transactionHash: `0x${logIndex.toString(16).padStart(64, "0")}` as `0x${string}`,
    }));
    const first = selectBlockWork(logs, null);
    const checkpoint = {
      inProgressBlockNumber: 10n,
      inProgressBlockHash: eventLog.blockHash,
      inProgressLogIndex: first.nextCursor,
    };
    const contract = parseObservedRemainder(observedRemainder(first.logs.at(-1)!, first.remainder));
    const replay = validateLogProvenance(
      logs.map((log) => ({
        ...log,
        data: uppercaseHex(log.data),
        topics: log.topics.map(uppercaseHex),
        blockHash: uppercaseHex(log.blockHash),
        transactionHash: uppercaseHex(log.transactionHash),
      })),
      10n,
      10n,
    );

    expect(() => validateObservedRemainder(replay, checkpoint, contract)).not.toThrow();
  });

  it("retries a transient shorter observed-remainder response once and then resumes exact replay", async () => {
    const logs = [1, 2, 3].map((logIndex) => ({ ...eventLog, logIndex }));
    const first = selectBlockWork(logs, null);
    const checkpoint = {
      inProgressBlockNumber: 10n,
      inProgressBlockHash: eventLog.blockHash,
      inProgressLogIndex: first.nextCursor,
    };
    const contract = parseObservedRemainder(observedRemainder(first.logs.at(-1)!, first.remainder));
    const { rpc, request } = provenanceRpc([
      logs.slice(0, 2).map((log) => rawLog(log)),
      logs.map((log) => rawLog(log)),
    ]);
    await expect(
      fetchValidatedLogs(rpc, 10n, 10n, (candidate) =>
        validateObservedRemainder(candidate, checkpoint, contract),
      ),
    ).resolves.toEqual(logs);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("rejects an over-limit log response before verification or persistence", async () => {
    const { rpc, request } = provenanceRpc([
      Array.from({ length: MP003A_LIMIT_DEFAULTS.maxLogs + 1 }, (_, logIndex) => ({
        ...rawLog(eventLog),
        logIndex: `0x${logIndex.toString(16)}`,
      })),
    ]);
    await expect(fetchValidatedLogs(rpc, 10n, 10n)).rejects.toMatchObject({
      code: "RPC_RESPONSE_TOO_LARGE",
      stage: "log_count",
    });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("retries incomplete provenance as one bounded logical log operation", async () => {
    const { rpc, request } = provenanceRpc([
      [rawLog(eventLog, { blockHash: undefined })],
      [rawLog(eventLog)],
    ]);

    await expect(fetchValidatedLogs(rpc, 10n, 10n)).resolves.toEqual([
      expect.objectContaining({ blockHash: eventLog.blockHash }),
    ]);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("retries a valid but wrong TokenLaunched selector before accepting the exact filter", async () => {
    const { rpc, request } = provenanceRpc([
      [rawLog(eventLog, { topics: [`0x${"b".repeat(64)}`] })],
      [rawLog(eventLog)],
    ]);

    await expect(fetchValidatedLogs(rpc, 10n, 10n)).resolves.toEqual([eventLog]);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("accepts TokenLaunched topic0 with representation-only hexadecimal casing", async () => {
    const selector = eventLog.topics[0]!;
    const { rpc } = provenanceRpc([
      [rawLog(eventLog, { topics: [`0x${selector.slice(2).toUpperCase()}`] })],
    ]);

    await expect(fetchValidatedLogs(rpc, 10n, 10n)).resolves.toEqual([eventLog]);
  });

  it.each([
    ["missing", []],
    ["31-byte", [`0x${"a".repeat(62)}`]],
    ["odd-length", ["0x0"]],
    ["non-hex", [`0x${"g".repeat(64)}`]],
  ])("retries malformed %s topic0 only through the provenance boundary", async (_kind, topics) => {
    const malformed = rawLog(eventLog, { topics });
    const { rpc, request } = provenanceRpc([[malformed], [malformed]]);
    const adapter = vi.fn();

    await expect(
      (async () => {
        const logs = await fetchValidatedLogs(rpc, 10n, 10n);
        await processLogs({} as never, logs, adapter as never);
      })(),
    ).rejects.toMatchObject({
      code: "RPC_LOG_PROVENANCE_INCOMPLETE",
      stage: "log_filter",
      retryable: false,
    });
    expect(request).toHaveBeenCalledTimes(2);
    expect(adapter).not.toHaveBeenCalled();
  });

  it("retains the raw-content policy for an exact selector with an oversized secondary topic", async () => {
    const { rpc } = provenanceRpc([
      [rawLog(eventLog, { topics: [eventLog.topics[0], `0x${"a".repeat(66)}`] })],
    ]);

    await expect(fetchValidatedLogs(rpc, 10n, 10n)).resolves.toEqual([
      expect.objectContaining({ rawContentViolation: "topic_size" }),
    ]);
  });

  it("exhausts a valid but wrong TokenLaunched selector as retryable provenance", async () => {
    const wrongSelector = rawLog(eventLog, { topics: [`0x${"b".repeat(64)}`] });
    const { rpc, request } = provenanceRpc([[wrongSelector], [wrongSelector]]);

    await expect(fetchValidatedLogs(rpc, 10n, 10n)).rejects.toMatchObject({
      code: "RPC_LOG_PROVENANCE_INCOMPLETE",
      stage: "log_filter",
      retryable: false,
    });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("exhausts a wrong factory emitter at the filter boundary before adapter work", async () => {
    const { rpc, request } = provenanceRpc([
      [rawLog(eventLog, { address: "0x1111111111111111111111111111111111111111" })],
      [rawLog(eventLog, { address: "0x1111111111111111111111111111111111111111" })],
    ]);
    const adapter = vi.fn();

    await expect(
      (async () => {
        const logs = await fetchValidatedLogs(rpc, 10n, 10n);
        await processLogs({} as never, logs, adapter as never);
      })(),
    ).rejects.toMatchObject({
      code: "RPC_LOG_PROVENANCE_INCOMPLETE",
      stage: "log_filter",
      retryable: false,
    });
    expect(request).toHaveBeenCalledTimes(2);
    expect(adapter).not.toHaveBeenCalled();
  });

  it("does not retry a deterministic provenance failure", async () => {
    const { rpc, request } = provenanceRpc([
      new BackfillFailure("RPC_LOG_PROVENANCE_INCOMPLETE", "log_provenance", false),
    ]);
    await expect(fetchValidatedLogs(rpc, 10n, 10n)).rejects.toMatchObject({
      code: "RPC_LOG_PROVENANCE_INCOMPLETE",
    });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("retries a malformed raw block-number quantity before accepting valid provenance", async () => {
    const { rpc, request } = provenanceRpc([
      [rawLog(eventLog, { blockNumber: "not-a-quantity" })],
      [rawLog(eventLog)],
    ]);

    await expect(fetchValidatedLogs(rpc, 10n, 10n)).resolves.toEqual([eventLog]);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenLastCalledWith("eth_getLogs", [
      expect.objectContaining({
        fromBlock: "0xa",
        toBlock: "0xa",
      }),
    ]);
  });

  it("exhausts malformed raw log-index retries as stable provenance failure", async () => {
    const { rpc, request } = provenanceRpc([
      [rawLog(eventLog, { logIndex: "0xnothex" })],
      [rawLog(eventLog, { logIndex: "0xnothex" })],
    ]);

    await expect(fetchValidatedLogs(rpc, 10n, 10n)).rejects.toMatchObject({
      code: "RPC_LOG_PROVENANCE_INCOMPLETE",
      stage: "log_provenance",
      retryable: false,
    });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("accepts the PostgreSQL INTEGER log-index boundary before persistence", async () => {
    const { rpc, request } = provenanceRpc([
      [rawLog(eventLog, { logIndex: `0x${MAX_PERSISTED_LOG_INDEX.toString(16)}` })],
    ]);

    await expect(fetchValidatedLogs(rpc, 10n, 10n)).resolves.toEqual([
      expect.objectContaining({ logIndex: MAX_PERSISTED_LOG_INDEX }),
    ]);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([2_147_483_648n, BigInt(Number.MAX_SAFE_INTEGER)])(
    "rejects out-of-range raw log index %s through bounded provenance retry before persistence",
    async (logIndex) => {
      const raw = rawLog(eventLog, { logIndex: `0x${logIndex.toString(16)}` });
      const { rpc, request } = provenanceRpc([[raw], [raw]]);
      const persist = vi.fn();

      await expect(
        (async () => {
          const logs = await fetchValidatedLogs(rpc, 10n, 10n);
          await persist(logs);
        })(),
      ).rejects.toMatchObject({
        code: "RPC_LOG_PROVENANCE_INCOMPLETE",
        stage: "log_provenance",
        retryable: false,
      });
      expect(request).toHaveBeenCalledTimes(2);
      expect(persist).not.toHaveBeenCalled();
    },
  );

  it("rejects a raw block number above PostgreSQL BIGINT before persistence", async () => {
    const oversizedBlock = MAX_PERSISTED_BLOCK_NUMBER + 1n;
    const raw = rawLog(eventLog, {
      blockNumber: `0x${oversizedBlock.toString(16)}`,
    });
    const { rpc, request } = provenanceRpc([[raw], [raw]]);
    const persist = vi.fn();

    await expect(
      (async () => {
        const logs = await fetchValidatedLogs(rpc, oversizedBlock, oversizedBlock);
        await persist(logs);
      })(),
    ).rejects.toMatchObject({
      code: "RPC_LOG_PROVENANCE_INCOMPLETE",
      stage: "log_provenance",
      retryable: false,
    });
    expect(request).toHaveBeenCalledTimes(2);
    expect(persist).not.toHaveBeenCalled();
  });

  it.each(["RPC_TIMEOUT", "RPC_RATE_LIMITED"] as const)(
    "preserves terminal %s transport classification at the raw log boundary",
    async (code) => {
      const { rpc, request } = provenanceRpc([new BackfillFailure(code, "rpc")]);

      await expect(fetchValidatedLogs(rpc, 10n, 10n)).rejects.toMatchObject({ code, stage: "rpc" });
      expect(request).toHaveBeenCalledTimes(1);
    },
  );

  it("keeps adapter, persistence, and unknown terminal failures classified and redacted", async () => {
    const cases = [
      [new ProofFailure("CONTRACT_CODE_MISSING", "factory_code"), "CONTRACT_CODE_MISSING"],
      [
        Object.assign(
          new Error("postgresql://private-user:private-password@example.invalid/private"),
          {
            name: "PrismaClientKnownRequestError",
            code: "P1001",
          },
        ),
        "PERSISTENCE_OPERATION_FAILED",
      ],
      [new Error("https://provider.example/private-error"), "INTERNAL_FAILURE"],
    ] as const;

    for (const [error, code] of cases) {
      const events: Record<string, unknown>[] = [];
      const stream = {
        id: "stream-id",
        streamKey: streamKey({
          sourceDeploymentId: "deployment-id",
          processingIdentityId: "identity-id",
          fromBlock: 10n,
          toBlock: 10n,
        }),
        sourceDeploymentId: "deployment-id",
        processingIdentityId: "identity-id",
        mode: "backfill",
        fromBlock: 10n,
        toBlock: 10n,
        highestCommittedBlock: null,
        highestCommittedHash: null,
      };
      const prisma = transactionPrisma({
        sourceDeployment: { upsert: vi.fn().mockResolvedValue(sourceDeploymentRecord()) },
        abiFragmentSet: { upsert: vi.fn().mockResolvedValue(abiFragmentSetRecord()) },
        processingIdentity: {
          upsert: vi.fn().mockImplementation(({ create }: { create: Record<string, unknown> }) => ({
            id: "identity-id",
            ...create,
          })),
        },
        ingestionRun: { create: vi.fn(), update: vi.fn() },
        checkpointStream: {
          upsert: vi.fn().mockResolvedValue(stream),
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        $queryRaw: vi.fn().mockResolvedValue([stream]),
      });
      await expect(
        runBackfill(parseBackfillArgs(["--from-block", "10", "--to-block", "10"]), {
          prisma,
          rpc: {
            ...liveDeadline,
            setBeforeRequest: vi.fn(),
            request: vi.fn(async (method: string) => {
              if (method === "eth_chainId") return "0x1237";
              if (method === "eth_blockNumber") return "0x64";
              return {
                number: `0x${ponsV2Deployment.knownLaunch.blockNumber.toString(16)}`,
                hash: ponsV2Deployment.knownLaunch.blockHash,
              };
            }),
          },
          client: { getCode: vi.fn().mockRejectedValue(error) },
          log: (event: Record<string, unknown>) => events.push(event),
        } as never),
      ).rejects.toMatchObject({ code });
      expect(events.at(-1)).toMatchObject({ event: "run_finish", code });
      expect(JSON.stringify(events)).not.toContain("private-");
    }
  });
});
