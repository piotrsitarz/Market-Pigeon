import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { performance } from "node:perf_hooks";
import { createHarness, until, type Harness } from "./postgresHarness.js";
import {
  bounded,
  gate,
  instrumented,
  outcome,
  report,
  serializable,
  type Observed,
} from "./driverFaults.js";

describe("B2B-A PostgreSQL session and startup characterization", () => {
  let h: Harness;
  const drivers: Observed[] = [];
  const observed = (
    ...args: Parameters<typeof instrumented> extends [Harness, ...infer Rest] ? Rest : never
  ) => {
    const driver = instrumented(h, ...args);
    drivers.push(driver);
    return driver;
  };
  beforeAll(async () => {
    h = await createHarness();
  });
  afterEach(async () => {
    for (const driver of drivers.splice(0)) await driver.close();
  });
  afterAll(async () => {
    await h?.close();
  });

  it("uses one distinct backend with explicit SERIALIZABLE and measures commit SQL", async () => {
    const d = observed();
    const lock = await h.client();
    const lockPid = (await lock.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
    const start = performance.now();
    let callbackAt = 0;
    const result = await d.prisma.$transaction(async (tx) => {
      callbackAt = performance.now();
      const first = await tx.$queryRaw<Array<{ pid: number; isolation: string }>>`
        SELECT pg_backend_pid() AS pid, current_setting('transaction_isolation') AS isolation`;
      await tx.$queryRaw`SELECT set_config('statement_timeout', '1000', true), set_config('lock_timeout', '500', true)`;
      await tx.$executeRaw`INSERT INTO b2ba_probe (id, value) VALUES (1, 1)`;
      const last = await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid`;
      return { first: first[0], last: last[0] };
    }, serializable);
    expect(result.first.isolation).toBe("serializable");
    expect(result.first.pid).toBe(result.last.pid);
    expect(result.first.pid).not.toBe(lockPid);
    expect((await h.observer.query("SELECT value FROM b2ba_probe WHERE id=1")).rows).toEqual([
      { value: 1 },
    ]);
    expect(d.trace.map((e) => e.sql.trim().split(/\s+/)[0])).toEqual([
      "BEGIN",
      "SET",
      "SELECT",
      "SELECT",
      "INSERT",
      "SELECT",
      "COMMIT",
    ]);
    expect(d.trace.every((e) => e.serverCompletedAt !== undefined)).toBe(true);
    expect(d.releaseStatuses).toEqual(["I"]);
    const commit = d.trace.at(-1)!;
    report("serializable_commit", d, {
      total: performance.now() - start,
      poolAcquisition: d.acquiredAt[0] - start,
      prismaStartup: callbackAt - start,
      commitAcknowledgment: commit.serverCompletedAt! - commit.forwardedAt!,
    });
  });

  it("retains a session advisory lock across rollback, then releases by unlock and termination", async () => {
    const owner = await h.client();
    const contender = await h.client();
    const pid = (await owner.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
    await owner.query("SELECT pg_advisory_lock(7007, 2)");
    await owner.query("BEGIN");
    await owner.query("ROLLBACK");
    expect(
      (await contender.query("SELECT pg_try_advisory_lock(7007, 2) AS locked")).rows[0].locked,
    ).toBe(false);
    expect(
      (await owner.query("SELECT pg_advisory_unlock(7007, 2) AS unlocked")).rows[0].unlocked,
    ).toBe(true);
    expect(
      (await contender.query("SELECT pg_try_advisory_lock(7007, 2) AS locked")).rows[0].locked,
    ).toBe(true);
    await contender.query("SELECT pg_advisory_unlock(7007, 2)");
    await owner.query("SELECT pg_advisory_lock(7007, 2)");
    const ended = gate();
    owner.once("end", ended.release);
    await h.observer.query("SELECT pg_terminate_backend($1)", [pid]);
    await bounded(ended.promise, "ADVISORY_SESSION_END");
    await until(
      async () => !(await h.observer.query("SELECT 1 FROM pg_locks WHERE pid=$1", [pid])).rowCount,
      "LOCK_RELEASE",
    );
    expect(
      (await contender.query("SELECT pg_try_advisory_lock(7007, 2) AS locked")).rows[0].locked,
    ).toBe(true);
    await contender.query("SELECT pg_advisory_unlock(7007, 2)");
  });

  it("bounds a saturated pg pool checkout without a SQL dispatch", async () => {
    const d = observed({}, 100);
    const held = await d.pool.connect();
    try {
      const start = performance.now();
      const pending = outcome(d.pool.connect());
      await until(() => d.pool.waitingCount === 1, "QUEUED_CHECKOUT");
      expect((await bounded(pending, "CHECKOUT_TIMEOUT")).ok).toBe(false);
      expect(d.pool.waitingCount).toBe(0);
      expect(d.trace).toHaveLength(0);
      report("pg_pool_timeout", d, { checkout: performance.now() - start });
    } finally {
      held.release();
    }
    await d.idle();
  });

  it("observes BEGIN and cleanup after Prisma maxWait has already rejected", async () => {
    const d = observed({}, 800);
    const held = await d.pool.connect();
    let released = false;
    try {
      let called = false;
      const start = performance.now();
      const pending = outcome(
        d.prisma.$transaction(
          async () => {
            called = true;
          },
          { ...serializable, maxWait: 100 },
        ),
      );
      await until(() => d.pool.waitingCount === 1, "PRISMA_WAITING");
      const result = await bounded(pending, "PRISMA_MAXWAIT");
      const returnedAt = performance.now();
      expect(result.ok).toBe(false);
      expect(result.ok ? undefined : result.error).toMatchObject({ code: "P2028" });
      expect(called).toBe(false);
      expect(d.trace).toHaveLength(0);
      expect(d.pool.waitingCount).toBe(1);
      held.release();
      released = true;
      await until(
        () => d.trace.some((e) => e.sql === "ROLLBACK" && e.serverCompletedAt !== undefined),
        "LATE_ROLLBACK",
      );
      await d.idle();
      expect(d.trace.map((e) => e.sql)).toEqual([
        "BEGIN",
        "SET TRANSACTION ISOLATION LEVEL SERIALIZABLE",
        "ROLLBACK",
      ]);
      expect(d.trace.every((e) => e.forwardedAt! >= returnedAt)).toBe(true);
      expect(d.releaseStatuses).toEqual(["I", "I"]);
      report("late_start_after_maxwait", d, {
        callerWait: returnedAt - start,
        lateCleanup: performance.now() - returnedAt,
      });
    } finally {
      if (!released) held.release();
    }
  });

  it("observes late startup after disconnect admission closes, with no leaked checkout", async () => {
    const d = observed({}, 800);
    const held = await d.pool.connect();
    let released = false;
    try {
      const pending = outcome(
        d.prisma.$transaction(
          async () => {
            throw new Error("B2BA_CALLBACK_MUST_NOT_RUN");
          },
          { ...serializable, maxWait: 100 },
        ),
      );
      await until(() => d.pool.waitingCount === 1, "DISCONNECT_WAITER");
      expect((await bounded(pending, "MAXWAIT_BEFORE_DISCONNECT")).ok).toBe(false);
      const disconnecting = outcome(d.prisma.$disconnect());
      held.release();
      released = true;
      expect((await bounded(disconnecting, "DISCONNECT_LATE_START")).ok).toBe(true);
      await until(
        () => d.trace.some((e) => e.sql === "ROLLBACK" && e.serverCompletedAt !== undefined),
        "DISCONNECT_ROLLBACK",
      );
      await d.idle();
      expect(d.pool.waitingCount).toBe(0);
      expect(d.releaseStatuses.at(-1)).toBe("I");
      report("disconnect_late_start", d);
    } finally {
      if (!released) held.release();
    }
  });

  it("rolls back callback failure and releases a clean session", async () => {
    const d = observed();
    const result = await outcome(
      d.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`INSERT INTO b2ba_probe (id, value) VALUES (2, 1)`;
        throw new Error("B2BA_EXPECTED_CALLBACK_FAILURE");
      }, serializable),
    );
    expect(result.ok).toBe(false);
    expect((await h.observer.query("SELECT 1 FROM b2ba_probe WHERE id=2")).rowCount).toBe(0);
    expect(d.trace.map((e) => e.sql.trim().split(/\s+/)[0])).toEqual([
      "BEGIN",
      "SET",
      "INSERT",
      "ROLLBACK",
    ]);
    expect(d.releaseStatuses).toEqual(["I"]);
    await d.idle();
    report("callback_rollback", d);
  });

  it("separates an application wait timeout from the eventual transaction outcome", async () => {
    const d = observed();
    const staged = gate();
    const finish = gate();
    const pending = outcome(
      d.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`INSERT INTO b2ba_probe (id, value) VALUES (3, 1)`;
        staged.release();
        await bounded(finish.promise, "APPLICATION_FINISH");
      }, serializable),
    );
    try {
      await bounded(staged.promise, "APPLICATION_STAGED");
      const start = performance.now();
      await expect(bounded(pending, "APPLICATION_WAIT", 50)).rejects.toThrow(
        "B2BA_WAIT_APPLICATION_WAIT",
      );
      const waited = performance.now() - start;
      expect(d.trace.some((entry) => entry.sql === "COMMIT" || entry.sql === "ROLLBACK")).toBe(
        false,
      );
      expect((await h.observer.query("SELECT 1 FROM b2ba_probe WHERE id=3")).rowCount).toBe(0);
      finish.release();
      expect((await bounded(pending, "APPLICATION_KNOWN_OUTCOME")).ok).toBe(true);
      expect((await h.observer.query("SELECT value FROM b2ba_probe WHERE id=3")).rows).toEqual([
        { value: 1 },
      ]);
      report("application_wait_is_not_rollback", d, { applicationWait: waited });
    } finally {
      finish.release();
      await bounded(pending, "APPLICATION_FINALLY");
    }
  });
});
