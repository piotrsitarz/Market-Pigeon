// Operator-only, import-safe measurements. No provider or approval is inferred.
import { isDeepStrictEqual } from "node:util";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { type NativeExecutor } from "./metadataPortableD1Native.js";

export const STORAGE_POLICY = Object.freeze({
  pgdataStopBytes: 268_435_456,
  admissionFreeBytes: 4_294_967_296,
  stopFreeBytes: 2_147_483_648,
  minimumFreeInodes: 16_384,
  maximumGapMs: 1_000,
  sampleMs: 500,
  intervalMs: 400,
  maximumSamples: 600,
  maximumWindowMs: 240_000,
  maximumSampleBytes: 16_384,
  maximumEvidenceBytes: 1_048_576,
});
export function storageCheck(value: unknown, code: string): asserts value {
  if (!value) throw new Error(`D1_A2_STORAGE_${code}`);
}
function natural(value: unknown): bigint {
  storageCheck(typeof value === "string" && /^(0|[1-9]\d{0,19})$/.test(value), "NUMBER");
  return BigInt(value);
}
export type CapacityBinding = Readonly<{
  // This mapping must be independently reviewed, not discovered/adopted by a sample.
  daemonId: string;
  nonce: string;
  volumeName: string;
  linuxRoot: string;
  linuxRootIdentity: string;
  linuxFilesystem: string;
  vhdx: string;
  vhdxFileId: string;
  windowsVolumeId: string;
  evidenceDirectory: string;
  evidenceDirectoryId: string;
}>;
export type StorageScope = Readonly<{
  phase: "before-create" | "volume-created" | "initializing" | "execution" | "retained";
  // After creation these paths/identities need independent Docker attribution.
  pgdata: string | null;
  logs: string | null;
  writable: string | null;
  lifecycle: string; // Exact digest of reviewed IDs, mounts, start/restart and attachment evidence.
}>;
type LinuxSample = {
  rootIdentity: string;
  filesystem: string;
  availableBytes: string;
  freeInodes: string;
  pgdataBytes: string;
  logBytes: string;
  writableBytes: string;
};
type WindowsSample = {
  volumeId: string;
  vhdxFileId: string;
  evidenceDirectoryId: string;
  availableBytes: string;
  vhdxAllocatedBytes: string;
  evidenceAllocatedBytes: string;
};
export type CapacitySample = Readonly<{
  binding: CapacityBinding;
  scope: StorageScope;
  started: number;
  completed: number;
  linux: LinuxSample;
  windows: WindowsSample;
  hardQuota: false;
}>;
function linuxPath(value: string) {
  storageCheck(
    /^\/[a-zA-Z0-9_./-]{1,300}$/.test(value) &&
      !value.split("/").some((x, i) => x === "." || x === ".." || (!x && i > 0)),
    "PATH",
  );
  return `'${value}'`;
}
export function requireBinding(binding: CapacityBinding, scope: StorageScope) {
  storageCheck(
    /^[a-zA-Z0-9-]{16,64}$/.test(binding.daemonId) &&
      /^[a-f0-9]{32}$/.test(binding.nonce) &&
      binding.volumeName === `mp-d1d-a2-${binding.nonce}` &&
      /^\d{1,20}:\d{1,20}$/.test(binding.linuxRootIdentity) &&
      /^\/[a-zA-Z0-9_./-]{1,200}$/.test(binding.linuxFilesystem),
    "BINDING",
  );
  linuxPath(binding.linuxRoot);
  for (const value of [binding.vhdx, binding.evidenceDirectory])
    storageCheck(/^[A-Z]:\\[^\0\r\n]{1,220}$/.test(value), "WINDOWS_PATH");
  storageCheck(binding.vhdx.toLowerCase().endsWith(".vhdx"), "BINDING");
  for (const value of [binding.windowsVolumeId, binding.vhdxFileId, binding.evidenceDirectoryId])
    storageCheck(typeof value === "string" && value.length > 0 && value.length <= 200, "BINDING");
  storageCheck(/^[a-f0-9]{64}$/.test(scope.lifecycle), "LIFECYCLE");
  storageCheck(
    ["before-create", "volume-created", "initializing", "execution", "retained"].includes(
      scope.phase,
    ),
    "PHASE",
  );
  const paths = [scope.pgdata, scope.logs, scope.writable];
  if (scope.phase === "before-create")
    storageCheck(
      paths.every((p) => p === null),
      "SCOPE",
    );
  else {
    storageCheck(
      scope.phase === "volume-created"
        ? scope.pgdata !== null && scope.logs === null && scope.writable === null
        : paths.every((p) => typeof p === "string"),
      "SCOPE",
    );
    for (const p of paths) if (p !== null) linuxPath(p);
    storageCheck(
      scope.pgdata === `${binding.linuxRoot}/volumes/${binding.volumeName}/_data`,
      "SCOPE",
    );
    for (let a = 0; a < paths.length; a++)
      for (let b = a + 1; b < paths.length; b++)
        if (paths[a] !== null && paths[b] !== null)
          storageCheck(
            paths[a] !== paths[b] &&
              !paths[a]!.startsWith(paths[b]! + "/") &&
              !paths[b]!.startsWith(paths[a]! + "/"),
            "OVERLAPPING_PATHS",
          );
  }
}
// Direct commands under -e, with no pipelines/substitutions that mask producer status.
// A transport MUST provide an already-running, read-only Linux namespace; no default WSL start.
export function linuxCapacityScript(binding: CapacityBinding, scope: StorageScope) {
  requireBinding(binding, scope);
  const root = linuxPath(binding.linuxRoot);
  const lines = [
    "set -eu",
    "export LC_ALL=C",
    `pigeonCanonical=$(readlink -f ${root})`,
    `test "$pigeonCanonical" = ${root}`,
    "printf 'ROOT\\n'",
    `stat -c '%d:%i' -- ${root}`,
    "printf 'BLOCKS\\n'",
    `df -Pk -- ${root}`,
    "printf 'INODES\\n'",
    `df -Pi -- ${root}`,
  ];
  for (const [label, p] of [
    ["DATA", scope.pgdata],
    ["LOGS", scope.logs],
    ["WRITABLE", scope.writable],
  ] as const) {
    lines.push(`printf '${label}\\n'`);
    if (p === null) {
      if (scope.phase === "before-create")
        lines.push(`test ! -e ${linuxPath(`${binding.linuxRoot}/volumes/${binding.volumeName}`)}`);
      lines.push("printf 'ABSENT\\n'");
    } else {
      const quoted = linuxPath(p);
      lines.push(
        `pigeonCanonical=$(readlink -f ${quoted})`,
        `test "$pigeonCanonical" = ${quoted}`,
        `test -d ${quoted}`,
      );
      if (label === "DATA") lines.push(`test ! -L ${quoted}/pg_wal`);
      lines.push(`df -Pk -- ${quoted}`, `du -sk -- ${quoted}`);
    }
  }
  lines.push("printf 'END\\n'");
  return lines.join("\n");
}
export function parseLinuxCapacity(
  raw: string,
  binding: CapacityBinding,
  scope: StorageScope,
): LinuxSample {
  requireBinding(binding, scope);
  storageCheck(Buffer.byteLength(raw) <= STORAGE_POLICY.maximumSampleBytes, "OUTPUT");
  const lines = raw.trim().split(/\r?\n/);
  const take = () => {
    const v = lines.shift();
    storageCheck(v !== undefined, "PARTIAL");
    return v;
  };
  const label = (name: string) => storageCheck(take() === name, "PARTIAL");
  const df = (inode: boolean) => {
    const header = take().trim().split(/\s+/);
    storageCheck(
      header[0] === "Filesystem" && header[1] === (inode ? "Inodes" : "1024-blocks"),
      "DF_HEADER",
    );
    const row = take().trim().split(/\s+/);
    storageCheck(
      row.length === 6 && row[0] === binding.linuxFilesystem && /^\d+%$/.test(row[4]),
      "DF_IDENTITY",
    );
    const total = natural(row[1]),
      used = natural(row[2]),
      available = natural(row[3]);
    storageCheck(
      total > 0n && used <= total && available <= total && used + available <= total,
      "DF_COUNTS",
    );
    return { available: available * (inode ? 1n : 1024n), path: row[5] };
  };
  label("ROOT");
  const rootIdentity = take();
  storageCheck(rootIdentity === binding.linuxRootIdentity, "LINUX_IDENTITY");
  label("BLOCKS");
  const blocks = df(false);
  label("INODES");
  const inodes = df(true);
  storageCheck(blocks.path === inodes.path, "DF_IDENTITY");
  const values: string[] = [];
  for (const [name, p] of [
    ["DATA", scope.pgdata],
    ["LOGS", scope.logs],
    ["WRITABLE", scope.writable],
  ] as const) {
    label(name);
    if (p === null) {
      storageCheck(take() === "ABSENT", "ABSENCE");
      values.push("0");
    } else {
      df(false); // Require each path to be on the independently reviewed filesystem.
      const row = take().split(/\s+/);
      storageCheck(row.length === 2 && row[1] === p, "DU_IDENTITY");
      values.push((natural(row[0]) * 1024n).toString());
    }
  }
  label("END");
  storageCheck(lines.length === 0, "PARTIAL");
  return {
    rootIdentity,
    filesystem: binding.linuxFilesystem,
    availableBytes: blocks.available.toString(),
    freeInodes: inodes.available.toString(),
    pgdataBytes: values[0],
    logBytes: values[1],
    writableBytes: values[2],
  };
}
export function parseWindowsCapacity(raw: string, binding: CapacityBinding): WindowsSample {
  storageCheck(Buffer.byteLength(raw) <= STORAGE_POLICY.maximumSampleBytes, "OUTPUT");
  const value = JSON.parse(raw) as WindowsSample;
  storageCheck(
    value &&
      Object.keys(value).sort().join(",") ===
        "availableBytes,evidenceAllocatedBytes,evidenceDirectoryId,vhdxAllocatedBytes,vhdxFileId,volumeId",
    "WINDOWS_PARTIAL",
  );
  storageCheck(
    value.volumeId === binding.windowsVolumeId &&
      value.vhdxFileId === binding.vhdxFileId &&
      value.evidenceDirectoryId === binding.evidenceDirectoryId,
    "WINDOWS_IDENTITY",
  );
  for (const n of [value.availableBytes, value.vhdxAllocatedBytes, value.evidenceAllocatedBytes])
    natural(n);
  return value;
}
export function requireCapacity(
  sample: CapacitySample,
  binding: CapacityBinding,
  scope: StorageScope,
  now: number,
  admission = false,
) {
  requireBinding(binding, scope);
  storageCheck(
    isDeepStrictEqual(sample.binding, binding) &&
      isDeepStrictEqual(sample.scope, scope) &&
      sample.hardQuota === false,
    "ATTRIBUTION",
  );
  storageCheck(
    Number.isFinite(sample.started) &&
      Number.isFinite(sample.completed) &&
      sample.started <= sample.completed &&
      sample.completed <= now &&
      sample.completed - sample.started <= STORAGE_POLICY.sampleMs &&
      now - sample.started <= STORAGE_POLICY.maximumGapMs,
    "STALE",
  );
  // Revalidate decoded values even for a custom/injected provider.
  storageCheck(
    sample.linux.rootIdentity === binding.linuxRootIdentity &&
      sample.linux.filesystem === binding.linuxFilesystem,
    "LINUX_IDENTITY",
  );
  parseWindowsCapacity(JSON.stringify(sample.windows), binding);
  const floor = BigInt(
    admission ? STORAGE_POLICY.admissionFreeBytes : STORAGE_POLICY.stopFreeBytes,
  );
  storageCheck(
    natural(sample.linux.availableBytes) >= floor &&
      natural(sample.windows.availableBytes) >= floor,
    "FREE_SPACE",
  );
  storageCheck(
    natural(sample.linux.freeInodes) >= BigInt(STORAGE_POLICY.minimumFreeInodes),
    "INODES",
  );
  storageCheck(
    natural(sample.linux.pgdataBytes) < BigInt(STORAGE_POLICY.pgdataStopBytes),
    "PGDATA",
  );
  natural(sample.linux.logBytes);
  natural(sample.linux.writableBytes);
  if (scope.phase === "before-create")
    storageCheck(
      sample.linux.pgdataBytes === "0" &&
        sample.linux.logBytes === "0" &&
        sample.linux.writableBytes === "0",
      "ABSENCE",
    );
}
export type CapacityReader = (request: {
  deadline: number;
  signal: AbortSignal;
}) => Promise<CapacitySample>;
export function capacityReader(
  binding: CapacityBinding,
  scope: StorageScope,
  providers: {
    // No autodiscovery, fallback or Linux-VM boot path is installed here.
    linux: (script: string, deadline: number, signal: AbortSignal) => Promise<string>;
    native: NativeExecutor;
    // Must independently attest exact owned resources, source identity and exclusive attachment.
    attest: (scope: StorageScope, deadline: number, signal: AbortSignal) => Promise<void>;
    now?: () => number;
  },
): CapacityReader {
  const now = providers.now ?? (() => performance.now());
  requireBinding(binding, scope);
  const pinnedBinding = structuredClone(binding),
    pinnedScope = structuredClone(scope);
  return async ({ deadline, signal }) => {
    const started = now();
    storageCheck(
      !signal.aborted && deadline > started && deadline - started <= STORAGE_POLICY.sampleMs,
      "DEADLINE",
    );
    const [linux, windows] = await Promise.all([
      providers.linux(linuxCapacityScript(pinnedBinding, pinnedScope), deadline, signal),
      providers.native({
        file: "powershell.exe",
        args: [
          "-NoProfile",
          "-NonInteractive",
          "-File",
          fileURLToPath(
            new URL("../../../tools/mp007-d1d-attempt2/measure-windows.ps1", import.meta.url),
          ),
          "-EncodedBinding",
          Buffer.from(JSON.stringify(pinnedBinding)).toString("base64"),
        ],
        deadline: Date.now() + Math.max(0, deadline - now()),
        maxBytes: STORAGE_POLICY.maximumSampleBytes,
        rejectStderr: true,
        signal,
      }),
      providers.attest(pinnedScope, deadline, signal),
    ]);
    storageCheck(!signal.aborted && now() < deadline, "DEADLINE");
    const sample: CapacitySample = {
      binding: structuredClone(pinnedBinding),
      scope: structuredClone(pinnedScope),
      started,
      completed: now(),
      linux: parseLinuxCapacity(linux, pinnedBinding, pinnedScope),
      windows: parseWindowsCapacity(windows, pinnedBinding),
      hardQuota: false,
    };
    requireCapacity(sample, pinnedBinding, pinnedScope, now());
    return sample;
  };
}
export function capacityGrowth(first: CapacitySample, last: CapacitySample) {
  storageCheck(
    isDeepStrictEqual(first.binding, last.binding) && isDeepStrictEqual(first.scope, last.scope),
    "ATTRIBUTION",
  );
  const delta = (a: string, b: string) => (natural(b) - natural(a)).toString();
  return {
    pgdata: delta(first.linux.pgdataBytes, last.linux.pgdataBytes),
    logs: delta(first.linux.logBytes, last.linux.logBytes),
    writable: delta(first.linux.writableBytes, last.linux.writableBytes),
    evidence: delta(first.windows.evidenceAllocatedBytes, last.windows.evidenceAllocatedBytes),
    backingVhdx: delta(first.windows.vhdxAllocatedBytes, last.windows.vhdxAllocatedBytes),
    interpretation:
      "Separate allocated-byte observations; do not sum guest trees with their backing VHDX, shared CoW blocks or host evidence. Free-space floors cover shared/metadata/deleted-open allocation. No hard quota.",
  };
}
