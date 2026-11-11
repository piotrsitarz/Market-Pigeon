// Explicit offline allowlist. All native/SQL boundaries are forbidden unless stubbed.
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import {
  STORAGE_POLICY as P,
  capacityReader,
  capacityGrowth,
  linuxCapacityScript,
  parseLinuxCapacity,
  parseWindowsCapacity,
  requireCapacity,
  requireBinding,
  type CapacityBinding,
  type CapacitySample,
  type StorageScope,
} from "./metadataPortableD1Attempt2Capacity.js";
import {
  StorageMonitor,
  type MonitorClock,
  type RetentionHandoff,
} from "./metadataPortableD1Attempt2Monitor.js";
import { completeProvisioningPlan } from "./metadataPortableD1Attempt2Provisioning.js";
import {
  requireBoundCreationReceipt,
  type Inventory,
} from "./metadataPortableD1Attempt2Operator.js";
import {
  fingerprint,
  requirePersistentCapacityProbe,
  type PersistentStorage,
} from "./metadataPortableD1Persistent.js";
import { POSTGRES_IMAGE, type TestTarget } from "./postgresHarness.js";
import { executePreparedOnce } from "./metadataPortableD1Attempt2Execution.js";
import { type NativeRequest } from "./metadataPortableD1Native.js";
type MutableSample = { -readonly [K in keyof CapacitySample]: CapacitySample[K] };

vi.mock("node:child_process", () => ({
  spawn: () => {
    throw new Error("OFFLINE_NATIVE_FORBIDDEN");
  },
  execFile: () => {
    throw new Error("OFFLINE_NATIVE_FORBIDDEN");
  },
  fork: () => {
    throw new Error("OFFLINE_NATIVE_FORBIDDEN");
  },
}));
beforeEach(() => {
  vi.spyOn(pg.Client.prototype, "connect").mockImplementation(() => {
    throw new Error("OFFLINE_SQL_FORBIDDEN");
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const binding: CapacityBinding = {
  daemonId: "26787845-28d5-4818-bce1-63754faad996",
  nonce: "a".repeat(32),
  volumeName: `mp-d1d-a2-${"a".repeat(32)}`,
  linuxRoot: "/reviewed/docker",
  linuxRootIdentity: "8:123",
  linuxFilesystem: "/dev/sdc",
  vhdx: "C:\\reviewed\\docker.vhdx",
  vhdxFileId: "0x1234",
  windowsVolumeId: "reviewed-volume-id",
  evidenceDirectory: "C:\\private\\attempt2",
  evidenceDirectoryId: "0x5678",
};
const scope: StorageScope = {
  phase: "execution",
  pgdata: `${binding.linuxRoot}/volumes/${binding.volumeName}/_data`,
  logs: "/reviewed/docker/containers/owned/local-logs",
  writable: "/reviewed/snapshots/owned/fs",
  lifecycle: "b".repeat(64),
};
function linuxText(s: StorageScope = scope) {
  const blocks =
    "Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/sdc 16777216 1024 8388608 1% /reviewed";
  const inodes =
    "Filesystem Inodes IUsed IFree IUse% Mounted on\n/dev/sdc 1000000 1024 998976 1% /reviewed";
  return (
    `ROOT\n${binding.linuxRootIdentity}\nBLOCKS\n${blocks}\nINODES\n${inodes}\n` +
    (
      [
        ["DATA", s.pgdata],
        ["LOGS", s.logs],
        ["WRITABLE", s.writable],
      ] as const
    )
      .map(([n, p]) => `${n}\n${p === null ? "ABSENT" : `${blocks}\n1024\t${p}`}\n`)
      .join("") +
    "END\n"
  );
}
function windowsText() {
  return JSON.stringify({
    volumeId: binding.windowsVolumeId,
    vhdxFileId: binding.vhdxFileId,
    evidenceDirectoryId: binding.evidenceDirectoryId,
    availableBytes: "8589934592",
    vhdxAllocatedBytes: "10737418240",
    evidenceAllocatedBytes: "4096",
  });
}
function sample(s: StorageScope = scope, time = 0): CapacitySample {
  return {
    binding,
    scope: s,
    started: time,
    completed: time,
    linux: parseLinuxCapacity(linuxText(s), binding, s),
    windows: parseWindowsCapacity(windowsText(), binding),
    hardQuota: false,
  };
}

describe("complete attributed capacity measurements", () => {
  it("measures guest data/WAL, writable, logs, blocks, inodes and independent Windows capacity", () => {
    const s = sample();
    expect(() => requireCapacity(s, binding, scope, 0, true)).not.toThrow();
    expect(s.linux).toMatchObject({
      pgdataBytes: "1048576",
      logBytes: "1048576",
      writableBytes: "1048576",
      freeInodes: "998976",
    });
    expect(s.hardQuota).toBe(false);
  });
  it("does not double count VHDX, shared filesystem free space, guest allocations or evidence", () => {
    const a = sample(),
      b = structuredClone(a);
    b.linux.pgdataBytes = "2097152";
    b.windows.evidenceAllocatedBytes = "8192";
    expect(capacityGrowth(a, b)).toMatchObject({
      pgdata: "1048576",
      evidence: "4096",
      backingVhdx: "0",
    });
    expect(capacityGrowth(a, b)).not.toHaveProperty("total");
  });
  it.each(["DATA", "LOGS", "WRITABLE", "BLOCKS", "INODES", "END"])(
    "rejects partial %s output",
    (part) => {
      expect(() => parseLinuxCapacity(linuxText().replace(part, ""), binding, scope)).toThrow();
    },
  );
  it.each([
    (s: CapacitySample) => {
      s.linux.availableBytes = "2147483647";
    },
    (s: CapacitySample) => {
      s.windows.availableBytes = "2147483647";
    },
    (s: CapacitySample) => {
      s.linux.freeInodes = "16383";
    },
    (s: CapacitySample) => {
      s.linux.pgdataBytes = "268435456";
    },
    (s: CapacitySample) => {
      s.linux.rootIdentity = "8:999";
    },
    (s: CapacitySample) => {
      s.windows.volumeId = "foreign";
    },
    (s: CapacitySample) => {
      s.windows.vhdxFileId = "foreign";
    },
    (s: CapacitySample) => {
      s.windows.evidenceDirectoryId = "foreign";
    },
    (s: CapacitySample) => {
      s.linux.logBytes = "-1";
    },
    (s: CapacitySample) => {
      s.linux.writableBytes = "1e9";
    },
    (s: CapacitySample) => {
      s.windows.evidenceAllocatedBytes = "NaN";
    },
    (s: MutableSample) => {
      s.started = -1001;
    },
    (s: MutableSample) => {
      s.started = -501;
    },
    (s: MutableSample) => {
      s.completed = 1;
    },
    (s: MutableSample) => {
      s.scope = { ...scope, lifecycle: "f".repeat(64) };
    },
    (s: CapacitySample) => {
      (s as { hardQuota: boolean }).hardQuota = true;
    },
    (s: CapacitySample) => {
      (s as unknown as { windows: unknown }).windows = undefined;
    },
    (s: CapacitySample) => {
      (s as unknown as { linux: unknown }).linux = undefined;
    },
  ])("rejects missing, stale, exhausted or unattributed evidence %#", (change) => {
    const s = structuredClone(sample());
    change(s);
    expect(() => requireCapacity(s, binding, scope, 0)).toThrow();
  });
  it.each(["linux", "windows"] as const)(
    "requires 4 GiB independently on %s at admission",
    (side) => {
      const s = sample();
      s[side].availableBytes = "4294967295";
      expect(() => requireCapacity(s, binding, scope, 0, true)).toThrow("FREE_SPACE");
      expect(() => requireCapacity(s, binding, scope, 0)).not.toThrow();
    },
  );
  it("accepts exact free-space/inode floors but excludes the PGDATA STOP boundary", () => {
    const s = sample();
    s.linux.availableBytes = s.windows.availableBytes = String(P.stopFreeBytes);
    s.linux.freeInodes = String(P.minimumFreeInodes);
    s.linux.pgdataBytes = String(P.pgdataStopBytes - 1);
    expect(() => requireCapacity(s, binding, scope, 0)).not.toThrow();
  });
  it("requires positively attributed absence before creation", () => {
    const before: StorageScope = {
      phase: "before-create",
      pgdata: null,
      logs: null,
      writable: null,
      lifecycle: scope.lifecycle,
    };
    expect(() => requireCapacity(sample(before), binding, before, 0, true)).not.toThrow();
    expect(linuxCapacityScript(binding, before)).toContain("test ! -e");
    expect(() => requireBinding(binding, { ...before, pgdata: scope.pgdata })).toThrow();
  });
  it.each(["logs", "writable"] as const)("rejects overlapping %s trees", (field) => {
    expect(() => requireBinding(binding, { ...scope, [field]: scope.pgdata + "/nested" })).toThrow(
      "OVERLAPPING_PATHS",
    );
  });
  it.each(["/reviewed/../docker", "/reviewed/a;echo", "/reviewed/a'", "/reviewed//docker"])(
    "refuses path syntax %s",
    (linuxRoot) => {
      expect(() => linuxCapacityScript({ ...binding, linuxRoot }, scope)).toThrow();
    },
  );
  it("never masks du/df failures through a shell pipeline", () => {
    const script = linuxCapacityScript(binding, scope);
    expect(script.startsWith("set -eu\n")).toBe(true);
    expect(script).not.toContain("|");
    expect(script.match(/du -sk --/g)).toHaveLength(3);
    expect(script).toContain("df -Pi --");
  });
  it.each([
    "",
    "ROOT\n8:123",
    linuxText().replace("998976", "999999999"),
    linuxText().replaceAll("/dev/sdc", "/dev/foreign"),
  ])("rejects partial, impossible or conflicting df/du output %#", (raw) =>
    expect(() => parseLinuxCapacity(raw, binding, scope)).toThrow(),
  );
  it("keeps legacy PGDATA checks direct and rejects missing inode evidence", () => {
    const raw =
      "1024 /var/lib/postgresql/data\nFilesystem 1024-blocks Used Available Capacity Mounted on\n/dev/sdc 16777216 1024 8388608 1% /data\nFilesystem Inodes IUsed IFree IUse% Mounted on\n/dev/sdc 1000000 1024 998976 1% /data";
    expect(requirePersistentCapacityProbe(raw)).toHaveProperty("hardQuota", false);
    expect(() => requirePersistentCapacityProbe(raw.split("\n").slice(0, 3).join("\n"))).toThrow();
    expect(() => requirePersistentCapacityProbe(raw.replace("998976", "0"))).toThrow();
  });
  it.each(["linux", "windows", "attest"])(
    "rejects a broken/partly successful %s probe",
    async (failure) => {
      const reader = capacityReader(binding, scope, {
        linux: vi.fn(async () => {
          if (failure === "linux") throw new Error("du failed");
          return linuxText();
        }),
        native: vi.fn(async () => {
          if (failure === "windows") throw new Error("disk failed");
          return windowsText();
        }),
        attest: vi.fn(async () => {
          if (failure === "attest") throw new Error("restart/unexpected resources");
        }),
        now: () => 0,
      });
      await expect(
        reader({ deadline: 500, signal: new AbortController().signal }),
      ).rejects.toThrow();
    },
  );
  it("bounds/attributes native reads and rejects late replies", async () => {
    const native = vi.fn(async (request: NativeRequest) => {
      expect(request.signal).toBeDefined();
      return windowsText();
    });
    let now = 0;
    const reader = capacityReader(binding, scope, {
      linux: async () => linuxText(),
      native,
      attest: async () => {},
      now: () => now,
    });
    expect(await reader({ deadline: 500, signal: new AbortController().signal })).toHaveProperty(
      "hardQuota",
      false,
    );
    expect(native.mock.calls[0][0]).toMatchObject({ rejectStderr: true, maxBytes: 16384 });
    now = 501;
    await expect(reader({ deadline: 500, signal: new AbortController().signal })).rejects.toThrow(
      "DEADLINE",
    );
  });
});

function monitorFixture(
  reader?: (r: { deadline: number; signal: AbortSignal }) => Promise<CapacitySample>,
  windowMs = 2000,
  initialScope = scope,
) {
  vi.useFakeTimers();
  vi.setSystemTime(0);
  const clock: MonitorClock = {
    now: () => Date.now(),
    later: (fn, ms) => setTimeout(fn, ms),
    cancel: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
  };
  const stopWork = vi.fn();
  const monitor = new StorageMonitor({
    binding,
    scope: initialScope,
    bindingSha256: "c".repeat(64),
    windowMs,
    stopWork,
    retentionOperator: "reviewed-operator",
    reader: reader ?? vi.fn(async () => sample(initialScope, Date.now())),
    clock,
  });
  const handoff = (lifecycle = scope.lifecycle): RetentionHandoff => ({
    phrase: "ACKNOWLEDGE_ATTEMPT2_ATTENDED_RETENTION",
    operator: "reviewed-operator",
    bindingSha256: "c".repeat(64),
    lifecycle,
    acceptedAt: Date.now(),
    until: Date.now() + 1000,
  });
  return { monitor, stopWork, handoff };
}
describe("finite attended storage monitoring", () => {
  it.each(["before-create", "initializing", "execution", "retained"] as const)(
    "uses the same finite safety contract for %s windows",
    (phase) => {
      const s: StorageScope =
        phase === "before-create"
          ? { phase, pgdata: null, logs: null, writable: null, lifecycle: scope.lifecycle }
          : { ...scope, phase };
      expect(() => requireCapacity(sample(s), binding, s, 0, true)).not.toThrow();
    },
  );
  it("starts with admission, samples serially, and needs attended retention before completion", async () => {
    const f = monitorFixture();
    await f.monitor.start();
    await vi.advanceTimersByTimeAsync(1200);
    expect(f.monitor.finish(f.handoff())).toMatchObject({
      status: "COMPLETE_PENDING_REVIEW",
      samples: 4,
      cleanupDispatched: false,
    });
    await vi.advanceTimersByTimeAsync(5000);
    expect(f.stopWork).not.toHaveBeenCalled();
    expect(() => f.monitor.assertHealthy()).toThrow();
  });
  it.each([0, -1, 240001, Infinity, NaN, 1.5])("refuses unbounded/invalid window %s", (window) => {
    expect(() => monitorFixture(undefined, window)).toThrow("MONITOR_BOUND");
  });
  it("actively aborts a hung provider without waiting for its promise", async () => {
    const f = monitorFixture(async () => new Promise(() => {}));
    const starting = f.monitor.start();
    const assertion = expect(starting).rejects.toThrow("STOP_RETAIN");
    await vi.advanceTimersByTimeAsync(500);
    await assertion;
    expect(f.monitor.signal.aborted).toBe(true);
    expect(f.stopWork).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10000);
    expect(f.stopWork).toHaveBeenCalledTimes(1);
  });
  it("latches overlapping samples and never retries a late completion", async () => {
    let resolve!: (s: CapacitySample) => void;
    const reader = vi.fn(
      () =>
        new Promise<CapacitySample>((r) => {
          resolve = r;
        }),
    );
    const f = monitorFixture(reader);
    const starting = f.monitor.start();
    const first = expect(starting).rejects.toThrow("STOP_RETAIN");
    await Promise.resolve();
    await expect(f.monitor.sample()).rejects.toThrow("OVERLAP");
    await first;
    resolve(sample());
    await vi.advanceTimersByTimeAsync(5000);
    expect(reader).toHaveBeenCalledTimes(1);
    expect(f.stopWork).toHaveBeenCalledTimes(1);
  });
  it.each(["threshold", "restart", "resources", "prepared", "unknown-sql", "source", "cleanup"])(
    "retains resources after %s uncertainty",
    async (reason) => {
      const f = monitorFixture();
      await f.monitor.start();
      expect(f.monitor.fail(reason.toUpperCase().replaceAll("-", "_"))).toMatchObject({
        status: "STOP_RETAIN_RESOURCES",
        automaticRetry: false,
        cleanupDispatched: false,
      });
      expect(f.stopWork).toHaveBeenCalledTimes(1);
      await expect(f.monitor.sample()).rejects.toThrow();
    },
  );
  it("stops immediately at a sampled crossing", async () => {
    const reader = vi.fn(async () => {
      const s = sample(scope, Date.now());
      if (Date.now() > 0) s.linux.pgdataBytes = String(P.pgdataStopBytes);
      return s;
    });
    const f = monitorFixture(reader);
    await f.monitor.start();
    await vi.advanceTimersByTimeAsync(400);
    expect(f.stopWork).toHaveBeenCalledTimes(1);
    expect(f.monitor.signal.aborted).toBe(true);
  });
  it("does not accept a cached sample or missed deadline after a blocked event loop", async () => {
    const reader = vi.fn(async () => sample());
    const f = monitorFixture(reader);
    await f.monitor.start();
    await vi.advanceTimersByTimeAsync(400);
    expect(f.stopWork).toHaveBeenCalledTimes(1);
    const g = monitorFixture();
    await g.monitor.start();
    vi.setSystemTime(1001);
    expect(() => g.monitor.assertHealthy()).toThrow();
    expect(g.stopWork).toHaveBeenCalledTimes(1);
  });
  it("never extends the window when ongoing samples succeed", async () => {
    const f = monitorFixture(undefined, 1000);
    await f.monitor.start();
    await vi.advanceTimersByTimeAsync(1000);
    expect(() => f.monitor.assertHealthy()).toThrow();
    expect(f.stopWork).toHaveBeenCalledTimes(1);
  });
  it.each(["phrase", "operator", "bindingSha256", "lifecycle", "acceptedAt", "until"])(
    "refuses missing/foreign/stale handoff %s",
    async (field) => {
      const f = monitorFixture();
      await f.monitor.start();
      expect(
        f.monitor.finish({ ...f.handoff(), [field]: "foreign" } as RetentionHandoff),
      ).toHaveProperty("status", "STOP_RETAIN_RESOURCES");
      expect(f.stopWork).toHaveBeenCalledTimes(1);
    },
  );
  it("cannot reuse a completed monitor", async () => {
    const f = monitorFixture();
    await f.monitor.start();
    f.monitor.finish(f.handoff());
    await expect(f.monitor.start()).rejects.toThrow("MONITOR_REUSED");
  });
  it("keeps one window, budget and gap watchdog across acknowledged creation/initialization transitions", async () => {
    const before: StorageScope = {
      phase: "before-create",
      pgdata: null,
      logs: null,
      writable: null,
      lifecycle: "1".repeat(64),
    };
    const volume: StorageScope = {
      ...before,
      phase: "volume-created",
      pgdata: scope.pgdata,
      lifecycle: "2".repeat(64),
    };
    const initializing: StorageScope = {
      ...scope,
      phase: "initializing",
      lifecycle: "3".repeat(64),
    };
    const executing = { ...scope, lifecycle: "4".repeat(64) };
    const retained: StorageScope = { ...scope, phase: "retained", lifecycle: "5".repeat(64) };
    const f = monitorFixture(undefined, 1000, before);
    await f.monitor.start();
    let previous = before;
    for (const next of [volume, initializing, executing, retained]) {
      await vi.advanceTimersByTimeAsync(100);
      await f.monitor.transition(next, async () => sample(next, Date.now()), {
        bindingSha256: "c".repeat(64),
        previousLifecycle: previous.lifecycle,
        nextLifecycle: next.lifecycle,
        receiptSha256: "6".repeat(64),
      });
      previous = next;
    }
    const result = f.monitor.finish(f.handoff(retained.lifecycle));
    expect(result.status).toBe("COMPLETE_PENDING_REVIEW");
    expect(result.samples).toBe(5);
    expect(result.segments?.map((s) => s.phase)).toEqual([
      "before-create",
      "volume-created",
      "initializing",
      "execution",
      "retained",
    ]);
    expect(f.stopWork).not.toHaveBeenCalled();
  });
  it("refuses an invented transition and keeps a lifecycle break latched", async () => {
    const f = monitorFixture();
    await f.monitor.start();
    await expect(
      f.monitor.transition({ ...scope, phase: "before-create" }, async () => sample(), {
        bindingSha256: "c".repeat(64),
        previousLifecycle: scope.lifecycle,
        nextLifecycle: scope.lifecycle,
        receiptSha256: "6".repeat(64),
      }),
    ).rejects.toThrow("STOP_RETAIN");
    expect(f.stopWork).toHaveBeenCalledTimes(1);
  });
  it("does not renew the deadline when transitioning to retained state", async () => {
    const f = monitorFixture(undefined, 500);
    await f.monitor.start();
    await vi.advanceTimersByTimeAsync(100);
    const retained: StorageScope = { ...scope, phase: "retained", lifecycle: "5".repeat(64) };
    await f.monitor.transition(retained, async () => sample(retained, Date.now()), {
      bindingSha256: "c".repeat(64),
      previousLifecycle: scope.lifecycle,
      nextLifecycle: retained.lifecycle,
      receiptSha256: "6".repeat(64),
    });
    await vi.advanceTimersByTimeAsync(400);
    expect(f.stopWork).toHaveBeenCalledTimes(1);
    expect(() => f.monitor.assertHealthy()).toThrow();
  });
  it("hard-stops at the sample-count cap rather than resetting counters", async () => {
    const f = monitorFixture();
    await f.monitor.start();
    for (let i = 1; i < P.maximumSamples; i++) await f.monitor.sample();
    await expect(f.monitor.sample()).rejects.toThrow("STOP_RETAIN");
    expect(f.stopWork).toHaveBeenCalledTimes(1);
  });
  it("cannot bind a healthy monitor to a foreign execution or a pre-creation scope", async () => {
    const f = monitorFixture();
    const good = {
      daemonId: binding.daemonId,
      nonce: binding.nonce,
      volumeName: binding.volumeName,
      lifecycle: scope.lifecycle,
    };
    expect(() => f.monitor.requireExecutionBinding(good)).not.toThrow();
    for (const key of Object.keys(good))
      expect(() => f.monitor.requireExecutionBinding({ ...good, [key]: "foreign" })).toThrow();
    const before: StorageScope = {
      phase: "before-create",
      pgdata: null,
      logs: null,
      writable: null,
      lifecycle: scope.lifecycle,
    };
    const g = monitorFixture(undefined, 2000, before);
    expect(() => g.monitor.requireExecutionBinding(good)).toThrow("EXECUTION_BINDING");
  });
});

function receiptFixture() {
  const baseline: Inventory = {
    daemonId: binding.daemonId,
    containers: [],
    volumes: [],
    networks: [],
  };
  const target: TestTarget = {
    containerId: "d".repeat(64),
    runId: binding.nonce,
    dockerEndpoint: "npipe:////./pipe/dockerDesktopLinuxEngine",
    port: 56789,
    user: "mp_b2ba_verify",
    database: "mp_b2ba_bootstrap",
    password: "e".repeat(48),
    ci: false,
  };
  const storage: PersistentStorage = {
    profile: "prepared-persistent-v1",
    attempt: "2",
    daemonId: binding.daemonId,
    volumeName: binding.volumeName,
    volumeCreatedAt: "2026-11-02T19:00:01Z",
    containerCreatedAt: "2026-11-02T19:00:02Z",
    startedAt: "2026-11-02T19:00:03Z",
    systemIdentifier: "7703000000000000000",
    volumeFingerprint: "a".repeat(64),
    containerFingerprint: "b".repeat(64),
    creationReceiptFile: "C:\\private\\creation.json",
    creationReceiptSha256: "",
    capacity: { approvalFile: "C:\\private\\approval.json", approvalSha256: "c".repeat(64) },
  };
  const marker = {
    event: "d1d_attempt2_creation_dispatch_authorized",
    nonce: binding.nonce,
    daemonId: binding.daemonId,
    volumeName: binding.volumeName,
    acceptedBaselineSha256: "1".repeat(64),
    sourcePinsSha256: "2".repeat(64),
    maximumVolumes: 1,
    maximumContainers: 1,
    automaticRetry: false,
    issuedAt: "2026-11-02T19:00:00Z",
    expiresAt: "2026-11-02T19:00:35Z",
  };
  const receipt = {
    event: "d1d_attempt2_fresh_creation",
    nonce: target.runId,
    containerId: target.containerId,
    volumeName: storage.volumeName,
    daemonId: storage.daemonId,
    containerCreatedAt: storage.containerCreatedAt,
    volumeCreatedAt: storage.volumeCreatedAt,
    startedAt: storage.startedAt,
    systemIdentifier: storage.systemIdentifier,
    volumeFingerprint: storage.volumeFingerprint,
    containerFingerprint: storage.containerFingerprint,
    volumeDispatches: 1,
    containerDispatches: 1,
    mountNoCopy: true,
    acceptedBaselineSha256: marker.acceptedBaselineSha256,
    beforeContainerIds: [],
    beforeVolumeNames: [],
    beforeInventoryDigest: fingerprint(baseline),
    sourcePinsSha256: marker.sourcePinsSha256,
    markerSha256: hash(JSON.stringify(marker)),
    recordedAt: "2026-11-02T19:00:04Z",
  };
  // inventoryDigest uses canonical resource projections, not the raw inventory hash.
  return { baseline, target, storage, marker, receipt };
}
describe("baseline binding and plan-only provisioning", () => {
  function validate(f = receiptFixture()) {
    const marker = JSON.stringify(f.marker),
      raw = JSON.stringify(f.receipt);
    f.storage = { ...f.storage, creationReceiptSha256: hash(raw) };
    requireBoundCreationReceipt({
      raw,
      marker,
      markerSha256: hash(marker),
      storage: f.storage,
      target: f.target,
      baseline: f.baseline,
      acceptedBaselineSha256: "1".repeat(64),
      sourcePinsSha256: "2".repeat(64),
    });
  }
  it("binds raw receipt and marker bytes to the accepted inventory and immutable source identity", () =>
    expect(() => validate()).not.toThrow());
  it.each([
    "acceptedBaselineSha256",
    "beforeInventoryDigest",
    "sourcePinsSha256",
    "markerSha256",
    "recordedAt",
    "beforeContainerIds",
    "beforeVolumeNames",
  ])(
    "rejects a forged/rebound/incomplete receipt %s even with a recomputed receipt hash",
    (field) => {
      const f = receiptFixture();
      Object.assign(f.receipt, {
        [field]: field.startsWith("before") && field.endsWith("s") ? ["foreign"] : "foreign",
      });
      expect(() => validate(f)).toThrow();
    },
  );
  it.each([
    "nonce",
    "daemonId",
    "volumeName",
    "sourcePinsSha256",
    "maximumVolumes",
    "automaticRetry",
    "issuedAt",
    "expiresAt",
  ])("rejects mismatched/stale/reused marker %s", (field) => {
    const f = receiptFixture();
    Object.assign(f.marker, { [field]: "foreign" });
    f.receipt.markerSha256 = hash(JSON.stringify(f.marker));
    expect(() => validate(f)).toThrow();
  });
  it("retains the complete pinned resource/SCRAM/durability/logging recipe without a dispatcher", () => {
    const p = completeProvisioningPlan(binding.nonce);
    expect(p).toMatchObject({
      runtimeReady: false,
      provisioningAuthorized: false,
      storageExceptionApproved: false,
      maximumContainers: 1,
      maximumVolumes: 1,
      automaticRetry: false,
    });
    expect(p.container).toContain(POSTGRES_IMAGE);
    for (const arg of [
      "512m",
      "64",
      "max_prepared_transactions=1",
      "max_connections=16",
      "synchronous_commit=on",
      "fsync=on",
      "full_page_writes=on",
      "max-size=1m",
      "max-file=1",
      "compress=false",
    ])
      expect(p.container).toContain(arg);
    expect(p.container).toContain(
      "POSTGRES_INITDB_ARGS=--auth-local=scram-sha-256 --auth-host=scram-sha-256",
    );
    expect(p.container).not.toContain("default_transaction_read_only=on");
    expect(p.container).not.toContain("--rm");
    expect(p.container).not.toContain("--privileged");
    expect(p.container).not.toContain("--tmpfs");
    expect(JSON.stringify(p)).not.toContain("e".repeat(48));
  });
  it("denies the old execution route before any native read or SQL when no monitored window is supplied", async () => {
    await expect(
      executePreparedOnce({} as Parameters<typeof executePreparedOnce>[0]),
    ).rejects.toThrow("MONITORED_WINDOW_REQUIRED");
    expect(pg.Client.prototype.connect).not.toHaveBeenCalled();
  });
});
