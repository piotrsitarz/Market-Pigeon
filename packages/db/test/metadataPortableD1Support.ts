// Private falsification fixture. Importing this module performs no I/O.
// No application singleton, dotenv, production owner or production schema imports.
// Probe SQL is not the full 94/66/17/28-dispatch design or B0 semantic recovery.
// pg_stat_statements supplies aggregate SQL execution/WAL evidence, not exhaustive
// trigger-event tracing or hardware CPU measurements. Every runtime count is unmeasured.
import pg from "pg";
import { randomBytes, randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { lstat, open, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { checkTarget, inspectTarget, type TestTarget } from "./postgresHarness.js";
import { localDocker, parseDockerJson, toolEnvironment } from "./dockerTestSupport.js";
import {
  inspectPersistentTarget,
  requireCapacityApproval,
  requireCreationReceipt,
  validatePersistentStorage,
  type PersistentStorage,
} from "./metadataPortableD1Persistent.js";
import {
  RESOLUTION_AUDIT_SQL,
  requireResolutionAudit,
  resolutionAuditIdentity,
  type ResolutionAuditIdentity,
} from "./metadataPortableD1ResolutionAudit.js";
import { boundedNative } from "./metadataPortableD1Native.js";

export const LIMITS = Object.freeze({
  sql: 96,
  attempts: 6,
  setupCleanup: 2_000,
  setup: 1_500,
  processing: 3_000,
  claim: 3_000,
  observation: 4_000,
  confirmation: 4_000,
  reconciliation: 4_000,
  terminal: 5_000,
  ordinary: 20_000,
  run: 210_000,
  fixtureSql: 256,
  cleanupSql: 64,
  connections: 8,
  observations: 20,
  barrier: 3_000,
  case: 10_000,
  evidence: 1_048_576,
});
export const EXECUTION_PHRASE = "AUTHORIZED_DISPOSABLE_D1_EXECUTION";
export const GROUPS = ["safe", "process", "prepared"] as const;
export type Group = (typeof GROUPS)[number];
export type Profile = "ACQUIRE" | "RECOVER" | "HOLD";
export type Phase = "C" | "O" | "F" | "R" | "H";
export type Target =
  | { kind: "docker"; target: TestTarget; storage?: PersistentStorage }
  | {
      kind: "native";
      nonce: string;
      dataDirectory: string;
      postgresBinary: string;
      systemIdentifier: string;
      pid: number;
      port: number;
      user: string;
      password: string;
      database: string;
    };
export type Authorization = Readonly<{ group: Group; phrase: string; resolvePrepared: boolean }>;
export class D1Error extends Error {
  constructor(
    readonly code: string,
    readonly sqlState?: string,
  ) {
    super(code);
    this.name = "D1Error";
  }
}
export function requireD1(value: unknown, code = "D1_ASSERTION_FAILED"): asserts value {
  if (!value) throw new D1Error(code);
}
export function authorize(a: Authorization, env: NodeJS.ProcessEnv = process.env) {
  requireD1(
    GROUPS.includes(a.group) && a.phrase === EXECUTION_PHRASE,
    "D1_EXECUTION_NOT_AUTHORIZED",
  );
  requireD1(
    !Object.keys(env).some((k) => /^PG/i.test(k) && env[k] !== undefined),
    "D1_AMBIENT_PG_CONFIG",
  );
  requireD1(
    !Object.keys(env).some((k) => /^(DATABASE_URL|DIRECT_URL)$/i.test(k) && env[k]),
    "D1_AMBIENT_DATABASE_URL",
  );
  requireD1(!a.resolvePrepared || a.group === "prepared", "D1_PREPARED_CLEANUP_NOT_AUTHORIZED");
  requireD1(a.group !== "prepared" || a.resolvePrepared, "D1_EXPLICIT_PREPARED_CLEANUP_REQUIRED");
}
function keys(value: object, allowed: readonly string[]) {
  requireD1(
    Object.keys(value).every((k) => allowed.includes(k)),
    "D1_TARGET_INVALID",
  );
}
export function localAbsolutePath(value: string) {
  return (
    typeof value === "string" &&
    path.isAbsolute(value) &&
    !value.startsWith("\\\\") &&
    !value.startsWith("//")
  );
}
export async function readBoundedFile(filename: string, cap: number) {
  requireD1(
    localAbsolutePath(filename) && Number.isInteger(cap) && cap >= 1 && cap <= 65_536,
    "D1_LOCAL_FILE_REQUIRED",
  );
  const handle = await open(filename, "r");
  try {
    const stat = await handle.stat();
    requireD1(stat.isFile() && stat.size <= cap, "D1_FILE_BYTES");
    const buffer = Buffer.alloc(cap + 1);
    let total = 0;
    for (let attempt = 0; attempt < 8; attempt++) {
      const { bytesRead } = await handle.read(buffer, total, cap + 1 - total, total);
      if (bytesRead === 0) {
        const virtualTcp =
          process.platform === "linux" && /^\/proc\/[1-9]\d*\/net\/tcp$/.test(filename);
        requireD1(virtualTcp || (await handle.stat()).size === total, "D1_FILE_CHANGED");
        return buffer.subarray(0, total).toString("utf8");
      }
      total += bytesRead;
      requireD1(total <= cap, "D1_FILE_BYTES");
    }
    throw new D1Error("D1_FILE_READ_INCOMPLETE");
  } finally {
    await handle.close();
  }
}
export function validateTarget(value: unknown): Target {
  requireD1(value && typeof value === "object" && !Array.isArray(value), "D1_TARGET_INVALID");
  const t = value as Target;
  if (t.kind === "docker") {
    keys(t, ["kind", "target", "storage"]);
    requireD1(t.target && t.target.ci === false, "D1_PRIVATE_LOCAL_CONTAINER_REQUIRED");
    keys(t.target, [
      "containerId",
      "port",
      "user",
      "password",
      "database",
      "runId",
      "ci",
      "dockerEndpoint",
    ]);
    checkTarget(t.target);
    // Full independent inspection is mandatory in verifyTarget, before any SQL.
    requireD1(/^[0-9a-f]{32}$/.test(t.target.runId), "D1_TARGET_INVALID");
    if (t.storage !== undefined) {
      validatePersistentStorage(t.storage, t.target.runId);
      requireD1(
        localAbsolutePath(t.storage.capacity.approvalFile) &&
          !/^\.env(?:\.|$)/i.test(path.basename(t.storage.capacity.approvalFile)),
        "D1_CAPACITY_APPROVAL_REQUIRED",
      );
      requireD1(
        localAbsolutePath(t.storage.creationReceiptFile) &&
          !/^\.env(?:\.|$)/i.test(path.basename(t.storage.creationReceiptFile)),
        "D1_PERSISTENT_CREATION_RECEIPT",
      );
    }
  } else {
    requireD1(t.kind === "native", "D1_TARGET_INVALID");
    keys(t, [
      "kind",
      "nonce",
      "dataDirectory",
      "postgresBinary",
      "systemIdentifier",
      "pid",
      "port",
      "user",
      "password",
      "database",
    ]);
    requireD1(
      /^[0-9a-f]{32}$/.test(t.nonce) && /^\d{10,20}$/.test(t.systemIdentifier),
      "D1_TARGET_INVALID",
    );
    requireD1(
      localAbsolutePath(t.dataDirectory) && localAbsolutePath(t.postgresBinary),
      "D1_TARGET_INVALID",
    );
    requireD1(
      Number.isInteger(t.pid) &&
        t.pid > 1 &&
        Number.isInteger(t.port) &&
        t.port >= 1024 &&
        t.port <= 65535,
      "D1_TARGET_INVALID",
    );
    requireD1(
      t.user === "mp_d1_fixture" &&
        t.database === "mp_d1_bootstrap" &&
        /^[a-f0-9]{48,128}$/.test(t.password),
      "D1_TARGET_INVALID",
    );
  }
  return structuredClone(t);
}
const execute = promisify(execFile);
const verifiedTargets = new WeakSet<object>();
const verifiedSystemIdentifiers = new WeakMap<object, string>();
export function requireNativeOwnership(evidence: {
  directoryOwned: boolean;
  markerOwned: boolean;
  processOwned: boolean;
  privateDirectory: boolean;
}) {
  requireD1(
    evidence.directoryOwned === true &&
      evidence.markerOwned === true &&
      evidence.processOwned === true &&
      evidence.privateDirectory === true,
    "D1_NATIVE_OWNERSHIP_UNVERIFIED",
  );
}
export function requireDockerStorage(info: {
  Config: { Env: string[]; Entrypoint: string[]; Cmd: string[] };
  HostConfig: {
    Privileged: boolean;
    NetworkMode: string;
    PidMode: string;
    Tmpfs?: Record<string, string>;
  };
  Mounts: Array<{ Type: string; Destination: string }>;
}) {
  const env = new Map(
    info.Config.Env.map((v) => {
      const p = v.indexOf("=");
      return [v.slice(0, p), v.slice(p + 1)];
    }),
  );
  requireD1(
    (!env.has("PGDATA") || env.get("PGDATA") === "/var/lib/postgresql/data") &&
      JSON.stringify(info.Config.Entrypoint) === JSON.stringify(["docker-entrypoint.sh"]) &&
      Array.isArray(info.Config.Cmd) &&
      info.Config.Cmd[0] === "postgres" &&
      info.Config.Cmd.length <= 65 &&
      info.Config.Cmd.every((v) => typeof v === "string" && v.length <= 256) &&
      !env.has("POSTGRES_INITDB_WALDIR") &&
      info.HostConfig.Privileged === false &&
      ["default", "bridge"].includes(info.HostConfig.NetworkMode) &&
      info.HostConfig.PidMode === "" &&
      Object.keys(info.HostConfig.Tmpfs ?? {}).length === 1 &&
      info.HostConfig.Tmpfs?.["/var/lib/postgresql/data"] !== undefined &&
      // Legacy --tmpfs can be represented only in HostConfig.Tmpfs. The reused
      // provider also verifies the actual filesystem type inside the container.
      info.Mounts.length <= 1 &&
      info.Mounts.every((m) => m.Type === "tmpfs" && m.Destination === "/var/lib/postgresql/data"),
    "D1_DOCKER_STORAGE_UNVERIFIED",
  );
}
/** Native admission is intentionally strict: owned temp cluster AND OS socket/process binding. */
async function verifyNative(t: Extract<Target, { kind: "native" }>) {
  const directory = await realpath(t.dataDirectory);
  requireD1(
    directory === path.join(await realpath(tmpdir()), `mp-d1-${t.nonce}`),
    "D1_NATIVE_DIRECTORY_MISMATCH",
  );
  requireD1(
    (await readBoundedFile(path.join(directory, "MP_D1_DISPOSABLE"), 256)).trim() === t.nonce,
    "D1_NATIVE_NONCE_MISMATCH",
  );
  requireD1(
    (await readBoundedFile(path.join(directory, "PG_VERSION"), 16)).trim() === "16",
    "D1_SERVER_VERSION",
  );
  const lines = (await readBoundedFile(path.join(directory, "postmaster.pid"), 4096))
    .trim()
    .split(/\r?\n/);
  requireD1(
    Number(lines[0]) === t.pid &&
      (await realpath(lines[1])) === directory &&
      Number(lines[3]) === t.port,
    "D1_NATIVE_PID_MISMATCH",
  );
  const binary = await realpath(t.postgresBinary);
  const hba = (await readBoundedFile(path.join(directory, "pg_hba.conf"), 65_536))
    .split(/\r?\n/)
    .map((l) => l.split("#")[0].trim())
    .filter(Boolean);
  requireD1(
    hba.length > 0 &&
      hba.every((l) => {
        const c = l.split(/\s+/);
        return (
          (c[0] === "local" && c.at(-1) === "reject") ||
          (c[0] === "host" &&
            ["127.0.0.1/32", "::1/128"].includes(c[3]) &&
            c[4] === "scram-sha-256" &&
            c.length === 5)
        );
      }),
    "D1_NATIVE_HBA_UNVERIFIED",
  );
  const env = { ...toolEnvironment(), LANG: "C", LC_ALL: "C" };
  if (process.platform === "linux") {
    const uid = process.getuid?.();
    const [directoryStat, markerStat, processStat] = await Promise.all([
      lstat(t.dataDirectory),
      lstat(path.join(directory, "MP_D1_DISPOSABLE")),
      lstat(`/proc/${t.pid}`),
    ]);
    requireNativeOwnership({
      directoryOwned: uid !== undefined && directoryStat.uid === uid && directoryStat.isDirectory(),
      markerOwned: uid !== undefined && markerStat.uid === uid && markerStat.isFile(),
      processOwned: uid !== undefined && processStat.uid === uid,
      privateDirectory: (directoryStat.mode & 0o077) === 0 && (markerStat.mode & 0o077) === 0,
    });
    requireD1((await realpath(`/proc/${t.pid}/exe`)) === binary, "D1_NATIVE_BINARY_MISMATCH");
    // Match the actual listening socket inode to this postmaster's open descriptors.
    const { readdir, readlink } = await import("node:fs/promises");
    const descriptors = await readdir(`/proc/${t.pid}/fd`);
    requireD1(descriptors.length <= 64, "D1_NATIVE_DESCRIPTOR_LIMIT");
    const sockets = new Set(
      await Promise.all(
        descriptors.map(async (f) => {
          try {
            return await readlink(`/proc/${t.pid}/fd/${f}`);
          } catch {
            return "";
          }
        }),
      ),
    );
    const net = await readBoundedFile(`/proc/${t.pid}/net/tcp`, 65_536);
    requireD1(
      net.split("\n").some((line) => {
        const c = line.trim().split(/\s+/);
        return (
          c[1] === `0100007F:${t.port.toString(16).toUpperCase().padStart(4, "0")}` &&
          c[3] === "0A" &&
          sockets.has(`socket:[${c[9]}]`)
        );
      }),
      "D1_NATIVE_SOCKET_MISMATCH",
    );
  } else if (process.platform === "win32") {
    // Paths are data, decoded from base64; they never become PowerShell source.
    const encodedDirectory = Buffer.from(directory, "utf8").toString("base64");
    const script =
      "$ErrorActionPreference='Stop'; $me=[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value; " +
      `$dir=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encodedDirectory}')); ` +
      "function Owned($item) { $a=Get-Acl -LiteralPath $item; ($a.GetOwner([System.Security.Principal.SecurityIdentifier]).Value -eq $me) }; " +
      "function Private($item) { $a=Get-Acl -LiteralPath $item; $bad=@($a.GetAccessRules($true,$true,[System.Security.Principal.SecurityIdentifier]) | Where-Object { $_.AccessControlType -eq 'Allow' -and ($_.FileSystemRights.value__ -band 0xD0156) -ne 0 -and $_.IdentityReference.Value -notin @($me,'S-1-5-18','S-1-5-32-544') }); ($bad.Count -eq 0) }; " +
      "$p=Get-CimInstance Win32_Process -Filter ('ProcessId='+$args[0]); $owner=Invoke-CimMethod -InputObject $p -MethodName GetOwnerSid; $s=@(Get-NetTCPConnection -State Listen -LocalPort $args[1] | Where-Object { $_.OwningProcess -eq [int]$args[0] -and $_.LocalAddress -eq '127.0.0.1' }); " +
      "$marker=Join-Path $dir 'MP_D1_DISPOSABLE'; $reparse=([IO.File]::GetAttributes($dir) -band [IO.FileAttributes]::ReparsePoint) -ne 0 -or ([IO.File]::GetAttributes($marker) -band [IO.FileAttributes]::ReparsePoint) -ne 0; " +
      "[pscustomobject]@{exe=$p.ExecutablePath;count=$s.Count;directoryOwned=(Owned $dir);markerOwned=(Owned $marker);processOwned=($owner.ReturnValue -eq 0 -and $owner.Sid -eq $me);privateDirectory=(!$reparse -and (Private $dir) -and (Private $marker))}|ConvertTo-Json -Compress";
    const boundScript = script
      .replaceAll("$args[0]", String(t.pid))
      .replaceAll("$args[1]", String(t.port));
    const result = await execute(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-EncodedCommand",
        Buffer.from(boundScript, "utf16le").toString("base64"),
      ],
      { env, timeout: 3_000, windowsHide: true, maxBuffer: 4096 },
    );
    const info = JSON.parse(result.stdout) as { exe: string; count: number } & Parameters<
      typeof requireNativeOwnership
    >[0];
    requireNativeOwnership({
      directoryOwned: info.directoryOwned,
      markerOwned: info.markerOwned,
      processOwned: info.processOwned,
      privateDirectory: info.privateDirectory,
    });
    requireD1(
      info.count === 1 && (await realpath(info.exe)) === binary,
      "D1_NATIVE_SOCKET_MISMATCH",
    );
  } else throw new D1Error("D1_NATIVE_PLATFORM_UNVERIFIED");
  const control = path.join(
    path.dirname(binary),
    process.platform === "win32" ? "pg_controldata.exe" : "pg_controldata",
  );
  const data = await execute(control, [directory], {
    env,
    timeout: 3_000,
    windowsHide: true,
    maxBuffer: 16_384,
  });
  requireD1(
    data.stdout.match(/Database system identifier:\s+(\d+)/)?.[1] === t.systemIdentifier,
    "D1_NATIVE_SYSTEM_MISMATCH",
  );
}
export async function verifyTarget(
  input: unknown,
  a: Authorization,
  deadline = Date.now() + 45_000,
): Promise<Target> {
  authorize(a);
  const t = validateTarget(input);
  if (t.kind === "docker") {
    if (t.storage) {
      requireD1(a.group === "prepared", "D1_PERSISTENT_PREPARED_ONLY");
      requireCapacityApproval(
        await readBoundedFile(t.storage.capacity.approvalFile, 4096),
        t.storage,
        t.target.runId,
      );
      requireCreationReceipt(
        await readBoundedFile(t.storage.creationReceiptFile, 16_384),
        t.storage,
        t.target,
      );
      await inspectPersistentTarget(
        t.target,
        t.storage,
        0,
        Math.min(deadline, Date.now() + 35_000),
      );
    } else {
      await inspectTarget(t.target);
      const info = parseDockerJson<Parameters<typeof requireDockerStorage>[0][]>(
        await localDocker(t.target.dockerEndpoint).run("inspect", [
          "inspect",
          t.target.containerId,
        ]),
        "inspect",
      );
      requireD1(info.length === 1, "D1_DOCKER_STORAGE_UNVERIFIED");
      requireDockerStorage(info[0]);
    }
    const controlArgs = [
      "exec",
      t.target.containerId,
      "env",
      "LC_ALL=C",
      "pg_controldata",
      "/var/lib/postgresql/data",
    ];
    const control = t.storage
      ? await boundedNative({
          file: "docker",
          args: ["--host", t.target.dockerEndpoint, ...controlArgs],
          deadline,
          maxBytes: 16_384,
        })
      : await localDocker(t.target.dockerEndpoint).run("version", controlArgs);
    const system = control.match(/Database system identifier:\s+(\d{10,20})/)?.[1];
    requireD1(system, "D1_DOCKER_SYSTEM_UNVERIFIED");
    requireD1(!t.storage || system === t.storage.systemIdentifier, "D1_PERSISTENT_SYSTEM_MISMATCH");
    verifiedSystemIdentifiers.set(t, system);
  } else await verifyNative(t);
  if (t.kind === "native") verifiedSystemIdentifiers.set(t, t.systemIdentifier);
  if (t.kind === "docker") {
    Object.freeze(t.target);
    if (t.storage) {
      Object.freeze(t.storage.capacity);
      Object.freeze(t.storage);
    }
  }
  Object.freeze(t);
  verifiedTargets.add(t);
  return t;
}
export function baseConfig(t: Target): pg.ClientConfig {
  const v = t.kind === "docker" ? t.target : t;
  return {
    host: "127.0.0.1",
    port: v.port,
    user: v.user,
    password: v.password,
    database: v.database,
    ssl: false,
    connectionTimeoutMillis: 500,
    statement_timeout: 500,
    lock_timeout: 500,
    idle_in_transaction_session_timeout: 1_000,
    application_name: "mp-d1-fixture",
    options: "",
    client_encoding: "UTF8",
    pipeline: false,
  };
}
export function boundedJson(value: unknown, cap: number) {
  const json = JSON.stringify(value);
  requireD1(typeof json === "string" && Buffer.byteLength(json) <= cap, "D1_BYTE_LIMIT");
  return json;
}
export function participants(ids: readonly number[]) {
  requireD1(
    ids.length >= 1 &&
      ids.length <= 3 &&
      new Set(ids).size === ids.length &&
      ids.every((i) => Number.isInteger(i) && i >= 1 && i <= 3),
    "D1_PARTICIPANTS",
  );
  return [...ids].sort((a, b) => a - b);
}
export function latch() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}
export async function within<T>(
  pending: Promise<T>,
  ms: number,
  onTimeout: () => void = () => {},
  now: () => number = () => performance.now(),
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = now() + Math.max(0, ms);
  let expired = false;
  const expire = () => {
    if (!expired) {
      expired = true;
      try {
        onTimeout();
      } catch {
        /* Still uncertain. */
      }
    }
    return new D1Error("D1_DEADLINE");
  };
  try {
    if (!Number.isFinite(ms) || ms <= 0) {
      void pending.catch(() => {});
      throw expire();
    }
    const result = await Promise.race([
      pending,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => {
            reject(expire());
          },
          Math.max(0, ms),
        );
      }),
    ]);
    if (now() >= deadline) throw expire();
    return result;
  } catch (error) {
    if (now() >= deadline) throw expire();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
export type Trace = {
  id: string;
  outcome: "delegated" | "acknowledged" | "rejected" | "unknown";
  ms: number;
  sqlState?: string;
};
export class Ledger {
  readonly trace: Trace[] = [];
  attempts = 0;
  stopped = false;
  setupMs = 0;
  cleanupMs = 0;
  processingMs = 0;
  ordinaryMs = 0;
  terminalMs = 0;
  attempted = 0;
  denied = 0;
  readonly start: number;
  private processingDepth = 0;
  constructor(
    readonly reserved: number,
    readonly reservedAttempts: number,
    private readonly now = () => performance.now(),
  ) {
    requireD1(
      Number.isInteger(reserved) &&
        reserved >= 1 &&
        reserved <= LIMITS.sql &&
        Number.isInteger(reservedAttempts) &&
        reservedAttempts >= 1 &&
        reservedAttempts <= LIMITS.attempts,
      "D1_PLAN_LIMIT",
    );
    this.start = now();
  }
  check() {
    requireD1(
      !this.stopped &&
        this.now() - this.start < LIMITS.run &&
        this.processingMs < LIMITS.processing &&
        this.ordinaryMs + this.setupMs < LIMITS.ordinary &&
        this.terminalMs < LIMITS.terminal,
      "D1_ADMISSION_CLOSED",
    );
  }
  attempt() {
    this.check();
    requireD1(
      this.attempts < this.reservedAttempts && this.attempts < LIMITS.attempts,
      "D1_ATTEMPT_LIMIT",
    );
    this.attempts++;
  }
  dispatch(id: string) {
    this.attempted++;
    try {
      this.check();
      requireD1(
        this.trace.length < this.reserved && this.trace.length < LIMITS.sql,
        "D1_SQL_LIMIT",
      );
    } catch (error) {
      this.denied++;
      throw error;
    }
    const entry: Trace = { id, outcome: "delegated", ms: 0 };
    this.trace.push(entry);
    return entry;
  }
  processing<T>(body: () => T): T {
    this.check();
    const start = this.now();
    const outer = this.processingDepth++ === 0;
    try {
      return body();
    } finally {
      this.processingDepth--;
      if (outer) this.processingMs += this.now() - start;
      if (this.processingMs >= LIMITS.processing) this.stopped = true;
    }
  }
  cleanupRemaining() {
    return Math.max(
      0,
      Math.min(
        LIMITS.setupCleanup - this.setupMs - this.cleanupMs,
        LIMITS.run - (this.now() - this.start),
      ),
    );
  }
  snapshot() {
    return {
      reserved: this.reserved,
      attempts: this.attempts,
      attempted: this.attempted,
      denied: this.denied,
      delegated: this.trace.length,
      acknowledged: this.trace.filter((t) => t.outcome === "acknowledged").length,
      rejected: this.trace.filter((t) => t.outcome === "rejected").length,
      unresolved: this.trace.filter((t) => t.outcome === "unknown" || t.outcome === "delegated")
        .length,
      setupMs: this.setupMs,
      cleanupMs: this.cleanupMs,
      processingMs: this.processingMs,
      ordinaryMs: this.ordinaryMs,
      terminalMs: this.terminalMs,
    };
  }
}
export function serverCode(error: unknown) {
  return error instanceof pg.DatabaseError &&
    error.name === "error" &&
    typeof error.severity === "string" &&
    /^[0-9A-Z]{5}$/.test(error.code ?? "")
    ? error.code
    : undefined;
}

type Roles = { owner: string; admission: string; worker: string };
/** Each array item is one fixture dispatch, never runtime semicolon batching. */
export function fixtureSql(r: Roles): readonly string[] {
  for (const [kind, name] of Object.entries(r))
    requireD1(new RegExp(`^mp_d1_${kind}_[0-9a-f]{12}$`).test(name), "D1_ROLE_NAME");
  requireD1(new Set(Object.values(r)).size === 3, "D1_ROLE_NAME");
  const owner = pg.escapeIdentifier(r.owner),
    admission = pg.escapeIdentifier(r.admission),
    worker = pg.escapeIdentifier(r.worker);
  const auth = `PERFORM /*mp_d1:admission.identity*/ 1 WHERE session_user = '${r.admission}' AND EXISTS (SELECT 1 FROM pg_catalog.pg_locks WHERE pid=pg_backend_pid() AND locktype='advisory' AND classid=1297106766::oid AND objid=1::oid AND objsubid=2 AND granted); IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='D1_ADMISSION_ROLE'; END IF;`;
  const context = `open_xid=pg_current_xact_id() AND generation=(current_setting('mp_d1.context',true)::jsonb->>'generation')::bigint AND run_id=(current_setting('mp_d1.context',true)::jsonb->>'run')::uuid AND secret=decode(current_setting('mp_d1.context',true)::jsonb->>'secret','hex') AND expires_at>clock_timestamp()`;
  const fn = (name: string, args: string, returns: string, body: string) =>
    `CREATE FUNCTION mp_d1.${name}(${args}) RETURNS ${returns} LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,mp_d1,pg_temp AS $d1$ ${body} $d1$`;
  return [
    `CREATE SCHEMA mp_d1 AUTHORIZATION ${owner}`,
    `SET ROLE ${owner}`,
    `CREATE TABLE mp_d1.execution_control (
      scope text PRIMARY KEY CHECK(scope='metadata-execution-v1'), version smallint NOT NULL CHECK(version=1),
      generation bigint NOT NULL CHECK(generation>=0), revision bigint NOT NULL CHECK(revision>=0),
      run_id uuid, profile text CHECK(profile IN ('ACQUIRE','RECOVER','HOLD')), secret bytea CHECK(octet_length(secret)=32),
      admitted_at timestamptz, expires_at timestamptz, intent_id uuid, origin_run uuid,
      status text NOT NULL CHECK(status IN ('CLOSED','INTENT','CLAIMED','OBSERVED','RECOVERING')),
      manifest jsonb NOT NULL DEFAULT '{}' CHECK(octet_length(manifest::text)<=4096),
      checkpoint jsonb NOT NULL DEFAULT '{}' CHECK(octet_length(checkpoint::text)<=2048),
      phase_context jsonb NOT NULL DEFAULT '{}' CHECK(octet_length(phase_context::text)<=1024),
      open_phase text CHECK(open_phase IN ('C','O','F','R','H')), open_xid xid8, last_xid xid8,
      statements integer NOT NULL DEFAULT 0 CHECK(statements BETWEEN 0 AND 6),
      affected integer NOT NULL DEFAULT 0 CHECK(affected BETWEEN 0 AND 6), touched integer[] NOT NULL DEFAULT '{}',
      CHECK(cardinality(touched)<=3), CHECK((open_phase IS NULL)=(open_xid IS NULL)),
      CHECK((generation=0 AND revision=0 AND status='CLOSED' AND run_id IS NULL AND secret IS NULL AND profile IS NULL AND intent_id IS NULL)
        OR (generation>0 AND run_id IS NOT NULL AND profile IS NOT NULL AND secret IS NOT NULL AND intent_id IS NOT NULL AND origin_run IS NOT NULL AND admitted_at IS NOT NULL AND expires_at IS NOT NULL)),
      CHECK(expires_at IS NULL OR expires_at<=admitted_at+interval '210 seconds'))`,
    `INSERT INTO mp_d1.execution_control(scope,version,generation,revision,status) VALUES ('metadata-execution-v1',1,0,0,'CLOSED')`,
    `CREATE TABLE mp_d1.probe (
      participant integer NOT NULL CHECK(participant BETWEEN 1 AND 4), ordinal integer NOT NULL CHECK(ordinal BETWEEN 0 AND 3),
      chain_id integer NOT NULL CHECK(chain_id=4663), token_address text NOT NULL CHECK(token_address ~ '^0x[0-9a-f]{40}$' AND token_address<>'0x0000000000000000000000000000000000000000'),
      value integer NOT NULL DEFAULT 0, generation bigint NOT NULL CHECK(generation>=0), revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0),
      producer uuid NOT NULL, payload text NOT NULL DEFAULT '' CHECK(octet_length(payload)<=1024), PRIMARY KEY(participant,ordinal))`,
    fn(
      "admission_read",
      "",
      "jsonb",
      `DECLARE c mp_d1.execution_control; BEGIN ${auth}
      SELECT /*mp_d1:admission.lock*/ * INTO STRICT c FROM mp_d1.execution_control WHERE scope='metadata-execution-v1' FOR UPDATE;
      PERFORM /*mp_d1:admission.context*/ set_config('mp_d1.admission',pg_current_xact_id()::text,true) WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_prepared_xacts);
      IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='D1_UNEXPECTED_PREPARED_WORK'; END IF;
      RETURN jsonb_build_object('generation',c.generation::text,'revision',c.revision::text,'intent',c.intent_id,'origin',c.origin_run,'status',c.status,'checkpoint',c.checkpoint,'manifest',c.manifest); END;`,
    ),
    fn(
      "rotate",
      "p_revision bigint,p_run uuid,p_secret bytea,p_profile text,p_intent uuid,p_ids integer[]",
      "jsonb",
      `DECLARE c mp_d1.execution_control; BEGIN ${auth}
      IF current_setting('transaction_isolation')<>'serializable' OR current_setting('mp_d1.admission',true) IS DISTINCT FROM pg_current_xact_id()::text OR p_secret IS NULL OR octet_length(p_secret)<>32 OR p_profile IS NULL OR p_profile NOT IN ('ACQUIRE','RECOVER','HOLD') OR p_run IS NULL OR p_intent IS NULL OR cardinality(p_ids) NOT BETWEEN 1 AND 3 OR p_ids IS NULL THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='D1_ADMISSION_INPUT'; END IF;
      PERFORM /*mp_d1:admission.input*/ 1 WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_prepared_xacts) AND NOT EXISTS (SELECT 1 FROM unnest(p_ids) n WHERE n NOT BETWEEN 1 AND 3 OR n IS NULL) AND (SELECT count(DISTINCT n) FROM unnest(p_ids) n)=cardinality(p_ids);
      IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='D1_ADMISSION_INPUT'; END IF;
      UPDATE /*mp_d1:admission.rotate*/ mp_d1.execution_control SET generation=generation+1,revision=revision+1,run_id=p_run,secret=p_secret,profile=p_profile,admitted_at=clock_timestamp(),expires_at=clock_timestamp()+interval '209 seconds',
        intent_id=CASE WHEN status='CLOSED' THEN p_intent ELSE intent_id END, origin_run=CASE WHEN status='CLOSED' THEN p_run ELSE origin_run END,
        manifest=CASE WHEN status='CLOSED' THEN jsonb_build_object('requested',p_ids) ELSE manifest END,
        checkpoint=CASE WHEN status='CLOSED' THEN '{}'::jsonb ELSE checkpoint END,
        status=CASE WHEN status='CLOSED' THEN 'INTENT' ELSE 'RECOVERING' END
        WHERE scope='metadata-execution-v1' AND version=1 AND revision=p_revision AND generation<9223372036854775743 AND revision<9223372036854775743 AND open_xid IS NULL AND (status='CLOSED' OR p_profile='RECOVER') RETURNING * INTO c;
      IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='D1_ADMISSION_DENIED'; END IF;
      RETURN jsonb_build_object('generation',c.generation::text,'revision',c.revision::text,'intent',c.intent_id,'origin',c.origin_run,'status',c.status,'checkpoint',c.checkpoint,'manifest',c.manifest); END;`,
    ),
    fn(
      "setup_guard",
      "p_generation bigint,p_run uuid,p_secret bytea,p_profile text,p_phase text,p_intent uuid",
      "bigint",
      `DECLARE n bigint; BEGIN
      PERFORM /*mp_d1:guard.timeouts*/ set_config('statement_timeout','500ms',true),set_config('lock_timeout','500ms',true),set_config('idle_in_transaction_session_timeout','1000ms',true);
      IF session_user<>'${r.worker}' OR current_setting('transaction_isolation')<>'serializable' OR pg_is_in_recovery() OR current_setting('synchronous_commit')<>'on' OR current_setting('fsync')<>'on' OR current_setting('full_page_writes')<>'on' THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='D1_WORKER_IDENTITY'; END IF;
      UPDATE /*mp_d1:guard.open*/ mp_d1.execution_control SET revision=revision+1,open_phase=p_phase,open_xid=pg_current_xact_id(),statements=0,affected=0,touched='{}',phase_context=jsonb_build_object('phase',p_phase)
        WHERE scope='metadata-execution-v1' AND version=1 AND status<>'CLOSED' AND generation=p_generation AND run_id=p_run AND secret=p_secret AND profile=p_profile AND intent_id=p_intent AND expires_at>clock_timestamp() AND open_xid IS NULL AND last_xid IS DISTINCT FROM pg_current_xact_id() AND revision<9223372036854775807
        AND ((p_profile='ACQUIRE' AND ((p_phase='C' AND status='INTENT') OR (p_phase='O' AND status='CLAIMED') OR (p_phase='F' AND status='OBSERVED') OR p_phase='H')) OR (p_profile='RECOVER' AND ((p_phase='R' AND status='RECOVERING') OR (p_phase='F' AND status='OBSERVED') OR p_phase='H')) OR (p_profile='HOLD' AND p_phase='H')) RETURNING revision INTO n;
      IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='D1_STALE_AUTHORITY'; END IF;
      PERFORM /*mp_d1:guard.context*/ set_config('mp_d1.context',jsonb_build_object('generation',p_generation::text,'run',p_run,'secret',encode(p_secret,'hex'))::text,true);
      RETURN n; END;`,
    ),
    fn(
      "statement_guard",
      "",
      "trigger",
      `BEGIN
      IF session_user<>'${r.worker}' THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='D1_WORKER_IDENTITY'; END IF;
      UPDATE /*mp_d1:statement.touch*/ mp_d1.execution_control SET revision=revision+1,statements=statements+1 WHERE scope='metadata-execution-v1' AND ${context} AND statements<CASE WHEN open_phase IN ('C','O') THEN 6 ELSE 3 END;
      IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='D1_GUARD_DENIED'; END IF; RETURN NULL; END;`,
    ),
    fn(
      "row_guard",
      "",
      "trigger",
      `BEGIN
      IF TG_OP='UPDATE' AND (OLD.ordinal<>0 OR (NEW.participant,NEW.ordinal,NEW.chain_id,NEW.token_address,NEW.producer) IS DISTINCT FROM (OLD.participant,OLD.ordinal,OLD.chain_id,OLD.token_address,OLD.producer)) THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='D1_IMMUTABLE_PROBE'; END IF;
      IF NEW.participant>3 THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='D1_SCOPE_OVERFLOW'; END IF;
      RETURN NEW; END;`,
    ),
    fn(
      "track_row",
      "",
      "trigger",
      `BEGIN
      UPDATE /*mp_d1:row.track*/ mp_d1.execution_control SET revision=revision+1,affected=affected+1,touched=ARRAY(SELECT DISTINCT n FROM unnest(touched||NEW.participant) n ORDER BY n)
        WHERE scope='metadata-execution-v1' AND ${context} AND affected<CASE WHEN open_phase IN ('C','O') THEN 6 ELSE 3 END;
      IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='D1_TRACK_DENIED'; END IF; RETURN NULL; END;`,
    ),
    fn(
      "read_revision",
      "",
      "bigint",
      `DECLARE n bigint; BEGIN
      SELECT /*mp_d1:revision.read*/ revision INTO n FROM mp_d1.execution_control WHERE scope='metadata-execution-v1' AND ${context};
      IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='D1_REVISION_DENIED'; END IF; RETURN n; END;`,
    ),
    fn(
      "checkpoint",
      "p_revision bigint,p_ids integer[],p_affected integer",
      "bigint",
      `DECLARE n bigint; m jsonb; BEGIN
      IF session_user<>'${r.worker}' OR p_ids IS NULL OR cardinality(p_ids) NOT BETWEEN 1 AND 3 OR p_affected IS NULL OR p_affected NOT BETWEEN 0 AND 6 THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='D1_CHECKPOINT_INPUT'; END IF;
      PERFORM /*mp_d1:checkpoint.input*/ 1 WHERE (SELECT count(DISTINCT i) FROM unnest(p_ids) i)=cardinality(p_ids);
      IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='D1_CHECKPOINT_INPUT'; END IF;
      SELECT /*mp_d1:checkpoint.identities*/ jsonb_agg(jsonb_build_object('id',participant,'chain',chain_id,'address',token_address) ORDER BY participant) INTO m FROM mp_d1.probe WHERE ordinal=0 AND participant=ANY(p_ids)
        AND EXISTS (SELECT 1 FROM mp_d1.execution_control c WHERE c.scope='metadata-execution-v1' AND
          CASE WHEN c.manifest ? 'participants' THEN
            ARRAY(SELECT (member->>'id')::int FROM jsonb_array_elements(c.manifest->'participants') member ORDER BY (member->>'id')::int)=ARRAY(SELECT id FROM unnest(p_ids) id ORDER BY id)
          ELSE ARRAY(SELECT member::int FROM jsonb_array_elements_text(c.manifest->'requested') member) <@ p_ids END);
      IF jsonb_array_length(m) IS DISTINCT FROM cardinality(p_ids) THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='D1_MANIFEST_INCOMPLETE'; END IF;
      UPDATE /*mp_d1:checkpoint.close*/ mp_d1.execution_control SET revision=revision+1,manifest=jsonb_build_object('participants',m),checkpoint=jsonb_build_object('phase',open_phase,'xid',open_xid::text,'intent',intent_id,'affected',affected),last_xid=open_xid,open_xid=NULL,open_phase=NULL,phase_context='{}',status=CASE open_phase WHEN 'C' THEN 'CLAIMED' WHEN 'O' THEN 'OBSERVED' ELSE 'CLOSED' END
        WHERE scope='metadata-execution-v1' AND ${context} AND revision=p_revision AND affected=p_affected AND touched<@p_ids AND (p_affected=0 OR touched @> p_ids) RETURNING revision INTO n;
      IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='D1_CHECKPOINT_DENIED'; END IF; RETURN n; END;`,
    ),
    // An active capability holder is still trusted for phase composition and
    // durability settings. A constraint forced IMMEDIATE cannot check a later
    // synchronous_commit change; no malicious-current-holder durability claim.
    fn(
      "completion",
      "",
      "trigger",
      `DECLARE c mp_d1.execution_control; BEGIN
      SELECT /*mp_d1:completion.read*/ * INTO STRICT c FROM mp_d1.execution_control WHERE scope='metadata-execution-v1';
      IF current_setting('synchronous_commit')<>'on' THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='D1_DURABILITY'; END IF;
      IF c.open_xid IS NOT NULL OR c.last_xid IS DISTINCT FROM NEW.open_xid OR c.checkpoint->>'xid' IS DISTINCT FROM NEW.open_xid::text THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='D1_CHECKPOINT_REQUIRED'; END IF; RETURN NULL; END;`,
    ),
    `CREATE TRIGGER probe_statement BEFORE INSERT OR UPDATE ON mp_d1.probe FOR EACH STATEMENT EXECUTE FUNCTION mp_d1.statement_guard()`,
    `CREATE TRIGGER probe_row BEFORE INSERT OR UPDATE ON mp_d1.probe FOR EACH ROW EXECUTE FUNCTION mp_d1.row_guard()`,
    `CREATE TRIGGER probe_track AFTER INSERT OR UPDATE ON mp_d1.probe FOR EACH ROW EXECUTE FUNCTION mp_d1.track_row()`,
    `CREATE CONSTRAINT TRIGGER phase_completion AFTER UPDATE ON mp_d1.execution_control DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (OLD.open_xid IS NULL AND NEW.open_xid IS NOT NULL) EXECUTE FUNCTION mp_d1.completion()`,
    `REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mp_d1 FROM PUBLIC`,
    `REVOKE ALL ON ALL TABLES IN SCHEMA mp_d1 FROM PUBLIC`,
    `GRANT USAGE ON SCHEMA mp_d1 TO ${admission},${worker}`,
    `GRANT EXECUTE ON FUNCTION mp_d1.admission_read(),mp_d1.rotate(bigint,uuid,bytea,text,uuid,integer[]) TO ${admission}`,
    `GRANT EXECUTE ON FUNCTION mp_d1.setup_guard(bigint,uuid,bytea,text,text,uuid),mp_d1.read_revision(),mp_d1.checkpoint(bigint,integer[],integer) TO ${worker}`,
    `GRANT SELECT,INSERT,UPDATE ON mp_d1.probe TO ${worker}`,
    `RESET ROLE`,
  ];
}

export type Authority = {
  generation: string;
  revision: string;
  intent: string;
  origin: string;
  status: string;
  checkpoint: unknown;
  manifest: unknown;
};
export type Capability = Authority & { run: string; secret: string; profile: Profile };
export type InternalRow = {
  queryid: string;
  roleid: string;
  toplevel: boolean;
  calls: string;
  rows: string;
  total_exec_time: number;
  wal_bytes: string;
  operation: string;
};
export type InternalSnapshot = {
  rows: readonly InternalRow[];
  reset: string;
  dealloc: string;
};
export type InternalScope = Readonly<{
  database: string;
  owner: string;
  admission: string;
  worker: string;
  observer: string;
}>;
export type CapturedInternalSnapshot = InternalSnapshot & { scope: InternalScope };
const phaseWork = {
  "guard.timeouts": 1n,
  "guard.open": 1n,
  "guard.context": 1n,
  "revision.read": 1n,
  "checkpoint.identities": 1n,
  "checkpoint.input": 1n,
  "checkpoint.close": 1n,
  "completion.read": 1n,
};
export const INTERNAL_PLANS = Object.freeze({
  claim: Object.freeze({
    ...phaseWork,
    "admission.identity": 2n,
    "admission.lock": 1n,
    "admission.context": 1n,
    "admission.input": 1n,
    "admission.rotate": 1n,
    "statement.touch": 3n,
    "row.track": 3n,
  }),
  observation: Object.freeze({ ...phaseWork, "statement.touch": 6n, "row.track": 6n }),
});
export function internalDelta(before: InternalSnapshot, after: InternalSnapshot): InternalRow[] {
  requireD1(
    typeof before.reset === "string" &&
      before.reset.length > 0 &&
      before.reset === after.reset &&
      /^\d+$/.test(before.dealloc) &&
      before.dealloc === after.dealloc,
    "D1_INCONCLUSIVE_INTERNAL_RESET_OR_EVICTION",
  );
  for (const rows of [before.rows, after.rows]) requireInternalRows(rows);
  const previous = new Map(before.rows.map((r) => [internalKey(r), r]));
  const remaining = new Set(after.rows.map(internalKey));
  requireD1(
    before.rows.every((r) => remaining.has(internalKey(r))),
    "D1_INCONCLUSIVE_INTERNAL_EVICTION",
  );
  return after.rows
    .map((r) => {
      const p = previous.get(internalKey(r));
      requireD1(!p || p.operation === r.operation, "D1_INTERNAL_IDENTITY");
      const subtract = (field: "calls" | "rows" | "wal_bytes") => {
        const n = BigInt(r[field]) - BigInt(p?.[field] ?? "0");
        requireD1(n >= 0n, "D1_INCONCLUSIVE_INTERNAL_RESET");
        return n.toString();
      };
      requireD1(r.total_exec_time >= (p?.total_exec_time ?? 0), "D1_INCONCLUSIVE_INTERNAL_RESET");
      const delta = {
        ...r,
        calls: subtract("calls"),
        rows: subtract("rows"),
        wal_bytes: subtract("wal_bytes"),
        total_exec_time: r.total_exec_time - (p?.total_exec_time ?? 0),
      };
      requireD1(
        delta.calls !== "0" ||
          (delta.rows === "0" && delta.wal_bytes === "0" && delta.total_exec_time === 0),
        "D1_INTERNAL_COUNTER_WITHOUT_CALLS",
      );
      return delta;
    })
    .filter((r) => BigInt(r.calls) > 0n);
}
const internalKey = (r: InternalRow) => `${r.roleid}:${r.queryid}:${r.toplevel}`;
function requireInternalRows(rows: unknown): asserts rows is InternalRow[] {
  requireD1(
    Array.isArray(rows) &&
      rows.length <= 128 &&
      rows.every((r) => r && typeof r === "object") &&
      new Set(rows.map(internalKey)).size === rows.length,
    "D1_INTERNAL_IDENTITY",
  );
  for (const r of rows)
    requireD1(
      typeof r.queryid === "string" &&
        /^-?\d{1,20}$/.test(r.queryid) &&
        r.queryid !== "0" &&
        typeof r.roleid === "string" &&
        /^\d{1,10}$/.test(r.roleid) &&
        typeof r.toplevel === "boolean" &&
        typeof r.operation === "string" &&
        /^[a-z.]{1,64}$/.test(r.operation) &&
        [r.calls, r.rows, r.wal_bytes].every(
          (v) => typeof v === "string" && /^\d{1,30}$/.test(v),
        ) &&
        Number.isFinite(r.total_exec_time) &&
        r.total_exec_time >= 0,
      "D1_INTERNAL_COUNTER_INVALID",
    );
}

function requireInternalScope(snapshot: CapturedInternalSnapshot) {
  const s = snapshot.scope;
  requireD1(
    s &&
      [s.database, s.owner, s.admission, s.worker, s.observer].every(
        (v) => typeof v === "string" && /^[1-9]\d{0,9}$/.test(v),
      ) &&
      new Set([s.owner, s.admission, s.worker, s.observer]).size === 4,
    "D1_INTERNAL_SCOPE",
  );
  requireD1(
    typeof snapshot.reset === "string" &&
      /^[0-9 .:+-]{1,64}$/.test(snapshot.reset) &&
      typeof snapshot.dealloc === "string" &&
      /^\d{1,30}$/.test(snapshot.dealloc),
    "D1_INTERNAL_EPOCH",
  );
  internalDelta(snapshot, snapshot);
  requireD1(
    snapshot.rows.every(
      (r) => r.operation === "unclassified" || Object.hasOwn(INTERNAL_PLANS.claim, r.operation),
    ),
    "D1_INTERNAL_OPERATION",
  );
}

function projectInternalRow({
  queryid,
  roleid,
  toplevel,
  calls,
  rows,
  total_exec_time,
  wal_bytes,
  operation,
}: InternalRow): InternalRow {
  return { queryid, roleid, toplevel, calls, rows, total_exec_time, wal_bytes, operation };
}

// Exactly three existing observer dispatches. No SQL text or parameter values leave this reader.
export async function readInternalSnapshot(
  query: (
    sql: string,
    values: unknown[],
    id: string,
  ) => Promise<{ rowCount: number | null; rows: Record<string, unknown>[] }>,
  roles: Roles,
): Promise<CapturedInternalSnapshot> {
  const support = await query(
    `SELECT EXISTS(SELECT 1 FROM pg_extension WHERE extname='pg_stat_statements') AS installed,current_setting('pg_stat_statements.track',true) AS tracking,current_setting('pg_stat_statements.track_utility',true) AS utilities,current_setting('compute_query_id') AS query_id,stats_reset::text AS reset,dealloc::text,
    (SELECT oid::text FROM pg_database WHERE datname=current_database()) AS database,
    (SELECT oid::text FROM pg_roles WHERE rolname=$1) AS owner,
    (SELECT oid::text FROM pg_roles WHERE rolname=$2) AS admission,
    (SELECT oid::text FROM pg_roles WHERE rolname=$3) AS worker,
    current_user::regrole::oid::text AS observer FROM public.pg_stat_statements_info`,
    [roles.owner, roles.admission, roles.worker],
    "internal.support",
  );
  requireD1(support.rowCount === 1 && support.rows.length === 1, "D1_INTERNAL_INCOMPLETE");
  const s = support.rows[0];
  requireD1(
    s &&
      s.installed === true &&
      s.tracking === "all" &&
      s.utilities === "off" &&
      s.query_id === "on",
    "D1_INCONCLUSIVE_INTERNAL_VISIBILITY",
  );
  const result = await query(
    `SELECT queryid::text,userid::text AS roleid,toplevel,calls::text,rows::text,total_exec_time,wal_bytes::text,
    CASE WHEN regexp_count(query, '/\\*mp_d1:')=1 THEN coalesce(substring(query FROM '/\\*mp_d1:([a-z.]+)\\*/'),'unclassified') ELSE 'unclassified' END AS operation
    FROM public.pg_stat_statements WHERE dbid=(SELECT oid FROM pg_database WHERE datname=current_database()) ORDER BY userid,queryid,toplevel LIMIT 129`,
    [],
    "internal.snapshot",
  );
  requireD1(result.rowCount === result.rows.length, "D1_INTERNAL_INCOMPLETE");
  requireD1(result.rows.length <= 128, "D1_INTERNAL_ROW_LIMIT");
  const epoch = await query(
    "SELECT stats_reset::text AS reset,dealloc::text FROM public.pg_stat_statements_info",
    [],
    "internal.epoch",
  );
  requireD1(
    epoch.rowCount === 1 && epoch.rows.length === 1 && epoch.rows[0],
    "D1_INTERNAL_INCOMPLETE",
  );
  const e = epoch.rows[0];
  requireD1(
    e.reset === s.reset && e.dealloc === s.dealloc,
    "D1_INCONCLUSIVE_INTERNAL_RESET_OR_EVICTION",
  );
  const oid = (value: unknown) => {
    requireD1(typeof value === "string" && /^[1-9]\d{0,9}$/.test(value), "D1_INTERNAL_SCOPE");
    return value;
  };
  requireD1(typeof e.reset === "string" && typeof e.dealloc === "string", "D1_INTERNAL_EPOCH");
  requireInternalRows(result.rows);
  const captured: CapturedInternalSnapshot = {
    scope: {
      database: oid(s.database),
      owner: oid(s.owner),
      admission: oid(s.admission),
      worker: oid(s.worker),
      observer: oid(s.observer),
    },
    rows: result.rows.map(projectInternalRow),
    reset: e.reset,
    dealloc: e.dealloc,
  };
  requireInternalScope(captured);
  boundedJson(captured, 65_536);
  return captured;
}

export function reconcileInternal(
  before: CapturedInternalSnapshot,
  after: CapturedInternalSnapshot,
  plan: keyof typeof INTERNAL_PLANS,
) {
  requireInternalScope(before);
  requireInternalScope(after);
  requireD1(
    Object.keys(before.scope).every(
      (k) => before.scope[k as keyof InternalScope] === after.scope[k as keyof InternalScope],
    ),
    "D1_INTERNAL_SCOPE_CHANGED",
  );
  const queryOperations = new Map<string, string>();
  const operationQueries = new Map<string, string>();
  for (const r of [...before.rows, ...after.rows]) {
    if (r.operation === "unclassified") continue;
    requireD1(r.roleid === after.scope.owner, "D1_INTERNAL_ROLE");
    requireD1(
      !queryOperations.has(r.queryid) || queryOperations.get(r.queryid) === r.operation,
      "D1_INTERNAL_OPERATION_ALIAS",
    );
    requireD1(
      !operationQueries.has(r.operation) || operationQueries.get(r.operation) === r.queryid,
      `D1_INTERNAL_IDENTITY_${r.operation}`,
    );
    queryOperations.set(r.queryid, r.operation);
    operationQueries.set(r.operation, r.queryid);
  }
  const delta = internalDelta(before, after);
  const expected = INTERNAL_PLANS[plan];
  // SECURITY DEFINER work belongs to the private owner at either nesting flag.
  // Preserve the old rejection of ALL unclassified nested work, too.
  for (const r of delta) {
    requireD1(
      r.operation !== "unclassified" || (r.toplevel && r.roleid !== after.scope.owner),
      "D1_INTERNAL_UNCLASSIFIED",
    );
    requireD1(
      [after.scope.owner, after.scope.admission, after.scope.worker, after.scope.observer].includes(
        r.roleid,
      ),
      "D1_INTERNAL_ROLE",
    );
    if (r.operation !== "unclassified") {
      requireD1(r.roleid === after.scope.owner, "D1_INTERNAL_ROLE");
      requireD1(Object.hasOwn(expected, r.operation), "D1_INTERNAL_UNEXPECTED_OPERATION");
    }
  }
  const internal = delta.filter((r) => r.operation !== "unclassified");
  for (const [operation, count] of Object.entries(expected)) {
    const records = internal.filter((r) => r.operation === operation);
    // Comments are not query identity: never merge different query IDs into a count.
    requireD1(
      new Set(records.map((r) => r.queryid)).size === 1,
      `D1_INTERNAL_IDENTITY_${operation}`,
    );
    requireD1(
      records.reduce((sum, r) => sum + BigInt(r.calls), 0n) === count,
      `D1_INTERNAL_CALLS_${operation}`,
    );
  }
  return { delta, internal };
}

// Raw aggregate evidence, both flags, zero-delta baseline rows and epochs included.
// Fixed projections exclude query text, connection data and unexpected result fields.
export function internalEvidenceFrames(
  snapshot: CapturedInternalSnapshot,
  stage: "before" | "after" | "delta",
) {
  requireInternalScope(snapshot);
  const rows = snapshot.rows.map(projectInternalRow);
  const parts = Math.max(1, Math.ceil(rows.length / 8));
  return Array.from({ length: parts }, (_, part) => {
    const { database, owner, admission, worker, observer } = snapshot.scope;
    const frame = {
      stage,
      scope: { database, owner, admission, worker, observer },
      reset: snapshot.reset,
      dealloc: snapshot.dealloc,
      rowCount: rows.length,
      part,
      parts,
      rows: rows.slice(part * 8, (part + 1) * 8),
    };
    boundedJson(frame, 3500);
    return frame;
  });
}

export function reportInternal(
  id: string,
  before: CapturedInternalSnapshot,
  after: CapturedInternalSnapshot,
) {
  // Emit before reconciliation, including when a missing operation or epoch change rejects it.
  for (const [stage, snapshot] of [
    ["before", before],
    ["after", after],
  ] as const)
    for (const frame of internalEvidenceFrames(snapshot, stage)) report(id, frame);
  const delta = internalDelta(before, after);
  for (const frame of internalEvidenceFrames({ ...after, rows: delta }, "delta")) report(id, frame);
}
type FixtureEntry = {
  category: "fixture" | "observer" | "cleanup";
  id: string;
  outcome: "attempted" | "delegated" | "acknowledged" | "rejected" | "unknown" | "denied";
  delegated: boolean;
};
export class Connection {
  private busy = false;
  private ended = false;
  private closing?: Promise<void>;
  constructor(
    private readonly client: pg.Client,
    private readonly release: () => void,
  ) {}
  async query(id: string, sql: string, values: unknown[] = [], ms = 500, dispatch?: () => void) {
    requireD1(!this.busy && !this.ended, "D1_CONNECTION_BUSY_OR_CLOSED");
    requireD1(ms > 0, "D1_DEADLINE");
    this.busy = true;
    try {
      dispatch?.(); // Last synchronous boundary before the public pg delegation.
      return await within(this.client.query(sql, values), Math.min(500, ms), () => {
        void this.close().catch(() => {});
      });
    } catch (error) {
      const state = serverCode(error);
      if (state) throw new D1Error(`D1_SQL_${state}`, state);
      throw error instanceof D1Error ? error : new D1Error("D1_CONNECTION_UNKNOWN");
    } finally {
      this.busy = false;
    }
  }
  async close(ms = 500) {
    if (this.closing) return this.closing;
    this.ended = true;
    this.closing = Promise.resolve()
      .then(() => within(this.client.end(), ms))
      .then(() => {
        this.release();
      });
    return this.closing;
  }
}
// Admission requires an empty prepared-work census across the entire cluster,
// including other databases. Cleanup later uses only this fixture's database/GID.
export const TARGET_CENSUS_SQL =
  "SELECT count(*)::int AS n,(SELECT count(*)::int FROM pg_catalog.pg_database WHERE NOT datistemplate AND datname NOT IN ('postgres',$1)) AS databases,(SELECT count(*)::int FROM pg_catalog.pg_roles WHERE rolname !~ '^pg_' AND rolname<>$2) AS roles FROM pg_catalog.pg_prepared_xacts";
type TargetCensus = Readonly<{ n: number; databases: number; roles: number }>;
export async function readTargetCensus(
  query: (sql: string, values: unknown[]) => Promise<unknown>,
  database: string,
  user: string,
): Promise<TargetCensus> {
  // Query/permission failures propagate; no fallback, default zero or retry.
  const result = await query(TARGET_CENSUS_SQL, [database, user]);
  requireD1(result && typeof result === "object", "D1_TARGET_CENSUS_INCOMPLETE");
  const response = result as { rows?: unknown; rowCount?: unknown };
  requireD1(
    response.rowCount === 1 && Array.isArray(response.rows) && response.rows.length === 1,
    "D1_TARGET_CENSUS_INCOMPLETE",
  );
  const row = response.rows[0] as Record<string, unknown> | undefined;
  requireD1(row && typeof row === "object" && !Array.isArray(row), "D1_TARGET_CENSUS_INCOMPLETE");
  for (const field of ["n", "databases", "roles"])
    requireD1(
      typeof row[field] === "number" && Number.isSafeInteger(row[field]) && row[field] >= 0,
      "D1_TARGET_CENSUS_INCOMPLETE",
    );
  requireD1(row.n === 0, "D1_PREEXISTING_PREPARED_WORK");
  requireD1(row.databases === 0 && row.roles === 0, "D1_TARGET_NOT_PRISTINE");
  return Object.freeze({ n: row.n, databases: row.databases, roles: row.roles }) as TargetCensus;
}
// Runtime census deliberately has no pristine database/role predicates. LIMIT 2
// detects a violation of the one-prepared-transaction ceiling without unbounded data.
export const PREPARED_CENSUS_SQL =
  "SELECT gid,owner::text AS owner,database::text AS database,transaction::text AS xid,to_char(prepared AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') AS prepared_at FROM pg_catalog.pg_prepared_xacts ORDER BY gid LIMIT 2";
export type PreparedIdentity = Readonly<{
  gid: string;
  owner: string;
  database: string;
  xid: string;
  prepared_at: string;
}>;
function evidenceRows(input: unknown, max: number): Record<string, unknown>[] {
  requireD1(input && typeof input === "object", "D1_PREPARED_EVIDENCE_INCOMPLETE");
  const r = input as { rows?: unknown; rowCount?: unknown };
  requireD1(
    Array.isArray(r.rows) &&
      r.rowCount === r.rows.length &&
      r.rows.length <= max &&
      r.rows.every((row) => row && typeof row === "object" && !Array.isArray(row)),
    "D1_PREPARED_EVIDENCE_INCOMPLETE",
  );
  return r.rows as Record<string, unknown>[];
}
export function requirePreparedCensus(
  input: unknown,
  expected?: Omit<PreparedIdentity, "prepared_at"> & { prepared_at?: string },
): PreparedIdentity | undefined {
  const rows = evidenceRows(input, 1);
  if (!expected) {
    requireD1(rows.length === 0, "D1_UNEXPECTED_PREPARED_WORK");
    return;
  }
  requireD1(rows.length === 1, "D1_PREPARED_OWNERSHIP_UNKNOWN");
  const row = rows[0];
  requireD1(
    /^mp_d1_[0-9a-f]{32}$/.test(expected.gid) &&
      /^mp_d1_worker_[0-9a-f]{12}$/.test(expected.owner) &&
      /^mp_d1_[0-9a-f]{32}$/.test(expected.database) &&
      /^[1-9]\d{0,9}$/.test(expected.xid) &&
      BigInt(expected.xid) >= 3n &&
      BigInt(expected.xid) <= 4_294_967_295n &&
      ["gid", "owner", "database", "xid"].every(
        (key) => row[key] === expected[key as keyof typeof expected],
      ) &&
      typeof row.prepared_at === "string" &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(row.prepared_at) &&
      (expected.prepared_at === undefined || row.prepared_at === expected.prepared_at),
    "D1_PREPARED_OWNERSHIP_UNKNOWN",
  );
  return Object.freeze({
    gid: expected.gid,
    owner: expected.owner,
    database: expected.database,
    xid: expected.xid,
    prepared_at: row.prepared_at,
  });
}
export function requirePreparedCommand(input: unknown, command: "PREPARE" | "ROLLBACK") {
  const r = input as { rows?: unknown; rowCount?: unknown; command?: unknown } | null;
  requireD1(
    r &&
      Array.isArray(r.rows) &&
      r.rows.length === 0 &&
      r.rowCount === null &&
      r.command === command,
    "D1_PREPARED_RESOLUTION_UNACKNOWLEDGED",
  );
}
export async function rollbackPreparedOwned(
  owned: PreparedIdentity,
  census: () => Promise<unknown>,
  rollback: () => Promise<unknown>,
) {
  requirePreparedCensus(await census(), owned);
  requirePreparedCommand(await rollback(), "ROLLBACK");
  requirePreparedCensus(await census());
}
export function preparedBlockerObserved(input: unknown, owned: PreparedIdentity): boolean {
  const rows = evidenceRows(input, 1);
  requireD1(rows.length === 1, "D1_PREPARED_EVIDENCE_INCOMPLETE");
  const r = rows[0];
  requireD1(
    r.gid === owned.gid &&
      r.owner === owned.owner &&
      r.database === owned.database &&
      r.xid === owned.xid &&
      r.prepared_at === owned.prepared_at &&
      r.prepared_count === 1 &&
      typeof r.prepared_holder_count === "number" &&
      Number.isSafeInteger(r.prepared_holder_count) &&
      r.prepared_holder_count >= 0 &&
      (r.prepared_holder_count === 1
        ? typeof r.prepared_holder === "string" &&
          r.prepared_holder.length <= 32 &&
          /^(?:-1|[1-9]\d*)\/[1-9]\d*$/.test(r.prepared_holder)
        : r.prepared_holder === null) &&
      Array.isArray(r.blockers) &&
      r.blockers.every((pid) => Number.isSafeInteger(pid) && pid >= 0) &&
      ["backend_gone", "waiter", "prepared_xid_lock", "waiter_xid_lock", "control_lock"].every(
        (key) => typeof r[key] === "boolean",
      ),
    "D1_PREPARED_LOCK_EVIDENCE_INVALID",
  );
  return (
    r.prepared_holder_count === 1 &&
    r.backend_gone === true &&
    r.waiter === true &&
    r.prepared_xid_lock === true &&
    r.waiter_xid_lock === true &&
    r.control_lock === true &&
    r.blockers.length === 1 &&
    r.blockers[0] === 0
  );
}
export function requirePreparedDenial(evidence: {
  code: string;
  authorityIssued: boolean;
  backendGone: boolean;
  stateUnchanged: boolean;
  trace: readonly Trace[];
}) {
  const ids = ["I", "S.health", "S.begin", "S.isolation", "S.setup", "S.read"];
  requireD1(
    ["D1_SQL_55P03", "D1_SQL_57014"].includes(evidence.code) &&
      evidence.authorityIssued === false &&
      evidence.backendGone === true &&
      evidence.stateUnchanged === true &&
      evidence.trace.length === ids.length &&
      evidence.trace.every(
        (entry, n) =>
          entry.id === ids[n] &&
          entry.outcome === (n === ids.length - 1 ? "rejected" : "acknowledged"),
      ),
    "D1_INCONCLUSIVE_PREPARED_TAKEOVER",
  );
}
export function requirePreparedCleanup(input: unknown, final = false) {
  const rows = evidenceRows(input, 1);
  requireD1(
    rows.length === 1 &&
      (final ? ["backends", "prepared", "databases", "roles"] : ["backends", "prepared"]).every(
        (key) => rows[0][key] === 0,
      ),
    "D1_CLEANUP_UNCERTAIN",
  );
}
export function preparedControl(input: unknown) {
  requireD1(
    input && typeof input === "object" && !Array.isArray(input),
    "D1_PREPARED_CONTROL_INCOMPLETE",
  );
  const r = input as Record<string, unknown>;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  requireD1(
    ["generation", "revision"].every(
      (key) =>
        typeof r[key] === "string" &&
        /^[1-9]\d{0,18}$/.test(r[key] as string) &&
        BigInt(r[key] as string) <= 9_223_372_036_854_775_807n,
    ) &&
      ["intent_id", "origin_run"].every(
        (key) => typeof r[key] === "string" && uuid.test(r[key] as string),
      ) &&
      typeof r.status === "string" &&
      ["INTENT", "RECOVERING", "CLAIMED", "OBSERVED", "CLOSED"].includes(r.status) &&
      r.open_xid === null &&
      ["manifest", "checkpoint"].every(
        (key) => r[key] !== null && typeof r[key] === "object" && !Array.isArray(r[key]),
      ),
    "D1_PREPARED_CONTROL_INCOMPLETE",
  );
  boundedJson(r.manifest, 4096);
  boundedJson(r.checkpoint, 2048);
  return Object.freeze({
    generation: r.generation as string,
    revision: r.revision as string,
    intent_id: r.intent_id as string,
    origin_run: r.origin_run as string,
    status: r.status,
    manifest: structuredClone(r.manifest),
    checkpoint: structuredClone(r.checkpoint),
    open_xid: null,
  });
}
export function requirePreparedRecovery(
  before: ReturnType<typeof preparedControl>,
  after: ReturnType<typeof preparedControl>,
  previous: Capability,
  next: Capability,
) {
  // Credential comparisons produce a stable code; assertion diffs must never print secrets.
  requireD1(
    next &&
      previous &&
      next.generation === (BigInt(before.generation) + 1n).toString() &&
      next.revision === (BigInt(before.revision) + 1n).toString() &&
      next.generation === after.generation &&
      next.revision === after.revision &&
      next.intent === before.intent_id &&
      next.origin === before.origin_run &&
      after.intent_id === before.intent_id &&
      after.origin_run === before.origin_run &&
      next.profile === "RECOVER" &&
      next.status === "RECOVERING" &&
      after.status === "RECOVERING" &&
      typeof next.run === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(next.run) &&
      next.run !== previous.run &&
      typeof next.secret === "string" &&
      /^[0-9a-f]{64}$/.test(next.secret) &&
      next.secret !== previous.secret &&
      JSON.stringify(after.manifest) === JSON.stringify(before.manifest) &&
      JSON.stringify(after.checkpoint) === JSON.stringify(before.checkpoint) &&
      JSON.stringify(next.manifest) === JSON.stringify(after.manifest) &&
      JSON.stringify(next.checkpoint) === JSON.stringify(after.checkpoint),
    "D1_PREPARED_FRESH_AUTHORITY_INVALID",
  );
}
export class Fixture {
  readonly trace: FixtureEntry[] = [];
  readonly clients = new Set<Connection>();
  readonly database = `mp_d1_${randomUUID().replaceAll("-", "")}`;
  readonly roles: Roles;
  readonly workerPassword = randomBytes(24).toString("hex");
  private readonly admissionPassword = randomBytes(24).toString("hex");
  private admin?: Connection;
  private observer?: Connection;
  private initialCensus?: TargetCensus;
  private created = false;
  private rolesCreated: string[] = [];
  private ddlUncertain = false;
  private installStarted = false;
  private cleanupStarted = false;
  private closePromise?: Promise<void>;
  readonly gid = `mp_d1_${randomUUID().replaceAll("-", "")}`;
  private prepared = false;
  private preparedUncertain = false;
  private preparedAuditPending = false;
  private preparedProofPending = false;
  private preparedIdentity?: PreparedIdentity;
  private resolutionIdentity?: ResolutionAuditIdentity;
  private invocationDispatches = 0;
  private childReservations = 0;
  private childConnections = 0;
  private connectionAttempts = 0;
  private passwordRejections = 0;
  constructor(
    readonly target: Target,
    readonly authorization: Authorization,
    readonly started = performance.now(),
  ) {
    const suffix = randomBytes(6).toString("hex");
    this.roles = {
      owner: `mp_d1_owner_${suffix}`,
      admission: `mp_d1_admission_${suffix}`,
      worker: `mp_d1_worker_${suffix}`,
    };
  }
  get initialTargetCensus(): TargetCensus {
    requireD1(this.initialCensus, "D1_TARGET_CENSUS_UNESTABLISHED");
    return this.initialCensus;
  }
  async checkTargetCensus() {
    requireD1(this.admin, "D1_FIXTURE_NOT_INSTALLED");
    const config = baseConfig(this.target);
    return readTargetCensus(
      (sql, values) => this.sql("fixture", "target.prepared", sql, values, this.admin),
      config.database!,
      config.user!,
    );
  }
  private async connect(config: pg.ClientConfig, rejectPassword = false, requestMs = 500) {
    authorize(this.authorization);
    requireD1(verifiedTargets.has(this.target), "D1_TARGET_NOT_INDEPENDENTLY_VERIFIED");
    requireD1(
      !this.cleanupStarted && performance.now() - this.started < LIMITS.case,
      "D1_FIXTURE_CLOSED",
    );
    requireD1(
      this.clients.size + this.childConnections < LIMITS.connections,
      "D1_CONNECTION_LIMIT",
    );
    const c = new pg.Client(config);
    c.on("error", () => {});
    const connection = new Connection(c, () => this.clients.delete(connection));
    this.clients.add(connection);
    this.connectionAttempts++;
    try {
      await within(c.connect(), Math.min(500, requestMs), () => {
        void connection.close().catch(() => {});
      });
      requireD1(
        !this.cleanupStarted && performance.now() - this.started < LIMITS.case,
        "D1_FIXTURE_CLOSED",
      );
      requireD1(!rejectPassword, "D1_PASSWORD_AUTH_NOT_ENFORCED");
    } catch (error) {
      if (rejectPassword) {
        await connection.close();
        requireD1(serverCode(error) === "28P01", "D1_PASSWORD_AUTH_NOT_ENFORCED");
        this.passwordRejections++;
        return connection; // Already closed. Only the admission probe uses this branch.
      }
      await connection.close().catch(() => {});
      throw new D1Error("D1_CONNECT_FAILED");
    }
    return connection;
  }
  async sql(
    category: FixtureEntry["category"],
    id: string,
    sql: string,
    values: unknown[] = [],
    connection = this.observer,
    ms = 500,
  ) {
    requireD1(connection, "D1_FIXTURE_NOT_INSTALLED");
    const cleanup = category === "cleanup";
    requireD1(
      this.trace.length + this.invocationDispatches + this.childReservations < LIMITS.fixtureSql &&
        (cleanup
          ? this.trace.filter((t) => t.category === "cleanup").length < LIMITS.cleanupSql
          : !this.cleanupStarted &&
            performance.now() - this.started < LIMITS.case &&
            this.trace.length + this.invocationDispatches + this.childReservations <
              LIMITS.fixtureSql - LIMITS.cleanupSql),
      "D1_FIXTURE_SQL_LIMIT",
    );
    const entry: FixtureEntry = { category, id, outcome: "attempted", delegated: false };
    this.trace.push(entry);
    try {
      const r = await connection.query(
        id,
        sql,
        values,
        cleanup ? ms : Math.min(ms, Math.max(0, LIMITS.case - (performance.now() - this.started))),
        () => {
          entry.delegated = true;
          entry.outcome = "delegated";
        },
      );
      entry.outcome = "acknowledged";
      return r;
    } catch (error) {
      entry.outcome = !entry.delegated
        ? "denied"
        : error instanceof D1Error && error.sqlState
          ? "rejected"
          : "unknown";
      throw error;
    }
  }
  chargeInvocation() {
    requireD1(
      !this.cleanupStarted &&
        performance.now() - this.started < LIMITS.case &&
        this.trace.length + this.invocationDispatches + this.childReservations <
          LIMITS.fixtureSql - LIMITS.cleanupSql,
      "D1_FIXTURE_SQL_LIMIT",
    );
    this.invocationDispatches++;
  }
  reserveChild(dispatches: number) {
    requireD1(
      this.authorization.group === "process" &&
        Number.isInteger(dispatches) &&
        dispatches >= 1 &&
        dispatches <= 96 &&
        !this.cleanupStarted &&
        performance.now() - this.started < LIMITS.case &&
        this.clients.size + this.childConnections + 2 <= LIMITS.connections &&
        this.trace.length + this.invocationDispatches + this.childReservations + dispatches <=
          LIMITS.fixtureSql - LIMITS.cleanupSql,
      "D1_FIXTURE_SQL_LIMIT",
    );
    this.childReservations += dispatches;
    this.childConnections += 2; // Conservative, never refunded merely because a child exited.
  }
  accounting() {
    const categories = Object.fromEntries(
      (["fixture", "observer", "cleanup"] as const).map((category) => {
        const entries = this.trace.filter((t) => t.category === category);
        return [
          category,
          {
            attempted: entries.length,
            delegated: entries.filter((t) => t.delegated).length,
            acknowledged: entries.filter((t) => t.outcome === "acknowledged").length,
            rejected: entries.filter((t) => t.outcome === "rejected").length,
            unresolved: entries.filter((t) => t.outcome === "unknown" || t.outcome === "delegated")
              .length,
            denied: entries.filter((t) => t.outcome === "denied").length,
          },
        ];
      }),
    );
    return {
      categories,
      fixtureAttempted: this.trace.length,
      fixtureDelegated: this.trace.filter((t) => t.delegated).length,
      invocationCharges: this.invocationDispatches,
      childReserved: this.childReservations,
      childConnectionReserved: this.childConnections,
      cleanup: this.trace.filter((t) => t.category === "cleanup").length,
      ddlUncertain: this.ddlUncertain,
      connectionAttempts: this.connectionAttempts,
      passwordRejections: this.passwordRejections,
    };
  }
  private async createObject(id: string, sql: string, acknowledged: () => void) {
    try {
      await this.sql("fixture", id, sql, [], id === "database.create" ? this.admin : this.observer);
      acknowledged();
    } catch (error) {
      // No retry or destructive cleanup based on an unacknowledged CREATE.
      // Even a known rejection is retained conservatively: a collision is not our object.
      this.ddlUncertain = true;
      throw error;
    }
  }
  async install() {
    authorize(this.authorization);
    requireD1(verifiedTargets.has(this.target), "D1_TARGET_NOT_INDEPENDENTLY_VERIFIED");
    requireD1(!this.installStarted && !this.cleanupStarted, "D1_DUPLICATE_INSTALL");
    this.installStarted = true;
    const c = baseConfig(this.target);
    await this.connect({ ...c, password: randomBytes(32).toString("hex") }, true);
    this.admin = await this.connect(baseConfig(this.target));
    const identity = (
      await this.sql(
        "fixture",
        "target.identity",
        `SELECT current_database() AS db,session_user AS role,current_setting('server_version_num')::int AS version,pg_is_in_recovery() AS recovery,current_setting('synchronous_commit') AS sync,current_setting('fsync') AS fsync,current_setting('full_page_writes') AS full, current_setting('data_directory') AS directory,(pg_control_system()).system_identifier::text AS system`,
        [],
        this.admin,
      )
    ).rows[0];
    requireD1(
      identity.db === c.database &&
        identity.system === verifiedSystemIdentifiers.get(this.target) &&
        identity.role === c.user &&
        identity.version >= 160000 &&
        identity.version < 170000 &&
        !identity.recovery &&
        identity.sync === "on" &&
        identity.fsync === "on" &&
        identity.full === "on",
      "D1_TARGET_IDENTITY",
    );
    if (this.target.kind === "docker")
      requireD1(identity.directory === "/var/lib/postgresql/data", "D1_DOCKER_DATABASE_IDENTITY");
    if (this.target.kind === "native")
      requireD1(
        identity.system === this.target.systemIdentifier &&
          (await realpath(identity.directory)) === (await realpath(this.target.dataDirectory)),
        "D1_NATIVE_DATABASE_IDENTITY",
      );
    this.resolutionIdentity = resolutionAuditIdentity(this.target, identity.directory);
    const peers = await this.sql(
      "fixture",
      "target.peers",
      "SELECT count(*)::int AS n FROM pg_stat_activity WHERE backend_type='client backend' AND pid<>pg_backend_pid()",
      [],
      this.admin,
    );
    requireD1(peers.rows[0].n === 0, "D1_TARGET_NOT_EXCLUSIVE");
    this.initialCensus = await this.checkTargetCensus();
    const hba = (
      await this.sql(
        "fixture",
        "target.hba",
        "SELECT count(*)::int AS n, bool_and(error IS NULL AND auth_method IN ('scram-sha-256','reject')) AS safe FROM pg_hba_file_rules",
        [],
        this.admin,
      )
    ).rows[0];
    requireD1(hba.n > 0 && hba.safe === true, "D1_TARGET_HBA_UNVERIFIED");
    await this.createObject(
      "database.create",
      `CREATE DATABASE ${pg.escapeIdentifier(this.database)} TEMPLATE template0`,
      () => {
        this.created = true;
      },
    );
    this.observer = await this.connect({ ...c, database: this.database });
    await this.sql(
      "fixture",
      "database.revoke",
      `REVOKE ALL ON DATABASE ${pg.escapeIdentifier(this.database)} FROM PUBLIC`,
    );
    await this.sql("fixture", "public.revoke", "REVOKE CREATE ON SCHEMA public FROM PUBLIC");
    const diagnostics = (
      await this.sql(
        "fixture",
        "internal.configuration",
        "SELECT current_setting('shared_preload_libraries') AS preload,current_setting('pg_stat_statements.track',true) AS tracking,current_setting('pg_stat_statements.track_utility',true) AS utilities,current_setting('session_preload_libraries') AS session_preload,current_setting('local_preload_libraries') AS local_preload,current_setting('log_parameter_max_length') AS parameters,current_setting('log_parameter_max_length_on_error') AS error_parameters,current_setting('log_statement') AS statements,current_setting('log_min_duration_statement') AS duration,current_setting('log_min_duration_sample') AS sample,current_setting('log_transaction_sample_rate') AS transaction_sample,current_setting('log_min_error_statement') AS error_statement,current_setting('password_encryption') AS passwords",
      )
    ).rows[0];
    requireD1(
      diagnostics.parameters === "0" &&
        diagnostics.error_parameters === "0" &&
        diagnostics.statements === "none" &&
        diagnostics.duration === "-1" &&
        diagnostics.sample === "-1" &&
        Number(diagnostics.transaction_sample) === 0 &&
        diagnostics.error_statement === "panic" &&
        diagnostics.passwords === "scram-sha-256",
      "D1_SERVER_PARAMETER_LOGGING",
    );
    requireD1(
      diagnostics.preload
        .split(",")
        .map((s: string) => s.trim())
        .join(",") === "pg_stat_statements" &&
        diagnostics.tracking === "all" &&
        diagnostics.utilities === "off" &&
        diagnostics.session_preload === "" &&
        diagnostics.local_preload === "",
      "D1_INCONCLUSIVE_INTERNAL_VISIBILITY",
    );
    await this.sql(
      "fixture",
      "internal.install",
      "CREATE EXTENSION pg_stat_statements WITH SCHEMA public",
    );
    for (const [kind, name] of Object.entries(this.roles)) {
      const password =
        kind === "owner"
          ? ""
          : ` PASSWORD ${pg.escapeLiteral(kind === "worker" ? this.workerPassword : this.admissionPassword)}`;
      await this.createObject(
        `role.${kind}`,
        `CREATE ROLE ${pg.escapeIdentifier(name)} ${kind === "owner" ? "NOLOGIN" : "LOGIN"} NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS${password}`,
        () => {
          this.rolesCreated.push(name);
        },
      );
    }
    await this.sql(
      "fixture",
      "database.connect",
      `GRANT CONNECT ON DATABASE ${pg.escapeIdentifier(this.database)} TO ${pg.escapeIdentifier(this.roles.admission)},${pg.escapeIdentifier(this.roles.worker)}`,
    );
    for (const [i, sql] of fixtureSql(this.roles).entries())
      await this.sql("fixture", `install.${i}`, sql);
    const acl = (
      await this.sql(
        "fixture",
        "roles.verify",
        `SELECT
          (SELECT count(*) FROM pg_auth_members WHERE member IN (SELECT oid FROM pg_roles WHERE rolname=ANY($1::text[])) OR roleid IN (SELECT oid FROM pg_roles WHERE rolname=ANY($1::text[])))::int AS memberships,
          has_function_privilege($2,'mp_d1.admission_read()','EXECUTE') AS admission,
          has_table_privilege($2,'mp_d1.execution_control','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER') AS control,
          (SELECT count(*)=3 AND bool_and(NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolinherit AND NOT rolreplication AND NOT rolbypassrls AND rolconfig IS NULL AND rolcanlogin=(rolname<>$3)) FROM pg_roles WHERE rolname=ANY($1::text[])) AS roles_ok,
          NOT has_database_privilege($2,current_database(),'CREATE,TEMP') AND NOT has_database_privilege($4,current_database(),'CREATE,TEMP') AND NOT has_schema_privilege($2,'mp_d1','CREATE') AND NOT has_schema_privilege($4,'mp_d1','CREATE') AND NOT has_schema_privilege($2,'public','CREATE') AS ddl_denied,
          (SELECT count(*)=9 AND bool_and(p.prosecdef AND p.proowner=(SELECT oid FROM pg_roles WHERE rolname=$3) AND cardinality(p.proconfig)=1 AND replace(p.proconfig[1],' ','')='search_path=pg_catalog,mp_d1,pg_temp'
            AND has_function_privilege($2,p.oid,'EXECUTE')=(p.proname IN ('setup_guard','read_revision','checkpoint'))
            AND has_function_privilege($4,p.oid,'EXECUTE')=(p.proname IN ('admission_read','rotate')))
            FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='mp_d1') AS functions_ok,
          (SELECT count(*)=2 AND bool_and(c.relowner=(SELECT oid FROM pg_roles WHERE rolname=$3)) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='mp_d1' AND c.relkind='r') AS owners_ok,
          (SELECT count(*)=4 AND bool_and(t.tgenabled='O' AND NOT t.tgisinternal) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='mp_d1') AS triggers_ok`,
        [Object.values(this.roles), this.roles.worker, this.roles.owner, this.roles.admission],
      )
    ).rows[0];
    requireD1(
      acl.memberships === 0 &&
        acl.admission === false &&
        acl.control === false &&
        acl.roles_ok === true &&
        acl.ddl_denied === true &&
        acl.functions_ok === true &&
        acl.owners_ok === true &&
        acl.triggers_ok === true,
      "D1_ROLE_BOUNDARY",
    );
    await this.connect({ ...this.workerConfig(), password: randomBytes(32).toString("hex") }, true);
    await this.connect(
      {
        ...c,
        database: this.database,
        user: this.roles.admission,
        password: randomBytes(32).toString("hex"),
      },
      true,
    );
  }
  workerConfig(): pg.ClientConfig {
    return {
      ...baseConfig(this.target),
      database: this.database,
      user: this.roles.worker,
      password: this.workerPassword,
    };
  }
  controllerConfig(): pg.ClientConfig {
    requireD1(this.authorization.group === "process", "D1_PROCESS_NOT_AUTHORIZED");
    return {
      ...baseConfig(this.target),
      database: this.database,
      user: this.roles.admission,
      password: this.admissionPassword,
    };
  }
  async worker() {
    return this.connect(this.workerConfig());
  }
  async admission() {
    return this.connect({
      ...baseConfig(this.target),
      database: this.database,
      user: this.roles.admission,
      password: this.admissionPassword,
    });
  }
  async observe(sql: string, values: unknown[] = [], id = "observe") {
    return this.sql("observer", id, sql, values);
  }
  async state() {
    return (
      await this.observe(
        `SELECT generation::text,revision::text,intent_id::text,origin_run::text,status,manifest,checkpoint,open_xid::text FROM mp_d1.execution_control`,
        [],
        "state.control",
      )
    ).rows[0];
  }
  async probes() {
    return (
      await this.observe(
        "SELECT participant,ordinal,value,generation::text,revision::text,producer::text,payload FROM mp_d1.probe ORDER BY participant,ordinal",
        [],
        "state.probes",
      )
    ).rows;
  }
  async barrier(check: () => Promise<boolean>, label: string, ms: number = LIMITS.barrier) {
    const until = performance.now() + Math.min(ms, LIMITS.barrier);
    for (let n = 0; n < LIMITS.observations && performance.now() < until; n++) {
      const observed = await within(check(), Math.max(0, until - performance.now()));
      if (observed && performance.now() < until) return;
      // Poll spacing is not an ordering oracle; only the predicate releases a barrier.
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new D1Error(`D1_BARRIER_${label}`);
  }
  async blocked(waiter?: number, holder?: number) {
    if (waiter === undefined) return false;
    return (
      (
        await this.observe(
          "SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=$1 AND pid=$2 AND cardinality(pg_blocking_pids(pid))>0 AND ($3::int IS NULL OR $3=ANY(pg_blocking_pids(pid)))) AS blocked",
          [this.database, waiter, holder ?? null],
          "barrier.blocked",
        )
      ).rows[0].blocked === true
    );
  }
  async internal() {
    return readInternalSnapshot((sql, values, id) => this.observe(sql, values, id), this.roles);
  }
  async prepare(w: Worker) {
    requireD1(
      this.authorization.group === "prepared" && this.authorization.resolvePrepared,
      "D1_PREPARED_NOT_AUTHORIZED",
    );
    const setting = (
      await this.observe(
        "SELECT current_setting('max_prepared_transactions')::int AS n",
        [],
        "prepared.support",
      )
    ).rows[0];
    requireD1(setting.n === 1, "D1_INCONCLUSIVE_PREPARED_CONFIGURATION");
    requireD1(
      !this.prepared && !this.preparedUncertain && !this.preparedIdentity,
      "D1_DUPLICATE_PREPARE",
    );
    requirePreparedCensus(await this.preparedCensus("prepared.before"));
    const identity = await w.query(
      "prepared.identity",
      "SELECT pg_backend_pid() AS pid,pg_current_xact_id()::text AS xid,session_user AS owner,current_database() AS database",
    );
    const rows = evidenceRows(identity, 1);
    requireD1(
      rows.length === 1 &&
        Number.isSafeInteger(rows[0].pid) &&
        (rows[0].pid as number) > 0 &&
        rows[0].pid === w.pid &&
        rows[0].owner === this.roles.worker &&
        rows[0].database === this.database &&
        typeof rows[0].xid === "string" &&
        /^[1-9]\d{0,19}$/.test(rows[0].xid) &&
        BigInt(rows[0].xid) <= 18_446_744_073_709_551_615n &&
        BigInt(rows[0].xid) % 4_294_967_296n >= 3n,
      "D1_PREPARED_IDENTITY_INVALID",
    );
    const expected = {
      gid: this.gid,
      owner: this.roles.worker,
      database: this.database,
      xid: (BigInt(rows[0].xid) % 4_294_967_296n).toString(),
    };
    // A lost PREPARE response is never permission to retry or destroy the fixture.
    this.preparedUncertain = true;
    this.preparedAuditPending = true;
    this.preparedProofPending = true;
    requirePreparedCommand(
      await w.query("PREPARE", `PREPARE TRANSACTION '${this.gid}'`),
      "PREPARE",
    );
    this.prepared = true;
    w.finished = true;
    await w.close();
    const owned = requirePreparedCensus(await this.preparedCensus("prepared.visible"), expected)!;
    this.preparedIdentity = owned;
    this.preparedUncertain = false;
    return { owned, pid: rows[0].pid as number };
  }
  async preparedCensus(id: string, cleanup = false) {
    return this.sql(
      cleanup ? "cleanup" : "observer",
      id,
      PREPARED_CENSUS_SQL,
      [],
      cleanup ? this.admin : this.observer,
    );
  }
  async backendGone(pid: number, id: string) {
    requireD1(Number.isSafeInteger(pid) && pid > 0, "D1_PREPARED_IDENTITY_INVALID");
    const rows = evidenceRows(
      await this.observe(
        "SELECT NOT EXISTS(SELECT 1 FROM pg_stat_activity WHERE pid=$1) AS gone",
        [pid],
        id,
      ),
      1,
    );
    requireD1(
      rows.length === 1 && typeof rows[0].gone === "boolean",
      "D1_PREPARED_EVIDENCE_INCOMPLETE",
    );
    return rows[0].gone as boolean;
  }
  async preparedBlocks(waiter: number | undefined, pid: number) {
    requireD1(
      this.preparedIdentity &&
        typeof waiter === "number" &&
        Number.isSafeInteger(waiter) &&
        waiter > 0 &&
        Number.isSafeInteger(pid) &&
        pid > 0,
      "D1_PREPARED_IDENTITY_INVALID",
    );
    const owned = this.preparedIdentity;
    const result = await this.observe(
      // Live PREPARE can retain its original backend/lxid holder; startup recovery
      // can use -1/xid. Attribute through the unique exact xid lock, not a format.
      `WITH held AS MATERIALIZED (SELECT * FROM pg_catalog.pg_locks),
      prepared AS MATERIALIZED (
        SELECT * FROM pg_catalog.pg_prepared_xacts WHERE gid=$1 AND owner::text=$2 AND database::text=$3
          AND transaction::text=$4 AND to_char(prepared AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')=$5
      ), holder AS MATERIALIZED (
        SELECT l.virtualtransaction FROM held l JOIN prepared p ON l.transactionid=p.transaction
        WHERE l.pid IS NULL AND l.locktype='transactionid' AND l.mode='ExclusiveLock' AND l.granted
      )
      SELECT p.gid,p.owner::text AS owner,p.database::text AS database,
      p.transaction::text AS xid,to_char(p.prepared AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS prepared_at,
      (SELECT count(*)::int FROM pg_catalog.pg_prepared_xacts) AS prepared_count,
      (SELECT count(*)::int FROM holder) AS prepared_holder_count,
      (SELECT virtualtransaction FROM holder WHERE (SELECT count(*) FROM holder)=1) AS prepared_holder,
      NOT EXISTS(SELECT 1 FROM pg_stat_activity WHERE pid=$7) AS backend_gone,
      pg_blocking_pids($6) AS blockers,
      EXISTS(SELECT 1 FROM pg_stat_activity WHERE pid=$6 AND datname=$3 AND usename=$8
        AND backend_type='client backend' AND state='active' AND wait_event_type='Lock'
        AND query='SELECT mp_d1.admission_read() AS control') AS waiter,
      (SELECT count(*)=1 FROM holder) AS prepared_xid_lock,
      EXISTS(SELECT 1 FROM held WHERE pid=$6 AND locktype='transactionid'
        AND transactionid=p.transaction AND mode='ShareLock' AND NOT granted) AS waiter_xid_lock,
      EXISTS(SELECT 1 FROM held l JOIN holder h ON l.virtualtransaction=h.virtualtransaction
        WHERE (SELECT count(*) FROM holder)=1 AND l.pid IS NULL AND l.locktype='relation'
        AND l.database=(SELECT oid FROM pg_database WHERE datname=$3)
        AND l.relation='mp_d1.execution_control'::regclass AND l.mode='RowExclusiveLock' AND l.granted) AS control_lock
      FROM prepared p`,
      [
        owned.gid,
        owned.owner,
        owned.database,
        owned.xid,
        owned.prepared_at,
        waiter,
        pid,
        this.roles.admission,
      ],
      "prepared.lock-attribution",
    );
    return preparedBlockerObserved(result, owned);
  }
  async resolveOwnedPrepared() {
    requireD1(
      this.prepared &&
        !this.preparedUncertain &&
        this.preparedIdentity &&
        this.authorization.group === "prepared" &&
        this.authorization.resolvePrepared,
      "D1_PREPARED_CLEANUP_NOT_AUTHORIZED",
    );
    const owned = this.preparedIdentity;
    requireD1(
      owned.gid === this.gid &&
        owned.database === this.database &&
        owned.owner === this.roles.worker,
      "D1_PREPARED_OWNERSHIP_UNKNOWN",
    );
    this.preparedUncertain = true;
    // Resolution must run on the fixture database (observer), never bootstrap.
    await rollbackPreparedOwned(
      owned,
      () => this.sql("cleanup", "prepared.resolution-census", PREPARED_CENSUS_SQL),
      () => this.sql("cleanup", "prepared.rollback-owned", `ROLLBACK PREPARED '${this.gid}'`),
    );
    this.prepared = false;
    this.preparedUncertain = false;
  }
  async auditPreparedResolution(before: ReturnType<typeof preparedControl>) {
    requireD1(
      this.preparedIdentity &&
        this.preparedAuditPending &&
        this.resolutionIdentity &&
        !this.prepared &&
        !this.preparedUncertain,
      "D1_RESOLUTION_AUDIT_GATE",
    );
    // A fresh read-only backend, independent of the worker, resolver and observer.
    // One counted SELECT and its connection/close fit the ORIGINAL case limits.
    const connection = await this.connect(
      {
        ...baseConfig(this.target),
        database: this.database,
        options: "-c default_transaction_read_only=on",
        application_name: "mp-d1d-independent-resolution-audit",
      },
      false,
      Math.max(0, LIMITS.case - (performance.now() - this.started)),
    );
    try {
      const result = await this.sql(
        "observer",
        "prepared.independent-resolution-audit",
        RESOLUTION_AUDIT_SQL,
        [this.preparedIdentity.xid],
        connection,
      );
      requireResolutionAudit(result, {
        database: this.database,
        role: baseConfig(this.target).user!,
        system: verifiedSystemIdentifiers.get(this.target)!,
        owner: this.roles.owner,
        before,
        identity: this.resolutionIdentity,
      });
    } finally {
      await connection.close(
        Math.max(1, Math.min(500, LIMITS.case - (performance.now() - this.started))),
      );
    }
    this.preparedAuditPending = false;
    report("PD1-08-independent-resolution-audit", {
      readOnly: true,
      sqlDispatches: 1,
      preparedAbsent: true,
      locksAbsent: true,
      probeAbsent: true,
      controlUnchanged: true,
    });
  }
  completePreparedProof() {
    requireD1(
      this.preparedIdentity &&
        this.preparedProofPending &&
        !this.preparedAuditPending &&
        !this.prepared &&
        !this.preparedUncertain,
      "D1_RESOLUTION_AUDIT_GATE",
    );
    this.preparedProofPending = false;
  }
  close() {
    return (this.closePromise ??= this.dispose());
  }
  private async dispose() {
    this.cleanupStarted = true;
    const deadline = performance.now() + LIMITS.setupCleanup;
    let uncertain =
      this.ddlUncertain ||
      this.prepared ||
      this.preparedUncertain ||
      this.preparedAuditPending ||
      this.preparedProofPending;
    for (const c of [...this.clients].filter((c) => c !== this.admin && c !== this.observer)) {
      try {
        await c.close(Math.max(1, deadline - performance.now()));
      } catch {
        uncertain = true;
      }
    }
    if (this.observer) {
      try {
        await this.observer.close(Math.max(1, deadline - performance.now()));
      } catch {
        uncertain = true;
      }
    }
    try {
      if (this.admin && this.created && !this.ddlUncertain) {
        const p = await this.sql(
          "cleanup",
          "cleanup.census",
          "SELECT (SELECT count(*) FROM pg_stat_activity WHERE datname=$1)::int AS backends,(SELECT count(*) FROM pg_catalog.pg_prepared_xacts)::int AS prepared",
          [this.database],
          this.admin,
          Math.max(1, deadline - performance.now()),
        );
        requirePreparedCleanup(p);
        requireD1(!uncertain, "D1_CLEANUP_UNCERTAIN");
        await this.sql(
          "cleanup",
          "database.drop",
          `DROP DATABASE ${pg.escapeIdentifier(this.database)}`,
          [],
          this.admin,
          Math.max(1, deadline - performance.now()),
        );
        for (const r of this.rolesCreated)
          await this.sql(
            "cleanup",
            "role.drop",
            `DROP ROLE ${pg.escapeIdentifier(r)}`,
            [],
            this.admin,
            Math.max(1, deadline - performance.now()),
          );
        requirePreparedCleanup(
          await this.sql(
            "cleanup",
            "cleanup.final",
            "SELECT (SELECT count(*) FROM pg_stat_activity WHERE datname=$1)::int AS backends,(SELECT count(*) FROM pg_catalog.pg_prepared_xacts)::int AS prepared,(SELECT count(*) FROM pg_database WHERE datname=$1)::int AS databases,(SELECT count(*) FROM pg_roles WHERE rolname=ANY($2::text[]))::int AS roles",
            [this.database, this.rolesCreated],
            this.admin,
            Math.max(1, deadline - performance.now()),
          ),
          true,
        );
      }
    } catch {
      uncertain = true;
    } finally {
      try {
        await this.admin?.close(Math.max(1, deadline - performance.now()));
      } catch {
        uncertain = true;
      }
    }
    requireD1(
      !uncertain &&
        performance.now() <= deadline &&
        performance.now() - this.started <= LIMITS.case &&
        this.clients.size === 0,
      "D1_CLEANUP_UNCERTAIN",
    );
  }
}

/** Only entry to a live fixture: authorization -> independent inspection -> SQL. */
export async function openFixture(group: Group): Promise<Fixture> {
  const started = performance.now();
  requireD1(process.env.MP_D1_GROUP === group, "D1_GROUP_NOT_AUTHORIZED");
  requireD1(
    group !== "process" || process.env.MP_D1_TERMINATE_CHILDREN === "yes",
    "D1_CHILD_CLEANUP_NOT_AUTHORIZED",
  );
  const a: Authorization = {
    group,
    phrase: process.env.MP_D1_EXECUTION ?? "",
    resolvePrepared: process.env.MP_D1_RESOLVE_PREPARED === "yes",
  };
  authorize(a);
  const raw = process.env.MP_D1_TARGET;
  requireD1(raw && Buffer.byteLength(raw) <= 16_384, "D1_EXPLICIT_TARGET_REQUIRED");
  let target: Target;
  try {
    target = await within(verifyTarget(JSON.parse(raw), a), LIMITS.case);
  } catch (error) {
    throw error instanceof D1Error ? error : new D1Error("D1_TARGET_VERIFICATION_FAILED");
  }
  const f = new Fixture(target, a, started);
  try {
    await f.install();
    return f;
  } catch (error) {
    try {
      await f.close();
    } catch {
      throw new D1Error("D1_INSTALL_AND_CLEANUP_UNCERTAIN");
    }
    throw error;
  }
}
export class Invocation {
  readonly ledger: Ledger;
  readonly owned = new Set<Connection>();
  capability?: Capability;
  admissionPid?: number;
  readonly readDispatched = latch();
  private admissionConnection?: Connection;
  private admissionStarted = false;
  private readonly pendingConnections = new Set<Promise<Connection>>();
  private readonly pendingQueries = new Set<Promise<unknown>>();
  private admissionOperation?: Promise<Capability>;
  private lateCleanupFailed = false;
  private deadline = 0;
  private closePromise?: Promise<void>;
  private readonly phases = new Set<Phase>();
  private readonly rollbacks = new Set<Connection>();
  private activeWorker = false;
  private activeStarted?: number;
  private activePhase?: Phase;
  constructor(
    readonly fixture: Pick<Fixture, "admission" | "worker" | "roles" | "database"> &
      Partial<Pick<Fixture, "chargeInvocation">>,
    reserved = 32,
    attempts = 2,
  ) {
    this.ledger = new Ledger(reserved, attempts);
  }
  private async checkout(openConnection: () => Promise<Connection>) {
    this.ledger.check();
    requireD1(!this.closePromise && performance.now() < this.deadline, "D1_INVOCATION_CLOSED");
    const tracked = openConnection().then(async (c) => {
      this.owned.add(c);
      if (this.closePromise || this.ledger.stopped || performance.now() >= this.deadline) {
        this.ledger.stopped = true;
        try {
          await c.close(Math.min(500, this.ledger.cleanupRemaining()));
        } catch {
          this.lateCleanupFailed = true;
        }
        throw new D1Error("D1_LATE_CONNECTION");
      }
      return c;
    });
    this.pendingConnections.add(tracked);
    void tracked.finally(() => this.pendingConnections.delete(tracked)).catch(() => {});
    try {
      return await within(tracked, Math.max(0, this.deadline - performance.now()), () => {
        this.ledger.stopped = true;
      });
    } catch (error) {
      this.ledger.stopped = true;
      throw error;
    }
  }
  async query(
    c: Connection,
    id: string,
    sql: string,
    values: unknown[] = [],
    delivery?: () => Promise<void>,
  ) {
    const pending = this.executeQuery(c, id, sql, values, delivery);
    this.pendingQueries.add(pending);
    try {
      return await pending;
    } finally {
      this.pendingQueries.delete(pending);
    }
  }
  private async executeQuery(
    c: Connection,
    id: string,
    sql: string,
    values: unknown[],
    delivery?: () => Promise<void>,
  ) {
    let entry: Trace | undefined;
    let admissionAttempted = false;
    const start = performance.now();
    try {
      requireD1(!sql.includes(";"), "D1_BATCHING_DENIED");
      requireD1(performance.now() < this.deadline, "D1_DEADLINE");
      const r = await c.query(
        id,
        sql,
        values,
        Math.max(0, this.deadline - performance.now()),
        () => {
          this.fixture.chargeInvocation?.();
          admissionAttempted = true;
          entry = this.ledger.dispatch(id);
          if (id === "S.read") this.readDispatched.release();
        },
      );
      if (delivery)
        await within(delivery(), Math.max(0, this.deadline - performance.now()), () => {
          void c.close().catch(() => {});
        });
      this.ledger.check();
      requireD1(performance.now() < this.deadline, "D1_DEADLINE");
      requireD1(entry, "D1_DISPATCH_UNESTABLISHED");
      entry.outcome = "acknowledged";
      return r;
    } catch (error) {
      if (entry)
        entry.outcome = error instanceof D1Error && error.sqlState ? "rejected" : "unknown";
      else if (!admissionAttempted) {
        this.ledger.attempted++;
        this.ledger.denied++;
      }
      this.ledger.stopped = true;
      throw error;
    } finally {
      if (entry) entry.ms = performance.now() - start;
      // No public pg parsing boundary: conservatively charge the enclosing awaited span.
      this.ledger.processingMs += performance.now() - start;
      if (this.ledger.processingMs >= LIMITS.processing) {
        this.ledger.stopped = true;
        throw new D1Error("D1_PROCESSING_EXHAUSTED");
      }
    }
  }
  async admit(
    profile: Profile = "ACQUIRE",
    ids: readonly number[] = [1],
    delivery?: () => Promise<void>,
  ) {
    requireD1(!this.admissionStarted && !this.closePromise, "D1_DUPLICATE_ADMISSION");
    this.admissionStarted = true;
    this.admissionOperation = this.performAdmission(profile, ids, delivery);
    return this.admissionOperation;
  }
  private async performAdmission(
    profile: Profile,
    ids: readonly number[],
    delivery?: () => Promise<void>,
  ) {
    const start = performance.now();
    const selected = this.ledger.processing(() => participants(ids));
    this.ledger.attempt();
    this.deadline = Math.min(start + LIMITS.setup, this.ledger.start + LIMITS.run);
    try {
      const c = await this.checkout(() => this.fixture.admission());
      this.admissionConnection = c;
      this.owned.add(c);
      const identity = (
        await this.query(
          c,
          "I",
          "SELECT session_user AS role,current_database() AS db,pg_backend_pid() AS pid,pg_try_advisory_lock(1297106766,1) AS locked",
        )
      ).rows[0];
      requireD1(
        identity.role === this.fixture.roles.admission &&
          identity.db === this.fixture.database &&
          identity.locked,
        "D1_ADMISSION_IDENTITY",
      );
      requireD1(Number.isSafeInteger(identity.pid), "D1_ADMISSION_IDENTITY");
      this.admissionPid = identity.pid;
      await this.query(
        c,
        "S.health",
        "SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=pg_backend_pid() AND locktype='advisory' AND classid=1297106766::oid AND objid=1::oid AND objsubid=2 AND granted) AS locked",
      ).then((r) => requireD1(r.rows[0].locked, "D1_ADVISORY_LOST"));
      await this.query(c, "S.begin", "BEGIN");
      await this.query(c, "S.isolation", "SET TRANSACTION ISOLATION LEVEL SERIALIZABLE");
      await this.query(
        c,
        "S.setup",
        "SELECT set_config('statement_timeout','500ms',true),set_config('lock_timeout','500ms',true),pg_is_in_recovery() AS recovery,current_setting('synchronous_commit') AS sync",
      ).then((r) => requireD1(!r.rows[0].recovery && r.rows[0].sync === "on", "D1_DURABILITY"));
      const previous = (await this.query(c, "S.read", "SELECT mp_d1.admission_read() AS control"))
        .rows[0].control as Authority;
      const run = randomUUID(),
        secret = randomBytes(32).toString("hex");
      const result = (
        await this.query(
          c,
          "S.rotate",
          "SELECT mp_d1.rotate($1::bigint,$2::uuid,$3::bytea,$4::text,$5::uuid,$6::int[]) AS control",
          [previous.revision, run, Buffer.from(secret, "hex"), profile, randomUUID(), selected],
        )
      ).rows[0].control as Authority;
      await this.query(c, "S.commit", "COMMIT", [], delivery);
      const capability = this.ledger.processing(() => ({ ...result, run, secret, profile }));
      this.ledger.check();
      requireD1(!this.closePromise && performance.now() < this.deadline, "D1_LATE_ADMISSION");
      this.capability = capability;
      return this.capability;
    } catch (error) {
      this.ledger.stopped = true;
      throw error;
    } finally {
      this.ledger.setupMs += performance.now() - start;
      if (this.ledger.setupMs > LIMITS.setup) {
        this.ledger.stopped = true;
        this.capability = undefined;
        throw new D1Error("D1_SETUP_DEADLINE");
      }
    }
  }
  async releaseAdmission() {
    const start = performance.now();
    try {
      await this.admissionConnection?.close(this.ledger.cleanupRemaining());
    } catch (error) {
      this.ledger.stopped = true;
      throw error;
    } finally {
      this.ledger.cleanupMs += performance.now() - start;
    }
    requireD1(this.ledger.cleanupRemaining() > 0, "D1_INVOCATION_CLEANUP_UNCERTAIN");
  }
  async begin(phase: Phase = "C", capability = this.capability) {
    requireD1(capability && this.admissionConnection, "D1_NO_ACKNOWLEDGED_AUTHORITY");
    requireD1(!this.activeWorker && !this.phases.has(phase), "D1_DUPLICATE_PHASE");
    this.phases.add(phase);
    this.activeWorker = true;
    this.ledger.attempt();
    const start = performance.now();
    this.activeStarted = start;
    this.activePhase = phase;
    const window = phase === "C" ? LIMITS.claim : phase === "H" ? LIMITS.terminal : 4_000;
    this.deadline = Math.min(start + window, this.ledger.start + LIMITS.run);
    await this.query(
      this.admissionConnection,
      `${phase}.health`,
      "SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=pg_backend_pid() AND locktype='advisory' AND classid=1297106766::oid AND objid=1::oid AND objsubid=2 AND granted) AS locked",
    ).then((r) => requireD1(r.rows[0].locked, "D1_ADVISORY_LOST"));
    const c = await this.checkout(() => this.fixture.worker());
    this.owned.add(c);
    const w = new Worker(this, c, phase, capability, start);
    await w.query("begin", "BEGIN");
    await w.query("isolation", "SET TRANSACTION ISOLATION LEVEL SERIALIZABLE");
    return w;
  }
  workerClosed() {
    if (this.activeStarted !== undefined) {
      const elapsed = performance.now() - this.activeStarted;
      if (this.activePhase === "H") this.ledger.terminalMs += elapsed;
      else this.ledger.ordinaryMs += elapsed;
      const window =
        this.activePhase === "C"
          ? LIMITS.claim
          : this.activePhase === "H"
            ? LIMITS.terminal
            : 4_000;
      if (elapsed > window) this.ledger.stopped = true;
    }
    this.activeStarted = undefined;
    this.activeWorker = false;
  }
  async rollback(c: Connection, id: string) {
    this.ledger.stopped = true;
    requireD1(
      this.owned.has(c) &&
        !this.rollbacks.has(c) &&
        this.ledger.trace.length < this.ledger.reserved &&
        this.ledger.trace.length < LIMITS.sql &&
        performance.now() < this.deadline,
      "D1_ROLLBACK_LIMIT",
    );
    this.rollbacks.add(c);
    let entry: Trace | undefined;
    const start = performance.now();
    this.ledger.attempted++;
    try {
      await c.query(id, "ROLLBACK", [], this.deadline - performance.now(), () => {
        this.fixture.chargeInvocation?.();
        entry = { id, outcome: "delegated", ms: 0 };
        this.ledger.trace.push(entry);
      });
      requireD1(entry, "D1_DISPATCH_UNESTABLISHED");
      entry.outcome = "acknowledged";
    } catch (error) {
      if (entry)
        entry.outcome = error instanceof D1Error && error.sqlState ? "rejected" : "unknown";
      else this.ledger.denied++;
      throw error;
    } finally {
      if (entry) entry.ms = performance.now() - start;
    }
  }
  close() {
    return (this.closePromise ??= this.dispose());
  }
  private async dispose() {
    this.ledger.stopped = true;
    const start = performance.now();
    let uncertain = false;
    for (const c of this.owned) {
      try {
        await c.close(Math.max(0, this.ledger.cleanupRemaining() - (performance.now() - start)));
      } catch {
        uncertain = true;
      }
    }
    try {
      await within(
        Promise.allSettled([
          ...(this.admissionOperation ? [this.admissionOperation] : []),
          ...this.pendingQueries,
          ...this.pendingConnections,
        ]),
        Math.max(0, this.ledger.cleanupRemaining() - (performance.now() - start)),
      );
    } catch {
      uncertain = true;
    }
    this.workerClosed();
    this.ledger.cleanupMs += performance.now() - start;
    requireD1(
      !uncertain &&
        !this.lateCleanupFailed &&
        this.pendingConnections.size === 0 &&
        this.pendingQueries.size === 0 &&
        this.ledger.setupMs + this.ledger.cleanupMs <= LIMITS.setupCleanup,
      "D1_INVOCATION_CLEANUP_UNCERTAIN",
    );
  }
}
export class Worker {
  finished = false;
  pid?: number;
  private closePromise?: Promise<void>;
  constructor(
    readonly invocation: Invocation,
    readonly connection: Connection,
    readonly phase: Phase,
    readonly capability: Capability,
    readonly started: number,
  ) {}
  async query(id: string, sql: string, values: unknown[] = [], delivery?: () => Promise<void>) {
    requireD1(!this.finished, "D1_PHASE_CLOSED");
    return this.invocation.query(this.connection, `${this.phase}.${id}`, sql, values, delivery);
  }
  async guard() {
    const c = this.capability;
    const result = (
      await this.query(
        "guard",
        "SELECT mp_d1.setup_guard($1::bigint,$2::uuid,$3::bytea,$4::text,$5::text,$6::uuid) AS revision,pg_backend_pid() AS pid",
        [c.generation, c.run, Buffer.from(c.secret, "hex"), c.profile, this.phase, c.intent],
      )
    ).rows[0];
    this.pid = result.pid;
    return result.revision as string;
  }
  async insert(id: number, ordinal = 0) {
    return this.query(
      `insert.${id}.${ordinal}`,
      "INSERT INTO mp_d1.probe(participant,ordinal,chain_id,token_address,generation,producer) VALUES ($1,$2,4663,$3,$4::bigint,$5::uuid)",
      [
        id,
        ordinal,
        `0x${id.toString(16).padStart(40, "0")}`,
        this.capability.generation,
        this.capability.run,
      ],
    );
  }
  async lock(ids: readonly number[]) {
    for (const id of participants(ids))
      await this.query(
        `lock.${id}`,
        "SELECT participant FROM mp_d1.probe WHERE participant=$1 AND ordinal=0 FOR UPDATE",
        [id],
      ).then((r) => requireD1(r.rowCount === 1, "D1_MISSING_PARTICIPANT"));
  }
  async projection() {
    return this.query(
      "projection",
      "SELECT clock_timestamp() AS clock,count(*)::int AS n FROM mp_d1.probe WHERE ordinal=0",
    );
  }
  async revision() {
    return String(
      (await this.query("revision", "SELECT mp_d1.read_revision()::text AS revision")).rows[0]
        .revision,
    );
  }
  async update(id: number, expected = 0) {
    const r = await this.query(
      `update.${id}`,
      "UPDATE mp_d1.probe SET value=value+1,generation=$2::bigint,revision=revision+1 WHERE participant=$1 AND ordinal=0 AND value=$3",
      [id, this.capability.generation, expected],
    );
    if (r.rowCount !== 1) {
      this.invocation.ledger.stopped = true;
      throw new D1Error("D1_CAS_FAILED");
    }
  }
  async checkpoint(ids: readonly number[], revision: string, affected: number) {
    return this.query("checkpoint", "SELECT mp_d1.checkpoint($1::bigint,$2::int[],$3::int)", [
      revision,
      participants(ids),
      affected,
    ]);
  }
  async commit(delivery?: () => Promise<void>) {
    await this.query("commit", "COMMIT", [], delivery);
    this.finished = true;
    await this.close();
  }
  async rollback() {
    await this.invocation.rollback(this.connection, `${this.phase}.rollback`);
    this.finished = true;
    await this.close();
  }
  close() {
    return (this.closePromise ??= this.dispose());
  }
  private async dispose() {
    const window = this.phase === "C" ? LIMITS.claim : this.phase === "H" ? LIMITS.terminal : 4_000;
    try {
      await this.connection.close(Math.max(0, window - (performance.now() - this.started)));
      requireD1(performance.now() - this.started <= window, "D1_PHASE_DISPOSAL_DEADLINE");
    } catch (error) {
      this.invocation.ledger.stopped = true;
      throw error;
    } finally {
      this.invocation.workerClosed();
    }
  }
}
export async function newInvocation(
  f: Fixture,
  profile: Profile = "ACQUIRE",
  ids: readonly number[] = [1],
  reserved = 32,
) {
  const i = new Invocation(f, reserved);
  try {
    await i.admit(profile, ids);
    return i;
  } catch (error) {
    await i.close();
    throw error;
  }
}
export async function seedClaim(i: Invocation, ids: readonly number[] = [1]) {
  const w = await i.begin();
  await w.guard();
  for (const id of participants(ids)) await w.insert(id);
  await w.lock(ids);
  await w.projection();
  const r = await w.revision();
  await w.checkpoint(ids, r, ids.length);
  await w.commit();
}
let evidenceBytes = 0,
  evidenceEvents = 0;
export function report(id: string, details: unknown) {
  // Only caller-supplied bounded aggregates/statement IDs, never SQL, errors or capability objects.
  const value = boundedJson({ event: "portable_d1_evidence", id, details }, 4096);
  evidenceBytes += Buffer.byteLength(value);
  evidenceEvents++;
  requireD1(evidenceBytes <= 65_536 && evidenceEvents <= 64, "D1_EVIDENCE_LIMIT");
  console.info(value);
}
