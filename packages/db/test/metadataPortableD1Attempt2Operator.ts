// Attempt-two operator boundary. Importing never reads files, invokes Docker or opens SQL.
import { open, lstat, realpath } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import {
  fingerprint,
  requireCreationReceipt,
  persistentAssert as check,
  type PersistentContainer,
  type VolumeInspection,
  type PersistentStorage,
} from "./metadataPortableD1Persistent.js";
import { POSTGRES_IMAGE, type TestTarget } from "./postgresHarness.js";

export const ATTEMPT2_ENDPOINT = "npipe:////./pipe/dockerDesktopLinuxEngine";
export const RETIRED_IDS = [
  "eb08b72a308a0757a6feab6f26ac49685612c00372b29e1d30e60b31d8f4716d",
  "f6da103961361952e9d0531f28c2c71f8c9fe554f93dd38a4f0ebe6cd516af7e",
];
export {
  boundedNative,
  type NativeExecutor,
  type NativeRequest,
} from "./metadataPortableD1Native.js";
import { boundedNative, type NativeExecutor } from "./metadataPortableD1Native.js";
export async function writeNewEvidence(filename: string, value: unknown) {
  const bytes = Buffer.from(JSON.stringify(value));
  check(bytes.length <= 1_048_576 && path.isAbsolute(filename), "D1_A2_EVIDENCE_BOUND");
  const file = await open(filename, "wx", 0o600);
  try {
    await file.writeFile(bytes);
    await file.sync();
  } finally {
    await file.close();
  }
}
export async function requirePrivatePath(
  filename: string,
  executor: NativeExecutor = boundedNative,
) {
  check(
    path.isAbsolute(filename) && !filename.startsWith("\\\\") && !filename.startsWith("//"),
    "D1_A2_PRIVATE_PATH",
  );
  const resolved = await realpath(filename);
  check(path.normalize(resolved) === path.normalize(filename), "D1_A2_PRIVATE_REPARSE");
  for (let current = filename; ; current = path.dirname(current)) {
    const stat = await lstat(current);
    check(!stat.isSymbolicLink(), "D1_A2_PRIVATE_REPARSE");
    if (path.dirname(current) === current) break;
  }
  if (process.platform === "win32") {
    // File path is encoded data, never PowerShell syntax. No profile or raw ACL export.
    const encoded = Buffer.from(filename).toString("base64");
    const script = `$ErrorActionPreference='Stop';$p=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encoded}'));$me=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value;$a=Get-Acl -LiteralPath $p;$bad=@($a.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])|Where-Object {$_.AccessControlType -eq 'Allow' -and $_.IdentityReference.Value -notin @($me,'S-1-5-18','S-1-5-32-544')});if($a.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $me -or $bad.Count -ne 0){exit 1};if((Get-Item -LiteralPath $p).PSIsContainer -and -not $a.AreAccessRulesProtected){exit 1};'PRIVATE'`;
    check(
      (
        await executor({
          file: "powershell.exe",
          args: [
            "-NoProfile",
            "-NonInteractive",
            "-EncodedCommand",
            Buffer.from(script, "utf16le").toString("base64"),
          ],
          deadline: Date.now() + 3000,
          maxBytes: 4096,
        })
      ).trim() === "PRIVATE",
      "D1_A2_PRIVATE_ACL",
    );
  } else {
    const stat = await lstat(filename);
    check(stat.uid === process.getuid?.() && (stat.mode & 0o077) === 0, "D1_A2_PRIVATE_ACL");
  }
}
type Network = {
  Id: string;
  Name: string;
  Containers: Record<string, unknown>;
  Status?: { IPAM: { Subnets: Record<string, { IPsInUse: number; DynamicIPsAvailable: number }> } };
};
export type Inventory = {
  daemonId: string;
  containers: PersistentContainer[];
  volumes: VolumeInspection[];
  networks: Network[];
};
export function inventoryDigest(input: Inventory) {
  check(
    typeof input.daemonId === "string" &&
      input.containers.length <= 32 &&
      input.volumes.length <= 32 &&
      input.networks.length <= 16,
    "D1_A2_INVENTORY_BOUND",
  );
  for (const values of [
    input.containers.map((c) => c.Id),
    input.volumes.map((v) => v.Name),
    input.networks.map((n) => n.Id),
  ])
    check(new Set(values).size === values.length, "D1_A2_INVENTORY_DUPLICATE");
  return fingerprint({
    daemonId: input.daemonId,
    containers: input.containers
      .map((c) => {
        const state = c.State as typeof c.State & Record<string, unknown>;
        return {
          id: c.Id,
          hash: fingerprint({
            Id: c.Id,
            Name: c.Name,
            Created: c.Created,
            Image: c.Image,
            Config: c.Config,
            HostConfig: c.HostConfig,
            Mounts: [...c.Mounts].sort((a, b) => a.Destination.localeCompare(b.Destination)),
            NetworkSettings: c.NetworkSettings,
            state: {
              Status: state.Status,
              Running: state.Running,
              Paused: state.Paused,
              Restarting: state.Restarting,
              OOMKilled: state.OOMKilled,
              Dead: state.Dead,
              ExitCode: state.ExitCode,
              Error: state.Error,
              Pid: state.Pid,
              StartedAt: state.StartedAt,
              FinishedAt: state.FinishedAt,
              Health: state.Health?.Status,
              RestartCount: c.RestartCount,
            },
          }),
        };
      })
      .sort((a, b) => a.id.localeCompare(b.id)),
    volumes: input.volumes
      .map((v) => ({ name: v.Name, hash: fingerprint(v) }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    networks: input.networks
      .map((n) => ({ id: n.Id, hash: fingerprint(n) }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  });
}
export function requireFreshNames(before: Inventory, nonce: string) {
  inventoryDigest(before);
  check(
    /^[0-9a-f]{32}$/.test(nonce) &&
      !before.containers.some(
        (c) => c.Name === `/mp-b2ba-${nonce}` || c.Config.Labels?.["market-pigeon.b2ba"] === nonce,
      ) &&
      !before.volumes.some(
        (v) => v.Name === `mp-d1d-a2-${nonce}` || v.Labels?.["market-pigeon.b2ba"] === nonce,
      ),
    "D1_A2_PREEXISTING_RESOURCE",
  );
}
export function requireBoundCreationReceipt(input: {
  raw: string;
  marker: string;
  markerSha256: string;
  storage: PersistentStorage;
  target: TestTarget;
  baseline: Inventory;
  acceptedBaselineSha256: string;
  sourcePinsSha256: string;
}) {
  const { raw, marker, storage, target, baseline } = input;
  requireCreationReceipt(raw, storage, target);
  requireFreshNames(baseline, target.runId);
  const hash = (v: string) => /^[a-f0-9]{64}$/.test(v);
  check(
    Buffer.byteLength(marker) <= 4096 &&
      hash(input.markerSha256) &&
      hash(input.acceptedBaselineSha256) &&
      hash(input.sourcePinsSha256),
    "D1_A2_CREATION_BINDING",
  );
  const receipt = JSON.parse(raw),
    grant = JSON.parse(marker);
  check(
    !RETIRED_IDS.includes(target.containerId) &&
      !["7702549985269162023", "7701044041030340647"].includes(storage.systemIdentifier),
    "D1_A2_RETIRED_TARGET",
  );
  check(
    grant &&
      Object.keys(grant).sort().join(",") ===
        [
          "event",
          "nonce",
          "daemonId",
          "volumeName",
          "acceptedBaselineSha256",
          "sourcePinsSha256",
          "maximumVolumes",
          "maximumContainers",
          "automaticRetry",
          "issuedAt",
          "expiresAt",
        ]
          .sort()
          .join(","),
    "D1_A2_CREATION_BINDING",
  );
  // Raw byte hash is supplied independently, never inferred from a receipt's own assertions.
  check(
    createHash("sha256").update(marker).digest("hex") === input.markerSha256 &&
      receipt.markerSha256 === input.markerSha256 &&
      receipt.acceptedBaselineSha256 === input.acceptedBaselineSha256 &&
      receipt.beforeInventoryDigest === inventoryDigest(baseline) &&
      receipt.sourcePinsSha256 === input.sourcePinsSha256 &&
      grant.event === "d1d_attempt2_creation_dispatch_authorized" &&
      grant.nonce === target.runId &&
      grant.daemonId === storage.daemonId &&
      baseline.daemonId === storage.daemonId &&
      grant.volumeName === storage.volumeName &&
      grant.acceptedBaselineSha256 === input.acceptedBaselineSha256 &&
      grant.sourcePinsSha256 === input.sourcePinsSha256 &&
      grant.maximumVolumes === 1 &&
      grant.maximumContainers === 1 &&
      grant.automaticRetry === false,
    "D1_A2_CREATION_BINDING",
  );
  const same = (actual: unknown, expected: string[]) =>
    Array.isArray(actual) &&
    actual.length === expected.length &&
    new Set(actual).size === actual.length &&
    [...actual].sort().join(",") === [...expected].sort().join(",");
  check(
    same(
      receipt.beforeContainerIds,
      baseline.containers.map((c) => c.Id),
    ) &&
      same(
        receipt.beforeVolumeNames,
        baseline.volumes.map((v) => v.Name),
      ),
    "D1_A2_CREATION_BASELINE_MISMATCH",
  );
  const issued = Date.parse(grant.issuedAt),
    expires = Date.parse(grant.expiresAt),
    recorded = Date.parse(receipt.recordedAt);
  check(
    [issued, expires, recorded].every(Number.isFinite) &&
      expires > issued &&
      expires - issued <= 35_000 &&
      issued <= Date.parse(storage.volumeCreatedAt) &&
      Date.parse(storage.volumeCreatedAt) <= Date.parse(storage.containerCreatedAt) &&
      Date.parse(storage.containerCreatedAt) <= Date.parse(storage.startedAt) &&
      Date.parse(storage.startedAt) <= recorded &&
      recorded <= expires,
    "D1_A2_CREATION_STALE",
  );
}
export function requireProtectedInventory(
  before: Inventory,
  after: Inventory,
  target?: TestTarget,
  storage?: PersistentStorage,
) {
  if (!target && !storage) {
    check(inventoryDigest(before) === inventoryDigest(after), "D1_A2_PROTECTED_DRIFT");
    return;
  }
  check(
    target &&
      storage &&
      before.daemonId === storage.daemonId &&
      after.daemonId === before.daemonId &&
      !RETIRED_IDS.includes(target.containerId),
    "D1_A2_OWNED_IDENTITY",
  );
  requireFreshNames(before, target.runId);
  check(
    !before.containers.some((c) => c.Id === target.containerId) &&
      after.containers.length === before.containers.length + 1 &&
      after.volumes.length === before.volumes.length + 1,
    "D1_A2_RESOURCE_DELTA",
  );
  const owned = after.containers.find((c) => c.Id === target.containerId);
  const volume = after.volumes.find((v) => v.Name === storage.volumeName);
  check(
    owned &&
      volume &&
      fingerprint(volume) === storage.volumeFingerprint &&
      owned.Name === `/mp-b2ba-${target.runId}` &&
      owned.Config.Labels["market-pigeon.b2ba"] === target.runId &&
      owned.Config.Labels["market-pigeon.purpose"] === "mp007-d1d-prepared" &&
      owned.Config.Labels["market-pigeon.attempt"] === "2",
    "D1_A2_OWNED_IDENTITY",
  );
  const copy = structuredClone(after);
  copy.containers = copy.containers.filter((c) => c.Id !== target.containerId);
  copy.volumes = copy.volumes.filter((v) => v.Name !== storage.volumeName);
  const memberships = copy.networks.filter((n) => Object.hasOwn(n.Containers, target.containerId));
  check(memberships.length === 1 && memberships[0].Name === "bridge", "D1_A2_NETWORK_DRIFT");
  const network = memberships[0],
    old = before.networks.find((n) => n.Id === network.Id);
  check(old && !Object.hasOwn(old.Containers, target.containerId), "D1_A2_NETWORK_DRIFT");
  // Remove only the positively identified endpoint. Every other field must match.
  const endpoint = network.Containers[target.containerId] as Record<string, unknown>;
  const actualNetworks = (
    owned as unknown as {
      NetworkSettings: {
        Networks: Record<
          string,
          {
            EndpointID: string;
            NetworkID: string;
            IPAddress: string;
            IPPrefixLen: number;
            MacAddress: string;
          }
        >;
      };
    }
  ).NetworkSettings.Networks;
  const actual = actualNetworks?.bridge;
  check(
    actual &&
      Object.keys(actualNetworks).length === 1 &&
      actual.NetworkID === network.Id &&
      endpoint.Name === owned.Name.slice(1) &&
      endpoint.EndpointID === actual.EndpointID &&
      typeof actual.EndpointID === "string" &&
      /^[0-9a-f]{64}$/.test(actual.EndpointID) &&
      endpoint.IPv4Address === `${actual.IPAddress}/${actual.IPPrefixLen}` &&
      endpoint.MacAddress === actual.MacAddress,
    "D1_A2_NETWORK_DRIFT",
  );
  const endpoints = Object.values(network.Containers) as Record<string, unknown>[];
  check(
    endpoints.filter((e) => e.EndpointID === actual.EndpointID).length === 1 &&
      endpoints.filter((e) => e.IPv4Address === endpoint.IPv4Address).length === 1,
    "D1_A2_NETWORK_DRIFT",
  );
  delete network.Containers[target.containerId];
  const counts = network.Status?.IPAM.Subnets,
    oldCounts = old.Status?.IPAM.Subnets;
  check(
    counts && oldCounts && Object.keys(counts).length === 1 && Object.keys(oldCounts).length === 1,
    "D1_A2_NETWORK_ALLOCATION",
  );
  const subnet = Object.keys(oldCounts)[0];
  check(
    counts[subnet] &&
      [
        oldCounts[subnet].IPsInUse,
        oldCounts[subnet].DynamicIPsAvailable,
        counts[subnet].IPsInUse,
        counts[subnet].DynamicIPsAvailable,
      ].every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 65536),
    "D1_A2_NETWORK_ALLOCATION",
  );
  check(
    counts[subnet] &&
      counts[subnet].IPsInUse === oldCounts[subnet].IPsInUse + 1 &&
      counts[subnet].DynamicIPsAvailable === oldCounts[subnet].DynamicIPsAvailable - 1,
    "D1_A2_NETWORK_ALLOCATION",
  );
  counts[subnet].IPsInUse--;
  counts[subnet].DynamicIPsAvailable++;
  check(inventoryDigest(copy) === inventoryDigest(before), "D1_A2_PROTECTED_DRIFT");
}
export async function captureInventory(
  executor: NativeExecutor = boundedNative,
  deadline = Date.now() + 35_000,
): Promise<Inventory> {
  let calls = 0,
    bytes = 0;
  const read = async (args: string[]) => {
    check(++calls <= 7, "D1_A2_INVENTORY_BOUND");
    const raw = await executor({
      file: "docker",
      args: ["--host", ATTEMPT2_ENDPOINT, ...args],
      deadline,
      maxBytes: 524_288,
    });
    bytes += Buffer.byteLength(raw);
    check(bytes <= 2_097_152, "D1_A2_INVENTORY_BOUND");
    return raw;
  };
  const id = JSON.parse(await read(["info", "--format", "{{json .ID}}"]));
  const names = (raw: string, pattern: RegExp, max: number) => {
    const list = raw.trim() ? raw.trim().split(/\r?\n/) : [];
    check(
      list.length <= max &&
        list.every((v) => pattern.test(v)) &&
        new Set(list).size === list.length,
      "D1_A2_INVENTORY_BOUND",
    );
    return list;
  };
  const ids = names(await read(["ps", "-aq", "--no-trunc"]), /^[0-9a-f]{64}$/, 32);
  check(ids.length > 0, "D1_A2_INVENTORY_BOUND");
  const containers = JSON.parse(await read(["inspect", ...ids])) as PersistentContainer[];
  check(
    containers.length === ids.length && containers.every((c) => ids.includes(c.Id)),
    "D1_A2_INVENTORY_INCOMPLETE",
  );
  const volumeNames = names(
    await read(["volume", "ls", "-q"]),
    /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,255}$/,
    32,
  );
  const volumes = volumeNames.length
    ? (JSON.parse(await read(["volume", "inspect", ...volumeNames])) as VolumeInspection[])
    : [];
  check(
    volumes.length === volumeNames.length && volumes.every((v) => volumeNames.includes(v.Name)),
    "D1_A2_INVENTORY_INCOMPLETE",
  );
  const networkIds = names(await read(["network", "ls", "-q", "--no-trunc"]), /^[0-9a-f]{64}$/, 16);
  const networks = JSON.parse(await read(["network", "inspect", ...networkIds])) as Network[];
  check(
    networks.length === networkIds.length && networks.every((n) => networkIds.includes(n.Id)),
    "D1_A2_INVENTORY_INCOMPLETE",
  );
  const result = { daemonId: id, containers, volumes, networks };
  inventoryDigest(result);
  return result;
}
export async function sampleAttempt2Resources(
  target: TestTarget,
  executor: NativeExecutor = boundedNative,
  deadline = Date.now() + 5000,
) {
  check(
    /^[0-9a-f]{64}$/.test(target.containerId) && target.dockerEndpoint === ATTEMPT2_ENDPOINT,
    "D1_A2_OWNED_IDENTITY",
  );
  const raw = await executor({
    file: "docker",
    args: [
      "--host",
      ATTEMPT2_ENDPOINT,
      "stats",
      "--no-stream",
      "--format",
      "{{json .}}",
      target.containerId,
    ],
    deadline: Math.min(deadline, Date.now() + 5000),
    maxBytes: 65_536,
  });
  const row = JSON.parse(raw) as Record<string, unknown>;
  const fields = ["CPUPerc", "MemUsage", "PIDs", "BlockIO", "NetIO"] as const;
  check(
    fields.every((key) => typeof row[key] === "string" && (row[key] as string).length <= 128),
    "D1_A2_RESOURCE_SAMPLE_INCOMPLETE",
  );
  return {
    capturedAt: new Date().toISOString(),
    containerId: target.containerId,
    sample: Object.fromEntries(fields.map((key) => [key, row[key]])),
    interpretation:
      "Point samples, not peaks or exclusive hardware usage; host Node is outside Docker limits.",
  };
}
export type Action =
  | "preflight"
  | "execute"
  | "recovery-readonly"
  | "rollback-owned"
  | "fixture-cleanup"
  | "resource-cleanup";
export type ActionGrant = {
  action: Action;
  nonce: string;
  containerId: string;
  volumeName: string;
  systemIdentifier: string;
  expiresAt: string;
  phrase: string;
};
export function requireActionGrant(
  grant: ActionGrant,
  action: Action,
  target: TestTarget,
  storage: PersistentStorage,
  now = Date.now(),
) {
  check(
    grant.action === action &&
      grant.phrase === `AUTHORIZE_D1D_ATTEMPT2_${action.toUpperCase()}` &&
      grant.nonce === target.runId &&
      grant.containerId === target.containerId &&
      grant.volumeName === storage.volumeName &&
      grant.systemIdentifier === storage.systemIdentifier &&
      !RETIRED_IDS.includes(target.containerId) &&
      Date.parse(grant.expiresAt) > now &&
      Date.parse(grant.expiresAt) <= now + 3_600_000,
    "D1_A2_ACTION_NOT_AUTHORIZED",
  );
}
export async function consumeAction(
  marker: string,
  grant: ActionGrant,
  action: Action,
  target: TestTarget,
  storage: PersistentStorage,
) {
  requireActionGrant(grant, action, target, storage);
  await writeNewEvidence(marker, {
    event: "d1d_attempt2_authorization_consumed",
    action,
    nonce: target.runId,
    containerId: target.containerId,
    volumeName: storage.volumeName,
    systemIdentifier: storage.systemIdentifier,
    dispatchedAt: new Date().toISOString(),
    automaticRetry: false,
  });
}
export function requireRecoveryIdentity(
  original: PersistentStorage,
  observed: {
    daemonId: string;
    volumeName: string;
    volumeFingerprint: string;
    systemIdentifier: string;
    lifecycleReviewSha256?: string;
  },
) {
  check(
    observed.daemonId === original.daemonId &&
      observed.volumeName === original.volumeName &&
      observed.volumeFingerprint === original.volumeFingerprint &&
      observed.systemIdentifier === original.systemIdentifier &&
      typeof observed.lifecycleReviewSha256 === "string" &&
      /^[0-9a-f]{64}$/.test(observed.lifecycleReviewSha256),
    "D1_A2_RECOVERY_REVIEW_REQUIRED",
  );
  // A reviewed new lifecycle never resumes or re-runs the consumed proof.
}
export function resourceCleanupCommands(
  target: TestTarget,
  storage: PersistentStorage,
  verified: {
    rollbackAcknowledged: boolean;
    independentAuditPassed: boolean;
    fixtureAbsent: boolean;
    noPeers: boolean;
    exclusiveVolume: boolean;
  },
) {
  check(
    !RETIRED_IDS.includes(target.containerId) &&
      [
        verified.rollbackAcknowledged,
        verified.independentAuditPassed,
        verified.fixtureAbsent,
        verified.noPeers,
        verified.exclusiveVolume,
      ].every((v) => v === true) &&
      Object.keys(verified).sort().join(",") ===
        "exclusiveVolume,fixtureAbsent,independentAuditPassed,noPeers,rollbackAcknowledged" &&
      storage.volumeName === `mp-d1d-a2-${target.runId}`,
    "D1_A2_CLEANUP_REFUSED",
  );
  return [
    ["stop", "--time", "5", target.containerId],
    ["rm", target.containerId],
    ["volume", "rm", storage.volumeName],
  ];
}
export async function readAcceptedBaseline(filename: string, expectedSha256: string) {
  check(/^[0-9a-f]{64}$/.test(expectedSha256), "D1_A2_BASELINE_NOT_ACCEPTED");
  const stat = await lstat(filename);
  check(
    stat.isFile() && stat.size <= 1_048_576 && !stat.isSymbolicLink(),
    "D1_A2_BASELINE_NOT_ACCEPTED",
  );
  const file = await open(filename, "r");
  let raw: string;
  try {
    check((await file.stat()).size <= 1_048_576, "D1_A2_BASELINE_NOT_ACCEPTED");
    const buffer = Buffer.alloc(1_048_577);
    let total = 0;
    for (let n = 0; n < 32; n++) {
      const r = await file.read(buffer, total, Math.min(65_536, buffer.length - total), total);
      if (!r.bytesRead) break;
      total += r.bytesRead;
    }
    check(total <= 1_048_576 && (await file.stat()).size === total, "D1_A2_BASELINE_NOT_ACCEPTED");
    raw = buffer.subarray(0, total).toString("utf8");
  } finally {
    await file.close();
  }
  const { createHash } = await import("node:crypto");
  check(
    createHash("sha256").update(raw).digest("hex") === expectedSha256,
    "D1_A2_BASELINE_NOT_ACCEPTED",
  );
  const record = JSON.parse(raw) as { status: string; inventory: Inventory; digest: string };
  check(
    record.status === "EXPLICITLY_ACCEPTED_ATTEMPT2" &&
      inventoryDigest(record.inventory) === record.digest,
    "D1_A2_BASELINE_NOT_ACCEPTED",
  );
  return record;
}
export function provisioningRecipe(nonce: string) {
  check(/^[0-9a-f]{32}$/.test(nonce), "D1_A2_OWNED_IDENTITY");
  return {
    status: "PLAN_ONLY_CAPACITY_EXCEPTION_AND_PROVISIONING_APPROVAL_REQUIRED",
    maximumContainers: 1,
    maximumVolumes: 1,
    image: POSTGRES_IMAGE,
    volume: [
      "volume",
      "create",
      "--driver",
      "local",
      "--label",
      `market-pigeon.b2ba=${nonce}`,
      "--label",
      "market-pigeon.purpose=mp007-d1d-prepared",
      "--label",
      "market-pigeon.attempt=2",
      `mp-d1d-a2-${nonce}`,
    ],
    mount: [
      "--mount",
      `type=volume,src=mp-d1d-a2-${nonce},dst=/var/lib/postgresql/data,volume-nocopy`,
    ],
    automaticRetry: false,
    runtimeReady: false,
  } as const;
}
