import { describe, expect, it, vi } from "vitest";

import { parseBackfillArgs } from "./backfillCore.js";
import { releaseStreamClaim, runBackfill } from "./backfill.js";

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
});
