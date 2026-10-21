import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { createHarness, until, type Harness } from "./postgresHarness.js";
import { config, owners, queryFault } from "./metadataOperatorTestSupport.js";
import { bounded, gate, outcome } from "./driverFaults.js";

describe("B2B-B guarded SQL dispatch and real transaction outcomes", () => {
  let h: Harness;
  const owned = owners();
  beforeAll(async () => {
    h = await createHarness();
    // Real ErrorResponse fixtures, including connection-related SQLSTATEs, at COMMIT.
    // These are server-raised codes, not a physical connection-loss simulation.
    await h.observer.query(`CREATE FUNCTION b2bb_connection_rejection() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN
        RAISE EXCEPTION USING ERRCODE = NEW.code, MESSAGE = 'test connection-class rejection';
      END $$`);
    await h.observer.query("CREATE TABLE b2bb_connection_rejection_probe(code text NOT NULL)");
    await h.observer.query(`CREATE CONSTRAINT TRIGGER b2bb_connection_rejection_trigger
      AFTER INSERT ON b2bb_connection_rejection_probe DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW EXECUTE FUNCTION b2bb_connection_rejection()`);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await owned.close();
  });
  afterAll(async () => {
    await h?.close();
  });

  it.each(
    ["EPIPE", "ECONNRESET", "ABCDE", "40001", "23505"].flatMap((code) =>
      [false, true].map((serverCommitted) => ({ code, serverCommitted })),
    ),
  )(
    "keeps non-PostgreSQL $code unresolved during delegated COMMIT (serverCommitted=$serverCommitted)",
    async ({ code, serverCommitted }) => {
      const marker = "B2BB_SENSITIVE_DRIVER_DETAIL_MUST_NOT_ESCAPE";
      const probeId =
        300 +
        ["EPIPE", "ECONNRESET", "ABCDE", "40001", "23505"].indexOf(code) * 2 +
        Number(serverCommitted);
      let session: { serverAbort: boolean } | undefined;
      queryFault(async (sql, client, delegate) => {
        if (sql !== "COMMIT") return delegate();
        session = (client as pg.Client & { session: { serverAbort: boolean } }).session;
        if (serverCommitted) await delegate();
        // Deliberately includes PostgreSQL-looking fields: shape is not provenance.
        throw Object.assign(new Error(marker), {
          code,
          name: "error",
          severity: "ERROR",
          detail: marker,
          routine: marker,
        });
      });
      const a = owned.create(config(h));
      await a.acquire();
      const result = await a.transaction(
        0,
        async (tx) => tx.$executeRaw`INSERT INTO b2ba_probe(id,value) VALUES(${probeId},1)`,
      );
      expect(result).toEqual({ outcome: "unknown", code: "MP_DB_COMMIT_UNKNOWN" });
      expect(session?.serverAbort).toBe(false);
      expect(a.diagnostics()).toMatchObject({ code: "MP_DB_COMMIT_UNKNOWN", retryable: false });
      expect(a.diagnostics().trace.filter((entry) => entry.kind === "commit")).toEqual([
        { attempt: 0, kind: "commit", delegated: true, outcome: "unresolved", sqlState: undefined },
      ]);
      expect(a.budgetSnapshot()).toMatchObject({
        attempts: 1,
        attempted: 7,
        delegated: 7,
        acknowledged: 6,
        serverRejected: 0,
        unresolved: 1,
      });
      expect((await a.close()).cleanup).toBe("disposed");
      const rows = (await h.observer.query("SELECT value FROM b2ba_probe WHERE id=$1", [probeId]))
        .rows;
      expect(rows).toEqual(serverCommitted ? [{ value: 1 }] : []);
      expect(JSON.stringify({ result, diagnostic: a.diagnostics() })).not.toContain(marker);
      await expect(a.transaction(0, async () => 1)).rejects.toThrow("MP_DB_ADMISSION_CLOSED");
      expect(a.budgetSnapshot()).toMatchObject({
        attempts: 1,
        delegated: 7,
        serverRejected: 0,
        unresolved: 1,
      });
    },
  );

  it.each(["08006", "57P01"])(
    "retains verified PostgreSQL %s as an unresolved COMMIT",
    async (code) => {
      queryFault(async (_sql, _client, delegate) => {
        try {
          return await delegate();
        } catch (error) {
          expect(error).toBeInstanceOf(pg.DatabaseError);
          throw error;
        }
      });
      const a = owned.create(config(h));
      await a.acquire();
      expect(
        await a.transaction(
          0,
          async (tx) =>
            tx.$executeRaw`INSERT INTO b2bb_connection_rejection_probe(code) VALUES(${code})`,
        ),
      ).toEqual({ outcome: "unknown", code: "MP_DB_COMMIT_UNKNOWN", sqlState: code });
      expect(a.diagnostics()).toMatchObject({ code: "MP_DB_COMMIT_UNKNOWN" });
      expect(a.diagnostics().trace.at(-1)).toMatchObject({
        kind: "commit",
        delegated: true,
        outcome: "unresolved",
        sqlState: code,
      });
      expect(a.budgetSnapshot()).toMatchObject({
        attempts: 1,
        delegated: 7,
        acknowledged: 6,
        serverRejected: 0,
        unresolved: 1,
      });
      expect((await a.close()).cleanup).toBe("disposed");
      expect(
        (await h.observer.query("SELECT 1 FROM b2bb_connection_rejection_probe")).rowCount,
      ).toBe(0);
    },
  );

  it("accounts for all control/startup/body/COMMIT SQL through the guard", async () => {
    const a = owned.create(config(h));
    await a.acquire();
    expect(
      (
        await a.transaction(
          0,
          async (tx) => tx.$executeRaw`INSERT INTO b2ba_probe(id,value) VALUES(201,1)`,
        )
      ).outcome,
    ).toBe("committed");
    const diagnostic = a.diagnostics();
    expect(diagnostic.trace.map((entry) => entry.kind)).toEqual([
      "identity",
      "health",
      "begin",
      "isolation",
      "body",
      "body",
      "commit",
    ]);
    expect(diagnostic.budget).toMatchObject({
      attempted: 7,
      delegated: 7,
      acknowledged: 7,
      denied: 0,
      unresolved: 0,
    });
    expect(JSON.stringify(diagnostic)).not.toContain("INSERT");
    expect((await h.observer.query("SELECT value FROM b2ba_probe WHERE id=201")).rows).toEqual([
      { value: 1 },
    ]);
  });

  it("preserves pg callback query semantics through the same admission boundary", async () => {
    const clients: pg.Client[] = [];
    queryFault(async (_sql, client, delegate) => {
      if ((client as pg.Client & { session: { role: string } }).session.role === "transaction")
        clients.push(client);
      return delegate();
    });
    const a = owned.create(config(h));
    await a.acquire();
    const result = await a.transaction(
      0,
      async () =>
        new Promise<number>((resolve, reject) => {
          clients[0].query("SELECT 42 AS answer", (error, value) => {
            if (error) reject(error);
            else resolve(value.rows[0].answer as number);
          });
        }),
    );
    expect(result).toMatchObject({ outcome: "committed", value: 42 });
    expect(a.budgetSnapshot()).toMatchObject({ attempted: 7, delegated: 7, acknowledged: 7 });
  });

  it("rejects custom Submittable objects before invoking their submit function", async () => {
    const clients: pg.Client[] = [];
    queryFault(async (_sql, client, delegate) => {
      if ((client as pg.Client & { session: { role: string } }).session.role === "transaction")
        clients.push(client);
      return delegate();
    });
    const a = owned.create(config(h));
    await a.acquire();
    let submitted = false;
    const result = await a.transaction(0, async () => {
      await clients[0].query({
        text: "SELECT 1",
        submit: () => {
          submitted = true;
        },
      });
    });
    expect(result.outcome).not.toBe("committed");
    expect(submitted).toBe(false);
    expect(a.diagnostics().trace.some((entry) => entry.outcome === "denied")).toBe(true);
  });

  it("destroys a delayed pool checkout after Prisma maxWait without forwarding late BEGIN", async () => {
    const original = pg.Pool.prototype.connect as () => Promise<pg.PoolClient>;
    const acquired = gate();
    const resume = gate();
    vi.spyOn(pg.Pool.prototype, "connect").mockImplementation(function (this: pg.Pool) {
      return (async () => {
        const client = await original.call(this);
        acquired.release();
        await bounded(resume.promise, "LATE_CHECKOUT");
        return client;
      })();
    } as pg.Pool["connect"]);
    const a = owned.create(
      config(h, [{ phase: "claim", sql: 10, windowMs: 1500, poolWaitMs: 50 }]),
    );
    await a.acquire();
    const pending = a.transaction(0, async () => {
      throw new Error("CALLBACK_MUST_NOT_RUN");
    });
    try {
      await bounded(acquired.promise, "CHECKOUT_ACQUIRED");
      expect((await bounded(pending, "MAXWAIT")).outcome).toBe("not_committed");
      expect(a.state).not.toBe("active");
      resume.release();
      expect((await a.close()).cleanup).toBe("disposed");
      expect(a.diagnostics().trace.some((entry) => entry.kind === "begin" && entry.delegated)).toBe(
        false,
      );
      expect(a.budgetSnapshot().attempts).toBe(1);
    } finally {
      resume.release();
      await bounded(pending, "LATE_FINALLY");
    }
  });

  it("bounds a saturated real pool and does not transfer its permit to a queued checkout", async () => {
    const original = pg.Pool.prototype.connect as () => Promise<pg.PoolClient>;
    let held: pg.PoolClient | undefined;
    const pools: pg.Pool[] = [];
    const waiting = gate();
    vi.spyOn(pg.Pool.prototype, "connect").mockImplementation(function (this: pg.Pool) {
      pools.push(this);
      return (async () => {
        held = await original.call(this);
        const next = original.call(this);
        waiting.release();
        return next;
      })();
    } as pg.Pool["connect"]);
    const a = owned.create(
      config(h, [{ phase: "claim", sql: 10, windowMs: 1500, poolWaitMs: 50 }]),
    );
    await a.acquire();
    const pending = a.transaction(0, async () => 1);
    try {
      await bounded(waiting.promise, "POOL_SATURATED");
      expect(pools[0].waitingCount).toBe(1);
      expect((await bounded(pending, "SATURATED_MAXWAIT")).outcome).toBe("not_committed");
      held!.release(true);
      held = undefined;
      expect((await a.close()).cleanup).toBe("disposed");
      expect(a.diagnostics().trace.filter((entry) => entry.kind === "begin")).toHaveLength(0);
    } finally {
      held?.release(true);
      await bounded(pending, "SATURATION_FINALLY");
    }
  });

  it("keeps a committed probe unknown when acknowledgment is lost below the guard", async () => {
    const committed = gate();
    const lose = gate();
    queryFault(async (sql, _client, delegate) => {
      const result = await delegate();
      if (sql === "COMMIT") {
        committed.release();
        await bounded(lose.promise, "ACK_HOLD");
        throw new Error("SYNTHETIC_ACK_LOST");
      }
      return result;
    });
    const a = owned.create(config(h));
    await a.acquire();
    const pending = a.transaction(
      0,
      async (tx) => tx.$executeRaw`INSERT INTO b2ba_probe(id,value) VALUES(202,1)`,
    );
    try {
      await bounded(committed.promise, "SERVER_COMMITTED");
      expect((await h.observer.query("SELECT value FROM b2ba_probe WHERE id=202")).rows).toEqual([
        { value: 1 },
      ]);
      lose.release();
      expect(await pending).toMatchObject({ outcome: "unknown", code: "MP_DB_COMMIT_UNKNOWN" });
      expect((await a.close()).cleanup).toBe("disposed");
      expect(a.budgetSnapshot().unresolved).toBe(1);
      await expect(a.transaction(0, async () => 1)).rejects.toThrow("MP_DB_ADMISSION_CLOSED");
      expect(a.diagnostics().trace.filter((entry) => entry.kind === "commit")).toHaveLength(1);
    } finally {
      lose.release();
      await bounded(pending, "ACK_FINALLY");
    }
  });

  it("does not trust Prisma dirty-session release following pre-delegation COMMIT failure", async () => {
    let dirty: pg.Client | undefined;
    queryFault(async (sql, client, delegate) => {
      if (sql === "COMMIT") {
        dirty = client;
        expect(client.getTransactionStatus()).toBe("T");
        throw new Error("BEFORE_PG_COMMIT");
      }
      return delegate();
    });
    const a = owned.create(config(h));
    await a.acquire();
    // The owner sees delegation to the public pg seam, so conservatively reports unknown.
    expect(
      await a.transaction(
        0,
        async (tx) => tx.$executeRaw`INSERT INTO b2ba_probe(id,value) VALUES(203,1)`,
      ),
    ).toMatchObject({ outcome: "unknown" });
    expect((await a.close()).cleanup).toBe("disposed");
    expect(dirty).toBeDefined();
    expect((await h.observer.query("SELECT 1 FROM b2ba_probe WHERE id=203")).rowCount).toBe(0);
  });

  it("rejects COMMIT inside a body and multi-statement SQL before delegation", async () => {
    for (const sql of ["COMMIT", "SELECT 1; INSERT INTO b2ba_probe(id,value) VALUES(204,1)"]) {
      const a = owned.create(config(h));
      await a.acquire();
      expect((await a.transaction(0, async (tx) => tx.$executeRawUnsafe(sql))).outcome).not.toBe(
        "committed",
      );
      expect(a.diagnostics().trace.some((entry) => entry.outcome === "denied")).toBe(true);
      expect((await a.close()).cleanup).toBe("disposed");
    }
    expect((await h.observer.query("SELECT 1 FROM b2ba_probe WHERE id=204")).rowCount).toBe(0);
  });

  it("records a real serialization abort, never retries, and independently observes the competing value", async () => {
    queryFault(async (_sql, _client, delegate) => {
      try {
        return await delegate();
      } catch (error) {
        expect(error).toBeInstanceOf(pg.DatabaseError);
        throw error;
      }
    });
    await h.observer.query("INSERT INTO b2ba_probe(id,value) VALUES(205,0)");
    const snapshot = gate();
    const write = gate();
    const a = owned.create(config(h));
    await a.acquire();
    const pending = a.transaction(0, async (tx) => {
      await tx.$queryRaw`SELECT value FROM b2ba_probe WHERE id=205`;
      snapshot.release();
      await bounded(write.promise, "SERIAL_WRITE");
      await tx.$executeRaw`UPDATE b2ba_probe SET value=2 WHERE id=205`;
    });
    try {
      await bounded(snapshot.promise, "SNAPSHOT");
      await h.observer.query("UPDATE b2ba_probe SET value=1 WHERE id=205");
      write.release();
      expect(await pending).toMatchObject({
        outcome: "aborted",
        code: "MP_DB_TRANSACTION_ABORTED",
        sqlState: "40001",
      });
      expect(a.diagnostics()).toMatchObject({ code: "MP_DB_TRANSACTION_ABORTED" });
      expect(a.diagnostics().trace.find((entry) => entry.sqlState === "40001")).toMatchObject({
        kind: "body",
        delegated: true,
        outcome: "server_rejected",
      });
      expect(a.budgetSnapshot()).toMatchObject({
        attempts: 1,
        delegated: 8,
        acknowledged: 7,
        serverRejected: 1,
        unresolved: 0,
      });
      expect(a.diagnostics().trace.filter((entry) => entry.kind === "begin")).toHaveLength(1);
      expect((await h.observer.query("SELECT value FROM b2ba_probe WHERE id=205")).rows).toEqual([
        { value: 1 },
      ]);
    } finally {
      write.release();
      await bounded(pending, "SERIAL_FINALLY");
    }
  });

  it("records an actual deferred-constraint COMMIT rejection as aborted", async () => {
    queryFault(async (_sql, _client, delegate) => {
      try {
        return await delegate();
      } catch (error) {
        expect(error).toBeInstanceOf(pg.DatabaseError);
        throw error;
      }
    });
    await h.observer.query(
      "CREATE TABLE b2bb_deferred(id integer PRIMARY KEY DEFERRABLE INITIALLY DEFERRED)",
    );
    const a = owned.create(config(h));
    await a.acquire();
    expect(
      await a.transaction(
        0,
        async (tx) => tx.$executeRaw`INSERT INTO b2bb_deferred(id) VALUES(1),(1)`,
      ),
    ).toMatchObject({ outcome: "aborted", code: "MP_DB_TRANSACTION_ABORTED", sqlState: "23505" });
    expect(a.diagnostics()).toMatchObject({ code: "MP_DB_SERVER_REJECTED" });
    expect(a.diagnostics().trace.at(-1)).toMatchObject({
      kind: "commit",
      delegated: true,
      outcome: "server_rejected",
      sqlState: "23505",
    });
    expect(a.budgetSnapshot()).toMatchObject({
      attempts: 1,
      delegated: 7,
      acknowledged: 6,
      serverRejected: 1,
      unresolved: 0,
    });
    expect((await a.close()).cleanup).toBe("disposed");
    expect((await h.observer.query("SELECT 1 FROM b2bb_deferred")).rowCount).toBe(0);
  });

  it("does not permit a swallowed server error to queue productive SQL or claim a successful COMMIT", async () => {
    const a = owned.create(config(h));
    await a.acquire();
    expect(
      (
        await a.transaction(0, async (tx) => {
          try {
            await tx.$queryRaw`SELECT 1/0`;
          } catch {
            /* Intentionally swallowed by a hostile internal callback. */
          }
          return 1;
        })
      ).outcome,
    ).not.toBe("committed");
    expect(a.diagnostics().trace.some((entry) => entry.kind === "commit" && entry.delegated)).toBe(
      false,
    );
    expect((await a.close()).cleanup).toBe("disposed");
  });

  it("retains uncertainty on actual connection termination during COMMIT delegation", async () => {
    queryFault(async (sql, client, delegate) => {
      const pending = delegate();
      void pending.catch(() => {});
      if (sql === "COMMIT") await client.end();
      return pending;
    });
    const a = owned.create(config(h));
    await a.acquire();
    const result = await a.transaction(
      0,
      async (tx) => tx.$executeRaw`INSERT INTO b2ba_probe(id,value) VALUES(208,1)`,
    );
    expect(result.outcome).toBe("unknown");
    expect((await a.close()).cleanup).toBe("disposed");
    // Both server race outcomes are legal; neither is inferred from local disconnection.
    const rows = (await h.observer.query("SELECT value FROM b2ba_probe WHERE id=208")).rows;
    expect(rows).toEqual(rows.length ? [{ value: 1 }] : []);
    expect(a.budgetSnapshot().attempts).toBe(1);
  });

  it("enforces its own COMMIT window when a real acknowledgment is withheld", async () => {
    const committed = gate();
    const resume = gate();
    queryFault(async (sql, _client, delegate) => {
      const result = await delegate();
      if (sql === "COMMIT") {
        committed.release();
        await bounded(resume.promise, "LATE_ACK");
      }
      return result;
    });
    const a = owned.create(config(h, [{ phase: "claim", sql: 8, windowMs: 500, poolWaitMs: 100 }]));
    await a.acquire();
    const pending = a.transaction(
      0,
      async (tx) => tx.$executeRaw`INSERT INTO b2ba_probe(id,value) VALUES(209,1)`,
    );
    try {
      await bounded(committed.promise, "ACK_SERVER_COMMITTED");
      expect((await h.observer.query("SELECT value FROM b2ba_probe WHERE id=209")).rows).toEqual([
        { value: 1 },
      ]);
      expect(await bounded(pending, "OWNER_COMMIT_WINDOW")).toMatchObject({ outcome: "unknown" });
      expect(a.state).not.toBe("active");
      resume.release();
      expect((await a.close()).cleanup).toBe("disposed");
    } finally {
      resume.release();
      await bounded(pending, "COMMIT_WINDOW_FINALLY");
    }
  });

  it("classifies a server-confirmed deadlock using real established wait edges", async () => {
    await h.observer.query("INSERT INTO b2ba_probe(id,value) VALUES(206,0),(207,0)");
    const other = await h.client();
    await other.query("BEGIN");
    await other.query("SET LOCAL deadlock_timeout='2s'");
    await other.query("UPDATE b2ba_probe SET value=1 WHERE id=207");
    const pid = (await other.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
    const first = gate();
    const next = gate();
    const a = owned.create(config(h));
    await a.acquire();
    const pending = a.transaction(0, async (tx) => {
      await tx.$queryRaw`SELECT set_config('deadlock_timeout','50ms',true)`;
      await tx.$executeRaw`UPDATE b2ba_probe SET value=2 WHERE id=206`;
      first.release();
      await bounded(next.promise, "DEADLOCK_NEXT");
      await tx.$executeRaw`UPDATE b2ba_probe SET value=2 WHERE id=207`;
    });
    let otherWrite: ReturnType<typeof outcome> | undefined;
    try {
      await bounded(first.promise, "FIRST_LOCK");
      otherWrite = outcome(other.query("UPDATE b2ba_probe SET value=1 WHERE id=206"));
      await until(
        async () =>
          (await h.observer.query("SELECT cardinality(pg_blocking_pids($1)) AS n", [pid])).rows[0]
            .n > 0,
        "DEADLOCK_EDGE",
      );
      next.release();
      expect(await pending).toMatchObject({ outcome: "aborted", sqlState: "40P01" });
      await bounded(otherWrite, "OTHER_WRITE");
      expect(a.budgetSnapshot().attempts).toBe(1);
    } finally {
      next.release();
      await other.query("ROLLBACK");
      await bounded(pending, "DEADLOCK_FINALLY");
    }
    expect(
      (await h.observer.query("SELECT value FROM b2ba_probe WHERE id IN (206,207)")).rows,
    ).toEqual([{ value: 0 }, { value: 0 }]);
  });
});
