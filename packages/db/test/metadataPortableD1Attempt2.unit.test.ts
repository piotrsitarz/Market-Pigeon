// Offline allowlist. Every real process and PostgreSQL boundary is forbidden.
import { EventEmitter } from "node:events";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import {
  CAPACITY,
  CAPACITY_APPROVAL,
  DATA_DIRECTORY,
  fingerprint,
  containerFingerprint,
  requireCapacityApproval,
  requireCapacitySample,
  requireCreationReceipt,
  requirePersistentInspection,
  validatePersistentStorage,
  type PersistentContainer,
  type PersistentStorage,
  type VolumeInspection,
} from "./metadataPortableD1Persistent.js";
import {
  ATTEMPT2_ENDPOINT,
  boundedNative,
  consumeAction,
  inventoryDigest,
  provisioningRecipe,
  requireActionGrant,
  requireFreshNames,
  requireProtectedInventory,
  requireRecoveryIdentity,
  resourceCleanupCommands,
  type ActionGrant,
  type Inventory,
} from "./metadataPortableD1Attempt2Operator.js";
import {
  RESOLUTION_AUDIT_SQL,
  requireResolutionAudit,
  requireRetainedSnapshot,
  resolutionAuditIdentity,
} from "./metadataPortableD1ResolutionAudit.js";
import {
  PREPARED_HOLDER_AUDIT_SQL,
  requireHolderAudit,
} from "./metadataPortableD1Attempt2Audit.js";
import {
  EXECUTION_PHRASE,
  Fixture,
  Connection,
  validateTarget,
  verifyTarget,
  type Target,
} from "./metadataPortableD1Support.js";
import { POSTGRES_IMAGE, type TestTarget } from "./postgresHarness.js";
import {
  PREPARED_TARGET_SETTINGS,
  verifyPreparedTarget,
} from "./metadataPortableD1PreparedVerifier.js";
import {
  executePreparedOnce,
  requireFreshPreflight,
} from "./metadataPortableD1Attempt2Execution.js";
import {
  requirePriorPrepareEvidence,
  requireRecoveryReview,
  type RecoveryReview,
} from "./metadataPortableD1Attempt2Recovery.js";

const boundaries = vi.hoisted(() => ({
  spawn: vi.fn(() => {
    throw new Error("OFFLINE_PROCESS_FORBIDDEN");
  }),
  open: vi.fn(),
  readFile: vi.fn(),
  lstat: vi.fn(),
  realpath: vi.fn(),
}));
vi.mock("node:child_process", () => ({
  spawn: boundaries.spawn,
  execFile: () => {
    throw new Error("OFFLINE_PROCESS_FORBIDDEN");
  },
  fork: () => {
    throw new Error("OFFLINE_PROCESS_FORBIDDEN");
  },
}));
vi.mock("node:fs/promises", () => ({
  open: boundaries.open,
  readFile: boundaries.readFile,
  lstat: boundaries.lstat,
  realpath: boundaries.realpath,
}));
vi.mock("./ownedProcess.js", () => ({
  runOwnedNode: () => {
    throw new Error("OFFLINE_PROCESS_FORBIDDEN");
  },
}));
beforeEach(() => {
  for (const key of Object.keys(process.env))
    if (/^PG|^(DATABASE_URL|DIRECT_URL)$/i.test(key)) vi.stubEnv(key, undefined);
  vi.spyOn(pg.Client.prototype, "connect").mockImplementation(() => {
    throw new Error("OFFLINE_SQL_FORBIDDEN");
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
  boundaries.spawn.mockReset();
  boundaries.spawn.mockImplementation(() => {
    throw new Error("OFFLINE_PROCESS_FORBIDDEN");
  });
  boundaries.open.mockReset();
});
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const nonce = "a".repeat(32),
  now = Date.parse("2026-11-01T08:00:00Z");
const target: TestTarget = {
  containerId: "b".repeat(64),
  port: 56431,
  runId: nonce,
  dockerEndpoint: process.platform === "win32" ? ATTEMPT2_ENDPOINT : "unix:///var/run/docker.sock",
  user: "mp_b2ba_verify",
  database: "mp_b2ba_bootstrap",
  password: "c".repeat(48),
  ci: false,
};
function specimen() {
  const volume: VolumeInspection = {
    Name: `mp-d1d-a2-${nonce}`,
    Driver: "local",
    Scope: "local",
    CreatedAt: "2026-11-01T07:59:00Z",
    Mountpoint: `/var/lib/docker/volumes/mp-d1d-a2-${nonce}/_data`,
    Options: null,
    Labels: {
      "market-pigeon.b2ba": nonce,
      "market-pigeon.purpose": "mp007-d1d-prepared",
      "market-pigeon.attempt": "2",
    },
  };
  const storage: PersistentStorage = {
    profile: "prepared-persistent-v1",
    attempt: "2",
    daemonId: "26787845-28d5-4818-bce1-63754faad996",
    volumeName: volume.Name,
    volumeCreatedAt: volume.CreatedAt,
    containerCreatedAt: "2026-11-01T07:59:01Z",
    startedAt: "2026-11-01T07:59:02Z",
    systemIdentifier: "7703000000000000000",
    volumeFingerprint: fingerprint(volume),
    containerFingerprint: "f".repeat(64),
    creationReceiptFile:
      process.platform === "win32" ? "C:\\private\\creation.json" : "/private/creation.json",
    creationReceiptSha256: "d".repeat(64),
    capacity: {
      approvalFile:
        process.platform === "win32" ? "C:\\private\\approval.json" : "/private/approval.json",
      approvalSha256: "e".repeat(64),
    },
  };
  const info: PersistentContainer = {
    Id: target.containerId,
    Name: `/mp-b2ba-${nonce}`,
    Created: storage.containerCreatedAt,
    Image: POSTGRES_IMAGE.split("@")[1],
    RestartCount: 0,
    State: { Running: true, StartedAt: storage.startedAt, Health: { Status: "healthy" } },
    Config: {
      Image: POSTGRES_IMAGE,
      Env: [
        `POSTGRES_USER=${target.user}`,
        `POSTGRES_DB=${target.database}`,
        `POSTGRES_PASSWORD=${target.password}`,
      ],
      Entrypoint: ["docker-entrypoint.sh"],
      Cmd: ["postgres"],
      Labels: { ...volume.Labels },
    },
    HostConfig: {
      Tmpfs: {},
      Privileged: false,
      NetworkMode: "bridge",
      PidMode: "",
      Binds: null,
      RestartPolicy: { Name: "no" },
      Mounts: [
        {
          Type: "volume",
          Source: volume.Name,
          Target: DATA_DIRECTORY,
          VolumeOptions: { NoCopy: true },
        },
      ],
    },
    Mounts: [
      {
        Type: "volume",
        Name: volume.Name,
        Source: volume.Mountpoint,
        Destination: DATA_DIRECTORY,
        Driver: "local",
        RW: true,
        Propagation: "",
      },
    ],
    NetworkSettings: {
      Ports: { "5432/tcp": [{ HostIp: "127.0.0.1", HostPort: String(target.port) }] },
    },
  };
  (storage as { containerFingerprint: string }).containerFingerprint = containerFingerprint(info);
  return { storage, info, volume };
}
const inspect = (s: ReturnType<typeof specimen>, peers = [s.info], daemon = s.storage.daemonId) =>
  requirePersistentInspection(target, s.storage, s.info, s.volume, peers, daemon);
describe("prepared-only persistent volume contract", () => {
  it("accepts exact dedicated owned storage and preserves strict manifest parsing", () => {
    const s = specimen();
    inspect(s);
    expect(validatePersistentStorage(s.storage, nonce)).toEqual(s.storage);
    expect(validateTarget({ kind: "docker", target, storage: s.storage })).toEqual({
      kind: "docker",
      target,
      storage: s.storage,
    });
  });
  it.each(["safe", "process"] as const)(
    "refuses persistent %s before files, Docker or SQL",
    async (group) => {
      await expect(
        verifyTarget(
          { kind: "docker", target, storage: specimen().storage },
          { group, phrase: EXECUTION_PHRASE, resolvePrepared: false },
        ),
      ).rejects.toThrow("D1_PERSISTENT_PREPARED_ONLY");
      expect(boundaries.open).not.toHaveBeenCalled();
      expect(boundaries.spawn).not.toHaveBeenCalled();
    },
  );
  it.each([
    (s: ReturnType<typeof specimen>) => {
      s.info.Mounts[0].Name = "foreign";
    },
    (s: ReturnType<typeof specimen>) => {
      s.info.Mounts[0].Type = "bind";
    },
    (s: ReturnType<typeof specimen>) => {
      s.info.Mounts.push({ ...s.info.Mounts[0], Destination: "/wal" });
    },
    (s: ReturnType<typeof specimen>) => {
      s.info.Mounts = [];
    },
    (s: ReturnType<typeof specimen>) => {
      s.info.Mounts[0].RW = false;
    },
    (s: ReturnType<typeof specimen>) => {
      s.info.Mounts[0].Source = "/foreign";
    },
    (s: ReturnType<typeof specimen>) => {
      s.info.Config.Env.push("POSTGRES_INITDB_WALDIR=/wal");
    },
    (s: ReturnType<typeof specimen>) => {
      s.info.Config.Env.push("PGDATA=/other");
    },
    (s: ReturnType<typeof specimen>) => {
      s.info.Config.Env.push("POSTGRES_DB=other");
    },
    (s: ReturnType<typeof specimen>) => {
      s.info.Config.Entrypoint = ["sh"];
    },
    (s: ReturnType<typeof specimen>) => {
      s.info.HostConfig.Mounts![0].VolumeOptions!.NoCopy = false;
    },
    (s: ReturnType<typeof specimen>) => {
      s.info.HostConfig.Binds = ["/host:/data"];
    },
    (s: ReturnType<typeof specimen>) => {
      s.info.HostConfig.Privileged = true;
    },
    (s: ReturnType<typeof specimen>) => {
      s.info.NetworkSettings.Ports["5432/tcp"][0].HostIp = "0.0.0.0";
    },
    (s: ReturnType<typeof specimen>) => {
      s.volume.Options = { type: "tmpfs" };
    },
    (s: ReturnType<typeof specimen>) => {
      s.volume.Labels["market-pigeon.attempt"] = "1";
    },
    (s: ReturnType<typeof specimen>) => {
      s.volume.CreatedAt = "2026-10-01T00:00:00Z";
    },
    (s: ReturnType<typeof specimen>) => {
      s.info.Config.Labels["market-pigeon.b2ba"] = "foreign";
    },
    (s: ReturnType<typeof specimen>) => {
      s.info.State.StartedAt = "2026-11-01T08:00:00Z";
    },
    (s: ReturnType<typeof specimen>) => {
      s.info.State.Running = false;
    },
    (s: ReturnType<typeof specimen>) => {
      s.info.RestartCount = 1;
    },
  ])("refuses foreign, incomplete or changed storage/lifecycle %#", (change) => {
    const s = specimen();
    change(s);
    expect(() => inspect(s)).toThrow();
  });
  it("rejects shared storage even on stopped peers", () => {
    const s = specimen(),
      peer = structuredClone(s.info);
    peer.Id = "f".repeat(64);
    peer.State.Running = false;
    expect(() => inspect(s, [s.info, peer])).toThrow("D1_PERSISTENT_SHARED_VOLUME");
  });
  it("rejects daemon drift", () => {
    const s = specimen();
    expect(() => inspect(s, [s.info], "foreign-daemon")).toThrow("D1_PERSISTENT_DAEMON_DRIFT");
  });
  it.each([
    undefined,
    {},
    { profile: "prepared-persistent-v1" },
    { ...specimen().storage, hardQuota: true },
    { ...specimen().storage, capacity: {} },
  ])("rejects missing or invented capacity evidence %#", (value) => {
    expect(() => validatePersistentStorage(value, nonce)).toThrow();
  });
  it("requires explicit target-bound unexpired approval of the non-quota exception", () => {
    const { storage } = specimen();
    const record = {
      phrase: CAPACITY_APPROVAL,
      nonce,
      attempt: "2",
      daemonId: storage.daemonId,
      volumeName: storage.volumeName,
      ...CAPACITY,
      fixtureSql: 256,
      caseMs: 10000,
      expiresAt: "2026-11-01T08:30:00Z",
    };
    const raw = JSON.stringify(record);
    storage.capacity.approvalSha256 = sha(raw);
    expect(() => requireCapacityApproval(raw, storage, nonce, now)).not.toThrow();
    for (const field of Object.keys(record)) {
      const bad = JSON.stringify({ ...record, [field]: "foreign" });
      storage.capacity.approvalSha256 = sha(bad);
      expect(() => requireCapacityApproval(bad, storage, nonce, now)).toThrow(
        "D1_CAPACITY_APPROVAL_REQUIRED",
      );
    }
  });
  it.each(["", "1", "1\n2\n3", "NaN\n2097152", "262144\n2097152", "100\n2097151"])(
    "refuses incomplete or over-threshold capacity sample %j",
    (text) => expect(() => requireCapacitySample(text)).toThrow(),
  );
  it("never labels monitoring as a hard quota", () => {
    expect(requireCapacitySample("102400\n2097152")).toMatchObject({
      hardQuota: false,
      allocatedBytes: "104857600",
    });
  });
  it("authenticates fresh creation receipts and refuses pre-existing names", () => {
    const { storage } = specimen();
    const receipt = {
      event: "d1d_attempt2_fresh_creation",
      nonce,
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
      acceptedBaselineSha256: "1".repeat(64),
      beforeContainerIds: [],
      beforeVolumeNames: [],
    };
    let raw = JSON.stringify(receipt);
    (storage as { creationReceiptSha256: string }).creationReceiptSha256 = sha(raw);
    expect(() => requireCreationReceipt(raw, storage, target)).not.toThrow();
    for (const change of [
      { beforeVolumeNames: [storage.volumeName] },
      { beforeContainerIds: [target.containerId] },
      { volumeDispatches: 2 },
      { systemIdentifier: "other" },
      { mountNoCopy: false },
    ]) {
      raw = JSON.stringify({ ...receipt, ...change });
      (storage as { creationReceiptSha256: string }).creationReceiptSha256 = sha(raw);
      expect(() => requireCreationReceipt(raw, storage, target)).toThrow();
    }
  });
});
function inventories() {
  const s = specimen(),
    historical = structuredClone(s.info);
  historical.Id = "f".repeat(64);
  historical.Name = "/historical";
  historical.Mounts = [];
  historical.Config.Labels = {};
  const before: Inventory = {
    daemonId: s.storage.daemonId,
    containers: [historical],
    volumes: [],
    networks: [
      {
        Id: "1".repeat(64),
        Name: "bridge",
        Containers: {},
        Status: {
          IPAM: { Subnets: { "172.17.0.0/16": { IPsInUse: 3, DynamicIPsAvailable: 65533 } } },
        },
      },
    ],
  };
  const after = structuredClone(before);
  after.containers.push(s.info);
  after.volumes.push(s.volume);
  const endpoint = {
    EndpointID: "2".repeat(64),
    NetworkID: before.networks[0].Id,
    IPAddress: "172.17.0.2",
    IPPrefixLen: 16,
    MacAddress: "02:01:02:03:04:05",
  };
  Object.assign(s.info.NetworkSettings, { Networks: { bridge: endpoint } });
  after.networks[0].Containers[target.containerId] = {
    Name: s.info.Name.slice(1),
    EndpointID: endpoint.EndpointID,
    IPv4Address: "172.17.0.2/16",
    MacAddress: endpoint.MacAddress,
  };
  after.networks[0].Status!.IPAM.Subnets["172.17.0.0/16"] = {
    IPsInUse: 4,
    DynamicIPsAvailable: 65532,
  };
  return { ...s, before, after };
}
describe("attempt-two operator boundaries", () => {
  it("normalizes only one proven owned endpoint, allocation and volume without mutating evidence", () => {
    const s = inventories(),
      original = structuredClone(s);
    requireProtectedInventory(s.before, s.after, target, s.storage);
    expect(s).toEqual(original);
    expect(inventoryDigest(s.before)).toBe(inventoryDigest(structuredClone(s.before)));
  });
  it.each([
    (s: ReturnType<typeof inventories>) => {
      s.after.containers[0].Config.Cmd = ["changed"];
    },
    (s: ReturnType<typeof inventories>) => {
      s.after.daemonId = "changed";
    },
    (s: ReturnType<typeof inventories>) => {
      s.after.volumes.push({ ...s.volume, Name: "unexpected" });
    },
    (s: ReturnType<typeof inventories>) => {
      s.after.networks[0].Id = "3".repeat(64);
    },
    (s: ReturnType<typeof inventories>) => {
      s.after.networks[0].Containers = {};
    },
    (s: ReturnType<typeof inventories>) => {
      s.after.networks[0].Status!.IPAM.Subnets["172.17.0.0/16"].IPsInUse = 5;
    },
    (s: ReturnType<typeof inventories>) => {
      s.after.containers[0].State.StartedAt = "changed";
    },
    (s: ReturnType<typeof inventories>) => {
      s.before.volumes.push(s.volume);
    },
  ])("protects historical resources and lifecycle evidence %#", (change) => {
    const s = inventories();
    change(s);
    expect(() => requireProtectedInventory(s.before, s.after, target, s.storage)).toThrow();
  });
  it("refuses a matching name already in the baseline", () => {
    const s = inventories();
    s.before.volumes.push(s.volume);
    expect(() => requireFreshNames(s.before, nonce)).toThrow("D1_A2_PREEXISTING_RESOURCE");
  });
  it("requires a separate recovery review and original system/storage identity", () => {
    const { storage } = specimen();
    const observed = {
      daemonId: storage.daemonId,
      volumeName: storage.volumeName,
      volumeFingerprint: storage.volumeFingerprint,
      systemIdentifier: storage.systemIdentifier,
      lifecycleReviewSha256: "1".repeat(64),
    };
    expect(() => requireRecoveryIdentity(storage, observed)).not.toThrow();
    for (const key of Object.keys(observed))
      expect(() => requireRecoveryIdentity(storage, { ...observed, [key]: "foreign" })).toThrow(
        "D1_A2_RECOVERY_REVIEW_REQUIRED",
      );
  });
  it("uses fresh action-specific authorization and refuses expired/wrong targets", () => {
    const { storage } = specimen();
    const grant: ActionGrant = {
      action: "execute",
      phrase: "AUTHORIZE_D1D_ATTEMPT2_EXECUTE",
      nonce,
      containerId: target.containerId,
      volumeName: storage.volumeName,
      systemIdentifier: storage.systemIdentifier,
      expiresAt: "2026-11-01T08:30:00Z",
    };
    expect(() => requireActionGrant(grant, "execute", target, storage, now)).not.toThrow();
    for (const key of Object.keys(grant))
      expect(() =>
        requireActionGrant({ ...grant, [key]: "foreign" }, "execute", target, storage, now),
      ).toThrow();
  });
  it("consumes a create-new marker before dispatch and never overwrites it", async () => {
    const { storage } = specimen();
    const file = { writeFile: vi.fn(), sync: vi.fn(), close: vi.fn() };
    boundaries.open.mockResolvedValueOnce(file).mockRejectedValueOnce(new Error("EEXIST"));
    const grant: ActionGrant = {
      action: "execute",
      phrase: "AUTHORIZE_D1D_ATTEMPT2_EXECUTE",
      nonce,
      containerId: target.containerId,
      volumeName: storage.volumeName,
      systemIdentifier: storage.systemIdentifier,
      expiresAt: new Date(Date.now() + 60000).toISOString(),
    };
    const marker = process.platform === "win32" ? "C:\\private\\once.json" : "/private/once.json";
    await consumeAction(marker, grant, "execute", target, storage);
    await expect(consumeAction(marker, grant, "execute", target, storage)).rejects.toThrow(
      "EEXIST",
    );
    expect(boundaries.open).toHaveBeenCalledWith(marker, "wx", 0o600);
    expect(file.sync).toHaveBeenCalledTimes(1);
  });
  it("refuses cleanup for each missing prerequisite and never prunes", () => {
    const { storage } = specimen();
    const gates = {
      rollbackAcknowledged: true,
      independentAuditPassed: true,
      fixtureAbsent: true,
      noPeers: true,
      exclusiveVolume: true,
    };
    for (const key of Object.keys(gates))
      expect(() => resourceCleanupCommands(target, storage, { ...gates, [key]: false })).toThrow();
    expect(resourceCleanupCommands(target, storage, gates)).toEqual([
      ["stop", "--time", "5", target.containerId],
      ["rm", target.containerId],
      ["volume", "rm", storage.volumeName],
    ]);
    expect(provisioningRecipe(nonce)).toMatchObject({
      runtimeReady: false,
      maximumContainers: 1,
      maximumVolumes: 1,
    });
  });
});
const baseline = {
  generation: "1",
  revision: "1",
  intent_id: "a",
  origin_run: "b",
  status: "INTENT",
  manifest: { requested: [1] },
  checkpoint: {},
  open_xid: null,
};
function audit() {
  return {
    database: "fixture",
    role: target.user,
    system: "7703000000000000000",
    owner: "owner",
    version: 160011,
    recovery: false,
    readonly: "on",
    directory: DATA_DIRECTORY,
    sync: "on",
    fsync: "on",
    full: "on",
    prepared: 0,
    retained_locks: 0,
    probes: 0,
    controls: 1,
    control: baseline,
  };
}
const expected = {
  database: "fixture",
  role: target.user,
  system: "7703000000000000000",
  owner: "owner",
  before: baseline,
  identity: resolutionAuditIdentity(
    { kind: "docker", target, storage: specimen().storage },
    DATA_DIRECTORY,
  ),
};
describe("independent post-resolution and retained-holder audits", () => {
  const native: Target = {
    kind: "native",
    nonce,
    dataDirectory:
      process.platform === "win32" ? `C:\\private\\mp-d1-${nonce}` : `/tmp/mp-d1-${nonce}`,
    postgresBinary:
      process.platform === "win32" ? "C:\\pgsql\\bin\\postgres.exe" : "/usr/bin/postgres",
    systemIdentifier: expected.system,
    pid: 12345,
    port: 56431,
    user: "mp_d1_fixture",
    password: "c".repeat(48),
    database: "mp_d1_bootstrap",
  };
  const targets = [
    { name: "native", target: native, directory: native.dataDirectory },
    {
      name: "tmpfs Docker",
      target: { kind: "docker" as const, target },
      directory: DATA_DIRECTORY,
    },
    {
      name: "persistent Docker",
      target: { kind: "docker" as const, target, storage: specimen().storage },
      directory: DATA_DIRECTORY,
    },
  ];
  describe.each(targets)("$name target policy", ({ target: selected, directory }) => {
    const identity = resolutionAuditIdentity(selected, directory);
    const nativeRole = selected.kind === "native" ? selected.user : selected.target.user;
    const snapshot = { ...expected, role: nativeRole, identity };
    const row = { ...audit(), role: nativeRole, directory };
    const versions = identity.version === 160011 ? [160011] : [160000, 160003, 160011, 160015];
    it.each(versions)(
      "accepts verified ownership and PostgreSQL %i for both snapshots",
      (version) => {
        expect(() =>
          requireResolutionAudit({ rowCount: 1, rows: [{ ...row, version }] }, snapshot),
        ).not.toThrow();
        expect(() =>
          requireRetainedSnapshot(
            { rowCount: 1, rows: [{ ...row, version, prepared: 1, retained_locks: 1 }] },
            snapshot,
          ),
        ).not.toThrow();
      },
    );
    it.each([
      159999,
      170000,
      160011.5,
      "160011",
      undefined,
      null,
      Number.NaN,
      Number.POSITIVE_INFINITY,
    ])("rejects unsupported or malformed PostgreSQL version %s", (version) => {
      expect(() =>
        requireResolutionAudit({ rowCount: 1, rows: [{ ...row, version }] }, snapshot),
      ).toThrow("D1_RESOLUTION_AUDIT_INCOMPLETE");
      expect(() =>
        requireRetainedSnapshot(
          { rowCount: 1, rows: [{ ...row, version, prepared: 1, retained_locks: 1 }] },
          snapshot,
        ),
      ).toThrow("D1_RESOLUTION_AUDIT_INCOMPLETE");
    });
    it.each([
      "directory",
      "system",
      "database",
      "role",
      "owner",
      "readonly",
      "sync",
      "fsync",
      "full",
      "recovery",
      "prepared",
      "retained_locks",
      "probes",
      "controls",
      "control",
    ])("rejects missing or changed %s under the selected policy", (field) => {
      for (const value of [undefined, "foreign"])
        expect(() =>
          requireResolutionAudit({ rowCount: 1, rows: [{ ...row, [field]: value }] }, snapshot),
        ).toThrow("D1_RESOLUTION_AUDIT_INCOMPLETE");
    });
  });
  it("retains the native server directory spelling already matched by realpath verification", () => {
    const directory = `${native.dataDirectory}/.`;
    const identity = resolutionAuditIdentity(native, directory);
    expect(() =>
      requireResolutionAudit(
        { rowCount: 1, rows: [{ ...audit(), directory, version: 160003 }] },
        { ...expected, identity },
      ),
    ).not.toThrow();
    expect(() =>
      requireResolutionAudit(
        { rowCount: 1, rows: [{ ...audit(), directory: native.dataDirectory }] },
        { ...expected, identity },
      ),
    ).toThrow("D1_RESOLUTION_AUDIT_INCOMPLETE");
  });
  it.each([160000, 160010, 160012])(
    "keeps persistent Docker pinned to 16.11 instead of accepting %i",
    (version) => {
      expect(() =>
        requireResolutionAudit({ rowCount: 1, rows: [{ ...audit(), version }] }, expected),
      ).toThrow("D1_RESOLUTION_AUDIT_INCOMPLETE");
      expect(() =>
        requireRetainedSnapshot(
          { rowCount: 1, rows: [{ ...audit(), version, prepared: 1, retained_locks: 1 }] },
          expected,
        ),
      ).toThrow("D1_RESOLUTION_AUDIT_INCOMPLETE");
    },
  );
  it.each([undefined, "", "/foreign", native.dataDirectory])(
    "refuses an unverified Docker directory %s",
    (directory) => {
      expect(() =>
        resolutionAuditIdentity({ kind: "docker", target }, directory as string),
      ).toThrow("D1_RESOLUTION_AUDIT_INCOMPLETE");
    },
  );
  it.each([
    undefined,
    {},
    { directory: DATA_DIRECTORY },
    { directory: DATA_DIRECTORY, version: "17.x" },
    { directory: "", version: 160011 },
  ])("refuses missing or unsupported expected identity %#", (identity) => {
    expect(() =>
      requireResolutionAudit({ rowCount: 1, rows: [audit()] }, {
        ...expected,
        identity,
      } as typeof expected),
    ).toThrow("D1_RESOLUTION_AUDIT_INCOMPLETE");
  });
  it("refuses the fixture audit before any I/O if verified SQL identity was never established", async () => {
    const f = new Fixture(native, {
      group: "prepared",
      phrase: EXECUTION_PHRASE,
      resolvePrepared: true,
    });
    Reflect.set(f, "preparedIdentity", { xid: "42" });
    Reflect.set(f, "preparedAuditPending", true);
    await expect(f.auditPreparedResolution(baseline)).rejects.toThrow("D1_RESOLUTION_AUDIT_GATE");
    expect(boundaries.open).not.toHaveBeenCalled();
    expect(boundaries.spawn).not.toHaveBeenCalled();
    expect(pg.Client.prototype.connect).not.toHaveBeenCalled();
    expect(Reflect.get(f, "preparedAuditPending")).toBe(true);
    expect(f.trace).toEqual([]);
  });
  it("checks rollback effects and checkpoint while the fixture exists", () => {
    expect(() => requireResolutionAudit({ rowCount: 1, rows: [audit()] }, expected)).not.toThrow();
    expect(RESOLUTION_AUDIT_SQL).toContain("FROM mp_d1.probe");
    expect(RESOLUTION_AUDIT_SQL).toContain("WHERE pid IS NULL OR transactionid=$1::xid");
    expect(RESOLUTION_AUDIT_SQL).not.toMatch(/authority_secret|FOR UPDATE|admission_read/);
  });
  it.each(Object.keys(audit()))("refuses incomplete or incorrect %s", (key) => {
    expect(() =>
      requireResolutionAudit({ rowCount: 1, rows: [{ ...audit(), [key]: undefined }] }, expected),
    ).toThrow("D1_RESOLUTION_AUDIT_INCOMPLETE");
    expect(() =>
      requireResolutionAudit({ rowCount: 1, rows: [{ ...audit(), [key]: "wrong" }] }, expected),
    ).toThrow();
  });
  it.each([undefined, {}, { rowCount: 0, rows: [] }, { rowCount: 1, rows: [audit(), audit()] }])(
    "refuses malformed audit envelopes %#",
    (input) => expect(() => requireResolutionAudit(input, expected)).toThrow(),
  );
  it("keeps an incomplete proof from dropping the fixture after acknowledged rollback", async () => {
    const f = new Fixture(
      { kind: "docker", target },
      { group: "prepared", phrase: EXECUTION_PHRASE, resolvePrepared: true },
    );
    const query = vi.fn().mockResolvedValue({ rowCount: 1, rows: [{ backends: 0, prepared: 0 }] });
    const admin = new Connection({ query, end: async () => {} } as unknown as pg.Client, () =>
      f.clients.delete(admin),
    );
    Reflect.set(f, "admin", admin);
    Reflect.set(f, "created", true);
    Reflect.set(f, "preparedAuditPending", true);
    f.clients.add(admin);
    await expect(f.close()).rejects.toThrow("D1_CLEANUP_UNCERTAIN");
    expect(query.mock.calls.every(([sql]) => !sql.includes("DROP"))).toBe(true);
    expect(() => f.completePreparedProof()).toThrow();
  });
  it.each(["6/2", "-1/775"])("correlates the exact xid holder %s without guessing", (holder) => {
    const row = {
      tuple_count: 1,
      prepared_count: 1,
      holder_count: 1,
      control_lock: true,
      holder,
      lock_count: 1,
      locks: [{ pid: null, virtualtransaction: holder, granted: true }],
    };
    expect(requireHolderAudit({ rowCount: 1, rows: [row] })).toEqual(row);
    for (const change of [
      { holder_count: 2 },
      { holder_count: 0 },
      { prepared_count: 2 },
      { lock_count: 2 },
      { tuple_count: 0 },
      { holder: null },
      { control_lock: false },
    ])
      expect(() => requireHolderAudit({ rowCount: 1, rows: [{ ...row, ...change }] })).toThrow();
    expect(PREPARED_HOLDER_AUDIT_SQL).toContain("JOIN prepared p ON l.transactionid=p.transaction");
    expect(PREPARED_HOLDER_AUDIT_SQL).toContain("h.virtualtransaction=l.virtualtransaction");
    expect(PREPARED_HOLDER_AUDIT_SQL).not.toContain("'-1/'||");
  });
});
describe("bounded native calls (stub process handles only)", () => {
  it.each([Number.NaN, Number.POSITIVE_INFINITY, 0])(
    "refuses invalid deadlines before spawning %s",
    async (deadline) => {
      await expect(
        boundedNative({ file: "docker", args: ["info"], deadline, maxBytes: 1024 }),
      ).rejects.toThrow("D1_A2_NATIVE_BOUND");
      expect(boundaries.spawn).not.toHaveBeenCalled();
    },
  );
  function child() {
    const handle = Object.assign(new EventEmitter(), {
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      kill: vi.fn(),
    });
    boundaries.spawn.mockReturnValue(handle as never);
    return handle;
  }
  it("actively kills only the owned handle on timeout", async () => {
    vi.useFakeTimers();
    const handle = child();
    const result = boundedNative({
      file: "docker",
      args: ["info"],
      deadline: Date.now() + 10,
      maxBytes: 1024,
    });
    const rejected = expect(result).rejects.toThrow("D1_A2_NATIVE_DEADLINE");
    await vi.advanceTimersByTimeAsync(11);
    await rejected;
    expect(handle.kill).toHaveBeenCalledWith("SIGKILL");
  });
  it("counts stderr and aborts immediately on overflow without exporting it", async () => {
    const handle = child();
    const result = boundedNative({
      file: "docker",
      args: ["inspect"],
      deadline: Date.now() + 1000,
      maxBytes: 3,
    });
    handle.stderr.emit("data", Buffer.from("secret"));
    await expect(result).rejects.toThrow("D1_A2_NATIVE_OUTPUT_BOUND");
    expect(handle.kill).toHaveBeenCalledTimes(1);
  });
  it("does not reset deadlines or retry failed commands", async () => {
    const handle = child();
    const result = boundedNative({
      file: "docker",
      args: ["info"],
      deadline: Date.now() + 1000,
      maxBytes: 100,
    });
    handle.emit("close", 1);
    await expect(result).rejects.toThrow("D1_A2_NATIVE_UNCERTAIN");
    expect(boundaries.spawn).toHaveBeenCalledTimes(1);
  });
  it("refuses an already-aborted read without spawning", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      boundedNative({
        file: "docker",
        args: ["info"],
        deadline: Date.now() + 1000,
        maxBytes: 1024,
        signal: controller.signal,
      }),
    ).rejects.toThrow("NATIVE_BOUND");
    expect(boundaries.spawn).not.toHaveBeenCalled();
  });
  it("rejects a late native success when the five-second completion timer was delayed", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const handle = child();
    const result = boundedNative({
      file: "docker",
      args: ["info"],
      deadline: 35000,
      maxBytes: 1024,
    });
    vi.setSystemTime(5001);
    handle.emit("close", 0);
    await expect(result).rejects.toThrow("NATIVE_UNCERTAIN");
    expect(handle.kill).toHaveBeenCalledTimes(1);
  });
  it("actively cancels the owned native handle and ignores late success", async () => {
    const handle = child(),
      controller = new AbortController();
    const result = boundedNative({
      file: "docker",
      args: ["info"],
      deadline: Date.now() + 1000,
      maxBytes: 1024,
      signal: controller.signal,
    });
    controller.abort();
    handle.emit("close", 0);
    await expect(result).rejects.toThrow("NATIVE_ABORTED");
    expect(handle.kill).toHaveBeenCalledTimes(1);
  });
  it("refuses successful-exit partial measurements with stderr diagnostics", async () => {
    const handle = child();
    const result = boundedNative({
      file: "docker",
      args: ["info"],
      deadline: Date.now() + 1000,
      maxBytes: 1024,
      rejectStderr: true,
    });
    handle.stdout.emit("data", Buffer.from("123"));
    handle.stderr.emit("data", Buffer.from("partial read"));
    handle.emit("close", 0);
    await expect(result).rejects.toThrow("NATIVE_DIAGNOSTIC");
    expect(handle.kill).toHaveBeenCalledTimes(1);
  });
});

describe("one-shot execution and recovery admission (no live dependencies)", () => {
  function execution() {
    const s = inventories();
    const owned = { kind: "docker" as const, target, storage: s.storage };
    const preflight = {
      completedAt: new Date().toISOString(),
      receipt: {
        event: "d1d_readonly_preflight_passed",
        containerId: target.containerId,
        runId: nonce,
        systemIdentifier: s.storage.systemIdentifier,
        sqlDispatches: 5,
        readOnly: true,
        fixtureInstalled: false,
      },
    };
    const grant: ActionGrant = {
      action: "execute",
      phrase: "AUTHORIZE_D1D_ATTEMPT2_EXECUTE",
      nonce,
      containerId: target.containerId,
      volumeName: s.storage.volumeName,
      systemIdentifier: s.storage.systemIdentifier,
      expiresAt: new Date(Date.now() + 60000).toISOString(),
    };
    const manifestFile =
      process.platform === "win32" ? "C:\\private\\target.json" : "/private/target.json";
    const input = {
      target: owned,
      manifestFile,
      baseline: s.before,
      grant,
      markerFile: manifestFile + ".once",
      outputFile: manifestFile + ".result",
      preflight,
      sourcePins: {},
      creation: {
        markerFile: manifestFile + ".creation",
        markerSha256: "1".repeat(64),
        acceptedBaselineSha256: "2".repeat(64),
      },
      monitor: {
        requireExecutionBinding: vi.fn(),
        start: vi.fn(async () => {}),
        assertHealthy: vi.fn(),
        signal: new AbortController().signal,
        finish: vi.fn(() => ({
          status: "COMPLETE_PENDING_REVIEW" as const,
          samples: 1,
          automaticRetry: false as const,
          cleanupDispatched: false as const,
        })),
        fail: vi.fn(() => ({
          status: "STOP_RETAIN_RESOURCES" as const,
          samples: 1,
          automaticRetry: false as const,
          cleanupDispatched: false as const,
        })),
      },
      handoff: vi.fn(async () => ({
        phrase: "ACKNOWLEDGE_ATTEMPT2_ATTENDED_RETENTION" as const,
        operator: "offline",
        bindingSha256: "1".repeat(64),
        lifecycle: "2".repeat(64),
        acceptedAt: 0,
        until: 1,
      })),
    };
    const order: string[] = [];
    const deps = {
      verifyTarget: vi.fn(async () => owned),
      captureInventory: vi.fn(async () => s.after),
      runOwnedNode: vi.fn(async () => {
        order.push("dispatch");
        return { code: 0, timedOut: false, forced: false, treeClean: true };
      }),
      auditAttempt2: vi.fn(async () => ({
        event: "d1d_attempt2_external_audit",
        sqlDispatches: 2,
        readOnly: true,
        systemIdentifier: s.storage.systemIdentifier,
        preparedAbsent: true,
        fixtureAbsent: true,
        holder: undefined,
        rollbackDispatched: false,
        cleanupDispatched: false,
        historicalDenialProved: false,
      })),
      requireReviewedSources: vi.fn(async () => {}),
      consumeAction: vi.fn(async () => {
        order.push("marker");
      }),
      writeNewEvidence: vi.fn(async () => {}),
      requirePrivatePath: vi.fn(async () => {}),
      requireBoundCreationReceipt: vi.fn(),
      readBoundedFile: vi.fn(async () => JSON.stringify(owned)),
      sampleAttempt2Resources: vi.fn(async () => ({
        capturedAt: new Date().toISOString(),
        containerId: target.containerId,
        sample: {},
        interpretation: "Offline synthetic sample",
      })),
    };
    return { s, input, deps, order };
  }
  it("consumes the marker before exactly one prepared launcher and keeps resource cleanup separate", async () => {
    const { input, deps, order } = execution();
    await expect(executePreparedOnce(input, deps)).resolves.toMatchObject({
      status: "PASS_PENDING_INDEPENDENT_EVIDENCE_REVIEW",
      cleanupDispatched: false,
      retries: 0,
    });
    expect(order).toEqual(["marker", "dispatch"]);
    expect(deps.runOwnedNode).toHaveBeenCalledTimes(1);
    expect(deps.auditAttempt2).toHaveBeenCalledTimes(1);
    const args = (deps.runOwnedNode.mock.calls[0] as unknown as [string[]])[0];
    expect(args.slice(-8)).toEqual([
      "--group",
      "prepared",
      "--target-file",
      input.manifestFile,
      "--execute",
      EXECUTION_PHRASE,
      "--resolve-owned-prepared",
      "yes",
    ]);
  });
  it.each([
    { code: 1, timedOut: false, forced: false, treeClean: true },
    { code: 0, timedOut: true, forced: true, treeClean: true },
    { code: 0, timedOut: false, forced: false, treeClean: false },
  ])("retains failed or uncertain executions without automatic resolution %#", async (result) => {
    const { input, deps } = execution();
    deps.runOwnedNode.mockResolvedValue(result);
    await expect(executePreparedOnce(input, deps)).rejects.toThrow("D1_A2_PROOF_INCONCLUSIVE");
    expect(deps.runOwnedNode).toHaveBeenCalledTimes(1);
    expect(deps.auditAttempt2).not.toHaveBeenCalled();
    expect(deps.writeNewEvidence.mock.calls[0]).toEqual([
      input.outputFile,
      expect.objectContaining({
        status: "INCONCLUSIVE_RETAIN_CONTAINER_AND_VOLUME",
        automaticRetry: false,
      }),
    ]);
  });
  it("does not dispatch with a consumed marker or missing source review", async () => {
    const e = execution();
    e.deps.consumeAction.mockRejectedValue(new Error("EEXIST"));
    await expect(executePreparedOnce(e.input, e.deps)).rejects.toThrow("EEXIST");
    expect(e.deps.runOwnedNode).not.toHaveBeenCalled();
    const f = execution();
    f.deps.requireReviewedSources.mockRejectedValue(new Error("D1_A2_REVIEWED_SOURCE_CHANGED"));
    await expect(executePreparedOnce(f.input, f.deps)).rejects.toThrow(
      "D1_A2_REVIEWED_SOURCE_CHANGED",
    );
    expect(f.deps.runOwnedNode).not.toHaveBeenCalled();
  });
  it("rejects a foreign monitoring target or creation baseline before starting the monitor", async () => {
    const a = execution();
    a.input.monitor.requireExecutionBinding.mockImplementation(() => {
      throw new Error("FOREIGN_MONITOR");
    });
    await expect(executePreparedOnce(a.input, a.deps)).rejects.toThrow("FOREIGN_MONITOR");
    expect(a.input.monitor.start).not.toHaveBeenCalled();
    expect(a.deps.verifyTarget).not.toHaveBeenCalled();
    const b = execution();
    b.deps.requireBoundCreationReceipt.mockImplementation(() => {
      throw new Error("FOREIGN_BASELINE");
    });
    await expect(executePreparedOnce(b.input, b.deps)).rejects.toThrow("FOREIGN_BASELINE");
    expect(b.input.monitor.start).not.toHaveBeenCalled();
    expect(b.deps.runOwnedNode).not.toHaveBeenCalled();
  });
  it("never writes PASS when the retained-resource handoff fails", async () => {
    const f = execution();
    f.input.monitor.finish.mockReturnValue({
      status: "STOP_RETAIN_RESOURCES",
      samples: 1,
      automaticRetry: false,
      cleanupDispatched: false,
    } as never);
    await expect(executePreparedOnce(f.input, f.deps)).rejects.toThrow("HANDOFF_REQUIRED");
    expect(
      (f.deps.writeNewEvidence.mock.calls as unknown as [string, unknown][])[0][1],
    ).toMatchObject({ status: "INCONCLUSIVE_RETAIN_CONTAINER_AND_VOLUME" });
    expect(f.input.monitor.fail).toHaveBeenCalledTimes(1);
  });
  it("does not dispatch proof work after failed monitoring admission", async () => {
    const f = execution();
    f.input.monitor.start.mockRejectedValue(new Error("CAPACITY_ADMISSION"));
    await expect(executePreparedOnce(f.input, f.deps)).rejects.toThrow("CAPACITY_ADMISSION");
    expect(f.deps.verifyTarget).not.toHaveBeenCalled();
    expect(f.deps.runOwnedNode).not.toHaveBeenCalled();
    expect(f.input.monitor.fail).toHaveBeenCalledTimes(1);
  });
  it("keeps an incomplete external audit inconclusive after a nominal test pass", async () => {
    const { input, deps } = execution();
    deps.auditAttempt2.mockRejectedValue(new Error("D1_A2_AUDIT_CENSUS_INCOMPLETE"));
    await expect(executePreparedOnce(input, deps)).rejects.toThrow();
    expect(deps.writeNewEvidence.mock.calls[0]).toEqual([
      input.outputFile,
      expect.objectContaining({ status: "INCONCLUSIVE_RETAIN_CONTAINER_AND_VOLUME" }),
    ]);
  });
  it("refuses stale, cross-system and non-read-only preflight evidence", () => {
    const { input } = execution();
    for (const changed of [
      { ...input.preflight, completedAt: "2020-01-01T00:00:00Z" },
      { ...input.preflight, receipt: { ...input.preflight.receipt, systemIdentifier: "other" } },
      { ...input.preflight, receipt: { ...input.preflight.receipt, readOnly: false } },
    ])
      expect(() => requireFreshPreflight(input.target, changed)).toThrow(
        "D1_A2_FRESH_PREFLIGHT_REQUIRED",
      );
  });
  function review() {
    const { input, s } = execution();
    const prepared = {
      gid: `mp_d1_${"1".repeat(32)}`,
      owner: "mp_d1_worker_0123456789ab",
      database: `mp_d1_${"2".repeat(32)}`,
      xid: "775",
      prepared_at: "2026-11-01T08:00:00.000001Z",
    };
    const review: RecoveryReview = {
      grant: {
        ...input.grant,
        action: "rollback-owned",
        phrase: "AUTHORIZE_D1D_ATTEMPT2_ROLLBACK-OWNED",
      },
      prepared,
      baselineControlSha256: "3".repeat(64),
      acknowledgedPrepareReceiptFile: input.outputFile,
      acknowledgedPrepareReceiptSha256: "4".repeat(64),
      originalManifestSha256: "5".repeat(64),
      reviewedInventorySha256: "6".repeat(64),
      startedAt: s.storage.startedAt,
      restarts: 0,
      capacityApprovalFile: s.storage.capacity.approvalFile,
      capacityApprovalSha256: s.storage.capacity.approvalSha256,
    };
    const frames = [
      {
        event: "portable_d1_evidence",
        id: "PD1-08-prepared-identity",
        details: { ...prepared, originatingPid: 41 },
      },
      {
        event: "portable_d1_evidence",
        id: "PD1-08-baseline",
        details: { controlSha256: review.baselineControlSha256 },
      },
    ];
    const artifact = {
      event: "d1d_attempt2_single_prepared_execution",
      containerId: target.containerId,
      volumeName: s.storage.volumeName,
      output: frames.map((f) => JSON.stringify(f)).join("\n"),
    };
    const raw = JSON.stringify(artifact);
    review.acknowledgedPrepareReceiptSha256 = sha(raw);
    return { review, target: input.target, artifact, frames, raw };
  }
  it("requires original acknowledged PREPARE provenance and baseline before recovery", () => {
    const r = review();
    expect(() => requireRecoveryReview(r.review, r.target)).not.toThrow();
    expect(() => requirePriorPrepareEvidence(r.raw, r.review, r.target)).not.toThrow();
  });
  it.each(["gid", "owner", "database", "xid", "prepared_at"])(
    "refuses a substituted recovery %s",
    (field) => {
      const r = review();
      const changed = { ...r.review, prepared: { ...r.review.prepared, [field]: "foreign" } };
      expect(() => requirePriorPrepareEvidence(r.raw, changed, r.target)).toThrow(
        "D1_A2_PRIOR_PREPARE_EVIDENCE",
      );
    },
  );
  it("rejects missing/duplicate receipt frames and a changed original artifact", () => {
    const r = review();
    for (const frames of [[], [r.frames[0]], [...r.frames, r.frames[0]]]) {
      const raw = JSON.stringify({
        ...r.artifact,
        output: frames.map((f) => JSON.stringify(f)).join("\n"),
      });
      expect(() =>
        requirePriorPrepareEvidence(
          raw,
          { ...r.review, acknowledgedPrepareReceiptSha256: sha(raw) },
          r.target,
        ),
      ).toThrow();
    }
    expect(() => requirePriorPrepareEvidence(r.raw + " ", r.review, r.target)).toThrow();
  });
});

describe("persistent prepared verifier (stub authentication and SQL responses)", () => {
  async function preflight(change: { control?: string; sqlSystem?: string; memory?: number } = {}) {
    const s = specimen(),
      owned = { kind: "docker" as const, target, storage: s.storage };
    const deps = {
      verifyTarget: vi.fn(async () => owned),
      readBoundedFile: vi.fn(async () => JSON.stringify(owned)),
      localDocker: vi.fn(() => ({
        endpoint: ATTEMPT2_ENDPOINT,
        run: vi.fn(async (operation: string) =>
          operation === "inspect"
            ? JSON.stringify([
                {
                  Config: { Labels: s.info.Config.Labels },
                  HostConfig: {
                    Memory: change.memory ?? 536870912,
                    MemorySwap: 536870912,
                    NanoCpus: 1000000000,
                    PidsLimit: 64,
                    RestartPolicy: { Name: "no" },
                    Tmpfs: {},
                    LogConfig: {
                      Type: "local",
                      Config: { "max-size": "1m", "max-file": "1", compress: "false" },
                    },
                  },
                },
              ])
            : `Database system identifier: ${change.control ?? s.storage.systemIdentifier}`,
        ),
      })),
    };
    const error = new pg.DatabaseError("redacted", 0, "error");
    error.code = "28P01";
    error.severity = "FATAL";
    vi.mocked(pg.Client.prototype.connect)
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce(undefined);
    vi.spyOn(pg.Client.prototype, "end").mockResolvedValue(undefined);
    const query = vi.spyOn(pg.Client.prototype, "query").mockImplementation((text: unknown) => {
      const sql = String(text);
      const rows = sql.includes("pg_control_system")
        ? [
            {
              db: target.database,
              role: target.user,
              version: 160011,
              recovery: false,
              directory: DATA_DIRECTORY,
              system: change.sqlSystem ?? s.storage.systemIdentifier,
              rolsuper: true,
              rolcanlogin: true,
            },
          ]
        : sql.includes("pg_stat_activity")
          ? [{ n: 0 }]
          : sql.includes("pg_prepared_xacts")
            ? [{ n: 0, databases: 0, roles: 0 }]
            : sql.includes("pg_hba_file_rules")
              ? [{ n: 7, safe: true }]
              : Object.entries(PREPARED_TARGET_SETTINGS).map(([name, value]) => ({ name, value }));
      return Promise.resolve({ rowCount: rows.length, rows }) as never;
    });
    const receipt = await verifyPreparedTarget(
      ["--target-file", s.storage.creationReceiptFile],
      deps,
    );
    return { receipt, query };
  }
  it("keeps exactly five read-only SELECTs and all resource/settings checks", async () => {
    const { receipt, query } = await preflight();
    expect(receipt).toMatchObject({
      sqlDispatches: 5,
      settingsVerified: 22,
      readOnly: true,
      fixtureInstalled: false,
    });
    expect(query.mock.calls.every(([sql]) => String(sql).startsWith("SELECT"))).toBe(true);
  });
  it("rejects a reinitialized control system before SQL", async () => {
    await expect(preflight({ control: "7703000000000000001" })).rejects.toThrow(
      "D1_PREFLIGHT_SYSTEM_ID",
    );
    expect(pg.Client.prototype.connect).not.toHaveBeenCalled();
  });
  it("rejects SQL identity mismatch independently", async () => {
    await expect(preflight({ sqlSystem: "7703000000000000001" })).rejects.toThrow(
      "D1_PREFLIGHT_IDENTITY",
    );
  });
  it("cannot trade the tmpfs exception for relaxed memory limits", async () => {
    await expect(preflight({ memory: 1073741824 })).rejects.toThrow("D1_PREFLIGHT_RESOURCE_LIMITS");
    expect(pg.Client.prototype.connect).not.toHaveBeenCalled();
  });
});
