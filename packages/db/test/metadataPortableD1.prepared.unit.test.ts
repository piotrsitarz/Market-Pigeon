// Offline only. All network/process boundaries fail closed unless explicitly stubbed.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";
import pg from "pg";
import {
  Connection,
  D1Error,
  EXECUTION_PHRASE,
  Fixture,
  fixtureSql,
  LIMITS,
  preparedBlockerObserved,
  preparedControl,
  PREPARED_CENSUS_SQL,
  requirePreparedCensus,
  requirePreparedCleanup,
  requirePreparedCommand,
  requirePreparedDenial,
  requirePreparedRecovery,
  rollbackPreparedOwned,
  type PreparedIdentity,
  type Capability,
  type Target,
  type Trace,
  type Worker,
} from "./metadataPortableD1Support.js";
import {
  PREPARED_TARGET_SETTINGS,
  verifyPreparedTarget,
} from "./metadataPortableD1PreparedVerifier.js";

vi.mock("node:child_process", () => ({
  execFile: () => {
    throw new Error("OFFLINE_PROCESS_FORBIDDEN");
  },
  spawn: () => {
    throw new Error("OFFLINE_PROCESS_FORBIDDEN");
  },
  fork: () => {
    throw new Error("OFFLINE_PROCESS_FORBIDDEN");
  },
}));
beforeEach(() => {
  for (const key of Object.keys(process.env))
    if (/^PG|^(DATABASE_URL|DIRECT_URL)$/i.test(key)) vi.stubEnv(key, undefined);
  vi.spyOn(pg.Client.prototype, "connect").mockImplementation(() => {
    throw new Error("OFFLINE_NETWORK_FORBIDDEN");
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
const target: Target = {
  kind: "docker",
  target: {
    containerId: "a".repeat(64),
    runId: "b".repeat(32),
    port: 65463,
    user: "mp_b2ba_verify",
    password: "c".repeat(48),
    database: "mp_b2ba_bootstrap",
    ci: false,
    dockerEndpoint: "npipe:////./pipe/dockerDesktopLinuxEngine",
  },
};
const owned: PreparedIdentity = Object.freeze({
  gid: `mp_d1_${"1".repeat(32)}`,
  owner: "mp_d1_worker_0123456789ab",
  database: `mp_d1_${"2".repeat(32)}`,
  xid: "42",
  prepared_at: "2026-10-28T12:00:00.123456Z",
});
const rows = (...values: unknown[]) => ({ rowCount: values.length, rows: values });
const ack = (command = "ROLLBACK") => ({ command, rowCount: null, rows: [] });
const lock = () => ({
  ...owned,
  prepared_count: 1,
  prepared_holder_count: 1,
  prepared_holder: "6/2",
  blockers: [0],
  backend_gone: true,
  waiter: true,
  prepared_xid_lock: true,
  waiter_xid_lock: true,
  control_lock: true,
});
const trace = (): Trace[] =>
  ["I", "S.health", "S.begin", "S.isolation", "S.setup", "S.read"].map((id, n) => ({
    id,
    outcome: n === 5 ? "rejected" : "acknowledged",
    ms: 1,
  }));

describe("D1-D exact prepared evidence", () => {
  it("requires a bounded global runtime census independently of pristine roles/databases", () => {
    expect(PREPARED_CENSUS_SQL).toContain("FROM pg_catalog.pg_prepared_xacts ORDER BY gid LIMIT 2");
    expect(PREPARED_CENSUS_SQL).not.toMatch(/\bWHERE\b|pg_database|pg_roles/);
    expect(requirePreparedCensus(rows())).toBeUndefined();
    expect(requirePreparedCensus(rows(owned), owned)).toEqual(owned);
    expect(Object.isFrozen(requirePreparedCensus(rows(owned), owned))).toBe(true);
    expect(() => requirePreparedCensus(rows(owned))).toThrow("D1_UNEXPECTED_PREPARED_WORK");
  });
  it.each([
    undefined,
    {},
    { rowCount: 0 },
    { rowCount: null, rows: [] },
    { rowCount: 0, rows: [owned] },
    { rowCount: 1, rows: [null] },
    rows(owned, owned),
  ])("rejects incomplete or ambiguous census %j", (value) => {
    expect(() => requirePreparedCensus(value, owned)).toThrow();
  });
  it.each(["gid", "owner", "database", "xid", "prepared_at"] as const)(
    "refuses mismatched %s before rollback delegation",
    async (field) => {
      const census = vi.fn().mockResolvedValue(rows({ ...owned, [field]: "foreign" }));
      const rollback = vi.fn();
      await expect(rollbackPreparedOwned(owned, census, rollback)).rejects.toThrow(
        "D1_PREPARED_OWNERSHIP_UNKNOWN",
      );
      expect(rollback).not.toHaveBeenCalled();
    },
  );
  it.each(["0", "1", "2", "4294967296", "-1", "x", "1; DROP DATABASE x"])(
    "refuses invalid xid %s",
    (xid) => {
      expect(() => requirePreparedCensus(rows({ ...owned, xid }), { ...owned, xid })).toThrow();
    },
  );
  it("rejects a forged GID even if the observed row copies it", () => {
    const forged = { ...owned, gid: "foreign'; ROLLBACK PREPARED 'x" };
    expect(() => requirePreparedCensus(rows(forged), forged)).toThrow();
  });
  it("requires acknowledged rollback then a complete empty global census", async () => {
    const census = vi.fn().mockResolvedValueOnce(rows(owned)).mockResolvedValueOnce(rows());
    const rollback = vi.fn().mockResolvedValue(ack());
    await rollbackPreparedOwned(owned, census, rollback);
    expect(census).toHaveBeenCalledTimes(2);
    expect(rollback).toHaveBeenCalledTimes(1);
  });
  it.each([undefined, {}, ack("COMMIT"), { ...ack(), rowCount: 0 }, { ...ack(), rows: [{}] }])(
    "does not treat uncertain or wrong resolution as acknowledged %j",
    async (result) => {
      const census = vi.fn().mockResolvedValue(rows(owned));
      const rollback = vi.fn().mockResolvedValue(result);
      await expect(rollbackPreparedOwned(owned, census, rollback)).rejects.toThrow();
      expect(census).toHaveBeenCalledTimes(1);
      expect(rollback).toHaveBeenCalledTimes(1);
    },
  );
  it.each([new D1Error("D1_DEADLINE"), new D1Error("D1_CONNECTION_UNKNOWN")])(
    "never retries a lost resolution response",
    async (error) => {
      const rollback = vi.fn().mockRejectedValue(error);
      await expect(
        rollbackPreparedOwned(owned, vi.fn().mockResolvedValue(rows(owned)), rollback),
      ).rejects.toBe(error);
      expect(rollback).toHaveBeenCalledTimes(1);
    },
  );
  it.each([rows(owned), rows({ ...owned, gid: `mp_d1_${"3".repeat(32)}` }), undefined])(
    "retains failure when post-resolution work remains or observation is incomplete %j",
    async (after) => {
      const census = vi.fn().mockResolvedValueOnce(rows(owned)).mockResolvedValueOnce(after);
      await expect(
        rollbackPreparedOwned(owned, census, vi.fn().mockResolvedValue(ack())),
      ).rejects.toThrow();
    },
  );
  it("requires the PREPARE command tag, never a rolled-back/empty result", () => {
    expect(() => requirePreparedCommand(ack("PREPARE"), "PREPARE")).not.toThrow();
    expect(() => requirePreparedCommand(ack(), "PREPARE")).toThrow();
  });
});

describe("D1-D complete durable state and fresh recovery authority", () => {
  const first = () => ({
    generation: "1",
    revision: "1",
    intent_id: "00000000-0000-0000-0000-000000000001",
    origin_run: "00000000-0000-0000-0000-000000000002",
    status: "INTENT",
    manifest: { requested: [1] },
    checkpoint: {},
    open_xid: null,
  });
  const previous = (): Capability => ({
    generation: "1",
    revision: "1",
    intent: first().intent_id,
    origin: first().origin_run,
    status: "INTENT",
    manifest: first().manifest,
    checkpoint: {},
    profile: "ACQUIRE",
    run: first().origin_run,
    secret: "a".repeat(64),
  });
  const next = (): Capability => ({
    ...previous(),
    generation: "2",
    revision: "2",
    profile: "RECOVER",
    status: "RECOVERING",
    run: "00000000-0000-0000-0000-000000000003",
    secret: "b".repeat(64),
  });
  const fresh = () =>
    preparedControl({ ...first(), generation: "2", revision: "2", status: "RECOVERING" });
  it("accepts complete state with preserved checkpoints and a fresh capability", () => {
    expect(() =>
      requirePreparedRecovery(preparedControl(first()), fresh(), previous(), next()),
    ).not.toThrow();
  });
  it.each([undefined, null, {}, { generation: "1" }])(
    "refuses missing durable evidence %j",
    (input) => {
      expect(() => preparedControl(input)).toThrow("D1_PREPARED_CONTROL_INCOMPLETE");
    },
  );
  it.each([
    "generation",
    "revision",
    "intent_id",
    "origin_run",
    "status",
    "manifest",
    "checkpoint",
    "open_xid",
  ])("refuses a missing durable %s field", (key) => {
    expect(() => preparedControl({ ...first(), [key]: undefined })).toThrow();
  });
  it.each([
    { generation: "0" },
    { revision: "9223372036854775808" },
    { manifest: [] },
    { checkpoint: null },
    { open_xid: "42" },
  ])("refuses invalid durable state %j", (change) => {
    expect(() => preparedControl({ ...first(), ...change })).toThrow();
  });
  it.each([
    { generation: "1" },
    { revision: "1" },
    { intent: "foreign" },
    { origin: "foreign" },
    { profile: "ACQUIRE" },
    { status: "INTENT" },
    { run: first().origin_run },
    { run: "-".repeat(36) },
    { secret: "a".repeat(64) },
    { secret: "short" },
    { checkpoint: { phase: "C" } },
    { manifest: { requested: [2] } },
  ])("refuses stale, forged or mismatched capability without exposing it", (change) => {
    expect(() =>
      requirePreparedRecovery(preparedControl(first()), fresh(), previous(), {
        ...next(),
        ...change,
      } as Capability),
    ).toThrow("D1_PREPARED_FRESH_AUTHORITY_INVALID");
  });
  it("refuses changed durable provenance even if the capability copies it", () => {
    const after = preparedControl({ ...fresh(), checkpoint: { phase: "C" } });
    expect(() =>
      requirePreparedRecovery(preparedControl(first()), after, previous(), {
        ...next(),
        checkpoint: after.checkpoint,
      }),
    ).toThrow("D1_PREPARED_FRESH_AUTHORITY_INVALID");
  });
});

describe("D1-D attributed lock denial", () => {
  it("accepts only the complete exact prepared lock chain", () => {
    expect(preparedBlockerObserved(rows(lock()), owned)).toBe(true);
  });
  it.each(["6/2", "-1/775"])(
    "accepts the observed %s holder without deriving it from the permanent xid",
    (holder) => {
      const identity = { ...owned, xid: "775" };
      expect(
        preparedBlockerObserved(
          rows({ ...lock(), ...identity, prepared_holder: holder }),
          identity,
        ),
      ).toBe(true);
    },
  );
  it.each([0, 2, 3])("refuses %i exact xid anchors even with all booleans true", (count) => {
    expect(
      preparedBlockerObserved(
        rows({ ...lock(), prepared_holder_count: count, prepared_holder: null }),
        owned,
      ),
    ).toBe(false);
  });
  it.each([undefined, null, "1", -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects incomplete or invalid anchor cardinality %j",
    (count) => {
      expect(() =>
        preparedBlockerObserved(rows({ ...lock(), prepared_holder_count: count }), owned),
      ).toThrow("D1_PREPARED_LOCK_EVIDENCE_INVALID");
    },
  );
  it.each([
    undefined,
    null,
    "",
    "0/775",
    "-2/775",
    "6/0",
    "6/2/775",
    "6/2 ",
    "1/" + "7".repeat(33),
  ])("rejects a missing or malformed unique holder %j", (holder) => {
    expect(() =>
      preparedBlockerObserved(rows({ ...lock(), prepared_holder: holder }), owned),
    ).toThrow("D1_PREPARED_LOCK_EVIDENCE_INVALID");
  });
  it.each([0, 2])("rejects a selected holder when anchor cardinality is %i", (count) => {
    expect(() =>
      preparedBlockerObserved(rows({ ...lock(), prepared_holder_count: count }), owned),
    ).toThrow("D1_PREPARED_LOCK_EVIDENCE_INVALID");
  });
  it.each(["gid", "owner", "database", "xid", "prepared_at", "prepared_count"])(
    "rejects forged attribution %s",
    (field) => {
      expect(() =>
        preparedBlockerObserved(rows({ ...lock(), [field]: "forged" }), owned),
      ).toThrow();
    },
  );
  it.each(["backend_gone", "waiter", "prepared_xid_lock", "waiter_xid_lock", "control_lock"])(
    "requires independent %s evidence",
    (field) => {
      expect(preparedBlockerObserved(rows({ ...lock(), [field]: false }), owned)).toBe(false);
      expect(() =>
        preparedBlockerObserved(rows({ ...lock(), [field]: undefined }), owned),
      ).toThrow();
    },
  );
  it.each([[], [42], [0, 42], [0, 0]])("does not accept arbitrary blocker %j", (...blockers) => {
    // Each row is an array argument to it.each; collect its scalar members.
    expect(preparedBlockerObserved(rows({ ...lock(), blockers }), owned)).toBe(false);
  });
  it("does not accept missing or ambiguous lock rows", () => {
    for (const result of [undefined, rows(), rows(lock(), lock())])
      expect(() => preparedBlockerObserved(result, owned)).toThrow();
  });
  const denial = () => ({
    code: "D1_SQL_55P03",
    authorityIssued: false,
    backendGone: true,
    stateUnchanged: true,
    trace: trace(),
  });
  it("requires acknowledged lock rejection and independently quiescent unchanged state", () => {
    expect(() => requirePreparedDenial(denial())).not.toThrow();
  });
  it.each(["D1_DEADLINE", "D1_CONNECTION_UNKNOWN", "D1_SQL_P0001", ""])(
    "never passes on %s alone",
    (code) => {
      expect(() => requirePreparedDenial({ ...denial(), code })).toThrow(
        "D1_INCONCLUSIVE_PREPARED_TAKEOVER",
      );
    },
  );
  it.each(["authorityIssued", "backendGone", "stateUnchanged"] as const)(
    "rejects incomplete denial %s",
    (key) => {
      expect(() =>
        requirePreparedDenial({ ...denial(), [key]: key === "authorityIssued" }),
      ).toThrow();
    },
  );
  it("refuses unknown results, missing prefix, or any rotation/commit", () => {
    for (const changed of [
      [],
      trace().slice(1),
      trace().map((t) => ({ ...t, outcome: "unknown" as const })),
      [...trace(), { id: "S.rotate", outcome: "acknowledged" as const, ms: 1 }],
      [...trace(), { id: "S.commit", outcome: "acknowledged" as const, ms: 1 }],
    ])
      expect(() => requirePreparedDenial({ ...denial(), trace: changed })).toThrow();
  });
  it("keeps both admission gates inside counted statements, after the control lock", () => {
    const roles = {
      owner: "mp_d1_owner_0123456789ab",
      admission: "mp_d1_admission_0123456789ab",
      worker: owned.owner,
    };
    const sql = fixtureSql(roles);
    const read = sql.find((s) => s.startsWith("CREATE FUNCTION mp_d1.admission_read"))!;
    expect(read.indexOf("FOR UPDATE")).toBeLessThan(read.indexOf("pg_catalog.pg_prepared_xacts"));
    expect(read).toContain("IF NOT FOUND THEN RAISE EXCEPTION");
    expect(sql.find((s) => s.startsWith("CREATE FUNCTION mp_d1.rotate"))).toContain(
      "NOT EXISTS (SELECT 1 FROM pg_catalog.pg_prepared_xacts)",
    );
  });
});

function fixture() {
  const f = new Fixture(target, {
    group: "prepared",
    phrase: EXECUTION_PHRASE,
    resolvePrepared: true,
  });
  const identity = { ...owned, gid: f.gid, database: f.database, owner: f.roles.worker };
  const query = vi
    .fn<(sql: string) => Promise<pg.QueryResult>>()
    .mockResolvedValue(ack() as unknown as pg.QueryResult);
  for (const key of ["admin", "observer"]) {
    const c = new Connection({ query, end: async () => {} } as unknown as pg.Client, () =>
      f.clients.delete(c),
    );
    Reflect.set(f, key, c);
    f.clients.add(c);
  }
  Reflect.set(f, "created", true);
  Reflect.set(f, "rolesCreated", Object.values(f.roles));
  return { f, identity, query };
}
describe("D1-D cleanup integration (stub SQL only)", () => {
  it.each([
    undefined,
    rows(),
    rows({ backends: 0 }),
    rows({ backends: 0, prepared: "0" }),
    rows({ backends: 0, prepared: 1 }),
    rows({ backends: 1, prepared: 0 }),
  ])("rejects incomplete or dirty destructive-cleanup census %j", (input) => {
    expect(() => requirePreparedCleanup(input)).toThrow();
  });
  it.each(["backends", "prepared", "databases", "roles"])("requires final absence of %s", (key) => {
    const clean = { backends: 0, prepared: 0, databases: 0, roles: 0 };
    expect(() => requirePreparedCleanup(rows(clean), true)).not.toThrow();
    expect(() => requirePreparedCleanup(rows({ ...clean, [key]: 1 }), true)).toThrow();
    expect(() => requirePreparedCleanup(rows({ ...clean, [key]: undefined }), true)).toThrow();
  });
  it("foreign work anywhere prevents every DROP and resolution", async () => {
    const { f, query } = fixture();
    query.mockResolvedValue(rows({ backends: 0, prepared: 1 }) as unknown as pg.QueryResult);
    await expect(f.close()).rejects.toThrow("D1_CLEANUP_UNCERTAIN");
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][0]).not.toContain("WHERE database=");
    expect(
      query.mock.calls.every(([sql]) => !sql.includes("DROP") && !sql.includes("ROLLBACK")),
    ).toBe(true);
  });
  it("requires the final absence audit even after acknowledged DROP commands", async () => {
    const { f, query } = fixture();
    query.mockImplementation(async (sql) =>
      sql.startsWith("SELECT")
        ? (rows({ backends: 0, prepared: 0 }) as unknown as pg.QueryResult)
        : (ack() as unknown as pg.QueryResult),
    );
    await expect(f.close()).rejects.toThrow("D1_CLEANUP_UNCERTAIN");
    expect(query.mock.calls.at(-1)?.[0]).toContain("AS roles");
    await expect(f.close()).rejects.toThrow("D1_CLEANUP_UNCERTAIN");
  });
  it("exports cleanup charges after complete acknowledged removal", async () => {
    const { f, query } = fixture();
    query.mockImplementation(async (sql) =>
      sql.startsWith("SELECT")
        ? (rows({ backends: 0, prepared: 0, databases: 0, roles: 0 }) as unknown as pg.QueryResult)
        : (ack() as unknown as pg.QueryResult),
    );
    await f.close();
    expect(f.accounting()).toMatchObject({ cleanup: 6, fixtureDelegated: 6 });
    expect(f.clients.size).toBe(0);
  });
  it("uncertain rollback cannot be cleared by a later empty census or repeated close", async () => {
    const { f, identity, query } = fixture();
    Reflect.set(f, "prepared", true);
    Reflect.set(f, "preparedIdentity", identity);
    query.mockImplementation(async (sql) => {
      if (sql.startsWith("ROLLBACK PREPARED")) throw new D1Error("D1_DEADLINE");
      return rows(identity) as unknown as pg.QueryResult;
    });
    await expect(f.resolveOwnedPrepared()).rejects.toThrow("D1_DEADLINE");
    await expect(f.resolveOwnedPrepared()).rejects.toThrow("D1_PREPARED_CLEANUP_NOT_AUTHORIZED");
    query.mockResolvedValue(rows({ backends: 0, prepared: 0 }) as unknown as pg.QueryResult);
    await expect(f.close()).rejects.toThrow("D1_CLEANUP_UNCERTAIN");
    expect(query.mock.calls.filter(([sql]) => sql.startsWith("ROLLBACK PREPARED"))).toHaveLength(1);
    expect(query.mock.calls.some(([sql]) => sql.startsWith("DROP"))).toBe(false);
  });
  it("captures original xid, handles wraparound and charges exact owned rollback separately", async () => {
    const { f, identity, query } = fixture();
    let visible = false;
    query.mockImplementation(async (sql) =>
      sql.includes("max_prepared_transactions")
        ? (rows({ n: 1 }) as unknown as pg.QueryResult)
        : sql.startsWith("ROLLBACK PREPARED")
          ? ((visible = false), ack() as unknown as pg.QueryResult)
          : (rows(...(visible ? [identity] : [])) as unknown as pg.QueryResult),
    );
    const worker = {
      finished: false,
      pid: 41,
      query: vi.fn(async (id: string) => {
        if (id === "prepared.identity")
          return rows({ pid: 41, xid: "4294967338", owner: f.roles.worker, database: f.database });
        visible = true;
        return ack("PREPARE");
      }),
      close: vi.fn().mockResolvedValue(undefined),
    };
    expect(await f.prepare(worker as unknown as Worker)).toEqual({ owned: identity, pid: 41 });
    await f.resolveOwnedPrepared();
    expect(f.trace.filter((t) => t.category === "cleanup").map((t) => t.id)).toEqual([
      "prepared.resolution-census",
      "prepared.rollback-owned",
      "prepared.resolution-census",
    ]);
    expect(query.mock.calls.find(([sql]) => sql.startsWith("ROLLBACK PREPARED"))?.[0]).toBe(
      `ROLLBACK PREPARED '${f.gid}'`,
    );
  });
  it("missing ownership or missing authorization delegates zero resolution SQL", async () => {
    const { f, query } = fixture();
    await expect(f.resolveOwnedPrepared()).rejects.toThrow("D1_PREPARED_CLEANUP_NOT_AUTHORIZED");
    expect(query).not.toHaveBeenCalled();
  });
  it.each(["gid", "owner", "database"])(
    "fixture refuses substituted %s without dispatch",
    async (field) => {
      const { f, identity, query } = fixture();
      Reflect.set(f, "prepared", true);
      Reflect.set(f, "preparedIdentity", { ...identity, [field]: "foreign" });
      await expect(f.resolveOwnedPrepared()).rejects.toThrow("D1_PREPARED_OWNERSHIP_UNKNOWN");
      expect(query).not.toHaveBeenCalled();
    },
  );
  it("lost PREPARE response remains uncertain even if a later census is empty", async () => {
    const { f, query } = fixture();
    query.mockImplementation(async (sql) =>
      sql.includes("max_prepared_transactions")
        ? (rows({ n: 1 }) as unknown as pg.QueryResult)
        : (rows() as unknown as pg.QueryResult),
    );
    const worker = {
      pid: 41,
      finished: false,
      query: vi.fn(async (id: string) => {
        if (id === "prepared.identity")
          return rows({ pid: 41, xid: "42", owner: f.roles.worker, database: f.database });
        throw new D1Error("D1_CONNECTION_UNKNOWN");
      }),
    };
    await expect(f.prepare(worker as unknown as Worker)).rejects.toThrow("D1_CONNECTION_UNKNOWN");
    await expect(f.prepare(worker as unknown as Worker)).rejects.toThrow("D1_DUPLICATE_PREPARE");
    await expect(f.resolveOwnedPrepared()).rejects.toThrow("D1_PREPARED_CLEANUP_NOT_AUTHORIZED");
    query.mockResolvedValue(rows({ backends: 0, prepared: 0 }) as unknown as pg.QueryResult);
    await expect(f.close()).rejects.toThrow("D1_CLEANUP_UNCERTAIN");
    expect(query.mock.calls.some(([sql]) => sql.startsWith("DROP"))).toBe(false);
  });
  it("lock observation binds the exact prepared tuple to waiter, xid locks and control relation", async () => {
    const { f, identity, query } = fixture();
    Reflect.set(f, "preparedIdentity", identity);
    const observe = vi
      .spyOn(f, "observe")
      .mockResolvedValue(rows({ ...lock(), ...identity }) as unknown as pg.QueryResult);
    expect(await f.preparedBlocks(99, 41)).toBe(true);
    const [sql, values, id] = observe.mock.calls[0];
    expect(values).toEqual([
      identity.gid,
      identity.owner,
      identity.database,
      identity.xid,
      identity.prepared_at,
      99,
      41,
      f.roles.admission,
    ]);
    expect(id).toBe("prepared.lock-attribution");
    for (const required of [
      "WITH held AS MATERIALIZED (SELECT * FROM pg_catalog.pg_locks)",
      "prepared AS MATERIALIZED",
      "holder AS MATERIALIZED",
      "JOIN prepared p ON l.transactionid=p.transaction",
      "l.pid IS NULL AND l.locktype='transactionid' AND l.mode='ExclusiveLock' AND l.granted",
      "(SELECT count(*)::int FROM holder) AS prepared_holder_count",
      "SELECT virtualtransaction FROM holder WHERE (SELECT count(*) FROM holder)=1",
      "pg_blocking_pids($6)",
      "WHERE pid=$6 AND datname=$3 AND usename=$8",
      "backend_type='client backend' AND state='active' AND wait_event_type='Lock'",
      "query='SELECT mp_d1.admission_read() AS control'",
      "NOT EXISTS(SELECT 1 FROM pg_stat_activity WHERE pid=$7)",
      "FROM held WHERE pid=$6 AND locktype='transactionid'",
      "transactionid=p.transaction",
      "mode='ShareLock' AND NOT granted",
      "JOIN holder h ON l.virtualtransaction=h.virtualtransaction",
      "WHERE (SELECT count(*) FROM holder)=1 AND l.pid IS NULL AND l.locktype='relation'",
      "l.database=(SELECT oid FROM pg_database WHERE datname=$3)",
      "l.relation='mp_d1.execution_control'::regclass AND l.mode='RowExclusiveLock' AND l.granted",
      "WHERE gid=$1 AND owner::text=$2 AND database::text=$3",
      "transaction::text=$4",
      "(SELECT count(*)::int FROM pg_catalog.pg_prepared_xacts) AS prepared_count",
    ])
      expect(sql).toContain(required);
    expect(sql.match(/pg_catalog\.pg_locks/g)).toHaveLength(1);
    expect(sql).not.toContain("'-1/'");
    expect(sql).not.toMatch(/\bLIMIT\b|\bmin\(|\bmax\(/i); // Never pick an arbitrary anchor.
    await expect(f.preparedBlocks(0, 41)).rejects.toThrow("D1_PREPARED_IDENTITY_INVALID");
    expect(query).not.toHaveBeenCalled();
  });
});

describe("D1-D read-only verifier (stub Docker and pg only)", () => {
  async function preflight(
    change: {
      prepared?: string;
      compress?: string;
      purpose?: string;
      system?: string;
      dirty?: boolean;
    } = {},
  ) {
    const source = target as Extract<Target, { kind: "docker" }>;
    const deps = {
      verifyTarget: vi.fn(async () => source),
      readBoundedFile: vi.fn(async () => JSON.stringify(source)),
      localDocker: vi.fn(() => ({
        endpoint: source.target.dockerEndpoint,
        run: vi.fn(async (operation: string) =>
          operation === "inspect"
            ? JSON.stringify([
                {
                  Config: {
                    Labels: { "market-pigeon.purpose": change.purpose ?? "mp007-d1d-prepared" },
                  },
                  HostConfig: {
                    Memory: 536870912,
                    MemorySwap: 536870912,
                    NanoCpus: 1000000000,
                    PidsLimit: 64,
                    RestartPolicy: { Name: "no" },
                    Tmpfs: { "/var/lib/postgresql/data": "rw,size=256m" },
                    LogConfig: {
                      Type: "local",
                      Config: {
                        "max-size": "1m",
                        "max-file": "1",
                        compress: change.compress ?? "false",
                      },
                    },
                  },
                },
              ])
            : "Database system identifier: 7701044041030340647",
        ),
      })),
    };
    const authError = new pg.DatabaseError("redacted", 0, "error");
    authError.code = "28P01";
    authError.severity = "FATAL";
    vi.mocked(pg.Client.prototype.connect)
      .mockRejectedValueOnce(authError)
      .mockResolvedValueOnce(undefined);
    vi.spyOn(pg.Client.prototype, "end").mockResolvedValue(undefined);
    const sql = vi.spyOn(pg.Client.prototype, "query").mockImplementation((text: unknown) => {
      const q = String(text);
      const result = q.includes("pg_control_system")
        ? rows({
            db: source.target.database,
            role: source.target.user,
            version: 160011,
            recovery: false,
            directory: "/var/lib/postgresql/data",
            system: change.system ?? "7701044041030340647",
            rolsuper: true,
            rolcanlogin: true,
          })
        : q.includes("pg_stat_activity")
          ? rows({ n: 0 })
          : q.includes("pg_prepared_xacts")
            ? rows({ n: change.dirty ? 1 : 0, databases: 0, roles: 0 })
            : q.includes("pg_hba_file_rules")
              ? rows({ n: 7, safe: true })
              : rows(
                  ...Object.entries({
                    ...PREPARED_TARGET_SETTINGS,
                    max_prepared_transactions: change.prepared ?? "1",
                  }).map(([name, value]) => ({ name, value })),
                );
      return Promise.resolve(result) as never;
    });
    const result = await verifyPreparedTarget(["--target-file", "C:/private/target.json"], deps);
    return { result, sql, deps };
  }
  it("preserves all settings and performs exactly five SELECTs with read-only connection options", async () => {
    const { result, sql, deps } = await preflight();
    expect(result).toMatchObject({
      sqlDispatches: 5,
      readOnly: true,
      fixtureInstalled: false,
      settingsVerified: 22,
    });
    expect(sql.mock.calls.every(([q]) => /^SELECT\b/.test(String(q)))).toBe(true);
    expect(deps.verifyTarget).toHaveBeenCalledTimes(1);
    for (const instance of vi.mocked(pg.Client.prototype.connect).mock.contexts)
      expect(
        (instance as unknown as { connectionParameters: { options: string } }).connectionParameters
          .options,
      ).toBe("-c default_transaction_read_only=on");
    expect(JSON.stringify(result)).not.toContain(sourcePassword());
    const old = await readFile(
      new URL("../../../tools/mp007-d1b/verify-target.mjs", import.meta.url),
      "utf8",
    );
    expect(old).toContain('max_prepared_transactions: "0"');
    expect(Object.keys(PREPARED_TARGET_SETTINGS)).toHaveLength(22);
  });
  it.each(["0", "2", "", "01"])("rejects prepared setting %s", async (prepared) => {
    await expect(preflight({ prepared })).rejects.toThrow("D1_PREFLIGHT_SETTINGS");
  });
  it.each(["true", ""])("requires explicit compress=false (%s)", async (compress) => {
    await expect(preflight({ compress })).rejects.toThrow("D1_PREFLIGHT_RESOURCE_LIMITS");
    expect(pg.Client.prototype.connect).not.toHaveBeenCalled();
  });
  it("cannot select the existing safe-purpose target", async () => {
    await expect(preflight({ purpose: "mp007-d1b-safe" })).rejects.toThrow(
      "D1_PREFLIGHT_INSPECTION",
    );
    expect(pg.Client.prototype.connect).not.toHaveBeenCalled();
  });
  it("rejects SQL/container identity mismatch and foreign prepared work", async () => {
    await expect(preflight({ system: "7701044041030340648" })).rejects.toThrow(
      "D1_PREFLIGHT_IDENTITY",
    );
  });
  it("rejects prepared work even in another database", async () => {
    await expect(preflight({ dirty: true })).rejects.toThrow("D1_PREEXISTING_PREPARED_WORK");
  });
  it("preserves every existing invocation/fixture ceiling", () => {
    expect(LIMITS).toEqual({
      sql: 96,
      attempts: 6,
      setupCleanup: 2000,
      setup: 1500,
      processing: 3000,
      claim: 3000,
      observation: 4000,
      confirmation: 4000,
      reconciliation: 4000,
      terminal: 5000,
      ordinary: 20000,
      run: 210000,
      fixtureSql: 256,
      cleanupSql: 64,
      connections: 8,
      observations: 20,
      barrier: 3000,
      case: 10000,
      evidence: 1048576,
    });
  });
});
function sourcePassword() {
  return (target as Extract<Target, { kind: "docker" }>).target.password;
}
