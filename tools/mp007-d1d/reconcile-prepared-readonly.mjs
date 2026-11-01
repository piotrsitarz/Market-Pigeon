// Read-only forensic snapshots for one retained tuple. No admission, test,
// application-table reads, prepared resolution, DDL/DML or cleanup entry point.
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";
import {
  readBoundedFile,
  validateTarget,
  requireD1,
  within,
} from "../../packages/db/test/metadataPortableD1Support.ts";
import { localDocker } from "../../packages/db/test/dockerTestSupport.ts";
const require = createRequire(new URL("../../packages/db/package.json", import.meta.url));
const pg = require("pg");
const expected = Object.freeze({
  containerId: "eb08b72a308a0757a6feab6f26ac49685612c00372b29e1d30e60b31d8f4716d",
  nonce: "2dfeca7d1fec41d28e210f9c013ead09",
  endpoint: "npipe:////./pipe/dockerDesktopLinuxEngine",
  port: 53780,
  system: "7702549985269162023",
  gid: "mp_d1_62d56f9712af4cf88808b9dcc33c2aad",
  owner: "mp_d1_worker_2fe6f44cff6f",
  database: "mp_d1_e974d21e67a64086a7ee959402a29ae6",
  xid: "775",
  prepared_at: "2026-10-31T08:37:02.005865Z",
});
const evidence = {
  event: "d1d_retained_prepared_readonly_forensics",
  status: "PREPARING",
  expected,
  frames: [],
};
let dispatches = 0;
let stage = "arguments";
const started = performance.now();
const censusSql = `SELECT
  (SELECT count(*)::int FROM pg_catalog.pg_prepared_xacts) AS prepared,
  (SELECT coalesce(jsonb_agg(t ORDER BY t.gid),'[]'::jsonb) FROM
    (SELECT gid,owner::text AS owner,database::text AS database,transaction::text AS xid,
     to_char(prepared AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS prepared_at
     FROM pg_catalog.pg_prepared_xacts ORDER BY gid LIMIT 2) t) AS tuples,
  (SELECT count(*)::int FROM pg_catalog.pg_database WHERE NOT datistemplate AND datname NOT IN ('postgres',$1)) AS databases,
  (SELECT coalesce(jsonb_agg(t ORDER BY t.datname),'[]'::jsonb) FROM
    (SELECT oid::text AS oid,datname,pg_catalog.pg_get_userbyid(datdba) AS owner,datallowconn,datistemplate
     FROM pg_catalog.pg_database WHERE NOT datistemplate AND datname NOT IN ('postgres',$1) ORDER BY datname LIMIT 2) t) AS database_metadata,
  (SELECT count(*)::int FROM pg_catalog.pg_roles WHERE rolname !~ '^pg_' AND rolname<>$2) AS roles,
  (SELECT coalesce(jsonb_agg(t ORDER BY t.rolname),'[]'::jsonb) FROM
    (SELECT oid::text AS oid,rolname,rolsuper,rolcanlogin,rolcreatedb,rolcreaterole,rolinherit,rolreplication,rolbypassrls
     FROM pg_catalog.pg_roles WHERE rolname !~ '^pg_' AND rolname<>$2 ORDER BY rolname LIMIT 4) t) AS role_metadata`;
const locksSql = `SELECT locktype,database::text AS database_oid,relation::text AS relation_oid,
  page,tuple,virtualxid,transactionid::text AS xid,classid::text,objid::text,objsubid,
  virtualtransaction,pid,mode,granted,fastpath,waitstart::text,count(*) OVER()::int AS total_rows
  FROM pg_catalog.pg_locks WHERE pid IS NULL OR database=$1::oid OR transactionid=$2::xid OR locktype='virtualxid'
  ORDER BY pid NULLS FIRST,virtualtransaction,locktype,relation,mode LIMIT 129`;
const activitySql = `SELECT pid,datid::text AS database_oid,datname,usename,backend_type,state,
  wait_event_type,wait_event,backend_xid::text AS xid,backend_xmin::text AS xmin,
  pid=pg_catalog.pg_backend_pid() AS own_session,
  query='SELECT mp_d1.admission_read() AS control' AS exact_admission_query,
  pg_catalog.pg_blocking_pids(pid) AS blocking_pids,count(*) OVER()::int AS total_rows
  FROM pg_catalog.pg_stat_activity WHERE backend_type='client backend' ORDER BY pid LIMIT 17`;
async function run(args) {
  requireD1(args.length === 2 && args[0] === "--target-file", "D1_FORENSIC_ARGUMENTS");
  const target = validateTarget(JSON.parse(await readBoundedFile(args[1], 16_384)));
  requireD1(
    target.kind === "docker" &&
      target.target.containerId === expected.containerId &&
      target.target.runId === expected.nonce &&
      target.target.port === expected.port &&
      target.target.dockerEndpoint === expected.endpoint &&
      target.target.user === "mp_b2ba_verify" &&
      target.target.database === "mp_b2ba_bootstrap",
    "D1_FORENSIC_TARGET",
  );
  const docker = localDocker(expected.endpoint);
  stage = "docker_control_identity_before_sql";
  const control = await docker.run("version", [
    "exec",
    expected.containerId,
    "env",
    "LC_ALL=C",
    "pg_controldata",
    "/var/lib/postgresql/data",
  ]);
  const version = await docker.run("version", [
    "exec",
    expected.containerId,
    "postgres",
    "--version",
  ]);
  requireD1(
    control.match(/Database system identifier:\s+(\d{10,20})/)?.[1] === expected.system &&
      /^postgres \(PostgreSQL\) 16\.11\b/.test(version.trim()),
    "D1_FORENSIC_DOCKER_IDENTITY",
  );
  evidence.dockerControlIdentity = {
    systemIdentifier: expected.system,
    binaryVersion: version.trim(),
    beforeSql: true,
  };
  const config = {
    host: "127.0.0.1",
    port: expected.port,
    user: target.target.user,
    password: target.target.password,
    ssl: false,
    connectionTimeoutMillis: 500,
    statement_timeout: 500,
    lock_timeout: 500,
    idle_in_transaction_session_timeout: 1_000,
    options: "-c default_transaction_read_only=on -c search_path=pg_catalog",
    application_name: "mp-d1d-retained-lock-forensics",
    client_encoding: "UTF8",
  };
  const query = async (client, name, sql, values = [], maxRows = 1) => {
    stage = name;
    requireD1(
      dispatches < 12 &&
        performance.now() - started < 30_000 &&
        /^\s*(SELECT|WITH)\b/.test(sql) &&
        !sql.includes(";"),
      "D1_FORENSIC_BOUND",
    );
    dispatches++;
    const begin = performance.now();
    const result = await within(
      client.query(sql, values),
      1_000,
      () => void client.end().catch(() => {}),
    );
    requireD1(
      result.rowCount === result.rows.length && result.rows.length <= maxRows,
      "D1_FORENSIC_ROW_BOUND",
    );
    if (result.rows.length && Object.hasOwn(result.rows[0], "total_rows"))
      requireD1(result.rows[0].total_rows === result.rows.length, "D1_FORENSIC_TRUNCATION");
    evidence.frames.push({ name, rows: result.rows, ms: performance.now() - begin });
    return result.rows;
  };
  const identity = async (client, database, name) => {
    const rows = await query(
      client,
      name,
      `SELECT current_database() AS database,session_user AS role,
      current_setting('server_version_num')::int AS version,(pg_control_system()).system_identifier::text AS system,
      current_setting('max_prepared_transactions')::int AS slots,current_setting('default_transaction_read_only') AS readonly,
      pg_is_in_recovery() AS recovery,pg_backend_pid() AS pid,
      current_setting('fsync') AS fsync,current_setting('full_page_writes') AS full_page_writes,
      current_setting('synchronous_commit') AS synchronous_commit`,
    );
    const r = rows[0];
    requireD1(
      rows.length === 1 &&
        r.database === database &&
        r.role === config.user &&
        r.version === 160011 &&
        r.system === expected.system &&
        r.slots === 1 &&
        r.readonly === "on" &&
        r.recovery === false &&
        r.fsync === "on" &&
        r.full_page_writes === "on" &&
        r.synchronous_commit === "on",
      "D1_FORENSIC_SQL_IDENTITY",
    );
  };
  const census = async (client, name) => {
    const rows = await query(client, name, censusSql, [target.target.database, config.user]);
    const r = rows[0];
    requireD1(
      rows.length === 1 &&
        r.prepared === 1 &&
        r.tuples.length === 1 &&
        r.databases === 1 &&
        r.database_metadata.length === 1 &&
        r.roles === 3 &&
        r.role_metadata.length === 3,
      "D1_FORENSIC_FOREIGN_OR_MISSING_WORK",
    );
    const tuple = r.tuples[0];
    requireD1(
      ["gid", "owner", "database", "xid", "prepared_at"].every(
        (key) => tuple[key] === expected[key],
      ),
      "D1_FORENSIC_TUPLE_CHANGED",
    );
    requireD1(
      r.database_metadata[0].datname === expected.database &&
        r.database_metadata[0].owner === config.user &&
        r.database_metadata[0].datallowconn === true &&
        r.database_metadata[0].datistemplate === false,
      "D1_FORENSIC_DATABASE_LINEAGE",
    );
    const roles = ["mp_d1_owner_2fe6f44cff6f", "mp_d1_admission_2fe6f44cff6f", expected.owner];
    requireD1(
      r.role_metadata.every(
        (role) =>
          roles.includes(role.rolname) &&
          !role.rolsuper &&
          !role.rolcreatedb &&
          !role.rolcreaterole &&
          !role.rolinherit &&
          !role.rolreplication &&
          !role.rolbypassrls &&
          role.rolcanlogin === (role.rolname !== roles[0]),
      ) && new Set(r.role_metadata.map((role) => role.rolname)).size === 3,
      "D1_FORENSIC_ROLE_LINEAGE",
    );
    return r;
  };
  const session = async (database, action) => {
    const client = new pg.Client({ ...config, database });
    client.on("error", () => {});
    try {
      await within(client.connect(), 1_000, () => void client.end().catch(() => {}));
      await action(client);
    } finally {
      await within(client.end(), 1_000);
    }
  };
  let databaseOid;
  await session(target.target.database, async (client) => {
    await identity(client, target.target.database, "bootstrap_identity");
    const before = await census(client, "bootstrap_global_census");
    databaseOid = before.database_metadata[0].oid;
    await query(
      client,
      "bootstrap_unfiltered_detached_and_related_locks",
      locksSql,
      [databaseOid, expected.xid],
      128,
    );
    const clients = await query(client, "bootstrap_clients_and_blockers", activitySql, [], 16);
    requireD1(
      clients.every((row) => row.own_session),
      "D1_FORENSIC_UNEXPECTED_CLIENT",
    );
  });
  await session(expected.database, async (client) => {
    await identity(client, expected.database, "fixture_identity");
    await census(client, "fixture_global_census_before_locks");
    const relations = await query(
      client,
      "fixture_relation_metadata",
      `SELECT c.oid::text AS relation_oid,
      n.oid::text AS namespace_oid,n.nspname,c.relname,c.relkind,c.relpersistence,c.relfilenode::text,
      pg_get_userbyid(c.relowner) AS relation_owner,pg_get_userbyid(n.nspowner) AS namespace_owner,
      (SELECT oid::text FROM pg_database WHERE datname=current_database()) AS database_oid
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='mp_d1' AND c.relkind IN ('r','i') ORDER BY c.oid LIMIT 17`,
      [],
      16,
    );
    const controls = relations.filter(
      (row) => row.relname === "execution_control" && row.relkind === "r",
    );
    const probes = relations.filter((row) => row.relname === "probe" && row.relkind === "r");
    requireD1(
      controls.length === 1 &&
        probes.length === 1 &&
        relations.every(
          (row) =>
            row.database_oid === databaseOid &&
            row.relation_owner === "mp_d1_owner_2fe6f44cff6f" &&
            row.namespace_owner === "mp_d1_owner_2fe6f44cff6f",
        ),
      "D1_FORENSIC_RELATION_LINEAGE",
    );
    const locks = await query(
      client,
      "fixture_unfiltered_detached_and_related_locks",
      locksSql,
      [databaseOid, expected.xid],
      128,
    );
    const anchors = locks.filter(
      (row) =>
        row.pid === null &&
        row.locktype === "transactionid" &&
        row.xid === expected.xid &&
        row.mode === "ExclusiveLock" &&
        row.granted === true,
    );
    requireD1(
      anchors.length === 1 && typeof anchors[0].virtualtransaction === "string",
      "D1_FORENSIC_PREPARED_ANCHOR_AMBIGUOUS",
    );
    const held = locks.filter(
      (row) => row.pid === null && row.virtualtransaction === anchors[0].virtualtransaction,
    );
    evidence.correlation = {
      databaseOid,
      controlRelationOid: controls[0].relation_oid,
      probeRelationOid: probes[0].relation_oid,
      preparedTransactionAnchor: anchors[0],
      allLocksOnObservedPreparedVirtualtransaction: held,
      oldVirtualtransactionExpression: "-1/" + expected.xid,
      oldExpressionMatchesDetachedLocks: locks.filter(
        (row) => row.pid === null && row.virtualtransaction === "-1/" + expected.xid,
      ).length,
      actualControlLocks: held.filter(
        (row) =>
          row.locktype === "relation" &&
          row.database_oid === databaseOid &&
          row.relation_oid === controls[0].relation_oid,
      ),
      actualTupleLocks: held.filter((row) => row.locktype === "tuple"),
      actualVirtualxidLocks: held.filter((row) => row.locktype === "virtualxid"),
    };
    await query(
      client,
      "one_snapshot_old_and_observed_anchor_predicates",
      `WITH held AS MATERIALIZED
      (SELECT * FROM pg_locks WHERE pid IS NULL), anchor AS MATERIALIZED
      (SELECT * FROM held WHERE locktype='transactionid' AND transactionid=$1::xid AND mode='ExclusiveLock' AND granted)
      SELECT (SELECT count(*)::int FROM anchor) AS anchor_count,
      (SELECT count(*)::int FROM held WHERE virtualtransaction='-1/'||$1) AS old_join_rows,
      EXISTS(SELECT 1 FROM held WHERE virtualtransaction='-1/'||$1 AND locktype='relation' AND database=$2::oid AND relation=$3::oid AND mode='RowExclusiveLock' AND granted) AS old_control_lock,
      EXISTS(SELECT 1 FROM held h JOIN anchor a ON h.virtualtransaction=a.virtualtransaction WHERE h.locktype='relation' AND h.database=$2::oid AND h.relation=$3::oid AND h.mode='RowExclusiveLock' AND h.granted) AS observed_anchor_control_lock,
      (SELECT count(*)::int FROM held WHERE locktype='virtualxid') AS prepared_virtualxid_lock_count`,
      [expected.xid, databaseOid, controls[0].relation_oid],
    );
    const clients = await query(client, "fixture_clients_and_blockers", activitySql, [], 16);
    requireD1(
      clients.every((row) => row.own_session),
      "D1_FORENSIC_UNEXPECTED_CLIENT",
    );
    await census(client, "final_global_census_unchanged");
  });
  evidence.status = "PASS_READONLY_RECONCILIATION";
}
void run(process.argv.slice(2))
  .catch((error) => {
    evidence.status = "STOPPED_INCONCLUSIVE";
    evidence.failureCode =
      typeof error?.code === "string" && /^D1_[A-Z0-9_]+$/.test(error.code)
        ? error.code
        : "D1_FORENSIC_FAILED";
    process.exitCode = 1;
  })
  .finally(() => {
    evidence.stage = stage;
    evidence.sqlDispatches = dispatches;
    evidence.elapsedMs = performance.now() - started;
    evidence.readOnly = true;
    evidence.recoveryOrAdmissionDispatched = false;
    evidence.applicationDataRead = false;
    const text = JSON.stringify(evidence);
    if (Buffer.byteLength(text) <= 131_072) console.info(text);
    else {
      console.error("D1_FORENSIC_EVIDENCE_BOUND");
      process.exitCode = 1;
    }
  });
