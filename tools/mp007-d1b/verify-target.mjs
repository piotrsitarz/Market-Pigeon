// Proposed D1-B preflight. Read-only SQL; no fixture, tests, provisioning or cleanup.
// Run only after separately authorized provisioning. Never imports dotenv.
import { createRequire } from "node:module";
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
} from "../../packages/db/test/metadataPortableD1Support.ts";
import { localDocker, parseDockerJson } from "../../packages/db/test/dockerTestSupport.ts";

const require = createRequire(new URL("../../packages/db/package.json", import.meta.url));
const pg = require("pg");
const expected = {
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
  max_prepared_transactions: "0",
  max_connections: "16",
  max_wal_size: "64MB",
  min_wal_size: "32MB",
  default_transaction_read_only: "on",
};

async function main() {
  const args = process.argv.slice(2);
  requireD1(args.length === 2 && args[0] === "--target-file", "D1_PREFLIGHT_ARGUMENTS");
  const authorization = { group: "safe", phrase: EXECUTION_PHRASE, resolvePrepared: false };
  authorize(authorization); // Same rejection of ambient PG*/database URLs as the launcher.
  const target = await within(
    verifyTarget(JSON.parse(await readBoundedFile(args[1], 16_384)), authorization),
    45_000,
  );
  requireD1(target.kind === "docker", "D1_PREFLIGHT_DOCKER_ONLY");
  const docker = localDocker(target.target.dockerEndpoint);
  const info = parseDockerJson(
    await docker.run("inspect", ["inspect", target.target.containerId]),
    "inspect",
  );
  requireD1(info.length === 1, "D1_PREFLIGHT_INSPECTION");
  const limits = info[0].HostConfig;
  requireD1(
    limits.Memory === 536_870_912 &&
      limits.MemorySwap === 536_870_912 &&
      limits.NanoCpus === 1_000_000_000 &&
      limits.PidsLimit === 64 &&
      limits.RestartPolicy.Name === "no" &&
      limits.Tmpfs["/var/lib/postgresql/data"] === "rw,size=256m" &&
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
  requireD1(system, "D1_PREFLIGHT_SYSTEM_ID");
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
  let receipt;
  const query = async (sql, values = []) => {
    requireD1(++dispatches <= 5, "D1_PREFLIGHT_SQL_LIMIT");
    return within(client.query(sql, values), 1_000, () => void client.end().catch(() => {}));
  };
  try {
    await within(client.connect(), 1_000, () => void client.end().catch(() => {}));
    const identity = await query(
      `SELECT current_database() AS db, session_user AS role,
        current_setting('server_version_num')::int AS version,
        pg_is_in_recovery() AS recovery, current_setting('data_directory') AS directory,
        (pg_control_system()).system_identifier::text AS system, rolsuper, rolcanlogin
        FROM pg_roles WHERE rolname=session_user`,
    );
    requireD1(identity.rowCount === 1, "D1_PREFLIGHT_IDENTITY");
    const row = identity.rows[0];
    requireD1(
      row.db === target.target.database &&
        row.role === target.target.user &&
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
    requireD1(peers.rowCount === 1 && peers.rows[0].n === 0, "D1_PREFLIGHT_PEERS");
    const census = await readTargetCensus(query, target.target.database, target.target.user);
    const hba = await query(
      "SELECT count(*)::int AS n, bool_and(error IS NULL AND auth_method IN ('scram-sha-256','reject')) AS safe FROM pg_hba_file_rules",
    );
    requireD1(
      hba.rowCount === 1 &&
        Number.isInteger(hba.rows[0].n) &&
        hba.rows[0].n > 0 &&
        hba.rows[0].safe === true,
      "D1_PREFLIGHT_HBA",
    );
    const settings = await query(
      "SELECT name, current_setting(name) AS value FROM pg_settings WHERE name=ANY($1::text[])",
      [Object.keys(expected)],
    );
    const actual = new Map(settings.rows.map((entry) => [entry.name, entry.value]));
    requireD1(
      settings.rowCount === Object.keys(expected).length &&
        actual.size === Object.keys(expected).length &&
        Object.entries(expected).every(([name, value]) => actual.get(name) === value),
      "D1_PREFLIGHT_SETTINGS",
    );
    receipt = {
      event: "d1_readonly_preflight_passed",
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
      settingsVerified: Object.keys(expected).length,
      logging: { driver: "local", maxSize: "1m", maxFile: "1", compress: "false" },
      fixtureInstalled: false,
    };
  } finally {
    await within(client.end(), 1_000);
  }
  console.info(JSON.stringify(receipt));
}

void main().catch(() => {
  // Never expose pg/Docker errors, SQL text, the manifest or credentials.
  console.error("D1_READONLY_PREFLIGHT_FAILED");
  process.exitCode = 1;
});
