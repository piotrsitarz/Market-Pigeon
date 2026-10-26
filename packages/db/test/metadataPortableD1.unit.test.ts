// Offline only: no PostgreSQL, network, process launch or fault experiments.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import {
  authorize,
  boundedJson,
  Connection,
  D1Error,
  EXECUTION_PHRASE,
  Fixture,
  fixtureSql,
  internalDelta,
  Invocation,
  latch,
  Ledger,
  LIMITS,
  participants,
  readBoundedFile,
  readTargetCensus,
  requireDockerStorage,
  requireNativeOwnership,
  serverCode,
  validateTarget,
  verifyTarget,
  within,
  TARGET_CENSUS_SQL,
  type InternalRow,
} from "./metadataPortableD1Support.js";
import { parseArguments, requireSuiteEvidence } from "./runMetadataPortableD1.js";
import {
  ChildExchange,
  validateChildRequest,
  type ChildRequest,
} from "./metadataPortableD1Child.js";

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
  vi.spyOn(pg.Client.prototype, "connect").mockImplementation(() => {
    throw new Error("OFFLINE_NETWORK_FORBIDDEN");
  });
});

describe("Portable D1 cluster-wide target census regression", () => {
  const clean = { n: 0, databases: 0, roles: 0 };
  const response = (row: unknown = clean) => ({ rowCount: 1, rows: [row] });
  const read = (value: unknown) =>
    readTargetCensus(vi.fn().mockResolvedValue(value), "mp_d1_bootstrap", "mp_d1_fixture");
  it("counts the real global prepared relation in the outer SELECT and preserves the other censuses", () => {
    // Strip nested expressions and string literals, so a nested FROM cannot
    // accidentally satisfy the outer-aggregate regression assertion.
    let depth = 0,
      quoted = false,
      outer = "";
    for (let i = 0; i < TARGET_CENSUS_SQL.length; i++) {
      const c = TARGET_CENSUS_SQL[i];
      if (quoted) {
        if (c === "'" && TARGET_CENSUS_SQL[i + 1] === "'") i++;
        else if (c === "'") quoted = false;
      } else if (c === "'") quoted = true;
      else if (c === "(") depth++;
      else if (c === ")") depth--;
      else if (depth === 0) outer += c;
      expect(depth).toBeGreaterThanOrEqual(0);
    }
    expect(depth).toBe(0);
    expect(quoted).toBe(false);
    expect(outer.match(/\bFROM\b/gi)).toHaveLength(1);
    expect(outer).toMatch(/\bFROM pg_catalog\.pg_prepared_xacts\s*$/);
    expect(outer).not.toMatch(/\bWHERE\b/i);
    expect(TARGET_CENSUS_SQL).toContain(
      "(SELECT count(*)::int FROM pg_catalog.pg_database WHERE NOT datistemplate AND datname NOT IN ('postgres',$1)) AS databases",
    );
    expect(TARGET_CENSUS_SQL).toContain(
      "(SELECT count(*)::int FROM pg_catalog.pg_roles WHERE rolname !~ '^pg_' AND rolname<>$2) AS roles",
    );
    expect(TARGET_CENSUS_SQL.match(/count\(\*\)::int/g)).toHaveLength(3);
  });
  it("accepts one complete all-zero result through the actual preflight reader", async () => {
    const query = vi.fn().mockResolvedValue(response());
    const census = await readTargetCensus(query, "mp_d1_bootstrap", "mp_d1_fixture");
    expect(census).toEqual(clean);
    expect(Object.isFrozen(census)).toBe(true);
    expect(query).toHaveBeenCalledExactlyOnceWith(TARGET_CENSUS_SQL, [
      "mp_d1_bootstrap",
      "mp_d1_fixture",
    ]);
  });
  it("rejects even one prepared transaction regardless of its database", async () => {
    await expect(read(response({ ...clean, n: 1 }))).rejects.toThrow(
      "D1_PREEXISTING_PREPARED_WORK",
    );
    // Prepared work has priority even when unrelated database/role counts are nonzero.
    await expect(read(response({ n: 1, databases: 1, roles: 3 }))).rejects.toThrow(
      "D1_PREEXISTING_PREPARED_WORK",
    );
  });
  it.each(["n", "databases", "roles"])(
    "rejects missing or invalid %s instead of inventing zero",
    async (field) => {
      for (const value of [
        undefined,
        null,
        "0",
        -1,
        0.5,
        NaN,
        Infinity,
        Number.MAX_SAFE_INTEGER + 1,
      ])
        await expect(read(response({ ...clean, [field]: value }))).rejects.toThrow(
          "D1_TARGET_CENSUS_INCOMPLETE",
        );
    },
  );
  it.each([
    undefined,
    null,
    {},
    { rowCount: 0, rows: [] },
    { rowCount: null, rows: [clean] },
    { rowCount: 1, rows: [null] },
    { rowCount: 1, rows: [clean, clean] },
    { rowCount: 1, rows: "missing" },
  ])("rejects an incomplete or inconsistent aggregate result", async (value) => {
    await expect(read(value)).rejects.toThrow("D1_TARGET_CENSUS_INCOMPLETE");
  });
  it.each(["databases", "roles"])(
    "still rejects an otherwise clean target with foreign %s",
    async (field) => {
      await expect(read(response({ ...clean, [field]: 1 }))).rejects.toThrow(
        "D1_TARGET_NOT_PRISTINE",
      );
    },
  );
  it.each(["42501", "42P01", undefined])(
    "propagates permission/query/transport failure without a retry or fallback (%s)",
    async (state) => {
      const error = new D1Error(state ? `D1_SQL_${state}` : "D1_CONNECTION_UNKNOWN", state);
      const query = vi.fn().mockRejectedValue(error);
      await expect(readTargetCensus(query, "mp_d1_bootstrap", "mp_d1_fixture")).rejects.toBe(error);
      expect(query).toHaveBeenCalledTimes(1);
    },
  );
  it("cannot obtain a clean installation receipt or query port from an uninstalled fixture", async () => {
    const f = makeFixture();
    expect(() => f.initialTargetCensus).toThrow("D1_TARGET_CENSUS_UNESTABLISHED");
    await expect(f.checkTargetCensus()).rejects.toThrow("D1_FIXTURE_NOT_INSTALLED");
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const permission = { group: "safe" as const, phrase: EXECUTION_PHRASE, resolvePrepared: false };
const roles = {
  owner: "mp_d1_owner_0123456789ab",
  admission: "mp_d1_admission_0123456789ab",
  worker: "mp_d1_worker_0123456789ab",
};
const snapshot = (rows: readonly InternalRow[], reset = "epoch", dealloc = "0") => ({
  rows,
  reset,
  dealloc,
});
const makeFixture = () =>
  new Fixture(
    { kind: "docker", target: { runId: "0".repeat(32), ci: false } } as ConstructorParameters<
      typeof Fixture
    >[0],
    permission,
  );
const uuid = "00000000-0000-0000-0000-000000000001";
const workerConfig = {
  host: "127.0.0.1",
  port: 5432,
  user: roles.worker,
  password: "1".repeat(48),
  database: `mp_d1_${"0".repeat(32)}`,
  ssl: false as const,
  options: "",
};
const staleRequest: ChildRequest = {
  kind: "stale",
  worker: workerConfig,
  capability: {
    generation: "1",
    revision: "1",
    run: uuid,
    secret: "1".repeat(64),
    intent: uuid,
    origin: uuid,
    profile: "ACQUIRE",
    status: "CLAIMED",
    checkpoint: {},
    manifest: {},
  },
};
describe("Portable D1 offline admission and accounting", () => {
  it.each([
    {},
    { group: "safe" },
    { ...permission, phrase: "yes" },
    { ...permission, group: "unknown" },
  ])("rejects incomplete execution permission", (a) => {
    expect(() => authorize(a as typeof permission, {})).toThrow();
  });
  it.each(["PGHOST", "PGPASSWORD", "PGSERVICE", "pgoptions", "DATABASE_URL", "DIRECT_URL"])(
    "rejects ambient %s",
    (key) => {
      expect(() => authorize(permission, { [key]: "not-a-target" })).toThrow();
    },
  );
  it("requires explicit actions and an absolute target file", () => {
    expect(() => parseArguments([])).toThrow();
    expect(() =>
      parseArguments(["--group", "safe", "--target-file", ".env", "--execute", EXECUTION_PHRASE]),
    ).toThrow();
    const target = new URL("./fixture-target.json", import.meta.url).pathname;
    // Use OS-native absolute path, including the drive on Windows.
    const file = process.platform === "win32" ? "C:\\temp\\mp-d1.json" : target;
    const common = ["--target-file", file, "--execute", EXECUTION_PHRASE];
    expect(parseArguments(["--group", "safe", ...common]).authorization.group).toBe("safe");
    expect(() => parseArguments(["--group", "prepared", ...common])).toThrow(
      "D1_EXPLICIT_PREPARED_CLEANUP_REQUIRED",
    );
    expect(() => parseArguments(["--group", "process", ...common])).toThrow(
      "D1_EXPLICIT_CHILD_CLEANUP_REQUIRED",
    );
    expect(() =>
      parseArguments(["--group", "safe", ...common, "--execute", EXECUTION_PHRASE]),
    ).toThrow("D1_ARGUMENTS");
  });
  it.each([
    undefined,
    {},
    "postgres://production",
    { kind: "native" },
    { kind: "docker", target: { ci: true } },
  ])("rejects incomplete/unverified target descriptors", (t) => {
    expect(() => validateTarget(t)).toThrow();
  });
  it("cannot reach a connection through fixture installation with a hand-constructed descriptor", async () => {
    const connect = vi.spyOn(pg.Client.prototype, "connect").mockImplementation(() => {
      throw new Error("OFFLINE_NETWORK_FORBIDDEN");
    });
    try {
      const target = { kind: "docker" as const, target: { runId: "0".repeat(32), ci: false } };
      const f = new Fixture(target as ConstructorParameters<typeof Fixture>[0], permission);
      await expect(f.install()).rejects.toThrow("D1_TARGET_NOT_INDEPENDENTLY_VERIFIED");
      await expect(f.worker()).rejects.toThrow("D1_TARGET_NOT_INDEPENDENTLY_VERIFIED");
      await expect(f.admission()).rejects.toThrow("D1_TARGET_NOT_INDEPENDENTLY_VERIFIED");
      expect(connect).not.toHaveBeenCalled();
    } finally {
      connect.mockRestore();
    }
  });
  it("authorization denial precedes independent verification and all I/O", async () => {
    await expect(verifyTarget(undefined, { ...permission, phrase: "" })).rejects.toThrow(
      "D1_EXECUTION_NOT_AUTHORIZED",
    );
  });
  it("accepts all three unique participants and rejects splitting/truncation inputs", () => {
    expect(participants([3, 1, 2])).toEqual([1, 2, 3]);
    for (const ids of [[], [1, 1], [1, 2, 3, 4], [4], [-1], [1.1]])
      expect(() => participants(ids)).toThrow("D1_PARTICIPANTS");
  });
  it("enforces UTF-8 byte bounds", () => {
    expect(boundedJson("é", 4)).toBe('"é"');
    expect(() => boundedJson("é", 3)).toThrow("D1_BYTE_LIMIT");
  });
  it("bounds manifest reads before allocating the file contents and rejects UNC targets", async () => {
    await expect(readBoundedFile(fileURLToPath(import.meta.url), 1)).rejects.toThrow(
      "D1_FILE_BYTES",
    );
    expect(() =>
      parseArguments([
        "--group",
        "safe",
        "--target-file",
        "\\\\remote\\share\\target.json",
        "--execute",
        EXECUTION_PHRASE,
      ]),
    ).toThrow("D1_ARGUMENTS");
  });
  it("denies the 97th dispatch without delegation or refund", () => {
    const b = new Ledger(96, 6);
    for (let n = 0; n < 96; n++) b.dispatch(`q${n}`).outcome = "acknowledged";
    expect(() => b.dispatch("q97")).toThrow("D1_SQL_LIMIT");
    expect(b.snapshot()).toMatchObject({
      attempted: 97,
      denied: 1,
      delegated: 96,
      acknowledged: 96,
    });
  });
  it("denies a seventh transaction attempt and oversized reservations", () => {
    const b = new Ledger(96, 6);
    for (let n = 0; n < 6; n++) b.attempt();
    expect(() => b.attempt()).toThrow("D1_ATTEMPT_LIMIT");
    expect(() => new Ledger(97, 6)).toThrow("D1_PLAN_LIMIT");
    expect(() => new Ledger(96, 7)).toThrow("D1_PLAN_LIMIT");
  });
  it("uncertainty remains charged and stopping cannot reopen admission", () => {
    const b = new Ledger(24, 2);
    b.dispatch("commit").outcome = "unknown";
    b.stopped = true;
    expect(() => b.dispatch("retry")).toThrow("D1_ADMISSION_CLOSED");
    expect(b.snapshot()).toMatchObject({ delegated: 1, unresolved: 1, denied: 1 });
  });
  it("retains a cumulative cleanup allocation rather than an expired startup deadline", () => {
    let now = 0;
    const b = new Ledger(24, 2, () => now);
    now = 1_500;
    b.setupMs = 1_500;
    now = 10_000;
    expect(b.cleanupRemaining()).toBe(500);
    b.cleanupMs = 250;
    expect(b.cleanupRemaining()).toBe(250);
    b.cleanupMs = 500;
    expect(b.cleanupRemaining()).toBe(0);
  });
  it("shares processing across phases and denies subsequent dispatch at exhaustion", () => {
    let now = 0;
    const b = new Ledger(24, 2, () => now);
    b.processing(() => {
      now += 1_400;
    });
    b.processing(() => {
      now += 1_600;
    });
    expect(b.processingMs).toBe(3_000);
    expect(() => b.dispatch("late")).toThrow("D1_ADMISSION_CLOSED");
  });
  it("uses an explicit latch rather than elapsed time as synchronization evidence", async () => {
    const l = latch();
    let done = false;
    const p = l.promise.then(() => {
      done = true;
    });
    await Promise.resolve();
    expect(done).toBe(false);
    l.release();
    await p;
    expect(done).toBe(true);
  });
  it("specifies restricted grants, mandatory guards and a current-row deferred check", () => {
    const sql = fixtureSql(roles);
    expect(sql.filter((s) => s.startsWith("CREATE TABLE"))).toHaveLength(2);
    expect(sql.filter((s) => s.startsWith("INSERT INTO mp_d1.execution_control"))).toHaveLength(1);
    expect(
      sql.some(
        (s) =>
          s.includes("CREATE CONSTRAINT TRIGGER phase_completion") &&
          s.includes("OLD.open_xid IS NULL"),
      ),
    ).toBe(true);
    expect(
      sql
        .find((s) => s.startsWith("CREATE FUNCTION mp_d1.completion"))
        ?.replace(/\/\*.*?\*\//g, ""),
    ).toMatch(/SELECT\s+\* INTO STRICT c/);
    expect(sql.filter((s) => s.startsWith("GRANT") && s.includes("execution_control"))).toEqual([]);
    expect(
      sql.find((s) => s.startsWith("GRANT EXECUTE") && s.includes("setup_guard")),
    ).not.toContain("admission_read");
    expect(() => fixtureSql({ ...roles, owner: "owner; DROP DATABASE x" })).toThrow("D1_ROLE_NAME");
  });
  it("database suites are absent from default discovery and CI", async () => {
    const config = await readFile(new URL("../vitest.config.ts", import.meta.url), "utf8");
    const postgres = await readFile(
      new URL("../vitest.postgres.config.ts", import.meta.url),
      "utf8",
    );
    const ci = await readFile(
      new URL("../../../.github/workflows/ci.yml", import.meta.url),
      "utf8",
    );
    expect(config).toContain("test/**/*.unit.test.ts");
    expect(config).not.toContain(".d1.ts");
    expect(postgres).not.toContain(".d1.ts");
    expect(ci).not.toContain("portable-d1");
    expect(ci).not.toContain("test:portable-d1");
    const manifest = JSON.parse(
      await readFile(new URL("../package.json", import.meta.url), "utf8"),
    ) as { scripts: { test: string } };
    expect(manifest.scripts.test).toContain("--exclude test/metadataPortableD1.unit.test.ts");
    expect(LIMITS).toMatchObject({ sql: 96, attempts: 6, setupCleanup: 2_000, processing: 3_000 });
  });
  it("diagnostic errors expose stable codes only", () => {
    expect(new D1Error("D1_TEST").message).toBe("D1_TEST");
  });
  it("never passes admission credentials into a stale-worker command", () => {
    expect(() =>
      validateChildRequest({ kind: "stale", admission: { password: "privileged" } }),
    ).toThrow("D1_CHILD_PRIVILEGE_LEAK");
  });
  it("does not classify a transport error by a SQLSTATE-shaped string alone", () => {
    expect(serverCode(Object.assign(new Error("transport"), { code: "40001" }))).toBeUndefined();
    const error = new pg.DatabaseError("secret server message", 0, "error");
    error.code = "40001";
    expect(serverCode(error)).toBeUndefined();
    error.severity = "ERROR";
    expect(serverCode(error)).toBe("40001");
  });
  it("retains failed socket disposal and never reports it as a later successful close", async () => {
    const end = vi.fn().mockRejectedValue(new D1Error("D1_CLOSE_FAILED"));
    const release = vi.fn();
    const c = new Connection({ end } as unknown as pg.Client, release);
    await expect(c.close()).rejects.toThrow("D1_CLOSE_FAILED");
    await expect(c.close()).rejects.toThrow("D1_CLOSE_FAILED");
    expect(end).toHaveBeenCalledTimes(1);
    expect(release).not.toHaveBeenCalled();
  });
  it("retains invocation cleanup failure on every later close", async () => {
    const f = new Fixture(
      { kind: "docker", target: { runId: "0".repeat(32), ci: false } } as ConstructorParameters<
        typeof Fixture
      >[0],
      permission,
    );
    const i = new Invocation(f);
    i.ledger.setupMs = 2_001;
    await expect(i.close()).rejects.toThrow("D1_INVOCATION_CLEANUP_UNCERTAIN");
    await expect(i.close()).rejects.toThrow("D1_INVOCATION_CLEANUP_UNCERTAIN");
  });
  it("denies queued/concurrent pg submissions before the actual dispatch callback", async () => {
    const gate = latch();
    const query = vi.fn(() => gate.promise.then(() => ({ rows: [], rowCount: 0 })));
    const c = new Connection(
      { query, end: () => Promise.resolve() } as unknown as pg.Client,
      () => {},
    );
    const dispatched = vi.fn();
    const first = c.query("first", "SELECT 1", [], 500, dispatched);
    await expect(c.query("second", "SELECT 2", [], 500, dispatched)).rejects.toThrow(
      "D1_CONNECTION_BUSY_OR_CLOSED",
    );
    expect(query).toHaveBeenCalledTimes(1);
    expect(dispatched).toHaveBeenCalledTimes(1);
    gate.release();
    await first;
    await c.close();
  });
  it("charges nested synchronous processing once", () => {
    let now = 0;
    const b = new Ledger(24, 2, () => now);
    b.processing(() => {
      now += 10;
      b.processing(() => {
        now += 20;
      });
      now += 30;
    });
    expect(b.processingMs).toBe(60);
  });
  it("reconciles lossless per-role internal counters and detects resets", () => {
    const before = {
      queryid: "1",
      roleid: "2",
      toplevel: false,
      calls: "9007199254740993",
      rows: "2",
      wal_bytes: "100",
      total_exec_time: 10,
      operation: "row.track",
    };
    const after = {
      ...before,
      calls: "9007199254740999",
      rows: "8",
      wal_bytes: "160",
      total_exec_time: 12,
    };
    expect(internalDelta(snapshot([before]), snapshot([after]))[0]).toMatchObject({
      calls: "6",
      rows: "6",
      wal_bytes: "60",
      total_exec_time: 2,
    });
    expect(() => internalDelta(snapshot([after]), snapshot([before]))).toThrow(
      "D1_INCONCLUSIVE_INTERNAL_RESET",
    );
    expect(
      internalDelta(snapshot([before]), snapshot([before, { ...after, roleid: "3" }]))[0].calls,
    ).toBe(after.calls);
  });
  it("rejects native ownership gaps even when nonce/path/process identity appear correct", () => {
    const evidence = {
      directoryOwned: true,
      markerOwned: true,
      processOwned: true,
      privateDirectory: true,
    };
    expect(() => requireNativeOwnership(evidence)).not.toThrow();
    for (const k of Object.keys(evidence))
      expect(() => requireNativeOwnership({ ...evidence, [k]: false })).toThrow(
        "D1_NATIVE_OWNERSHIP_UNVERIFIED",
      );
    expect(() => requireNativeOwnership({} as typeof evidence)).toThrow();
  });
  it("rejects redirected PGDATA, extra persistent mounts and host namespaces", () => {
    const info = {
      Config: {
        Env: ["PGDATA=/var/lib/postgresql/data"],
        Entrypoint: ["docker-entrypoint.sh"],
        Cmd: ["postgres"],
      },
      HostConfig: {
        Privileged: false,
        NetworkMode: "bridge",
        PidMode: "",
        Tmpfs: { "/var/lib/postgresql/data": "rw" },
      },
      Mounts: [{ Type: "tmpfs", Destination: "/var/lib/postgresql/data" }],
    };
    expect(() => requireDockerStorage(info)).not.toThrow();
    expect(() => requireDockerStorage({ ...info, Mounts: [] })).not.toThrow();
    for (const bad of [
      { ...info, Config: { ...info.Config, Env: ["PGDATA=/other"] } },
      { ...info, Mounts: [...info.Mounts, { Type: "bind", Destination: "/other" }] },
      { ...info, HostConfig: { ...info.HostConfig, Privileged: true } },
      { ...info, HostConfig: { ...info.HostConfig, NetworkMode: "host" } },
      { ...info, HostConfig: { ...info.HostConfig, PidMode: "host" } },
      { ...info, Config: { ...info.Config, Env: ["POSTGRES_INITDB_WALDIR=/other"] } },
      { ...info, Config: { ...info.Config, Entrypoint: ["bash", "-c"] } },
      { ...info, Config: { ...info.Config, Cmd: ["bash", "proxy.sh"] } },
    ])
      expect(() => requireDockerStorage(bad)).toThrow("D1_DOCKER_STORAGE_UNVERIFIED");
  });
  it("cannot collapse the worker and admission identities in fixture SQL", () => {
    expect(() => fixtureSql({ ...roles, admission: roles.worker })).toThrow("D1_ROLE_NAME");
  });
  it("closes a connection arriving after disposal without any SQL handoff", async () => {
    const gate = latch();
    const query = vi.fn(),
      end = vi.fn().mockResolvedValue(undefined);
    const c = new Connection({ query, end } as unknown as pg.Client, () => {});
    const admission = vi.fn(() => gate.promise.then(() => c));
    const i = new Invocation({
      admission,
      worker: admission,
      roles,
      database: workerConfig.database,
    });
    const pending = i.admit().catch((e: unknown) => e);
    const closing = i.close();
    gate.release();
    expect(await pending).toMatchObject({ code: "D1_LATE_CONNECTION" });
    await closing;
    expect(query).not.toHaveBeenCalled();
    expect(end).toHaveBeenCalledTimes(1);
    expect(i.ledger.trace).toEqual([]);
  });
  it("denies duplicate admission while initial checkout is still pending", async () => {
    const gate = latch();
    const c = new Connection(
      { end: vi.fn().mockResolvedValue(undefined) } as unknown as pg.Client,
      () => {},
    );
    const admission = vi.fn(() => gate.promise.then(() => c));
    const i = new Invocation({
      admission,
      worker: admission,
      roles,
      database: workerConfig.database,
    });
    const first = i.admit().catch((e: unknown) => e);
    await expect(i.admit()).rejects.toThrow("D1_DUPLICATE_ADMISSION");
    const closing = i.close();
    gate.release();
    await first;
    await closing;
    expect(admission).toHaveBeenCalledTimes(1);
  });
  it("never reports clean disposal after an unacknowledged object creation", async () => {
    const f = makeFixture();
    const sql = vi.spyOn(f, "sql").mockRejectedValue(new D1Error("D1_CONNECTION_UNKNOWN"));
    const acknowledged = vi.fn();
    await expect(
      f["createObject"]("database.create", "CREATE DATABASE unused", acknowledged),
    ).rejects.toThrow("D1_CONNECTION_UNKNOWN");
    expect(acknowledged).not.toHaveBeenCalled();
    expect(f.accounting().ddlUncertain).toBe(true);
    await expect(f.close()).rejects.toThrow("D1_CLEANUP_UNCERTAIN");
    await expect(f.close()).rejects.toThrow("D1_CLEANUP_UNCERTAIN");
    expect(sql).toHaveBeenCalledTimes(1);
  });
  it("does not accept a barrier predicate completing after its deadline", async () => {
    vi.useFakeTimers();
    const gate = latch(),
      f = makeFixture();
    const waiting = expect(
      f.barrier(() => gate.promise.then(() => true), "LATE", 10),
    ).rejects.toThrow("D1_DEADLINE");
    await vi.advanceTimersByTimeAsync(11);
    await waiting;
    gate.release();
  });
  it("rejects a late resolution before the event loop has delivered its timeout callback", async () => {
    let now = 0;
    const gate = latch(),
      cancel = vi.fn();
    const pending = within(gate.promise, 10, cancel, () => now);
    now = 11;
    gate.release();
    await expect(pending).rejects.toThrow("D1_DEADLINE");
    expect(cancel).toHaveBeenCalledTimes(1);
  });
  it("requires complete, unique internal rows and unchanged reset/eviction epochs", () => {
    const r = {
      queryid: "1",
      roleid: "2",
      toplevel: false,
      calls: "1",
      rows: "1",
      wal_bytes: "0",
      total_exec_time: 1,
      operation: "guard.open",
    };
    expect(() => internalDelta(snapshot([r]), snapshot([]))).toThrow(
      "D1_INCONCLUSIVE_INTERNAL_EVICTION",
    );
    expect(() => internalDelta(snapshot([r]), snapshot([r, r]))).toThrow("D1_INTERNAL_IDENTITY");
    expect(() => internalDelta(snapshot([r, r]), snapshot([r]))).toThrow("D1_INTERNAL_IDENTITY");
    expect(() => internalDelta(snapshot([r]), snapshot([r], "new-epoch"))).toThrow(
      "D1_INCONCLUSIVE_INTERNAL_RESET_OR_EVICTION",
    );
    expect(() => internalDelta(snapshot([r]), snapshot([r], "epoch", "1"))).toThrow(
      "D1_INCONCLUSIVE_INTERNAL_RESET_OR_EVICTION",
    );
    expect(() => internalDelta(snapshot([r]), snapshot([{ ...r, operation: "other" }]))).toThrow(
      "D1_INTERNAL_IDENTITY",
    );
    expect(internalDelta(snapshot([r]), snapshot([r]))).toEqual([]);
  });
  it("requires ordered IPC and an actual complete stale-worker dispatch trace", () => {
    const result = {
      event: "result",
      outcome: "denied",
      adversaryOnly: true,
      trace: [
        "positive.begin",
        "positive.isolation",
        "positive.guard",
        "positive.rollback",
        "begin",
        "isolation",
        "guard",
        "rollback",
      ],
    };
    const exchange = new ChildExchange(staleRequest);
    expect(exchange.receive({ event: "ready" })).toBe("ready");
    exchange.release();
    expect(exchange.receive(result)).toBe("result");
    expect(() => exchange.receive(result)).toThrow("D1_CHILD_MESSAGE_ORDER");
    expect(exchange.result).toBeUndefined();
    for (const invalid of [
      null,
      { event: "result" },
      result,
      { event: "ready", secret: "untrusted" },
    ]) {
      const x = new ChildExchange(staleRequest);
      expect(() => x.receive(invalid)).toThrow();
      expect(x.state).toBe("failed");
    }
    const x = new ChildExchange(staleRequest);
    x.receive({ event: "ready" });
    x.release();
    expect(() => x.receive({ ...result, trace: result.trace.slice(1) })).toThrow(
      "D1_CHILD_EVIDENCE",
    );
  });
  it("rejects missing, uncertain or oversized controller dispatch evidence", () => {
    const request: ChildRequest = {
      kind: "controller",
      worker: workerConfig,
      admission: { ...workerConfig, user: roles.admission },
      profile: "ACQUIRE",
      action: "admit",
      ids: [1],
    };
    const l = new Ledger(9, 1);
    l.attempt();
    for (let n = 0; n < 8; n++) l.dispatch(`S.${n}`).outcome = "acknowledged";
    const result = {
      event: "result",
      outcome: "completed",
      generation: "1",
      intent: uuid,
      origin: uuid,
      ledger: l.snapshot(),
    };
    expect(new ChildExchange(request).receive(result)).toBe("result");
    for (const ledger of [
      undefined,
      { ...result.ledger, unresolved: 1 },
      { ...result.ledger, delegated: 9 },
      { ...result.ledger, setupMs: 1501 },
      { ...result.ledger, cleanupMs: 2001 },
    ])
      expect(() => new ChildExchange(request).receive({ ...result, ledger })).toThrow(
        "D1_CHILD_EVIDENCE",
      );
  });
  it("rejects empty or skipped suites even if the module is reported passed", () => {
    const suite = (states: string[]) => ({
      testModules: [
        {
          state: () => "passed",
          children: { allTests: () => states.map((state) => ({ result: () => ({ state }) })) },
        },
      ],
      unhandledErrors: [],
    });
    expect(() => requireSuiteEvidence(suite(["passed"]))).not.toThrow();
    for (const states of [[], ["skipped"], ["pending"], ["passed", "skipped"]])
      expect(() => requireSuiteEvidence(suite(states))).toThrow("D1_SUITE_NOT_PASSED");
    expect(() =>
      requireSuiteEvidence({ ...suite(["passed"]), unhandledErrors: [new Error("unhandled")] }),
    ).toThrow("D1_SUITE_NOT_PASSED");
  });
  it("withheld COMMIT delivery cannot create authority or dispatch a second admission", async () => {
    const query = vi.fn((sql: string) =>
      Promise.resolve({
        rowCount: 1,
        rows: [
          sql.includes("session_user AS role")
            ? { role: roles.admission, db: workerConfig.database, pid: 42, locked: true }
            : sql.includes("EXISTS(")
              ? { locked: true }
              : sql.includes("pg_is_in_recovery()")
                ? { recovery: false, sync: "on" }
                : { control: staleRequest.kind === "stale" ? staleRequest.capability : undefined },
        ],
      }),
    );
    const end = vi.fn().mockResolvedValue(undefined);
    const c = new Connection({ query, end } as unknown as pg.Client, () => {});
    const admission = vi.fn().mockResolvedValue(c);
    const i = new Invocation({
      admission,
      worker: admission,
      roles,
      database: workerConfig.database,
    });
    await expect(
      i.admit("ACQUIRE", [1], async () => {
        throw new D1Error("D1_WITHHELD_DELIVERY");
      }),
    ).rejects.toThrow("D1_WITHHELD_DELIVERY");
    expect(i.capability).toBeUndefined();
    expect(i.ledger.snapshot()).toMatchObject({ delegated: 8, unresolved: 1 });
    await expect(i.begin()).rejects.toThrow("D1_NO_ACKNOWLEDGED_AUTHORITY");
    await expect(i.admit()).rejects.toThrow("D1_DUPLICATE_ADMISSION");
    expect(query).toHaveBeenCalledTimes(8);
    await i.close();
  });
  it("requires prepared-resolution permission before any target inspection", async () => {
    await expect(verifyTarget(undefined, { ...permission, group: "prepared" })).rejects.toThrow(
      "D1_EXPLICIT_PREPARED_CLEANUP_REQUIRED",
    );
  });
  it("waits for a COMMIT callback to quiesce during disposal and denies late authority", async () => {
    const entered = latch(),
      release = latch();
    const query = vi.fn((sql: string) =>
      Promise.resolve({
        rowCount: 1,
        rows: [
          sql.includes("session_user AS role")
            ? { role: roles.admission, db: workerConfig.database, pid: 42, locked: true }
            : sql.includes("EXISTS(")
              ? { locked: true }
              : sql.includes("pg_is_in_recovery()")
                ? { recovery: false, sync: "on" }
                : { control: staleRequest.kind === "stale" ? staleRequest.capability : undefined },
        ],
      }),
    );
    const end = vi.fn().mockResolvedValue(undefined);
    const c = new Connection({ query, end } as unknown as pg.Client, () => {});
    const admission = vi.fn().mockResolvedValue(c);
    const i = new Invocation({
      admission,
      worker: admission,
      roles,
      database: workerConfig.database,
    });
    const pending = i
      .admit("ACQUIRE", [1], async () => {
        entered.release();
        await release.promise;
      })
      .catch((e: unknown) => e);
    await entered.promise;
    const closing = i.close();
    release.release();
    expect(await pending).toMatchObject({ code: "D1_ADMISSION_CLOSED" });
    await closing;
    expect(i.capability).toBeUndefined();
    expect(end).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledTimes(8);
  });
  it("counts policy denial before delegation and permanently stops the invocation", async () => {
    const query = vi.fn(),
      c = new Connection({ query, end: () => Promise.resolve() } as unknown as pg.Client, () => {});
    const i = new Invocation(makeFixture());
    await expect(i.query(c, "batch", "SELECT 1; SELECT 2")).rejects.toThrow("D1_BATCHING_DENIED");
    expect(query).not.toHaveBeenCalled();
    expect(i.ledger.snapshot()).toMatchObject({ attempted: 1, denied: 1, delegated: 0 });
    expect(i.ledger.stopped).toBe(true);
    await i.close();
  });
  it("reserves global child connection capacity and never refunds it from an exit assertion", () => {
    const f = new Fixture(makeFixture().target, { ...permission, group: "process" });
    for (let n = 0; n < 4; n++) f.reserveChild(9);
    expect(f.accounting()).toMatchObject({ childConnectionReserved: 8, childReserved: 36 });
    expect(() => f.reserveChild(9)).toThrow("D1_FIXTURE_SQL_LIMIT");
  });
});
