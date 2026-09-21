import { describe, expect, it, vi } from "vitest";

import { parseBackfillArgs } from "./backfillCore.js";
import {
  assertCumulativeQuarantineBudget,
  commitBatch,
  persistImmutableRawEvidence,
  releaseStreamClaim,
  runBackfill,
} from "./backfill.js";

describe("MP-003A runtime persistence contracts", () => {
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
        prisma: { sourceDeployment, ingestionRun },
        rpc: { attempts: 0 },
        client: {},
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

  it("releases an active writer claim before a finite stream can be rerun", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });

    await expect(
      releaseStreamClaim(
        { prisma: { checkpointStream: { updateMany } } } as never,
        "stream-id",
        "run-id",
      ),
    ).resolves.toBeUndefined();

    expect(updateMany).toHaveBeenCalledWith({
      where: { id: "stream-id", writerRunId: "run-id", status: "active" },
      data: { writerRunId: null, leaseExpiresAt: null },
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
      sourceDeploymentId: "deployment-id",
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
      { sourceDeploymentId: "other-deployment" },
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
          sourceDeploymentId: "deployment-id",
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
      sourceDeploymentId: values[10],
      canonicalStatus: values[11],
    });
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) =>
        strings[0].includes("SELECT") ? [{ records: 25n, bytes: 0n }] : [exactRaw(values)],
      ),
      rawLogEvidence: { findUnique: vi.fn().mockResolvedValue({ id: "raw-id" }) },
      processingOutcome: {
        findUnique: vi.fn().mockResolvedValue({ id: "outcome-id" }),
        upsert: vi.fn(),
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
    ).resolves.toBeUndefined();
    expect(canonical).toHaveBeenCalledTimes(1);
    expect(checkpoint).toHaveBeenCalledTimes(1);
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
});
