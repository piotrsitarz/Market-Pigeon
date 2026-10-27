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
  internalEvidenceFrames,
  INTERNAL_PLANS,
  Invocation,
  latch,
  Ledger,
  LIMITS,
  participants,
  readBoundedFile,
  readTargetCensus,
  readInternalSnapshot,
  reconcileInternal,
  reportInternal,
  requireDockerStorage,
  requireNativeOwnership,
  serverCode,
  validateTarget,
  verifyTarget,
  within,
  TARGET_CENSUS_SQL,
  type InternalRow,
  type CapturedInternalSnapshot,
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
describe("Portable D1 semantic internal-work accounting regression (offline)", () => {
  const scope = { database: "10", owner: "20", admission: "21", worker: "22", observer: "23" };
  const capture = (rows: readonly InternalRow[] = []): CapturedInternalSnapshot => ({
    scope,
    rows,
    reset: "2026-10-26 17:00:00+00",
    dealloc: "0",
  });
  const specimen = (plan: keyof typeof INTERNAL_PLANS = "claim", top = true): InternalRow[] =>
    // Independent fixtures keep an accidental weakening of the test oracle visible.
    Object.entries({
      "guard.timeouts": 1,
      "guard.open": 1,
      "guard.context": 1,
      "revision.read": 1,
      "checkpoint.identities": 1,
      "checkpoint.input": 1,
      "checkpoint.close": 1,
      "completion.read": 1,
      ...(plan === "claim"
        ? {
            "admission.identity": 2,
            "admission.lock": 1,
            "admission.context": 1,
            "admission.input": 1,
            "admission.rotate": 1,
          }
        : {}),
      "statement.touch": plan === "claim" ? 3 : 6,
      "row.track": plan === "claim" ? 3 : 6,
    }).map(([operation, calls], index) => ({
      operation,
      calls: String(calls),
      queryid: String(index + 1),
      roleid: scope.owner,
      toplevel: operation === "completion.read" && top,
      rows: "1",
      wal_bytes: "0",
      total_exec_time: 0.1,
    }));
  const reconcile = (rows: InternalRow[], plan: keyof typeof INTERNAL_PLANS = "claim") =>
    reconcileInternal(capture(), capture(rows), plan);
  it.each(["claim", "observation"] as const)(
    "requires the complete %s plan with completion at either nesting flag",
    (plan) => {
      for (const top of [true, false]) {
        const { internal } = reconcile(specimen(plan, top), plan);
        expect(internal.reduce((n, r) => n + BigInt(r.calls), 0n)).toBe(20n);
        expect(internal.find((r) => r.operation === "completion.read")).toMatchObject({
          calls: "1",
          toplevel: top,
        });
      }
    },
  );
  it("rejects the historical nesting filter and absent completion instead of counting zero work", () => {
    const rows = specimen();
    expect(() => reconcile(rows.filter((r) => !r.toplevel))).toThrow(
      "D1_INTERNAL_IDENTITY_completion.read",
    );
    expect(() => reconcile(rows.filter((r) => r.operation !== "completion.read"))).toThrow(
      "D1_INTERNAL_IDENTITY_completion.read",
    );
  });
  it("requires every operation, including all six-effect observation operations", () => {
    for (const plan of ["claim", "observation"] as const)
      for (const { operation } of specimen(plan))
        expect(() =>
          reconcile(
            specimen(plan).filter((r) => r.operation !== operation),
            plan,
          ),
        ).toThrow(`D1_INTERNAL_IDENTITY_${operation}`);
  });
  it("rejects zero delta and overcounted completion, even when a record exists", () => {
    const rows = specimen();
    const baseline = rows.map((r) => ({ ...r, calls: "0", rows: "0", total_exec_time: 0 }));
    expect(() => reconcileInternal(capture(rows), capture(rows), "claim")).toThrow(
      "D1_INTERNAL_IDENTITY",
    );
    for (const calls of ["0", "2"])
      expect(() =>
        reconcileInternal(
          capture(baseline),
          capture(
            rows.map((r) =>
              r.operation === "completion.read"
                ? { ...r, calls, rows: calls, total_exec_time: Number(calls) }
                : r,
            ),
          ),
          "claim",
        ),
      ).toThrow(
        calls === "0"
          ? "D1_INTERNAL_IDENTITY_completion.read"
          : "D1_INTERNAL_CALLS_completion.read",
      );
  });
  it("rejects duplicate keys, split operation identities and excess work across nesting flags", () => {
    const rows = specimen(),
      completion = rows.find((r) => r.operation === "completion.read")!;
    expect(() => reconcile([...rows, completion])).toThrow("D1_INTERNAL_IDENTITY");
    expect(() => reconcile([...rows, { ...completion, queryid: "999" }])).toThrow(
      "D1_INTERNAL_IDENTITY_completion.read",
    );
    expect(() => reconcile([...rows, { ...completion, toplevel: false }])).toThrow(
      "D1_INTERNAL_CALLS_completion.read",
    );
  });
  it("keeps identity stable and preserves both nesting keys in the delta", () => {
    const r = specimen()[0];
    const before = capture([{ ...r, calls: "3" }]);
    const after = capture([
      { ...r, calls: "4" },
      { ...r, toplevel: true },
    ]);
    expect(internalDelta(before, after)).toHaveLength(2);
    expect(() =>
      internalDelta(before, capture([{ ...r, calls: "4", operation: "completion.read" }])),
    ).toThrow("D1_INTERNAL_IDENTITY");
  });
  it("rejects cross-flag operation aliases and identity drift even if the old key has zero delta", () => {
    const rows = specimen(),
      completion = rows.find((r) => r.operation === "completion.read")!;
    expect(() =>
      reconcile(
        rows.map((r) =>
          r.operation === "completion.read" ? { ...r, queryid: rows[0].queryid } : r,
        ),
      ),
    ).toThrow("D1_INTERNAL_OPERATION_ALIAS");
    expect(() =>
      reconcileInternal(
        capture([{ ...completion, queryid: "999" }]),
        capture([...rows, { ...completion, queryid: "999" }]),
        "claim",
      ),
    ).toThrow("D1_INTERNAL_IDENTITY_completion.read");
  });
  it("binds semantic work to the private owner and rejects every unexplained nested or owner statement", () => {
    const rows = specimen();
    expect(() =>
      reconcile(
        rows.map((r) => (r.operation === "completion.read" ? { ...r, roleid: scope.worker } : r)),
      ),
    ).toThrow("D1_INTERNAL_ROLE");
    for (const toplevel of [true, false])
      expect(() =>
        reconcile([...rows, { ...rows[0], queryid: "999", operation: "unclassified", toplevel }]),
      ).toThrow("D1_INTERNAL_UNCLASSIFIED");
    expect(() =>
      reconcile([
        ...rows,
        { ...rows[0], queryid: "999", operation: "unclassified", roleid: scope.worker },
      ]),
    ).toThrow("D1_INTERNAL_UNCLASSIFIED");
    expect(() =>
      reconcile([
        ...rows,
        { ...rows[0], queryid: "999", operation: "unclassified", roleid: "999", toplevel: true },
      ]),
    ).toThrow("D1_INTERNAL_ROLE");
  });
  it("retains caller/observer aggregates without reclassifying them as internal or client dispatch counts", () => {
    const caller = {
      ...specimen()[0],
      queryid: "999",
      roleid: scope.worker,
      toplevel: true,
      operation: "unclassified",
      calls: "999",
    };
    const result = reconcile([...specimen(), caller]);
    expect(result.delta).toContainEqual(caller);
    expect(result.internal).not.toContainEqual(caller);
  });
  it("rejects unexpected, malformed and aliased operation attribution", () => {
    const rows = specimen();
    expect(() =>
      reconcile(
        rows.map((r) => (r.operation === "completion.read" ? { ...r, operation: "other" } : r)),
      ),
    ).toThrow("D1_INTERNAL_OPERATION");
    expect(() =>
      reconcile(
        specimen("observation").concat({ ...rows[0], queryid: "999", operation: "admission.lock" }),
        "observation",
      ),
    ).toThrow("D1_INTERNAL_UNEXPECTED_OPERATION");
    expect(() =>
      reconcile(
        rows.map((r) =>
          r.operation === "completion.read" ? { ...r, operation: "guard.context" } : r,
        ),
      ),
    ).toThrow("D1_INTERNAL_IDENTITY_guard.context");
  });
  it("rejects changed database/roles, resets, eviction and partial baselines", () => {
    const rows = specimen();
    for (const key of Object.keys(scope))
      expect(() =>
        reconcileInternal(
          capture(),
          { ...capture(rows), scope: { ...scope, [key]: "999" } },
          "claim",
        ),
      ).toThrow("D1_INTERNAL_SCOPE_CHANGED");
    expect(() => reconcileInternal(capture(), { ...capture(rows), dealloc: "1" }, "claim")).toThrow(
      "D1_INCONCLUSIVE_INTERNAL_RESET_OR_EVICTION",
    );
    expect(() =>
      reconcileInternal(capture(), { ...capture(rows), reset: "2026-10-27 17:00:00+00" }, "claim"),
    ).toThrow("D1_INCONCLUSIVE_INTERNAL_RESET_OR_EVICTION");
    expect(() => reconcileInternal(capture(rows), capture(rows.slice(1)), "claim")).toThrow(
      "D1_INCONCLUSIVE_INTERNAL_EVICTION",
    );
  });
  it.each([null, undefined, 1, "-1", "1.1", "", "1e3"])(
    "rejects incomplete/non-integer counters: %s",
    (calls) => {
      const rows = specimen();
      expect(() => reconcile([{ ...rows[0], calls } as InternalRow, ...rows.slice(1)])).toThrow(
        "D1_INTERNAL_COUNTER_INVALID",
      );
    },
  );
  it("rejects counters/time advancing without any execution call", () => {
    const r = specimen()[0];
    expect(() => internalDelta(capture([r]), capture([{ ...r, rows: "2" }]))).toThrow(
      "D1_INTERNAL_COUNTER_WITHOUT_CALLS",
    );
  });
  const support = () => ({
    installed: true,
    tracking: "all",
    utilities: "off",
    query_id: "on",
    reset: capture().reset,
    dealloc: "0",
    ...scope,
  });
  const response = (rows: Record<string, unknown>[]) => ({ rows, rowCount: rows.length });
  const responses = () => [
    response([support()]),
    response(specimen()),
    response([{ reset: capture().reset, dealloc: "0" }]),
  ];
  const reader = (results = responses()) => {
    const query = vi.fn();
    for (const result of results) query.mockResolvedValueOnce(result);
    return { query, read: () => readInternalSnapshot(query, roles) };
  };
  it("collects a complete unfiltered snapshot with three SELECT dispatches and explicit role binding", async () => {
    const { query, read } = reader();
    const snapshot = await read();
    expect(snapshot).toEqual(capture(specimen()));
    expect(query).toHaveBeenCalledTimes(3);
    expect(query.mock.calls.map((c) => c[2])).toEqual([
      "internal.support",
      "internal.snapshot",
      "internal.epoch",
    ]);
    expect(query.mock.calls[0][1]).toEqual([roles.owner, roles.admission, roles.worker]);
    for (const [sql] of query.mock.calls) expect(sql.trim()).toMatch(/^SELECT /);
    const sql = query.mock.calls[1][0];
    expect(sql).not.toMatch(/toplevel\s*=/i);
    expect(sql).toContain("regexp_count(query, '/\\*mp_d1:')=1");
    expect(sql).toContain("LIMIT 129");
  });
  it("discards unexpected raw fields at the reader boundary and never retries collection errors", async () => {
    const results = responses();
    results[1] = response(
      specimen().map((r) => ({ ...r, query: "SECRET_SQL", password: "SECRET_PASSWORD" })),
    );
    expect(JSON.stringify(await reader(results).read())).not.toContain("SECRET");
    const query = vi
      .fn()
      .mockResolvedValueOnce(results[0])
      .mockRejectedValueOnce(new D1Error("D1_SYNTHETIC_COLLECTION_ERROR"));
    await expect(readInternalSnapshot(query, roles)).rejects.toThrow(
      "D1_SYNTHETIC_COLLECTION_ERROR",
    );
    expect(query).toHaveBeenCalledTimes(2);
  });
  it.each([0, 1, 2])(
    "rejects partial and duplicate reader result sets at dispatch %s",
    async (index) => {
      for (const rowCount of [0, null, 999]) {
        const results = responses();
        results[index] = { ...results[index], rowCount } as (typeof results)[number];
        await expect(reader(results).read()).rejects.toThrow("D1_INTERNAL_INCOMPLETE");
      }
      if (index !== 1) {
        const results = responses();
        results[index] = response([...results[index].rows, ...results[index].rows]);
        await expect(reader(results).read()).rejects.toThrow("D1_INTERNAL_INCOMPLETE");
      }
    },
  );
  it.each(["installed", "tracking", "utilities", "query_id"])(
    "fails closed on missing instrumentation: %s",
    async (key) => {
      const results = responses();
      results[0] = response([{ ...support(), [key]: null }]);
      const { query, read } = reader(results);
      await expect(read()).rejects.toThrow("D1_INCONCLUSIVE_INTERNAL_VISIBILITY");
      expect(query).toHaveBeenCalledTimes(1);
    },
  );
  it("rejects truncation, reset during collection and missing ownership identity", async () => {
    const results = responses();
    results[1] = response(Array.from({ length: 129 }, () => specimen()[0]));
    await expect(reader(results).read()).rejects.toThrow("D1_INTERNAL_ROW_LIMIT");
    const reset = responses();
    reset[2] = response([{ reset: capture().reset, dealloc: "1" }]);
    await expect(reader(reset).read()).rejects.toThrow(
      "D1_INCONCLUSIVE_INTERNAL_RESET_OR_EVICTION",
    );
    const missing = responses();
    missing[0] = response([{ ...support(), owner: null }]);
    await expect(reader(missing).read()).rejects.toThrow("D1_INTERNAL_SCOPE");
  });
  it("emits lossless bounded frames with row counts/part indexes and no extra fields or SQL", () => {
    const rows = specimen().map((r) => ({
      ...r,
      query: "SECRET_SQL",
      password: "SECRET_PASSWORD",
    }));
    const frames = internalEvidenceFrames(
      {
        ...capture(rows),
        scope: { ...scope, password: "SECRET_SCOPE" },
      } as CapturedInternalSnapshot,
      "after",
    );
    expect(frames).toHaveLength(2);
    expect(frames.flatMap((f) => f.rows)).toEqual(specimen());
    expect(frames.map((f) => f.part)).toEqual([0, 1]);
    for (const frame of frames) {
      expect(frame).toMatchObject({ rowCount: rows.length, parts: 2, scope, stage: "after" });
      expect(Buffer.byteLength(JSON.stringify(frame))).toBeLessThanOrEqual(3500);
      expect(JSON.stringify(frame)).not.toContain("SECRET");
    }
    expect(internalEvidenceFrames(capture(), "before")).toMatchObject([
      { rowCount: 0, part: 0, parts: 1, rows: [] },
    ]);
  });
  it("retains all raw aggregate evidence before a missing-operation verdict, without inventing completion", () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    const after = capture(specimen().filter((r) => r.operation !== "completion.read"));
    reportInternal("PD1-offline-accounting", capture(), after);
    const frames = log.mock.calls.map(([s]) => JSON.parse(s).details);
    expect(frames.map((f) => f.stage)).toEqual(["before", "after", "after", "delta", "delta"]);
    expect(frames.filter((f) => f.stage === "delta").flatMap((f) => f.rows)).toEqual(after.rows);
    expect(() => reconcileInternal(capture(), after, "claim")).toThrow(
      "D1_INTERNAL_IDENTITY_completion.read",
    );
  });
  it("retains both raw snapshots before rejecting a reset and emits no invented delta", () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    expect(() =>
      reportInternal("PD1-offline-reset", capture(), { ...capture(specimen()), dealloc: "1" }),
    ).toThrow("D1_INCONCLUSIVE_INTERNAL_RESET_OR_EVICTION");
    expect(log.mock.calls.map(([s]) => JSON.parse(s).details.stage)).toEqual([
      "before",
      "after",
      "after",
    ]);
  });
});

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
