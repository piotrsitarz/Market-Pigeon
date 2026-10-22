import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type pg from "pg";
import { withMetadataStateRows } from "../../../apps/indexer/src/metadataTransactions.js";
import { stateFence, type MetadataState } from "../../../apps/indexer/src/metadataTransitions.js";
import { createHarness, until, type Harness } from "./postgresHarness.js";
import { bounded, gate } from "./driverFaults.js";
import { config, owners, queryFault } from "./metadataOperatorTestSupport.js";
import {
  fixture,
  hold,
  invalidations,
  observed,
  participant,
  seedParents,
} from "./metadataStateTestSupport.js";

describe("B2B-C real state rows through the owner and dispatch guard", () => {
  let h: Harness;
  const owned = owners();
  beforeAll(async () => {
    h = await createHarness();
    await seedParents(h);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await owned.close();
  });
  afterAll(async () => {
    await h?.close();
  });
  async function owner(sql = 24) {
    const a = owned.create(config(h, [{ phase: "claim", sql, windowMs: 3000, poolWaitMs: 500 }]));
    await a.acquire();
    return a;
  }
  async function expired(row: MetadataState) {
    await until(
      async () =>
        (
          await h.observer.query(`SELECT clock_timestamp()>=$1::timestamptz AS expired`, [
            row.leaseExpiresAt,
          ])
        ).rows[0].expired,
      "DATABASE_LEASE_EXPIRY",
      500,
    );
  }
  async function waiting(id: string) {
    await until(
      async () =>
        (
          await h.observer.query(
            `SELECT 1 FROM pg_stat_activity WHERE application_name='mp-metadata-operator' AND wait_event_type='Lock' AND query LIKE '%FOR UPDATE%' AND query IS NOT NULL`,
          )
        ).rowCount === 1,
      `LOCK_WAIT_${id}`,
      400,
    );
  }

  it("locks all three rows in deterministic order before callback/DML and measures actual SQL", async () => {
    const rows = await Promise.all([fixture(h), fixture(h), fixture(h)]);
    const a = await owner(14);
    const locks: string[] = [];
    let updates = 0;
    queryFault(async (sql, _client, delegate, values) => {
      if (sql.includes("FOR UPDATE")) locks.push(String(values[0]));
      expect(sql).not.toContain(rows[0].assurancePayload);
      if (sql.trim().startsWith('UPDATE "MetadataEnrichmentState"')) {
        updates++;
        expect(locks).toHaveLength(3);
      }
      return delegate();
    });
    const result = await withMetadataStateRows(
      a,
      0,
      [...rows].reverse().map((r) => participant(r)),
      async (locked) => {
        expect(locked.map((r) => r.id)).toEqual(rows.map((r) => r.id).sort());
        expect(locks).toEqual(rows.map((r) => r.id).sort());
        for (const row of rows)
          await expect(
            h.observer.query(
              `SELECT id FROM "MetadataEnrichmentState" WHERE id=$1 FOR UPDATE NOWAIT`,
              [row.id],
            ),
          ).rejects.toMatchObject({ code: "55P03" });
        return invalidations(locked);
      },
    );
    expect(result).toMatchObject({
      outcome: "committed",
      value: {
        authority: "state-row-only",
        rows: rows
          .map((r) => ({ id: r.id, generation: "1", revision: "1" }))
          .sort((a, b) => (a.id < b.id ? -1 : 1)),
      },
    });
    expect(updates).toBe(3);
    // 1 acquire + 1 health + 3 startup + 3 resolve + 3 lock + 1 clock + 3 DML + 1 COMMIT.
    expect(a.budgetSnapshot()).toMatchObject({
      attempts: 1,
      delegated: 16,
      acknowledged: 16,
      reservedSql: 17,
      unresolved: 0,
    });
    console.info(
      JSON.stringify({
        event: "metadata_state_batch_measurement",
        rows: 3,
        lazy: false,
        budget: a.budgetSnapshot(),
      }),
    );
    for (const row of rows)
      expect(await observed(h, row.id)).toMatchObject({
        phase: "blocked",
        generation: "1",
        revision: "1",
      });
  });
  it.each([
    ["ownerRunId", "00000000-0000-4000-8000-000000000009"],
    ["generation", "2"],
    ["revision", "2"],
    ["phase", "observation_pending"],
    ["activeOrdinal", "2"],
    ["pendingOrdinal", "1"],
    ["id", "different-row"],
  ])("rolls back on mismatched %s", async (key, value) => {
    const row = await fixture(h, { claimed: true });
    const a = await owner();
    const callback = vi.fn(invalidations);
    const result = await withMetadataStateRows(
      a,
      0,
      [{ expected: { ...stateFence(row, "live"), [key]: value }, create: null }],
      callback,
    );
    expect(result.outcome).not.toBe("committed");
    expect(callback).not.toHaveBeenCalled();
    expect(await observed(h, row.id)).toMatchObject({
      phase: "claimed",
      generation: "1",
      revision: "1",
    });
  });
  it("rejects an expired live lease after locking", async () => {
    const row = await fixture(h, { claimed: true, leaseMs: -1 });
    const a = await owner();
    expect((await withMetadataStateRows(a, 0, [participant(row)], invalidations)).outcome).not.toBe(
      "committed",
    );
    expect((await observed(h, row.id)).phase).toBe("claimed");
  });
  it("checks clock_timestamp after a real lock wait expires the lease", async () => {
    const a = await owner();
    const row = await fixture(h, { claimed: true, leaseMs: 180 });
    const blocker = await h.client();
    await blocker.query("BEGIN");
    await blocker.query(`SELECT id FROM "MetadataEnrichmentState" WHERE id=$1 FOR UPDATE`, [
      row.id,
    ]);
    const callback = vi.fn(invalidations);
    const pending = withMetadataStateRows(a, 0, [participant(row)], callback);
    try {
      await waiting(row.id);
      await expired(row);
      await blocker.query("COMMIT");
      expect((await pending).outcome).not.toBe("committed");
      expect(callback).not.toHaveBeenCalled();
      expect((await observed(h, row.id)).phase).toBe("claimed");
    } finally {
      await blocker.query("ROLLBACK");
      await bounded(pending, "LEASE_WAIT_FINALLY");
    }
  });
  it("repeats the live lease check in final conditional DML and rolls the entire batch back", async () => {
    const a = await owner();
    const first = await fixture(h);
    const row = await fixture(h, { claimed: true, leaseMs: 160 });
    const result = await withMetadataStateRows(
      a,
      0,
      [participant(first), participant(row)],
      async (states) => {
        await expired(row);
        return invalidations(states);
      },
    );
    expect(result.outcome).toBe("aborted");
    expect((await observed(h, first.id)).phase).toBe("idle");
    expect((await observed(h, row.id)).phase).toBe("claimed");
    expect(a.budgetSnapshot().unresolved).toBe(0);
  });
  it("accepts valid fenced DML with delayed COMMIT after nominal lease expiry", async () => {
    const a = await owner();
    const row = await fixture(h, { claimed: true, leaseMs: 180 });
    const reached = gate();
    const resume = gate();
    queryFault(async (sql, _client, delegate) => {
      if (sql === "COMMIT") {
        reached.release();
        await bounded(resume.promise, "DELAYED_COMMIT");
      }
      return delegate();
    });
    const pending = withMetadataStateRows(a, 0, [participant(row)], invalidations);
    try {
      await bounded(reached.promise, "DML_FINISHED");
      expect((await observed(h, row.id)).phase).toBe("claimed");
      await expired(row);
      resume.release();
      expect((await pending).outcome).toBe("committed");
      expect((await observed(h, row.id)).phase).toBe("blocked");
    } finally {
      resume.release();
      await bounded(pending, "DELAYED_FINALLY");
    }
  });
  it("rolls back every row when the final mandatory update affects zero rows", async () => {
    const rows = [await fixture(h), await fixture(h)];
    const a = await owner();
    // Real trigger suppresses precisely the second UPDATE; affected count is actually zero.
    await h.observer.query(
      `CREATE FUNCTION b2bc_suppress() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id = '${rows[1].id}' THEN RETURN NULL; END IF; RETURN NEW; END $$`,
    );
    await h.observer.query(
      `CREATE TRIGGER b2bc_suppress BEFORE UPDATE ON "MetadataEnrichmentState" FOR EACH ROW EXECUTE FUNCTION b2bc_suppress()`,
    );
    try {
      expect(
        (
          await withMetadataStateRows(
            a,
            0,
            rows.map((r) => participant(r)),
            invalidations,
          )
        ).outcome,
      ).toBe("aborted");
      for (const row of rows) expect((await observed(h, row.id)).phase).toBe("idle");
      expect(a.budgetSnapshot()).toMatchObject({
        attempts: 1,
        delegated: 13,
        acknowledged: 13,
        unresolved: 0,
      });
      console.info(
        JSON.stringify({
          event: "metadata_state_zero_row_measurement",
          budget: a.budgetSnapshot(),
        }),
      );
    } finally {
      await h.observer.query('DROP TRIGGER b2bc_suppress ON "MetadataEnrichmentState"');
      await h.observer.query("DROP FUNCTION b2bc_suppress()");
    }
  });
  it("lazy-creates pristine state, never overwrites a unique-key winner, and accounts for insertion", async () => {
    const row = await fixture(h, { insert: false });
    const a = await owner(9);
    expect(
      (await withMetadataStateRows(a, 0, [participant(row, "absent", true)], invalidations))
        .outcome,
    ).toBe("committed");
    expect(a.budgetSnapshot()).toMatchObject({ delegated: 11, acknowledged: 11, reservedSql: 12 });
    console.info(
      JSON.stringify({
        event: "metadata_state_batch_measurement",
        rows: 1,
        lazy: true,
        budget: a.budgetSnapshot(),
      }),
    );
    const b = await ownerAfterClose(a);
    expect(
      (await withMetadataStateRows(b, 0, [participant(row, "absent", true)], invalidations))
        .outcome,
    ).not.toBe("committed");
    expect((await observed(h, row.id)).generation).toBe("1");
  });
  it("measures the complete three-row lazy envelope without increasing resource ceilings", async () => {
    const rows = [
      await fixture(h, { insert: false }),
      await fixture(h, { insert: false }),
      await fixture(h, { insert: false }),
    ];
    const a = await owner(17);
    expect(
      (
        await withMetadataStateRows(
          a,
          0,
          rows.map((r) => participant(r, "absent", true)),
          invalidations,
        )
      ).outcome,
    ).toBe("committed");
    expect(a.budgetSnapshot()).toMatchObject({
      attempts: 1,
      delegated: 19,
      acknowledged: 19,
      reservedSql: 20,
    });
    console.info(
      JSON.stringify({
        event: "metadata_state_batch_measurement",
        rows: 3,
        lazy: true,
        budget: a.budgetSnapshot(),
      }),
    );
  });
  it("rolls lazy creation back with the whole batch after a mandatory zero-row DML", async () => {
    const row = await fixture(h, { insert: false });
    const a = await owner();
    await h.observer.query(
      `CREATE FUNCTION b2bc_no_update() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$`,
    );
    await h.observer.query(
      `CREATE TRIGGER b2bc_no_update BEFORE UPDATE ON "MetadataEnrichmentState" FOR EACH ROW EXECUTE FUNCTION b2bc_no_update()`,
    );
    try {
      expect(
        (await withMetadataStateRows(a, 0, [participant(row, "absent", true)], invalidations))
          .outcome,
      ).toBe("aborted");
      expect(await observed(h, row.id)).toBeUndefined();
    } finally {
      await h.observer.query('DROP TRIGGER b2bc_no_update ON "MetadataEnrichmentState"');
      await h.observer.query("DROP FUNCTION b2bc_no_update()");
    }
  });
  it("keeps a real deferred COMMIT rejection aborted and rolls back metadata rows", async () => {
    const row = await fixture(h);
    const a = await owner();
    await h.observer.query(
      `CREATE FUNCTION b2bc_abort_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION USING ERRCODE='23505', MESSAGE='synthetic deferred rejection'; END $$`,
    );
    await h.observer.query(
      `CREATE CONSTRAINT TRIGGER b2bc_abort_commit AFTER UPDATE ON "MetadataEnrichmentState" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION b2bc_abort_commit()`,
    );
    try {
      expect(await withMetadataStateRows(a, 0, [participant(row)], invalidations)).toMatchObject({
        outcome: "aborted",
        sqlState: "23505",
      });
      expect((await observed(h, row.id)).phase).toBe("idle");
      expect(a.budgetSnapshot()).toMatchObject({ attempts: 1, serverRejected: 1, unresolved: 0 });
    } finally {
      await h.observer.query('DROP TRIGGER b2bc_abort_commit ON "MetadataEnrichmentState"');
      await h.observer.query("DROP FUNCTION b2bc_abort_commit()");
    }
  });
  it("counts denied COMMIT and rolls back after exhausting a preplanned SQL slot", async () => {
    const row = await fixture(h);
    const a = await owner(7);
    const result = await withMetadataStateRows(a, 0, [participant(row)], invalidations);
    expect(result.outcome).not.toBe("committed");
    expect(result.value).toBeUndefined();
    expect(a.budgetSnapshot()).toMatchObject({
      attempts: 1,
      attempted: 10,
      denied: 1,
      delegated: 9,
      acknowledged: 9,
      unresolved: 0,
    });
    // Denial closes productive admission and disposes the connection. Cleanup
    // need not dispatch ROLLBACK; the reserved slot is not a refund or retry.
    expect((await a.close()).cleanup).toBe("disposed");
    expect((await observed(h, row.id)).phase).toBe("idle");
  });
  it.each(["missing", "duplicate", "foreign", "claim"])(
    "rejects a %s command batch without any state change",
    async (mode) => {
      const row = await fixture(h);
      const a = await owner();
      const result = await withMetadataStateRows(
        a,
        0,
        [participant(row)],
        async () =>
          (mode === "missing"
            ? []
            : mode === "duplicate"
              ? [
                  { id: row.id, ...hold },
                  { id: row.id, ...hold },
                ]
              : mode === "foreign"
                ? [{ id: "foreign-state", ...hold }]
                : [
                    {
                      id: row.id,
                      kind: "reserve",
                      ownerRunId: "00000000-0000-4000-8000-000000000001",
                      leaseMs: "1000",
                    },
                  ]) as Awaited<ReturnType<typeof invalidations>>,
      );
      expect(result.outcome).not.toBe("committed");
      expect((await observed(h, row.id)).phase).toBe("idle");
      expect(a.diagnostics().trace.filter((t) => t.kind === "commit")).toHaveLength(0);
    },
  );
  async function ownerAfterClose(a: Awaited<ReturnType<typeof owner>>) {
    await a.close();
    return owner();
  }
  it("bounds a lazy creation race without adopting or overwriting the concurrent winner", async () => {
    const row = await fixture(h, { insert: false });
    const blocker = await h.client();
    await blocker.query("BEGIN");
    await blocker.query(
      `INSERT INTO "MetadataEnrichmentState" (id,"assetId","eligibilityOutcomeId","assuranceId","assurancePayload","updatedAt") VALUES ($1,$2,$3,$4,$5,clock_timestamp())`,
      [row.id, row.assetId, row.eligibilityOutcomeId, row.assuranceId, row.assurancePayload],
    );
    const a = await owner();
    const entered = gate();
    queryFault(async (sql, _client, delegate) => {
      if (sql.includes('INSERT INTO "MetadataEnrichmentState"')) entered.release();
      return delegate();
    });
    const pending = withMetadataStateRows(a, 0, [participant(row, "absent", true)], invalidations);
    try {
      await bounded(entered.promise, "LAZY_DISPATCHED");
      await until(
        async () =>
          (
            await h.observer.query(
              `SELECT 1 FROM pg_stat_activity WHERE application_name='mp-metadata-operator' AND wait_event_type='Lock'`,
            )
          ).rowCount === 1,
        "LAZY_INSERT_WAIT",
        400,
      );
      await blocker.query("COMMIT");
      expect(await pending).toMatchObject({ outcome: "aborted", sqlState: "40001" });
      expect((await observed(h, row.id)).phase).toBe("idle");
      expect(a.budgetSnapshot().attempts).toBe(1);
    } finally {
      await blocker.query("ROLLBACK");
      await bounded(pending, "LAZY_FINALLY");
    }
  });
  it("rejects an incompatible natural-key winner after locking it", async () => {
    const row = await fixture(h);
    const a = await owner();
    const other = { ...row, id: "different-candidate-id" };
    expect(
      (await withMetadataStateRows(a, 0, [participant(other, "absent", true)], invalidations))
        .outcome,
    ).not.toBe("committed");
    expect((await observed(h, row.id)).phase).toBe("idle");
  });
  it("successor generation locking first fences the old owner through a real SERIALIZABLE abort", async () => {
    const row = await fixture(h, { claimed: true });
    const blocker = await h.client();
    await blocker.query("BEGIN");
    await blocker.query(
      `UPDATE "MetadataEnrichmentState" SET generation=generation+1,revision=revision+1 WHERE id=$1`,
      [row.id],
    );
    const a = await owner();
    const pending = withMetadataStateRows(a, 0, [participant(row)], invalidations);
    try {
      await waiting(row.id);
      await blocker.query("COMMIT");
      expect(await pending).toMatchObject({ outcome: "aborted", sqlState: "40001" });
      expect(await observed(h, row.id)).toMatchObject({
        generation: "2",
        revision: "2",
        phase: "claimed",
      });
      expect(a.budgetSnapshot().attempts).toBe(1);
    } finally {
      await blocker.query("ROLLBACK");
      await bounded(pending, "SUCCESSOR_FINALLY");
    }
  });
  it("previous owner locking first keeps its write ahead of a competing successor", async () => {
    const row = await fixture(h, { claimed: true });
    const a = await owner();
    const held = gate();
    const resume = gate();
    const other = await h.client();
    const pending = withMetadataStateRows(a, 0, [participant(row)], async (states) => {
      held.release();
      await bounded(resume.promise, "PREVIOUS_LOCK_HOLD");
      return invalidations(states);
    });
    try {
      await bounded(held.promise, "PREVIOUS_LOCKED");
      await other.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
      const pid = (await other.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
      const attempt = other
        .query(`SELECT * FROM "MetadataEnrichmentState" WHERE id=$1 FOR UPDATE`, [row.id])
        .then(
          () => "locked",
          (error: unknown) => (error as { code: string }).code,
        );
      await until(
        async () =>
          (
            await h.observer.query(
              `SELECT 1 FROM pg_stat_activity WHERE pid=$1 AND wait_event_type='Lock'`,
              [pid],
            )
          ).rowCount === 1,
        "SUCCESSOR_WAITING",
        400,
      );
      resume.release();
      expect((await pending).outcome).toBe("committed");
      expect(await bounded(attempt, "SUCCESSOR_CONFLICT")).toBe("40001");
      expect((await observed(h, row.id)).generation).toBe("2");
    } finally {
      resume.release();
      await other.query("ROLLBACK");
      await bounded(pending, "PREVIOUS_FINALLY");
    }
  });
  it("bounds a real row lock timeout without callback, mutation or retry", async () => {
    const row = await fixture(h);
    const blocker = await h.client();
    await blocker.query("BEGIN");
    await blocker.query(`SELECT id FROM "MetadataEnrichmentState" WHERE id=$1 FOR UPDATE`, [
      row.id,
    ]);
    const a = await owner();
    const callback = vi.fn(invalidations);
    try {
      expect(await withMetadataStateRows(a, 0, [participant(row)], callback)).toMatchObject({
        outcome: "aborted",
        sqlState: "55P03",
      });
      expect(callback).not.toHaveBeenCalled();
      expect((await observed(h, row.id)).phase).toBe("idle");
      expect(a.budgetSnapshot().attempts).toBe(1);
    } finally {
      await blocker.query("ROLLBACK");
    }
  });
  it.each(["cancel", "shutdown", "advisory_loss"])(
    "revokes a held callback on %s and rejects late writes",
    async (mode) => {
      const row = await fixture(h);
      const controller = new AbortController();
      const a = owned.create({ ...config(h), signal: controller.signal });
      let advisory: pg.Client | undefined;
      queryFault(async (sql, client, delegate) => {
        if (sql.includes("pg_try_advisory_lock")) advisory = client;
        return delegate();
      });
      await a.acquire();
      const held = gate();
      const resume = gate();
      const pending = withMetadataStateRows(a, 0, [participant(row)], async (states) => {
        held.release();
        await bounded(resume.promise, "CANCEL_CALLBACK");
        return invalidations(states);
      });
      try {
        await bounded(held.promise, "CALLBACK_ENTERED");
        if (mode === "cancel") controller.abort();
        else if (mode === "shutdown") void a.close();
        else advisory!.emit("error", new Error("synthetic-session-loss"));
        resume.release();
        expect((await pending).outcome).not.toBe("committed");
        expect((await a.close()).cleanup).toBe("disposed");
        expect((await observed(h, row.id)).phase).toBe("idle");
      } finally {
        resume.release();
        await bounded(pending, "CANCEL_FINALLY");
      }
    },
  );
  it("rejects malformed assurance before transaction admission", async () => {
    const row = await fixture(h);
    const a = await owner();
    await expect(
      withMetadataStateRows(
        a,
        0,
        [{ expected: { ...stateFence(row, "absent"), assurancePayload: "{}" }, create: null }],
        invalidations,
      ),
    ).rejects.toThrow("MP_DB_VALIDATION_FAILED");
    expect(a.budgetSnapshot().attempts).toBe(0);
    expect((await observed(h, row.id)).phase).toBe("idle");
  });
  it.each(["EPIPE", "40001"])(
    "preserves uncertainty after lost COMMIT acknowledgment with lookalike %s",
    async (code) => {
      const row = await fixture(h);
      const a = await owner();
      queryFault(async (sql, _client, delegate) => {
        const result = await delegate();
        if (sql === "COMMIT")
          throw Object.assign(new Error("secret-driver-detail"), {
            code,
            name: "error",
            severity: "ERROR",
          });
        return result;
      });
      const result = await withMetadataStateRows(a, 0, [participant(row)], invalidations);
      expect(result).toEqual({ outcome: "unknown", code: "MP_DB_COMMIT_UNKNOWN" });
      expect((await observed(h, row.id)).phase).toBe("blocked");
      expect(a.budgetSnapshot()).toMatchObject({ unresolved: 1, serverRejected: 0, attempts: 1 });
      expect((await a.close()).cleanup).toBe("disposed");
      await expect(withMetadataStateRows(a, 0, [participant(row)], invalidations)).rejects.toThrow(
        "MP_DB_ADMISSION_CLOSED",
      );
      expect(JSON.stringify(a.diagnostics())).not.toContain("secret-driver-detail");
    },
  );
  it("requires all mandatory commands and does not dispatch hostile values as SQL", async () => {
    const row = await fixture(h);
    const a = await owner();
    const result = await withMetadataStateRows(a, 0, [participant(row)], async () => [
      { id: row.id, ...hold, holdCode: "x'; SELECT 1; --" },
    ]);
    expect(result.outcome).not.toBe("committed");
    expect((await observed(h, row.id)).phase).toBe("idle");
    expect(a.diagnostics().trace.filter((t) => t.kind === "commit")).toHaveLength(0);
  });
});
