// Never selected by default Vitest or *.postgres.test.ts discovery.
// Pending: PD1-11 expiry-after-lock schedule, PD1-14 U/B_read semantics, and full
// selected-profile traces. These probe cases cannot establish full D5 feasibility.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  D1Error,
  Invocation,
  internalDelta,
  newInvocation,
  openFixture,
  participants,
  report,
  readTargetCensus,
  seedClaim,
  within,
  type Fixture,
  type Worker,
} from "./metadataPortableD1Support.js";

describe("Portable D1 ordinary PostgreSQL falsification (explicit authorization only)", () => {
  let f: Fixture;
  const runs: Invocation[] = [];
  beforeEach(async () => {
    f = await openFixture("safe");
  });
  afterEach(async () => {
    const settled = await Promise.allSettled(runs.splice(0).map((i) => i.close()));
    if (f) await f.close();
    expect(settled.every((r) => r.status === "fulfilled")).toBe(true);
  });
  const run = async (
    profile: "ACQUIRE" | "RECOVER" = "ACQUIRE",
    ids: readonly number[] = [1],
    reserved = 48,
  ) => {
    const i = await newInvocation(f, profile, ids, reserved);
    runs.push(i);
    return i;
  };
  async function seeded(ids: readonly number[] = [1]) {
    const i = await run("ACQUIRE", ids);
    await seedClaim(i, ids);
    const capability = i.capability!;
    await i.close();
    return capability;
  }
  async function checkpoint(w: Worker, ids: readonly number[], affected: number) {
    await w.checkpoint(ids, await w.revision(), affected);
  }

  it("PD1-17: a real all-zero bootstrap census is accepted before any fixture DDL", () => {
    expect(f.initialTargetCensus).toEqual({ n: 0, databases: 0, roles: 0 });
    const census = f.trace.findIndex((e) => e.id === "target.prepared");
    const ddl = f.trace.findIndex((e) => e.id === "database.create");
    expect(census).toBeGreaterThanOrEqual(0);
    expect(ddl).toBeGreaterThan(census);
    expect(f.trace[census].outcome).toBe("acknowledged");
  });
  it("PD1-17: a real incomplete aggregate projection cannot supply census evidence", async () => {
    await expect(
      readTargetCensus(
        () =>
          f.observe(
            "SELECT count(*)::int AS n FROM pg_catalog.pg_prepared_xacts",
            [],
            "census.incomplete",
          ),
        "unused",
        "unused",
      ),
    ).rejects.toThrow("D1_TARGET_CENSUS_INCOMPLETE");
  });
  it("PD1-17: a real catalog permission failure is not treated as an empty census", async () => {
    const c = await f.worker();
    try {
      await expect(
        readTargetCensus(
          () =>
            f.sql(
              "fixture",
              "census.permission",
              "SELECT count(*)::int AS n FROM pg_catalog.pg_authid",
              [],
              c,
            ),
          "unused",
          "unused",
        ),
      ).rejects.toThrow("D1_SQL_42501");
    } finally {
      await c.close();
    }
  });

  it.each(["commit", "rollback"] as const)(
    "PD1-01: old control lock and invisible claim block takeover until %s",
    async (end) => {
      const old = await run();
      const w = await old.begin();
      await w.guard();
      await w.insert(1);
      expect(await f.probes()).toEqual([]);
      await old.releaseAdmission();
      const replacement = new Invocation(f, 32, 1);
      runs.push(replacement);
      const takeover = replacement.admit("RECOVER").then(
        () => ({ ok: true, code: "" }),
        (e) => ({ ok: false, code: (e as D1Error).code }),
      );
      try {
        await within(replacement.readDispatched.promise, 1_000);
        await f.barrier(() => f.blocked(replacement.admissionPid, w.pid), "TAKEOVER_WAITING", 400);
        expect((await f.state()).status).toBe("INTENT");
        if (end === "commit") {
          await checkpoint(w, [1], 1);
          await w.commit();
        } else await w.rollback();
        const result = await takeover;
        // A snapshot conflict/lock timeout is safe; no same-invocation retry.
        if (!result.ok)
          expect(["D1_SQL_40001", "D1_SQL_55P03", "D1_SQL_57014", "D1_DEADLINE"]).toContain(
            result.code,
          );
        expect(await f.probes()).toHaveLength(end === "commit" ? 1 : 0);
        report(`PD1-01-${end}`, {
          old: old.ledger.snapshot(),
          replacement: replacement.ledger.snapshot(),
        });
      } finally {
        await w.close();
        await takeover;
      }
    },
  );

  it("PD1-02/05: takeover commits before a stale worker reconnects and guards", async () => {
    const stale = await seeded();
    const before = await f.probes();
    const current = await run("RECOVER");
    expect(BigInt(current.capability!.generation)).toBeGreaterThan(BigInt(stale.generation));
    // O was admissible under the old CLAIMED authority; R never was.
    const w = await current.begin("O", stale);
    await expect(w.guard()).rejects.toThrow("D1_SQL_P0001");
    await w.rollback();
    expect(await f.probes()).toEqual(before);
  });

  it.each([
    "SELECT * FROM mp_d1.execution_control",
    "SELECT mp_d1.admission_read()",
    "SELECT mp_d1.rotate(0,'00000000-0000-0000-0000-000000000001',decode(repeat('00',32),'hex'),'ACQUIRE','00000000-0000-0000-0000-000000000001',ARRAY[1])",
    "DELETE FROM mp_d1.probe",
    "TRUNCATE mp_d1.probe",
    "ALTER TABLE mp_d1.probe DISABLE TRIGGER ALL",
    "SET session_replication_role=replica",
    "CREATE TABLE mp_d1.evil(id integer)",
    "CREATE TEMP TABLE execution_control(id integer)",
    "COPY mp_d1.probe FROM '/nonexistent-d1-fixture-file'",
  ])("PD1-16: restricted raw SQL is denied: %s", async (sql) => {
    const c = await f.worker();
    await expect(f.sql("fixture", "bypass", sql, [], c)).rejects.toThrow("D1_SQL_42501");
    await c.close();
  });

  it("PD1-05/06: direct DML, forged GUCs and role escalation cannot mint authority", async () => {
    const authority = await seeded();
    const before = await f.probes();
    for (const forged of [false, true]) {
      const c = await f.worker();
      await f.sql("fixture", "bypass.begin", "BEGIN", [], c);
      if (forged)
        await f.sql(
          "fixture",
          "bypass.context",
          "SELECT set_config('mp_d1.context',$1,true)",
          [
            JSON.stringify({
              generation: authority.generation,
              run: authority.run,
              secret: authority.secret,
            }),
          ],
          c,
        );
      await expect(
        f.sql("fixture", "bypass.update", "UPDATE mp_d1.probe SET value=99", [], c),
      ).rejects.toThrow("D1_SQL_P0001");
      await f.sql("fixture", "bypass.rollback", "ROLLBACK", [], c);
      await c.close();
    }
    for (const role of [f.roles.owner, f.roles.admission]) {
      for (const sql of [`SET ROLE ${role}`, `SET SESSION AUTHORIZATION ${role}`]) {
        const c = await f.worker();
        await expect(f.sql("fixture", "bypass.role", sql, [], c)).rejects.toThrow("D1_SQL_42501");
        await c.close();
      }
    }
    expect(await f.probes()).toEqual(before);
  });

  it("PD1-07: a SERIALIZABLE snapshot established before takeover cannot write", async () => {
    const old = await run();
    const w = await old.begin();
    await w.query("snapshot", "SELECT count(*) FROM mp_d1.probe");
    await old.releaseAdmission();
    const replacement = await run("RECOVER");
    await expect(w.guard()).rejects.toThrow("D1_SQL_40001");
    await w.rollback();
    expect(await f.probes()).toEqual([]);
    expect((await f.state()).generation).toBe(replacement.capability!.generation);
  });

  it.each([1, 3])(
    "PD1-09: %i participant probe effects and checkpoint commit together",
    async (n) => {
      const ids = participants(Array.from({ length: n }, (_, i) => i + 1));
      const i = await run("ACQUIRE", ids);
      await seedClaim(i, ids);
      const state = await f.state();
      expect(state.open_xid).toBeNull();
      expect(state.manifest.participants).toHaveLength(n);
      expect(state.checkpoint.affected).toBe(n);
      expect(await f.probes()).toHaveLength(n);
      report("PD1-09-commit", { n, ledger: i.ledger.snapshot() });
    },
  );

  it("PD1-09: last CAS failure rolls back all three participants and checkpoint", async () => {
    await seeded([1, 2, 3]);
    const probes = await f.probes(),
      control = await f.state();
    const i = await run("RECOVER", [1, 2, 3]);
    const admitted = await f.state();
    const w = await i.begin("R");
    await w.guard();
    await w.lock([1, 2, 3]);
    await w.projection();
    await w.update(1);
    await w.update(2);
    await expect(w.update(3, 99)).rejects.toThrow("D1_CAS_FAILED");
    await w.rollback();
    expect(await f.probes()).toEqual(probes);
    const after = await f.state();
    expect(after.revision).toBe(admitted.revision);
    expect(after.manifest).toEqual(control.manifest);
    expect(after.checkpoint).toEqual(control.checkpoint);
  });

  it("PD1-09: a fourth participant aborts rather than truncating the set", async () => {
    const i = await run("ACQUIRE", [1, 2, 3]);
    const w = await i.begin();
    await w.guard();
    for (const id of [1, 2, 3]) await w.insert(id);
    await expect(w.insert(4)).rejects.toThrow("D1_SQL_P0001");
    await w.rollback();
    expect(await f.probes()).toEqual([]);
  });
  it("PD1-09: recovery cannot truncate an already sealed three-participant manifest", async () => {
    await seeded([1, 2, 3]);
    const before = await f.probes();
    const i = await run("RECOVER", [1]);
    const w = await i.begin("R");
    await w.guard();
    await w.lock([1]);
    await w.projection();
    await w.update(1);
    await expect(checkpoint(w, [1], 1)).rejects.toThrow("D1_SQL_P0001");
    await w.rollback();
    expect(await f.probes()).toEqual(before);
    expect((await f.state()).manifest.participants).toHaveLength(3);
  });

  it.each(["commit", "immediate"])("PD1-10: missing checkpoint rejects %s", async (mode) => {
    const i = await run();
    const w = await i.begin();
    await w.guard();
    await w.insert(1);
    await expect(
      mode === "commit" ? w.commit() : w.query("immediate", "SET CONSTRAINTS ALL IMMEDIATE"),
    ).rejects.toThrow("D1_SQL_P0001");
    await w.close();
    await f.barrier(
      async () =>
        (
          await f.observe(
            "SELECT NOT EXISTS(SELECT 1 FROM pg_stat_activity WHERE pid=$1) AS gone",
            [w.pid],
            "phase.backend-gone",
          )
        ).rows[0].gone,
      "FAILED_PHASE_FINISHED",
    );
    expect(await f.probes()).toEqual([]);
  });

  it("PD1-10: protected DML after checkpoint is denied", async () => {
    const i = await run();
    const w = await i.begin();
    await w.guard();
    await w.insert(1);
    await checkpoint(w, [1], 1);
    await expect(w.update(1)).rejects.toThrow("D1_SQL_P0001");
    await w.rollback();
    expect(await f.probes()).toEqual([]);
  });
  it("PD1-10: forcing completion immediately cannot reopen protected DML", async () => {
    const i = await run(),
      w = await i.begin();
    await w.guard();
    await w.insert(1);
    await checkpoint(w, [1], 1);
    await w.query("immediate", "SET CONSTRAINTS ALL IMMEDIATE");
    await expect(w.update(1)).rejects.toThrow("D1_SQL_P0001");
    await w.rollback();
    expect(await f.probes()).toEqual([]);
  });
  it("PD1-10: deferred completion rejects asynchronous durability at COMMIT", async () => {
    const i = await run(),
      w = await i.begin();
    await w.guard();
    await w.insert(1);
    await checkpoint(w, [1], 1);
    await w.query("durability", "SET LOCAL synchronous_commit=off");
    await expect(w.commit()).rejects.toThrow("D1_SQL_P0001");
    await w.close();
    expect(await f.probes()).toEqual([]);
  });
  it("PD1-10: a second guard in the same transaction cannot reopen a completed phase", async () => {
    const i = await run();
    const w = await i.begin();
    await w.guard();
    await w.insert(1);
    await checkpoint(w, [1], 1);
    await expect(w.guard()).rejects.toThrow("D1_SQL_P0001");
    await w.rollback();
    expect(await f.probes()).toEqual([]);
  });
  it("PD1-10: rolling back the guard savepoint cannot retain working authority", async () => {
    const i = await run();
    const w = await i.begin();
    await w.query("savepoint", "SAVEPOINT before_guard");
    await w.guard();
    await w.insert(1);
    await w.query("rollback-savepoint", "ROLLBACK TO SAVEPOINT before_guard");
    await expect(w.insert(1)).rejects.toMatchObject({
      sqlState: expect.stringMatching(/^(P0001|22P02)$/),
    });
    await w.rollback();
    expect(await f.probes()).toEqual([]);
  });
  it("PD1-10: ON CONFLICT DO NOTHING does not count a candidate as an affected participant", async () => {
    await seeded();
    const before = await f.probes();
    const i = await run("RECOVER");
    const admitted = await f.state();
    const w = await i.begin("R");
    await w.guard();
    await w.query(
      "conflict",
      "INSERT INTO mp_d1.probe(participant,ordinal,chain_id,token_address,generation,producer) VALUES (1,0,4663,$1,$2::bigint,$3::uuid) ON CONFLICT DO NOTHING",
      ["0x" + "1".padStart(40, "0"), w.capability.generation, w.capability.run],
    );
    await checkpoint(w, [1], 0);
    await w.commit();
    expect(await f.probes()).toEqual(before);
    expect(BigInt((await f.state()).revision) - BigInt(admitted.revision)).toBe(3n);
  });
  it("PD1-13: the seventh protected statement is rejected by the database", async () => {
    const i = await run();
    const admitted = await f.state();
    const w = await i.begin();
    await w.guard();
    for (let n = 0; n < 6; n++)
      await w.query(`empty.${n}`, "UPDATE mp_d1.probe SET value=1 WHERE false");
    await expect(w.query("empty.7", "UPDATE mp_d1.probe SET value=1 WHERE false")).rejects.toThrow(
      "D1_SQL_P0001",
    );
    await w.rollback();
    expect((await f.state()).revision).toBe(admitted.revision);
  });
  it("PD1-13: one bulk statement cannot hide seven affected rows", async () => {
    const i = await run();
    const w = await i.begin();
    await w.guard();
    await expect(
      w.query(
        "bulk",
        `INSERT INTO mp_d1.probe(participant,ordinal,chain_id,token_address,generation,producer)
      SELECT p,o,4663,'0x'||lpad(p::text,40,'0'),$1::bigint,$2::uuid FROM (VALUES(1,0),(1,1),(1,2),(1,3),(2,0),(2,1),(2,2)) AS input(p,o)`,
        [w.capability.generation, w.capability.run],
      ),
    ).rejects.toThrow("D1_SQL_P0001");
    await w.rollback();
    expect(await f.probes()).toEqual([]);
  });
  it("PD1-06/13: expired authority cannot open a write phase", async () => {
    const i = await run();
    await f.observe(
      "UPDATE mp_d1.execution_control SET expires_at=clock_timestamp()-interval '1 second'",
      [],
      "fixture.expire",
    );
    const w = await i.begin();
    await expect(w.guard()).rejects.toThrow("D1_SQL_P0001");
    await w.rollback();
    expect(await f.probes()).toEqual([]);
  });

  it.each(["secret", "run", "intent", "generation", "profile"] as const)(
    "PD1-06: wrong %s is rejected",
    async (field) => {
      const i = await run();
      const cap = { ...i.capability! };
      if (field === "secret") cap.secret = "00".repeat(32);
      else if (field === "run" || field === "intent")
        cap[field] = "00000000-0000-0000-0000-000000000001";
      else if (field === "generation") cap.generation = "999";
      else cap.profile = "HOLD";
      const w = await i.begin("C", cap);
      await expect(w.guard()).rejects.toThrow("D1_SQL_P0001");
      await w.rollback();
      expect(await f.probes()).toEqual([]);
    },
  );

  it.each(["missing", "exhausted"])(
    "PD1-17: %s control state cannot be replaced or admitted",
    async (kind) => {
      if (kind === "missing")
        await f.observe("DELETE FROM mp_d1.execution_control", [], "fixture.remove-control");
      else {
        const prior = await run();
        await prior.close();
        await f.observe(
          "UPDATE mp_d1.execution_control SET revision=9223372036854775743",
          [],
          "fixture.exhaust-control",
        );
      }
      const i = new Invocation(f);
      runs.push(i);
      await expect(i.admit(kind === "exhausted" ? "RECOVER" : "ACQUIRE")).rejects.toThrow(
        kind === "missing" ? "D1_SQL_P0002" : "D1_SQL_P0001",
      );
      expect(i.capability).toBeUndefined();
      expect(i.ledger.trace.some((t) => t.id.startsWith("C."))).toBe(false);
      if (kind === "missing") expect(await f.state()).toBeUndefined();
    },
  );

  it("PD1-12/18: exact primitive dispatch IDs and internal control work are reconciled", async () => {
    // Server preload/track settings must be provisioned explicitly; fixture install adds the view.
    const before = await f.internal();
    const i = await run("ACQUIRE", [1, 2, 3], 24);
    await seedClaim(i, [1, 2, 3]);
    const trace = i.ledger.trace.map((t) => t.id);
    expect(trace).toEqual([
      "I",
      "S.health",
      "S.begin",
      "S.isolation",
      "S.setup",
      "S.read",
      "S.rotate",
      "S.commit",
      "C.health",
      "C.begin",
      "C.isolation",
      "C.guard",
      "C.insert.1.0",
      "C.insert.2.0",
      "C.insert.3.0",
      "C.lock.1",
      "C.lock.2",
      "C.lock.3",
      "C.projection",
      "C.revision",
      "C.checkpoint",
      "C.commit",
    ]);
    // Admission + opening + three statement guards + three row trackers + checkpoint.
    expect((await f.state()).revision).toBe("9");
    const after = await f.internal();
    const delta = internalDelta(before, after);
    const internal = delta.filter((r) => !r.toplevel);
    report("PD1-18-internal", {
      client: i.ledger.snapshot(),
      fixture: f.accounting(),
      internal,
    });
    expect(internal.length).toBeGreaterThan(0);
    // Unclassified nested commands block a clean accounting verdict.
    expect(internal.filter((r) => r.operation === "unclassified")).toEqual([]);
    for (const id of [
      "admission.lock",
      "admission.context",
      "admission.input",
      "admission.rotate",
      "guard.timeouts",
      "guard.open",
      "guard.context",
      "revision.read",
      "checkpoint.identities",
      "checkpoint.input",
      "checkpoint.close",
      "completion.read",
    ])
      expect(
        internal.filter((r) => r.operation === id).reduce((sum, r) => sum + BigInt(r.calls), 0n),
      ).toBe(1n);
    for (const id of ["statement.touch", "row.track"])
      expect(
        internal.filter((r) => r.operation === id).reduce((sum, r) => sum + BigInt(r.calls), 0n),
      ).toBe(3n);
    expect(
      internal
        .filter((r) => r.operation === "admission.identity")
        .reduce((sum, r) => sum + BigInt(r.calls), 0n),
    ).toBe(2n);
  });
  it("PD1-18: a six-effect three-participant observation specimen accounts for maximum guard work", async () => {
    const i = new Invocation(f, 42, 3);
    runs.push(i);
    await i.admit("ACQUIRE", [1, 2, 3]);
    await seedClaim(i, [1, 2, 3]);
    const before = await f.internal();
    const w = await i.begin("O");
    await w.guard();
    await w.lock([1, 2, 3]);
    await w.projection();
    const revision = BigInt(await w.revision());
    for (const id of [1, 2, 3]) await w.insert(id, 1);
    for (const id of [1, 2, 3]) await w.update(id);
    await w.checkpoint([1, 2, 3], (revision + 12n).toString(), 6);
    await w.commit();
    const internal = internalDelta(before, await f.internal()).filter((r) => !r.toplevel);
    report("PD1-18-six-effects", {
      client: i.ledger.snapshot(),
      fixture: f.accounting(),
      internal,
    });
    expect(internal.filter((r) => r.operation === "unclassified")).toEqual([]);
    expect(internal.reduce((sum, r) => sum + BigInt(r.calls), 0n)).toBe(20n);
    for (const id of ["statement.touch", "row.track"])
      expect(
        internal.filter((r) => r.operation === id).reduce((sum, r) => sum + BigInt(r.calls), 0n),
      ).toBe(6n);
    expect(i.ledger.snapshot()).toMatchObject({ reserved: 42, delegated: 39, attempts: 3 });
    expect((await f.state()).revision).toBe("23");
    expect(await f.probes()).toHaveLength(6);
  });
});
