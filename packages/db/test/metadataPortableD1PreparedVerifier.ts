// Read-only D1-D preflight. Importing performs no I/O; no fixture or suite entry.
import pg from "pg";
import {
  authorize,
  baseConfig,
  EXECUTION_PHRASE,
  readBoundedFile,
  readTargetCensus,
  requireD1,
  serverCode,
  verifyTarget,
  within,
} from "./metadataPortableD1Support.js";
import { localDocker, parseDockerJson } from "./dockerTestSupport.js";

export const PREPARED_TARGET_SETTINGS = Object.freeze({
  synchronous_commit: "on",
  fsync: "on",
  full_page_writes: "on",
  shared_preload_libraries: "pg_stat_statements",
  "pg_stat_statements.track": "all",
  "pg_stat_statements.track_utility": "off",
  compute_query_id: "on",
  session_preload_libraries: "",
  local_preload_libraries: "",
  log_parameter_max_length: "0",
  log_parameter_max_length_on_error: "0",
  log_statement: "none",
  log_min_duration_statement: "-1",
  log_min_duration_sample: "-1",
  log_transaction_sample_rate: "0",
  log_min_error_statement: "panic",
  password_encryption: "scram-sha-256",
  max_prepared_transactions: "1",
  max_connections: "16",
  max_wal_size: "64MB",
  min_wal_size: "32MB",
  default_transaction_read_only: "on",
});
const dependencies = { verifyTarget, readBoundedFile, localDocker };
export async function verifyPreparedTarget(args: readonly string[], deps = dependencies) {
  requireD1(args.length === 2 && args[0] === "--target-file", "D1_PREFLIGHT_ARGUMENTS");
  const authorization = {
    group: "prepared" as const,
    phrase: EXECUTION_PHRASE,
    resolvePrepared: true,
  };
  authorize(authorization);
  const target = await within(
    deps.verifyTarget(JSON.parse(await deps.readBoundedFile(args[1], 16_384)), authorization),
    45_000,
  );
  requireD1(target.kind === "docker", "D1_PREFLIGHT_DOCKER_ONLY");
  const docker = deps.localDocker(target.target.dockerEndpoint);
  type Inspection = {
    Config: { Labels?: Record<string, string> };
    HostConfig: {
      Memory: number;
      MemorySwap: number;
      NanoCpus: number;
      PidsLimit: number;
      RestartPolicy: { Name: string };
      Tmpfs: Record<string, string>;
      LogConfig: { Type: string; Config: Record<string, string> };
    };
  };
  const info = parseDockerJson<Inspection[]>(
    await docker.run("inspect", ["inspect", target.target.containerId]),
    "inspect",
  );
  requireD1(
    info.length === 1 && info[0].Config.Labels?.["market-pigeon.purpose"] === "mp007-d1d-prepared",
    "D1_PREFLIGHT_INSPECTION",
  );
  const limits = info[0].HostConfig;
  requireD1(
    limits.Memory === 536_870_912 &&
      limits.MemorySwap === 536_870_912 &&
      limits.NanoCpus === 1_000_000_000 &&
      limits.PidsLimit === 64 &&
      limits.RestartPolicy.Name === "no" &&
      (target.storage
        ? Object.keys(limits.Tmpfs ?? {}).length === 0
        : limits.Tmpfs["/var/lib/postgresql/data"] === "rw,size=256m") &&
      limits.LogConfig.Type === "local" &&
      limits.LogConfig.Config["max-size"] === "1m" &&
      limits.LogConfig.Config["max-file"] === "1" &&
      limits.LogConfig.Config.compress === "false",
    "D1_PREFLIGHT_RESOURCE_LIMITS",
  );
  const control = await docker.run("version", [
    "exec",
    target.target.containerId,
    "env",
    "LC_ALL=C",
    "pg_controldata",
    "/var/lib/postgresql/data",
  ]);
  const system = control.match(/Database system identifier:\s+(\d{10,20})/)?.[1];
  requireD1(
    system && (!target.storage || system === target.storage.systemIdentifier),
    "D1_PREFLIGHT_SYSTEM_ID",
  );
  const config = { ...baseConfig(target), options: "-c default_transaction_read_only=on" };
  const wrong = new pg.Client({ ...config, password: "invalid-" + target.target.password });
  wrong.on("error", () => {});
  try {
    let code;
    try {
      await within(wrong.connect(), 1_000, () => void wrong.end().catch(() => {}));
    } catch (error) {
      code = serverCode(error);
    }
    requireD1(code === "28P01", "D1_PREFLIGHT_PASSWORD_AUTH");
  } finally {
    await within(wrong.end(), 1_000);
  }
  const client = new pg.Client(config);
  client.on("error", () => {});
  let dispatches = 0;
  const query = async (sql: string, values: unknown[] = []) => {
    requireD1(++dispatches <= 5, "D1_PREFLIGHT_SQL_LIMIT");
    return within(client.query(sql, values), 1_000, () => void client.end().catch(() => {}));
  };
  try {
    await within(client.connect(), 1_000, () => void client.end().catch(() => {}));
    const identity = await query(`SELECT current_database() AS db,session_user AS role,
      current_setting('server_version_num')::int AS version,pg_is_in_recovery() AS recovery,
      current_setting('data_directory') AS directory,(pg_control_system()).system_identifier::text AS system,
      rolsuper,rolcanlogin FROM pg_roles WHERE rolname=session_user`);
    requireD1(identity.rowCount === 1 && identity.rows.length === 1, "D1_PREFLIGHT_IDENTITY");
    const row = identity.rows[0];
    requireD1(
      row.db === target.target.database &&
        row.role === target.target.user &&
        Number.isInteger(row.version) &&
        row.version >= 160000 &&
        row.version < 170000 &&
        row.recovery === false &&
        row.directory === "/var/lib/postgresql/data" &&
        row.system === system &&
        row.rolsuper === true &&
        row.rolcanlogin === true,
      "D1_PREFLIGHT_IDENTITY",
    );
    const peers = await query(
      "SELECT count(*)::int AS n FROM pg_stat_activity WHERE backend_type='client backend' AND pid<>pg_backend_pid()",
    );
    requireD1(
      peers.rowCount === 1 && peers.rows.length === 1 && peers.rows[0].n === 0,
      "D1_PREFLIGHT_PEERS",
    );
    const census = await readTargetCensus(query, target.target.database, target.target.user);
    const hba = await query(
      "SELECT count(*)::int AS n,bool_and(error IS NULL AND auth_method IN ('scram-sha-256','reject')) AS safe FROM pg_hba_file_rules",
    );
    requireD1(
      hba.rowCount === 1 &&
        hba.rows.length === 1 &&
        Number.isInteger(hba.rows[0].n) &&
        hba.rows[0].n > 0 &&
        hba.rows[0].safe === true,
      "D1_PREFLIGHT_HBA",
    );
    const settings = await query(
      "SELECT name,current_setting(name) AS value FROM pg_settings WHERE name=ANY($1::text[])",
      [Object.keys(PREPARED_TARGET_SETTINGS)],
    );
    const actual = new Map(settings.rows.map((entry) => [entry.name, entry.value]));
    requireD1(
      settings.rowCount === Object.keys(PREPARED_TARGET_SETTINGS).length &&
        settings.rows.length === settings.rowCount &&
        actual.size === settings.rowCount &&
        Object.entries(PREPARED_TARGET_SETTINGS).every(
          ([name, value]) => actual.get(name) === value,
        ),
      "D1_PREFLIGHT_SETTINGS",
    );
    return {
      event: "d1d_readonly_preflight_passed",
      containerId: target.target.containerId,
      runId: target.target.runId,
      host: "127.0.0.1",
      port: target.target.port,
      version: row.version,
      systemIdentifier: system,
      census,
      sqlDispatches: dispatches,
      readOnly: true,
      passwordRejection: "28P01",
      peerBackends: 0,
      hbaRuleCount: hba.rows[0].n,
      settingsVerified: Object.keys(PREPARED_TARGET_SETTINGS).length,
      logging: { driver: "local", maxSize: "1m", maxFile: "1", compress: "false" },
      fixtureInstalled: false,
    };
  } finally {
    await within(client.end(), 1_000);
  }
}
