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

describe("B2B-A PostgreSQL COMMIT and failure characterization", () => {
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

  it("shows a pre-forward COMMIT error releases a still-open transaction without SQL rollback", async () => {
    const d = observed({
      before: async (entry) => {
        if (entry.sql === "COMMIT") throw new Error("B2BA_COMMIT_NOT_FORWARDED");
      },
    });
    const result = await outcome(
      d.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`INSERT INTO b2ba_probe (id, value) VALUES (10, 1)`;
      }, serializable),
    );
    expect(result.ok).toBe(false);
    expect(d.trace.at(-1)).toMatchObject({ sql: "COMMIT", statusAfter: "T" });
    expect(d.trace.at(-1)?.forwardedAt).toBeUndefined();
    expect(d.trace.some((e) => e.sql === "ROLLBACK")).toBe(false);
    expect(d.releaseStatuses).toEqual(["T"]);
    expect((await h.observer.query("SELECT 1 FROM b2ba_probe WHERE id=10")).rowCount).toBe(0);
    const dirty = await d.pool.connect();
    try {
      expect(dirty.getTransactionStatus()).toBe("T");
      // Explicit test cleanup, not an operator recovery API. Proves the session was dirty.
      await dirty.query("ROLLBACK");
      expect(dirty.getTransactionStatus()).toBe("I");
    } finally {
      dirty.release(true);
    }
    await until(() => d.pool.totalCount === 0, "DIRTY_CLIENT_REMOVED");
    expect((await h.observer.query("SELECT 1 FROM b2ba_probe WHERE id=10")).rowCount).toBe(0);
    report("commit_pre_forward_error", d);
  });

  it.each([0, 240])(
    "holds a real COMMIT acknowledgment beyond timeout with %i ms controlled startup delay",
    async (startupDelay) => {
      const committed = gate();
      const loseAck = gate();
      let hookEnteredAt = 0;
      let startupHeldMs = 0;
      const d = observed({
        before: async (entry) => {
          if (entry.sql === "BEGIN" && startupDelay > 0) {
            const began = performance.now();
            await until(
              () => performance.now() - began >= startupDelay,
              "CONTROLLED_STARTUP_DELAY",
            );
            startupHeldMs = performance.now() - began;
          }
        },
        after: async (entry) => {
          if (entry.sql === "COMMIT") {
            hookEnteredAt = performance.now();
            committed.release();
            await bounded(loseAck.promise, "RELEASE_ACK");
            throw new Error("B2BA_COMMIT_ACK_WITHHELD");
          }
        },
      });
      let settled = false;
      const pending = outcome(
        d.prisma.$transaction(
          async (tx) => {
            await tx.$executeRaw`INSERT INTO b2ba_probe (id, value) VALUES (${11 + startupDelay}, 1)`;
          },
          { ...serializable, timeout: 100 },
        ),
      ).then((result) => {
        settled = true;
        return result;
      });
      try {
        await bounded(committed.promise, "REAL_COMMIT");
        expect(hookEnteredAt).toBeGreaterThan(0);
        expect(startupHeldMs).toBeGreaterThanOrEqual(startupDelay);
        expect(
          (await h.observer.query("SELECT value FROM b2ba_probe WHERE id=$1", [11 + startupDelay]))
            .rows,
        ).toEqual([{ value: 1 }]);
        // Wait past the configured transaction timeout using an explicit observation gate.
        // The assertion is committed visibility plus an unsettled COMMIT, not elapsed time alone.
        await until(() => performance.now() - hookEnteredAt >= 180, "COMMIT_TIMEOUT_ELAPSED");
        const acknowledgmentHeldMs = performance.now() - hookEnteredAt;
        expect(acknowledgmentHeldMs).toBeGreaterThanOrEqual(180);
        expect(settled).toBe(false);
        expect(d.trace.at(-1)).toMatchObject({
          sql: "COMMIT",
          command: "COMMIT",
          statusAfter: "I",
        });
        expect(d.trace.at(-1)?.deliveredAt).toBeUndefined();
        loseAck.release();
        expect((await bounded(pending, "ACK_ERROR")).ok).toBe(false);
        expect(d.releaseStatuses).toEqual(["I"]);
        expect(d.trace.some((e) => e.sql === "ROLLBACK")).toBe(false);
        expect(
          (await h.observer.query("SELECT value FROM b2ba_probe WHERE id=$1", [11 + startupDelay]))
            .rows,
        ).toEqual([{ value: 1 }]);
        report("committed_ack_withheld", d, { startupHeldMs, acknowledgmentHeldMs });
      } finally {
        loseAck.release();
        await bounded(pending, "ACK_FINALLY");
      }
    },
  );

  it("observes a real server COMMIT rejection from a deferred uniqueness constraint", async () => {
    await h.observer.query(
      "CREATE TABLE b2ba_commit_probe (id integer PRIMARY KEY DEFERRABLE INITIALLY DEFERRED)",
    );
    const failed = gate();
    const inspectFailure = gate();
    let pid = 0;
    const d = observed({
      error: async (entry) => {
        if (entry.sqlState === "23505") {
          failed.release();
          await bounded(inspectFailure.promise, "COMMIT_REJECTION_INSPECTION");
        }
      },
    });
    const pending = outcome(
      d.prisma.$transaction(async (tx) => {
        pid = (await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid`)[0].pid;
        await tx.$executeRaw`INSERT INTO b2ba_commit_probe (id) VALUES (1),(1)`;
      }, serializable),
    );
    try {
      await bounded(failed.promise, "COMMIT_SERVER_REJECTION");
      await until(
        async () =>
          (await h.observer.query("SELECT state FROM pg_stat_activity WHERE pid=$1", [pid])).rows[0]
            ?.state === "idle",
        "COMMIT_ABORTED_IDLE",
      );
      expect((await h.observer.query("SELECT 1 FROM b2ba_commit_probe")).rowCount).toBe(0);
      inspectFailure.release();
      expect((await bounded(pending, "COMMIT_REJECTED")).ok).toBe(false);
      expect(d.trace.find((entry) => entry.sqlState === "23505")).toMatchObject({
        sql: "COMMIT",
        statusAfter: "I",
      });
      expect(d.trace.some((entry) => entry.sql === "ROLLBACK")).toBe(false);
      expect(d.releaseStatuses).toEqual(["I"]);
      report("server_commit_rejection", d);
    } finally {
      inspectFailure.release();
      await bounded(pending, "COMMIT_REJECTION_FINALLY");
    }
  });

  it("really disconnects the pg session after COMMIT delegation without claiming its outcome", async () => {
    let socketEnded = false;
    const d = observed({
      forwarded: async (entry, client) => {
        if (entry.sql === "COMMIT") {
          client.once("end", () => {
            socketEnded = true;
          });
          await client.end(); // Public API: actual active-connection termination, not a mocked throw.
        }
      },
    });
    const result = await bounded(
      outcome(
        d.prisma.$transaction(async (tx) => {
          await tx.$executeRaw`INSERT INTO b2ba_probe (id, value) VALUES (12, 1)`;
        }, serializable),
      ),
      "COMMIT_DISCONNECT",
    );
    expect(result.ok).toBe(false);
    expect(socketEnded).toBe(true);
    const commit = d.trace.find((entry) => entry.sql === "COMMIT");
    expect(commit?.forwardedAt).toBeTypeOf("number");
    expect(commit?.serverCompletedAt).toBeUndefined();
    await until(() => d.pool.totalCount === 0, "DISCONNECTED_REMOVED");
    // Either outcome is valid for this transport race; neither is inferred from the error.
    const rows = (await h.observer.query("SELECT value FROM b2ba_probe WHERE id=12")).rows;
    expect(rows).toEqual(rows.length === 0 ? [] : [{ value: 1 }]);
    console.info(
      JSON.stringify({
        event: "commit_disconnect_outcome",
        controller: "unknown",
        independentDatabaseOutcome: rows.length === 0 ? "absent" : "committed",
      }),
    );
    report("actual_disconnect_during_commit", d);
  });

  it("observes a PostgreSQL SERIALIZABLE conflict after a competing update commits", async () => {
    await h.observer.query("INSERT INTO b2ba_probe (id,value) VALUES (20,0)");
    const snapshot = gate();
    const continueWrite = gate();
    const d = observed();
    const pending = outcome(
      d.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT value FROM b2ba_probe WHERE id=20`;
        snapshot.release();
        await bounded(continueWrite.promise, "SERIALIZABLE_WRITER");
        await tx.$executeRaw`UPDATE b2ba_probe SET value=2 WHERE id=20`;
      }, serializable),
    );
    try {
      await bounded(snapshot.promise, "OLD_SNAPSHOT");
      await h.observer.query("UPDATE b2ba_probe SET value=1 WHERE id=20");
      continueWrite.release();
      expect((await bounded(pending, "SERIALIZATION_FAILURE")).ok).toBe(false);
      expect(d.trace.some((e) => e.sqlState === "40001")).toBe(true);
      expect(d.trace.filter((e) => e.sql === "BEGIN")).toHaveLength(1);
      expect(d.releaseStatuses).toEqual(["I"]);
      expect((await h.observer.query("SELECT value FROM b2ba_probe WHERE id=20")).rows).toEqual([
        { value: 1 },
      ]);
      report("serialization_failure", d);
    } finally {
      continueWrite.release();
      await bounded(pending, "SERIALIZATION_FINALLY");
    }
  });

  it("observes a real Prisma deadlock abort using an established wait edge", async () => {
    await h.observer.query("INSERT INTO b2ba_probe (id,value) VALUES (21,0),(22,0)");
    const firstLocked = gate();
    const next = gate();
    const d = observed();
    const other = await h.client();
    await other.query("BEGIN");
    await other.query("SET LOCAL deadlock_timeout='2s'");
    await other.query("UPDATE b2ba_probe SET value=1 WHERE id=22");
    const pid = (await other.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
    const pending = outcome(
      d.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT set_config('deadlock_timeout', '50ms', true)`;
        await tx.$executeRaw`UPDATE b2ba_probe SET value=2 WHERE id=21`;
        firstLocked.release();
        await bounded(next.promise, "DEADLOCK_SECOND_LOCK");
        await tx.$executeRaw`UPDATE b2ba_probe SET value=2 WHERE id=22`;
      }, serializable),
    );
    try {
      await bounded(firstLocked.promise, "DEADLOCK_FIRST_LOCK");
      const otherWrite = outcome(other.query("UPDATE b2ba_probe SET value=1 WHERE id=21"));
      await until(
        async () =>
          (await h.observer.query("SELECT cardinality(pg_blocking_pids($1)) AS count", [pid]))
            .rows[0].count > 0,
        "DEADLOCK_EDGE",
      );
      next.release();
      const otherResult = await bounded(otherWrite, "DEADLOCK_OTHER");
      await other.query("ROLLBACK");
      const prismaResult = await bounded(pending, "DEADLOCK_PRISMA");
      const rawCode =
        !otherResult.ok &&
        typeof otherResult.error === "object" &&
        otherResult.error !== null &&
        "code" in otherResult.error
          ? otherResult.error.code
          : null;
      expect(d.trace.some((e) => e.sqlState === "40P01")).toBe(true);
      expect(!otherResult.ok || !prismaResult.ok).toBe(true);
      expect(d.trace.filter((e) => e.sql === "BEGIN")).toHaveLength(1);
      console.info(
        JSON.stringify({
          event: "deadlock_victim",
          session: rawCode === "40P01" ? "pg" : "prisma",
        }),
      );
      report("deadlock", d);
    } finally {
      next.release();
      await other.query("ROLLBACK");
      await bounded(pending, "DEADLOCK_FINALLY");
    }
  });

  it("confirms lock_timeout abort status before Prisma rolls back", async () => {
    await h.observer.query("INSERT INTO b2ba_probe (id,value) VALUES (23,0)");
    const locker = await h.client();
    await locker.query("BEGIN");
    await locker.query("UPDATE b2ba_probe SET value=1 WHERE id=23");
    const failed = gate();
    const inspectFailure = gate();
    let failedClient: import("pg").Client | undefined;
    let pid = 0;
    const d = observed({
      error: async (entry, client) => {
        if (entry.sqlState === "55P03") {
          failedClient = client;
          failed.release();
          await bounded(inspectFailure.promise, "LOCK_ERROR_INSPECTION");
        }
      },
    });
    const pending = outcome(
      d.prisma.$transaction(async (tx) => {
        pid = (await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid`)[0].pid;
        await tx.$queryRaw`SELECT set_config('lock_timeout', '100', true)`;
        await tx.$executeRaw`UPDATE b2ba_probe SET value=2 WHERE id=23`;
      }, serializable),
    );
    try {
      await bounded(failed.promise, "LOCK_SERVER_ERROR");
      await until(
        async () =>
          (await h.observer.query("SELECT state FROM pg_stat_activity WHERE pid=$1", [pid])).rows[0]
            ?.state === "idle in transaction (aborted)",
        "LOCK_SERVER_ABORTED",
      );
      await until(() => failedClient?.getTransactionStatus() === "E", "LOCK_READY_FOR_QUERY");
      inspectFailure.release();
      const result = await bounded(pending, "LOCK_ROLLBACK");
      expect(result.ok).toBe(false);
      expect(d.trace.find((e) => e.sqlState === "55P03")?.statusAfter).toBe("E");
      expect(d.trace.at(-1)).toMatchObject({ sql: "ROLLBACK", statusAfter: "I" });
      expect(d.releaseStatuses).toEqual(["I"]);
      report("server_lock_timeout", d);
    } finally {
      inspectFailure.release();
      await bounded(pending, "LOCK_FINALLY");
      await locker.query("ROLLBACK");
    }
  });

  it("confirms statement_timeout and server transaction state on a demonstrably blocked query", async () => {
    await h.observer.query("INSERT INTO b2ba_probe (id,value) VALUES (24,0)");
    const locker = await h.client();
    await locker.query("BEGIN");
    await locker.query("UPDATE b2ba_probe SET value=1 WHERE id=24");
    const blocked = gate();
    const failed = gate();
    const inspectFailure = gate();
    let failedClient: import("pg").Client | undefined;
    let pid = 0;
    const d = observed({
      forwarded: async (entry) => {
        if (entry.sql.includes("UPDATE b2ba_probe")) blocked.release();
      },
      error: async (entry, client) => {
        if (entry.sqlState === "57014") {
          failedClient = client;
          failed.release();
          await bounded(inspectFailure.promise, "STATEMENT_ERROR_INSPECTION");
        }
      },
    });
    const pending = outcome(
      d.prisma.$transaction(async (tx) => {
        pid = (await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid`)[0].pid;
        await tx.$queryRaw`SELECT set_config('statement_timeout', '500', true), set_config('lock_timeout', '0', true)`;
        await tx.$executeRaw`UPDATE b2ba_probe SET value=2 WHERE id=24`;
      }, serializable),
    );
    try {
      await bounded(blocked.promise, "STATEMENT_FORWARDED");
      await until(
        async () =>
          (
            await h.observer.query(
              "SELECT 1 FROM pg_stat_activity WHERE datname=$1 AND wait_event_type='Lock'",
              [h.dbName],
            )
          ).rowCount! > 0,
        "STATEMENT_BLOCKED",
      );
      await bounded(failed.promise, "STATEMENT_SERVER_ERROR");
      await until(
        async () =>
          (await h.observer.query("SELECT state FROM pg_stat_activity WHERE pid=$1", [pid])).rows[0]
            ?.state === "idle in transaction (aborted)",
        "STATEMENT_SERVER_ABORTED",
      );
      await until(() => failedClient?.getTransactionStatus() === "E", "STATEMENT_READY_FOR_QUERY");
      inspectFailure.release();
      expect((await bounded(pending, "STATEMENT_TIMEOUT")).ok).toBe(false);
      expect(d.trace.find((e) => e.sqlState === "57014")?.statusAfter).toBe("E");
      expect(d.releaseStatuses).toEqual(["I"]);
      report("server_statement_timeout", d);
    } finally {
      inspectFailure.release();
      await bounded(pending, "STATEMENT_FINALLY");
      await locker.query("ROLLBACK");
    }
  });
});
