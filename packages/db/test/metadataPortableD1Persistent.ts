// Prepared-only test storage. No I/O at import; no quota capability is inferred.
import { createHash } from "node:crypto";
import { parseDockerJson, type Operation } from "./dockerTestSupport.js";
import { boundedNative } from "./metadataPortableD1Native.js";
import { POSTGRES_IMAGE, type TestTarget } from "./postgresHarness.js";

export const DATA_DIRECTORY = "/var/lib/postgresql/data";
export const CAPACITY_APPROVAL = "ACCEPT_D1D_ATTEMPT2_NO_HARD_VOLUME_QUOTA";
export const CAPACITY = Object.freeze({
  thresholdBytes: 268_435_456,
  minimumFreeBytes: 2_147_483_648,
});
export type PersistentStorage = Readonly<{
  profile: "prepared-persistent-v1";
  attempt: "2";
  daemonId: string;
  volumeName: string;
  volumeCreatedAt: string;
  containerCreatedAt: string;
  startedAt: string;
  systemIdentifier: string;
  volumeFingerprint: string;
  containerFingerprint: string;
  creationReceiptFile: string;
  creationReceiptSha256: string;
  capacity: { approvalFile: string; approvalSha256: string };
}>;
export function persistentAssert(value: unknown, code: string): asserts value {
  if (!value) throw new Error(code);
}
export function fingerprint(value: unknown): string {
  function sort(v: unknown): unknown {
    if (Array.isArray(v)) return v.map(sort);
    if (v && typeof v === "object")
      return Object.fromEntries(
        Object.entries(v)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, x]) => [k, sort(x)]),
      );
    return v;
  }
  return createHash("sha256")
    .update(JSON.stringify(sort(value)))
    .digest("hex");
}
function exactKeys(value: object, expected: string[]) {
  return Object.keys(value).sort().join(",") === expected.sort().join(",");
}
export function validatePersistentStorage(input: unknown, nonce: string): PersistentStorage {
  persistentAssert(
    input && typeof input === "object" && !Array.isArray(input),
    "D1_PERSISTENT_DESCRIPTOR",
  );
  const s = input as PersistentStorage;
  persistentAssert(
    exactKeys(s, [
      "profile",
      "attempt",
      "daemonId",
      "volumeName",
      "volumeCreatedAt",
      "containerCreatedAt",
      "startedAt",
      "systemIdentifier",
      "volumeFingerprint",
      "containerFingerprint",
      "creationReceiptFile",
      "creationReceiptSha256",
      "capacity",
    ]),
    "D1_PERSISTENT_DESCRIPTOR",
  );
  persistentAssert(
    s.profile === "prepared-persistent-v1" &&
      s.attempt === "2" &&
      /^[0-9a-f]{32}$/.test(nonce) &&
      s.volumeName === `mp-d1d-a2-${nonce}` &&
      typeof s.daemonId === "string" &&
      /^[a-zA-Z0-9-]{16,64}$/.test(s.daemonId),
    "D1_PERSISTENT_IDENTITY",
  );
  persistentAssert(
    [s.volumeCreatedAt, s.containerCreatedAt, s.startedAt].every(
      (v) => typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v) && Number.isFinite(Date.parse(v)),
    ) &&
      /^\d{10,20}$/.test(s.systemIdentifier) &&
      [s.volumeFingerprint, s.containerFingerprint, s.creationReceiptSha256].every(
        (v) => typeof v === "string" && /^[0-9a-f]{64}$/.test(v),
      ),
    "D1_PERSISTENT_PROVENANCE",
  );
  persistentAssert(
    s.capacity &&
      exactKeys(s.capacity, ["approvalFile", "approvalSha256"]) &&
      typeof s.capacity.approvalFile === "string" &&
      /^[0-9a-f]{64}$/.test(s.capacity.approvalSha256),
    "D1_CAPACITY_APPROVAL_REQUIRED",
  );
  return structuredClone(s);
}
export function requireCreationReceipt(
  raw: string,
  storage: PersistentStorage,
  target: TestTarget,
) {
  persistentAssert(
    Buffer.byteLength(raw) <= 16_384 &&
      createHash("sha256").update(raw).digest("hex") === storage.creationReceiptSha256,
    "D1_PERSISTENT_CREATION_RECEIPT",
  );
  const r = JSON.parse(raw);
  persistentAssert(
    r &&
      r.event === "d1d_attempt2_fresh_creation" &&
      r.nonce === target.runId &&
      r.containerId === target.containerId &&
      r.volumeName === storage.volumeName &&
      r.daemonId === storage.daemonId &&
      r.containerCreatedAt === storage.containerCreatedAt &&
      r.volumeCreatedAt === storage.volumeCreatedAt &&
      r.startedAt === storage.startedAt &&
      r.systemIdentifier === storage.systemIdentifier &&
      r.volumeFingerprint === storage.volumeFingerprint &&
      r.containerFingerprint === storage.containerFingerprint &&
      r.volumeDispatches === 1 &&
      r.containerDispatches === 1 &&
      r.mountNoCopy === true &&
      typeof r.acceptedBaselineSha256 === "string" &&
      /^[0-9a-f]{64}$/.test(r.acceptedBaselineSha256) &&
      Array.isArray(r.beforeContainerIds) &&
      r.beforeContainerIds.length <= 32 &&
      r.beforeContainerIds.every(
        (v: unknown) =>
          typeof v === "string" && /^[0-9a-f]{64}$/.test(v) && v !== target.containerId,
      ) &&
      Array.isArray(r.beforeVolumeNames) &&
      r.beforeVolumeNames.length <= 32 &&
      r.beforeVolumeNames.every((v: unknown) => typeof v === "string" && v !== storage.volumeName),
    "D1_PERSISTENT_CREATION_RECEIPT",
  );
}
export function requireCapacityApproval(
  raw: string,
  storage: PersistentStorage,
  nonce: string,
  now = Date.now(),
) {
  persistentAssert(
    Buffer.byteLength(raw) <= 4096 &&
      createHash("sha256").update(raw).digest("hex") === storage.capacity.approvalSha256,
    "D1_CAPACITY_APPROVAL_REQUIRED",
  );
  let record;
  try {
    record = JSON.parse(raw);
  } catch {
    throw new Error("D1_CAPACITY_APPROVAL_REQUIRED");
  }
  persistentAssert(
    record &&
      exactKeys(record, [
        "phrase",
        "nonce",
        "attempt",
        "daemonId",
        "volumeName",
        "thresholdBytes",
        "minimumFreeBytes",
        "fixtureSql",
        "caseMs",
        "expiresAt",
      ]) &&
      record.phrase === CAPACITY_APPROVAL &&
      record.nonce === nonce &&
      record.attempt === "2" &&
      record.daemonId === storage.daemonId &&
      record.volumeName === storage.volumeName &&
      record.thresholdBytes === CAPACITY.thresholdBytes &&
      record.minimumFreeBytes === CAPACITY.minimumFreeBytes &&
      record.fixtureSql === 256 &&
      record.caseMs === 10_000 &&
      typeof record.expiresAt === "string" &&
      Date.parse(record.expiresAt) > now &&
      Date.parse(record.expiresAt) <= now + 3_600_000,
    "D1_CAPACITY_APPROVAL_REQUIRED",
  );
}
export function requireCapacitySample(text: string) {
  // Fixed du/df outputs, allocated KiB and available KiB. Never treated as a quota.
  const lines = text.trim().split(/\r?\n/);
  persistentAssert(
    lines.length === 2 && lines.every((v) => /^\d+$/.test(v)),
    "D1_CAPACITY_SAMPLE_INCOMPLETE",
  );
  const [allocated, free] = lines.map((v) => BigInt(v) * 1024n);
  persistentAssert(
    allocated < BigInt(CAPACITY.thresholdBytes) && free >= BigInt(CAPACITY.minimumFreeBytes),
    "D1_CAPACITY_THRESHOLD",
  );
  return { allocatedBytes: allocated.toString(), freeBytes: free.toString(), hardQuota: false };
}
export function requirePersistentCapacityProbe(raw: string) {
  // Direct du + df blocks + df inodes. No filtered/partial producer output is accepted.
  const lines = raw.trim().split(/\r?\n/);
  persistentAssert(lines.length === 5, "D1_CAPACITY_SAMPLE_INCOMPLETE");
  const data = lines[0].trim().split(/\s+/);
  const blocks = lines[2].trim().split(/\s+/),
    inodes = lines[4].trim().split(/\s+/);
  persistentAssert(
    data.length === 2 &&
      data[1] === DATA_DIRECTORY &&
      /^\d{1,20}$/.test(data[0]) &&
      lines[1].trim().split(/\s+/)[1] === "1024-blocks" &&
      lines[3].trim().split(/\s+/)[1] === "Inodes" &&
      blocks.length === 6 &&
      inodes.length === 6 &&
      blocks[0] === inodes[0] &&
      blocks[5] === inodes[5] &&
      [blocks[1], blocks[2], blocks[3], inodes[1], inodes[2], inodes[3]].every((n) =>
        /^\d{1,20}$/.test(n),
      ) &&
      BigInt(blocks[1]) > 0n &&
      BigInt(blocks[2]) + BigInt(blocks[3]) <= BigInt(blocks[1]) &&
      BigInt(inodes[1]) > 0n &&
      BigInt(inodes[2]) + BigInt(inodes[3]) <= BigInt(inodes[1]) &&
      BigInt(inodes[3]) >= 16_384n,
    "D1_CAPACITY_SAMPLE_INCOMPLETE",
  );
  return requireCapacitySample(`${data[0]}\n${blocks[3]}`);
}
export type PersistentContainer = {
  Id: string;
  Name: string;
  Created: string;
  Image: string;
  RestartCount: number;
  State: { Running: boolean; StartedAt: string; Health?: { Status: string } };
  Config: {
    Image: string;
    Env: string[];
    Entrypoint: string[];
    Cmd: string[];
    Labels: Record<string, string>;
  };
  HostConfig: {
    Tmpfs?: Record<string, string>;
    Privileged: boolean;
    NetworkMode: string;
    PidMode: string;
    Binds?: unknown[] | null;
    Mounts?: {
      Type: string;
      Source: string;
      Target: string;
      ReadOnly?: boolean;
      VolumeOptions?: { NoCopy?: boolean };
    }[];
    RestartPolicy: { Name: string };
  };
  Mounts: {
    Type: string;
    Name: string;
    Source: string;
    Destination: string;
    Driver: string;
    RW: boolean;
    Propagation: string;
  }[];
  NetworkSettings: { Ports: Record<string, { HostIp: string; HostPort: string }[]> };
};
export type VolumeInspection = {
  Name: string;
  Driver: string;
  Scope: string;
  CreatedAt: string;
  Mountpoint: string;
  Options: Record<string, string> | null;
  Labels: Record<string, string>;
};
export function containerFingerprint(info: PersistentContainer) {
  return fingerprint({ Config: info.Config, HostConfig: info.HostConfig, Mounts: info.Mounts });
}
export function requirePersistentInspection(
  target: TestTarget,
  storage: PersistentStorage,
  info: PersistentContainer,
  volume: VolumeInspection,
  containers: PersistentContainer[],
  daemonId: string,
  expectedRestarts = 0,
) {
  persistentAssert(daemonId === storage.daemonId, "D1_PERSISTENT_DAEMON_DRIFT");
  persistentAssert(
    containerFingerprint(info) === storage.containerFingerprint,
    "D1_PERSISTENT_CONFIG",
  );
  persistentAssert(
    Number.isSafeInteger(expectedRestarts) &&
      expectedRestarts >= 0 &&
      info.Id === target.containerId &&
      info.Name === `/mp-b2ba-${target.runId}` &&
      info.Created === storage.containerCreatedAt &&
      info.State.Running === true &&
      info.State.Health?.Status === "healthy" &&
      info.State.StartedAt === storage.startedAt &&
      info.RestartCount === expectedRestarts &&
      info.HostConfig.RestartPolicy.Name === "no",
    "D1_PERSISTENT_LIFECYCLE_DRIFT",
  );
  persistentAssert(
    info.Config.Image === POSTGRES_IMAGE &&
      info.Image === POSTGRES_IMAGE.split("@")[1] &&
      info.Config.Labels["market-pigeon.b2ba"] === target.runId &&
      info.Config.Labels["market-pigeon.purpose"] === "mp007-d1d-prepared" &&
      info.Config.Labels["market-pigeon.attempt"] === "2",
    "D1_PERSISTENT_OWNER",
  );
  const env = new Map(
    info.Config.Env.map((v) => {
      const n = v.indexOf("=");
      return [v.slice(0, n), v.slice(n + 1)];
    }),
  );
  persistentAssert(
    env.size === info.Config.Env.length &&
      env.get("POSTGRES_USER") === target.user &&
      env.get("POSTGRES_DB") === target.database &&
      env.get("POSTGRES_PASSWORD") === target.password &&
      (!env.has("PGDATA") || env.get("PGDATA") === DATA_DIRECTORY) &&
      !env.has("POSTGRES_INITDB_WALDIR") &&
      JSON.stringify(info.Config.Entrypoint) === '["docker-entrypoint.sh"]' &&
      info.Config.Cmd[0] === "postgres" &&
      info.Config.Cmd.length <= 65 &&
      info.Config.Cmd.every((v) => typeof v === "string" && v.length <= 256),
    "D1_PERSISTENT_CONFIG",
  );
  const ports = info.NetworkSettings.Ports["5432/tcp"];
  persistentAssert(
    ports?.length === 1 &&
      ports[0].HostIp === "127.0.0.1" &&
      ports[0].HostPort === String(target.port) &&
      info.HostConfig.Privileged === false &&
      ["bridge", "default"].includes(info.HostConfig.NetworkMode) &&
      info.HostConfig.PidMode === "" &&
      Object.keys(info.HostConfig.Tmpfs ?? {}).length === 0 &&
      (info.HostConfig.Binds ?? []).length === 0 &&
      info.Mounts.length === 1,
    "D1_PERSISTENT_MOUNT",
  );
  const mount = info.Mounts[0];
  const requested = info.HostConfig.Mounts;
  persistentAssert(
    requested?.length === 1 &&
      requested[0].Type === "volume" &&
      requested[0].Source === storage.volumeName &&
      requested[0].Target === DATA_DIRECTORY &&
      requested[0].ReadOnly !== true &&
      requested[0].VolumeOptions?.NoCopy === true,
    "D1_PERSISTENT_MOUNT",
  );
  persistentAssert(
    mount.Type === "volume" &&
      mount.Name === storage.volumeName &&
      mount.Destination === DATA_DIRECTORY &&
      mount.Driver === "local" &&
      mount.RW === true &&
      mount.Source === volume.Mountpoint &&
      mount.Propagation === "",
    "D1_PERSISTENT_MOUNT",
  );
  persistentAssert(
    volume.Name === storage.volumeName &&
      volume.Driver === "local" &&
      volume.Scope === "local" &&
      volume.CreatedAt === storage.volumeCreatedAt &&
      Object.keys(volume.Options ?? {}).length === 0 &&
      fingerprint(volume) === storage.volumeFingerprint &&
      volume.Labels["market-pigeon.b2ba"] === target.runId &&
      volume.Labels["market-pigeon.purpose"] === "mp007-d1d-prepared" &&
      volume.Labels["market-pigeon.attempt"] === "2",
    "D1_PERSISTENT_VOLUME_OWNER",
  );
  persistentAssert(
    containers.length <= 32 &&
      new Set(containers.map((v) => v.Id)).size === containers.length &&
      containers.filter((c) =>
        c.Mounts.some((m) => m.Type === "volume" && m.Name === storage.volumeName),
      ).length === 1 &&
      containers.some((c) => c.Id === info.Id && fingerprint(c) === fingerprint(info)),
    "D1_PERSISTENT_SHARED_VOLUME",
  );
}
export async function inspectPersistentTarget(
  target: TestTarget,
  storage: PersistentStorage,
  expectedRestarts = 0,
  deadline = Date.now() + 35_000,
) {
  const docker = {
    run: (_operation: Operation, args: string[]) =>
      boundedNative({
        file: "docker",
        args: ["--host", target.dockerEndpoint, ...args],
        deadline,
        maxBytes: 524_288,
        rejectStderr: true,
      }),
  };
  const engine = JSON.parse(await docker.run("inspect", ["info", "--format", "{{json .ID}}"]));
  const ids = (await docker.run("lookup", ["ps", "-aq", "--no-trunc"])).trim().split(/\r?\n/);
  persistentAssert(
    ids.length >= 1 &&
      ids.length <= 32 &&
      ids.every((id) => /^[0-9a-f]{64}$/.test(id)) &&
      new Set(ids).size === ids.length,
    "D1_PERSISTENT_CONTAINER_CENSUS",
  );
  const containers = parseDockerJson<PersistentContainer[]>(
    await docker.run("inspect", ["inspect", ...ids]),
    "inspect",
  );
  persistentAssert(
    containers.length === ids.length && containers.every((c) => ids.includes(c.Id)),
    "D1_PERSISTENT_CONTAINER_CENSUS",
  );
  const info = containers.find((c) => c.Id === target.containerId);
  const volumes = parseDockerJson<VolumeInspection[]>(
    await docker.run("inspect", ["volume", "inspect", storage.volumeName]),
    "inspect",
  );
  persistentAssert(info && volumes.length === 1, "D1_PERSISTENT_VOLUME_MISSING");
  requirePersistentInspection(
    target,
    storage,
    info,
    volumes[0],
    containers,
    engine,
    expectedRestarts,
  );
  const version = await docker.run("version", [
    "exec",
    target.containerId,
    "postgres",
    "--version",
  ]);
  persistentAssert(
    /^postgres \(PostgreSQL\) 16\.11(?:\s|$)/.test(version),
    "D1_PERSISTENT_VERSION",
  );
  // Verify WAL is inside PGDATA and not a symlink, permissions and allocated/free space.
  const sample = await docker.run("version", [
    "exec",
    target.containerId,
    "sh",
    "-ec",
    'export LC_ALL=C; test ! -L /var/lib/postgresql/data; test ! -L /var/lib/postgresql/data/pg_wal; pigeonMode=$(stat -c %a /var/lib/postgresql/data); test "$pigeonMode" = 700; pigeonOwner=$(stat -c %U /var/lib/postgresql/data); test "$pigeonOwner" = postgres; du -sk /var/lib/postgresql/data; df -Pk /var/lib/postgresql/data; df -Pi /var/lib/postgresql/data',
  ]);
  requirePersistentCapacityProbe(sample);
}
