import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { createHarness, until, type Harness } from "./postgresHarness.js";
import { config, owners, queryFault } from "./metadataOperatorTestSupport.js";
import { bounded, gate, outcome } from "./driverFaults.js";
import { createMetadataOperatorOwner } from "../src/metadataOperator.js";

describe("B2B-B actual PostgreSQL ownership and disposal", () => {
  let h: Harness;
  const owned = owners();
  beforeAll(async () => {
    h = await createHarness();
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await owned.close();
  });
  afterAll(async () => {
    await h?.close();
  });

  it("requires exclusive ownership and uses a separate serializable backend", async () => {
    const a = owned.create(config(h));
    await expect(a.transaction(0, async () => 1)).rejects.toThrow("MP_DB_ADMISSION_CLOSED");
    const receipt = await a.acquire();
    const result = await a.transaction(
      0,
      async (tx) =>
        (
          await tx.$queryRaw<
            Array<{ pid: number; level: string }>
          >`SELECT pg_backend_pid() AS pid, current_setting('transaction_isolation') AS level`
        )[0],
    );
    expect(result.outcome).toBe("committed");
    expect(result.value?.pid).not.toBe(receipt.backendPid);
    expect(result.value?.level).toBe("serializable");
    await expect(a.acquire()).rejects.toThrow("MP_DB_ACQUIRE_ONCE");
    expect(a.close()).toBe(a.close());
    expect(await a.close()).toMatchObject({
      cleanup: "disposed",
      sessions: 0,
      checkouts: 0,
      pool: 0,
      waiters: 0,
    });
  });

  it("excludes a competing owner without productive SQL", async () => {
    const a = owned.create(config(h));
    const b = owned.create(config(h));
    await a.acquire();
    await expect(b.acquire()).rejects.toThrow("MP_DB_LOCK_CONTENDED");
    await expect(b.transaction(0, async () => 1)).rejects.toThrow("MP_DB_ADMISSION_CLOSED");
    expect(b.diagnostics().trace.map((entry) => entry.kind)).toEqual(["identity"]);
    expect((await b.close()).cleanup).toBe("disposed");
  });

  it("permanently closes admission on observed real advisory-session loss", async () => {
    const a = owned.create(config(h));
    const { backendPid } = await a.acquire();
    await h.observer.query("SELECT pg_terminate_backend($1)", [backendPid]);
    await until(() => ["closing", "closed", "failed"].includes(a.state), "OWNER_LOSS_DETECTED");
    const before = a.budgetSnapshot().delegated;
    await expect(a.transaction(0, async () => 1)).rejects.toThrow("MP_DB_ADMISSION_CLOSED");
    expect((await a.close()).cleanup).toBe("disposed");
    expect(a.budgetSnapshot().delegated).toBe(before);
  });

  it("cannot reactivate after a late body callback and closure", async () => {
    const a = owned.create(config(h));
    await a.acquire();
    const entered = gate();
    const resume = gate();
    const pending = a.transaction(0, async (tx) => {
      entered.release();
      await bounded(resume.promise, "LATE_BODY");
      await tx.$executeRaw`INSERT INTO b2ba_probe(id,value) VALUES (101,1)`;
    });
    try {
      await bounded(entered.promise, "BODY_ENTERED");
      const closed = a.close();
      expect(a.state).toBe("closing");
      resume.release();
      expect((await pending).outcome).not.toBe("committed");
      expect((await closed).cleanup).toBe("disposed");
      expect((await h.observer.query("SELECT 1 FROM b2ba_probe WHERE id=101")).rowCount).toBe(0);
      expect(a.state).toBe("closed");
    } finally {
      resume.release();
      await bounded(pending, "BODY_CLEANUP");
    }
  });

  it("ends a demonstrably blocked in-flight transaction without claiming server rollback from a timer", async () => {
    await h.observer.query("INSERT INTO b2ba_probe(id,value) VALUES (102,0)");
    const locker = await h.client();
    await locker.query("BEGIN");
    await locker.query("UPDATE b2ba_probe SET value=1 WHERE id=102");
    const a = owned.create(config(h));
    await a.acquire();
    let pid = 0;
    const pending = a.transaction(0, async (tx) => {
      pid = (await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid`)[0].pid;
      await tx.$executeRaw`UPDATE b2ba_probe SET value=2 WHERE id=102`;
    });
    try {
      await until(
        async () =>
          pid > 0 &&
          (await h.observer.query("SELECT cardinality(pg_blocking_pids($1)) AS n", [pid])).rows[0]
            .n > 0,
        "REAL_WAIT_EDGE",
      );
      expect((await a.close()).cleanup).toBe("disposed");
      expect((await pending).outcome).toBe("not_committed");
      await until(
        async () =>
          (await h.observer.query("SELECT 1 FROM pg_stat_activity WHERE pid=$1", [pid]))
            .rowCount === 0,
        "ENDED_BACKEND_DISAPPEARED",
      );
    } finally {
      await locker.query("ROLLBACK");
      await bounded(pending, "BLOCKED_CLEANUP");
    }
    expect((await h.observer.query("SELECT value FROM b2ba_probe WHERE id=102")).rows).toEqual([
      { value: 0 },
    ]);
  });

  it("cancels acquisition without permitting its delayed result to activate", async () => {
    const entered = gate();
    const resume = gate();
    queryFault(async (sql, _client, delegate) => {
      if (sql.includes("pg_try_advisory_lock")) {
        entered.release();
        await bounded(resume.promise, "ACQUIRE_RESUME");
      }
      return delegate();
    });
    const cancellation = new AbortController();
    const a = owned.create({ ...config(h), signal: cancellation.signal });
    const pending = outcome(a.acquire());
    try {
      await bounded(entered.promise, "ACQUIRE_ENTERED");
      cancellation.abort();
      resume.release();
      expect((await pending).ok).toBe(false);
      expect((await a.close()).cleanup).toBe("disposed");
      expect(a.state).toBe("closed");
    } finally {
      resume.release();
      await bounded(pending, "ACQUIRE_CLEANUP");
    }
  });

  it("repeated owners leave no locks or transaction sessions", async () => {
    const pids: number[] = [];
    for (let i = 0; i < 4; i++) {
      const a = owned.create(config(h));
      pids.push((await a.acquire()).backendPid);
      expect((await a.transaction(0, async (tx) => tx.$queryRaw`SELECT 1`)).outcome).toBe(
        "committed",
      );
      expect((await a.close()).cleanup).toBe("disposed");
    }
    await until(
      async () =>
        (await h.observer.query("SELECT 1 FROM pg_stat_activity WHERE pid=ANY($1::int[])", [pids]))
          .rowCount === 0,
      "REPEATED_NO_BACKENDS",
    );
  });

  it("uses its explicit isolated target even with a poisoned application URL", async () => {
    const previous = process.env.DATABASE_URL;
    process.env.DATABASE_URL = "postgresql://invalid:invalid@invalid.invalid/never-connect";
    const a = owned.create(config(h));
    try {
      await a.acquire();
      const result = await a.transaction(
        0,
        async (tx) =>
          (await tx.$queryRaw<Array<{ db: string }>>`SELECT current_database() AS db`)[0].db,
      );
      expect(result).toMatchObject({ outcome: "committed", value: h.dbName });
      expect((await a.close()).cleanup).toBe("disposed");
    } finally {
      if (previous === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previous;
    }
  });

  it("reports failed cleanup honestly; forced test cleanup cannot change the result", async () => {
    const original = pg.Client.prototype.end as (callback?: () => void) => Promise<void> | void;
    const stuck: pg.Client[] = [];
    vi.spyOn(pg.Client.prototype, "end").mockImplementation(function (
      this: pg.Client,
      callback?: () => void,
    ) {
      const role = (this as pg.Client & { session?: { role: string } }).session?.role;
      if (role === "lock") {
        stuck.push(this);
        return callback ? undefined : new Promise<void>(() => {});
      }
      return original.call(this, callback as () => void);
    } as pg.Client["end"]);
    const a = createMetadataOperatorOwner(config(h));
    try {
      await a.acquire();
      const report = await a.close();
      expect(report.cleanup).toBe("uncertain");
      expect(a.state).toBe("failed");
      expect(
        (
          await h.observer.query(
            "SELECT 1 FROM pg_stat_activity WHERE application_name='mp-metadata-operator'",
          )
        ).rowCount,
      ).toBe(1);
      await expect(a.transaction(0, async () => 1)).rejects.toThrow("MP_DB_ADMISSION_CLOSED");
    } finally {
      vi.restoreAllMocks();
      await Promise.all(
        stuck.map((client) => new Promise<void>((resolve) => original.call(client, resolve))),
      );
      expect((await a.close()).cleanup).toBe("uncertain");
    }
  });
});
