// Verification-only infrastructure; no application singleton or dotenv import.
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import pg from "pg";
import { localDocker, parseDockerJson, validateLocalEndpoint } from "./dockerTestSupport.js";

// Immutable digest of the reviewed local PostgreSQL 16 image. Runtime version is checked too.
export const POSTGRES_IMAGE =
  "postgres:16@sha256:056b54f00419b49289227ab12d09df508543883f407fe9935a2cec430ef8aa8d";
export type TestTarget = {
  containerId: string;
  port: number;
  user: string;
  password: string;
  database: string;
  runId: string;
  ci: boolean;
  dockerEndpoint: string;
};

export function checkTarget(value: TestTarget): void {
  validateLocalEndpoint(value.dockerEndpoint);
  if (
    !/^[0-9a-f]{64}$/.test(value.containerId) ||
    !/^[0-9a-f]{32}$/.test(value.runId) ||
    !Number.isInteger(value.port) ||
    value.port < 1024 ||
    value.port > 65535 ||
    value.user !== "mp_b2ba_verify" ||
    value.database !== "mp_b2ba_bootstrap" ||
    typeof value.password !== "string" ||
    value.password.length < 16 ||
    typeof value.ci !== "boolean"
  )
    throw new Error("B2BA_INVALID_TARGET");
}

export async function until(
  check: () => boolean | Promise<boolean>,
  label: string,
  ms = 3_000,
): Promise<void> {
  const end = performance.now() + ms;
  while (!(await check())) {
    if (performance.now() >= end) throw new Error(`B2BA_BARRIER_${label}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

export async function inspectTarget(target: TestTarget): Promise<void> {
  checkTarget(target);
  const docker = localDocker(target.dockerEndpoint);
  type Container = {
    Id: string;
    Name: string;
    Config: { Env: string[]; Image: string; Labels?: Record<string, string> };
    HostConfig: { Tmpfs?: Record<string, string> };
    Mounts: Array<{ Destination: string; Type: string }>;
    NetworkSettings: { Ports: Record<string, Array<{ HostIp: string; HostPort: string }>> };
    State: { Health?: { Status: string } };
  };
  const inspect = async () =>
    parseDockerJson<Container[]>(
      await docker.run("inspect", ["inspect", target.containerId]),
      "inspect",
    )[0];
  const info = await inspect();
  const env = new Map<string, string>(
    (info.Config.Env as string[]).map((entry) => {
      const index = entry.indexOf("=");
      return [entry.slice(0, index), entry.slice(index + 1)];
    }),
  );
  const bindings = info.NetworkSettings.Ports["5432/tcp"] as Array<{
    HostIp: string;
    HostPort: string;
  }>;
  const local = !target.ci;
  if (
    info.Id !== target.containerId ||
    info.Config.Image !== POSTGRES_IMAGE ||
    env.get("POSTGRES_USER") !== target.user ||
    env.get("POSTGRES_DB") !== target.database ||
    env.get("POSTGRES_PASSWORD") !== target.password ||
    !bindings?.some(
      (b) => Number(b.HostPort) === target.port && (local ? b.HostIp === "127.0.0.1" : true),
    ) ||
    (local &&
      (info.Config.Labels?.["market-pigeon.b2ba"] !== target.runId ||
        info.Name !== `/mp-b2ba-${target.runId}` ||
        bindings.some((b) => b.HostIp !== "127.0.0.1"))) ||
    info.HostConfig.Tmpfs?.["/var/lib/postgresql/data"] === undefined ||
    info.Mounts.some((m) => m.Destination === "/var/lib/postgresql/data" && m.Type !== "tmpfs") ||
    (target.ci && process.env.GITHUB_ACTIONS !== "true")
  )
    throw new Error("B2BA_CONTAINER_MISMATCH");
  const version = await docker.run("version", [
    "exec",
    target.containerId,
    "postgres",
    "--version",
  ]);
  const storage = await docker.run("version", [
    "exec",
    target.containerId,
    "stat",
    "--file-system",
    "--format=%T",
    "/var/lib/postgresql/data",
  ]);
  if (storage.trim() !== "tmpfs") throw new Error("B2BA_DISPOSABLE_STORAGE_REQUIRED");
  if (!/^postgres \(PostgreSQL\) 16\./.test(version)) throw new Error("B2BA_WRONG_SERVER_VERSION");
  await until(
    async () => (await inspect()).State.Health?.Status === "healthy",
    "CONTAINER_HEALTH",
    25_000,
  );
}

export function connection(target: TestTarget, database = target.database): pg.ClientConfig {
  return {
    host: "127.0.0.1",
    port: target.port,
    user: target.user,
    password: target.password,
    database,
    ssl: false,
    connectionTimeoutMillis: 1_000,
    statement_timeout: 2_000,
    idle_in_transaction_session_timeout: 5_000,
    application_name: `mp-b2ba-${target.runId}`,
    pipeline: false,
  };
}

export async function createHarness() {
  const raw = process.env.MP_PG_VERIFIED_TARGET;
  if (!raw) throw new Error("B2BA_EXPLICIT_TEST_TARGET_REQUIRED");
  const target = JSON.parse(raw) as TestTarget;
  await inspectTarget(target); // Before opening a connection or issuing SQL.
  const admin = new pg.Client(connection(target));
  admin.on("error", () => {});
  await admin.connect();
  const dbName = `mp_b2ba_${randomUUID().replaceAll("-", "")}`;
  const clients = new Set<pg.Client>();
  let created = false;
  try {
    const identity = (
      await admin.query(`SELECT current_database() AS db, current_user AS role,
      current_setting('server_version_num')::int AS version, pg_is_in_recovery() AS recovery,
      current_setting('synchronous_commit') AS synchronous_commit, current_setting('fsync') AS fsync,
      current_setting('full_page_writes') AS full_page_writes`)
    ).rows[0];
    if (
      identity.db !== target.database ||
      identity.role !== target.user ||
      identity.version < 160000 ||
      identity.version >= 170000 ||
      identity.recovery ||
      identity.synchronous_commit !== "on" ||
      identity.fsync !== "on" ||
      identity.full_page_writes !== "on"
    )
      throw new Error("B2BA_IDENTITY_OR_DURABILITY_MISMATCH");
    // Identifier is generated locally, validated, and quoted by the driver.
    await admin.query(`CREATE DATABASE ${pg.escapeIdentifier(dbName)}`);
    created = true;
    const observer = new pg.Client(connection(target, dbName));
    observer.on("error", () => {});
    clients.add(observer);
    await observer.connect();
    const directory = new URL("../prisma/migrations/", import.meta.url);
    const migrations = (await readdir(directory))
      .filter((name) => /^\d{14}_[a-z0-9_]+$/.test(name))
      .sort();
    if (migrations.length !== 7) throw new Error("B2BA_EXPECTED_SEVEN_MIGRATIONS");
    for (const name of migrations)
      await observer.query(await readFile(new URL(`${name}/migration.sql`, directory), "utf8"));
    await observer.query(
      `CREATE TABLE b2ba_probe (id integer PRIMARY KEY, value integer NOT NULL)`,
    );
    console.info(
      JSON.stringify({
        event: "postgres_database_verified",
        database: dbName,
        version: identity.version,
        migrations: migrations.length,
        durability: "on/on/on",
      }),
    );
    return {
      target,
      dbName,
      observer,
      config: connection(target, dbName),
      async client() {
        const client = new pg.Client(connection(target, dbName));
        client.on("error", () => {});
        clients.add(client);
        await client.connect();
        return client;
      },
      async close() {
        let clean = false;
        try {
          await Promise.all([...clients].map((client) => client.end()));
          await until(
            async () =>
              (await admin.query("SELECT 1 FROM pg_stat_activity WHERE datname=$1", [dbName]))
                .rowCount === 0,
            "NO_REMAINING_BACKENDS",
          );
          clean = true;
        } finally {
          // Failure cleanup never turns a detected session leak into a passing assertion.
          try {
            await admin.query(`DROP DATABASE ${pg.escapeIdentifier(dbName)} WITH (FORCE)`);
            const remaining = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [
              dbName,
            ]);
            if (remaining.rowCount !== 0) throw new Error("B2BA_DATABASE_LEAK");
            console.info(
              JSON.stringify({
                event: "postgres_database_removed",
                database: dbName,
                cleanSessions: clean,
              }),
            );
          } finally {
            await admin.end();
          }
        }
      },
    };
  } catch (error) {
    await Promise.all([...clients].map((client) => client.end()));
    if (created) await admin.query(`DROP DATABASE ${pg.escapeIdentifier(dbName)} WITH (FORCE)`);
    await admin.end();
    throw error;
  }
}

export type Harness = Awaited<ReturnType<typeof createHarness>>;
