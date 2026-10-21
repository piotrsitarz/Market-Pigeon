import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { performance } from "node:perf_hooks";
import { createHarness, type Harness } from "./postgresHarness.js";
import { config, owners } from "./metadataOperatorTestSupport.js";

describe("B2B-B real SQL resource accounting", () => {
  let h: Harness;
  const owned = owners();
  beforeAll(async () => {
    h = await createHarness();
  });
  afterEach(async () => {
    await owned.close();
  });
  afterAll(async () => {
    await h?.close();
  });

  it("admits six preplanned independent transactions, disposes each backend, denies a seventh", async () => {
    const started = performance.now();
    const a = owned.create(
      config(
        h,
        Array.from({ length: 6 }, () => ({
          phase: "claim",
          sql: 5,
          windowMs: 500,
          poolWaitMs: 100,
        })),
      ),
    );
    await a.acquire();
    const pids: number[] = [];
    for (let i = 0; i < 6; i++) {
      const result = await a.transaction(
        i,
        async (tx) =>
          (await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid`)[0].pid,
      );
      expect(result.outcome).toBe("committed");
      pids.push(result.value!);
      expect(
        (await h.observer.query("SELECT 1 FROM pg_stat_activity WHERE pid=$1", [result.value]))
          .rowCount,
      ).toBe(0);
    }
    expect(new Set(pids).size).toBe(6);
    expect(await a.transaction(6, async () => 1)).toMatchObject({
      outcome: "not_committed",
      code: "MP_DB_ATTEMPT_LIMIT",
    });
    expect(a.budgetSnapshot()).toMatchObject({ attempts: 6, delegated: 37, acknowledged: 37 });
    console.info(
      JSON.stringify({
        event: "metadata_six_attempt_measurement",
        elapsedMs: performance.now() - started,
        budget: a.budgetSnapshot(),
      }),
    );
  });

  it("uses exactly 96 real dispatches including a reserved rollback after ordinary SQL is fully spent", async () => {
    const a = owned.create(
      config(h, [{ phase: "claim", sql: 93, windowMs: 3000, poolWaitMs: 500 }]),
    );
    await a.acquire();
    const result = await a.transaction(0, async (tx) => {
      // BEGIN + isolation + settings + 89 successful probes + one server rejection = 93.
      for (let i = 0; i < 89; i++) await tx.$queryRaw`SELECT 1`;
      await tx.$queryRaw`SELECT 1/0`;
    });
    expect(result).toMatchObject({ outcome: "aborted", sqlState: "22012" });
    expect(a.budgetSnapshot()).toMatchObject({
      delegated: 96,
      acknowledged: 95,
      serverRejected: 1,
      unresolved: 0,
    });
    expect(a.diagnostics().trace.at(-1)).toMatchObject({
      kind: "rollback",
      outcome: "acknowledged",
    });
    expect((await a.close()).cleanup).toBe("disposed");
  });

  it("preserves separately pre-reserved terminal capacity and counts every control/setup dispatch", async () => {
    const a = owned.create(
      config(h, [
        { phase: "claim", sql: 5, windowMs: 500, poolWaitMs: 100 },
        { phase: "terminal", sql: 5, windowMs: 500, poolWaitMs: 100 },
      ]),
    );
    await a.acquire();
    expect((await a.transaction(0, async (tx) => tx.$queryRaw`SELECT 1`)).outcome).toBe(
      "committed",
    );
    expect((await a.transaction(1, async (tx) => tx.$queryRaw`SELECT 2`)).outcome).toBe(
      "committed",
    );
    expect(a.budgetSnapshot()).toMatchObject({ attempts: 2, delegated: 13, reservedSql: 15 });
    expect(a.budgetSnapshot().elapsedMs.terminal).toBeGreaterThan(0);
    expect(a.budgetSnapshot().elapsedMs.claim).toBeGreaterThan(0);
  });
});
