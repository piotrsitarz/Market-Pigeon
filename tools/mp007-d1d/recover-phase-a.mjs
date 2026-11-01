// One newly authorized exact-tuple Phase A. No suite, admission or cleanup.
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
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
const resolutionSql = "ROLLBACK PREPARED 'mp_d1_62d56f9712af4cf88808b9dcc33c2aad'";
const evidence = {
  event: "d1d_exact_tuple_recovery_phase_a",
  status: "PREPARING",
  expected,
  limits: {
    sql: 20,
    connections: 3,
    mutableDispatches: 1,
    wallMs: 30000,
    serverMs: 500,
    clientMs: 1000,
  },
  frames: [],
  rollback: { dispatched: false, acknowledged: false },
  fixtureCleanupExecuted: false,
  admissionExecuted: false,
  D1SuiteExecuted: false,
};
const canonical = (value) =>
  JSON.stringify(value, function (_key, item) {
    return item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((key) => [key, item[key]]),
        )
      : item;
  });
const hash = (value) => createHash("sha256").update(canonical(value)).digest("hex");
let dispatches = 0,
  connections = 0,
  stage = "arguments",
  activeClient;
const started = performance.now();
const remaining = () => Math.min(1000, 30000 - (performance.now() - started));
const peersProjection = `(SELECT count(*)::int FROM pg_catalog.pg_stat_activity WHERE backend_type='client backend' AND pid<>pg_backend_pid()) AS peers`;
const censusSql = `SELECT
 (SELECT count(*)::int FROM pg_catalog.pg_prepared_xacts) AS prepared,
 (SELECT coalesce(jsonb_agg(t ORDER BY t.gid),'[]'::jsonb) FROM
  (SELECT gid,owner::text AS owner,database::text AS database,transaction::text AS xid,
   to_char(prepared AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS prepared_at
   FROM pg_catalog.pg_prepared_xacts ORDER BY gid LIMIT 2) t) AS tuples,
 (SELECT count(*)::int FROM pg_catalog.pg_database WHERE NOT datistemplate AND datname NOT IN ('postgres','mp_b2ba_bootstrap')) AS databases,
 (SELECT coalesce(jsonb_agg(t ORDER BY t.datname),'[]'::jsonb) FROM
  (SELECT oid::text AS oid,datname,pg_get_userbyid(datdba) AS owner,datallowconn,datistemplate
   FROM pg_catalog.pg_database WHERE NOT datistemplate AND datname NOT IN ('postgres','mp_b2ba_bootstrap') ORDER BY datname LIMIT 2) t) AS database_metadata,
 (SELECT count(*)::int FROM pg_catalog.pg_roles WHERE rolname !~ '^pg_' AND rolname<>'mp_b2ba_verify') AS roles,
 (SELECT coalesce(jsonb_agg(t ORDER BY t.rolname),'[]'::jsonb) FROM
  (SELECT oid::text AS oid,rolname,rolsuper,rolcanlogin,rolcreatedb,rolcreaterole,rolinherit,rolreplication,rolbypassrls
   FROM pg_catalog.pg_roles WHERE rolname !~ '^pg_' AND rolname<>'mp_b2ba_verify' ORDER BY rolname LIMIT 4) t) AS role_metadata,
 ${peersProjection}`;
const metadataProjection = `(SELECT coalesce(jsonb_agg(t ORDER BY t.relation_oid::oid),'[]'::jsonb) FROM
 (SELECT c.oid::text AS relation_oid,n.oid::text AS namespace_oid,n.nspname,c.relname,c.relkind,c.relpersistence,c.relfilenode::text,
  pg_get_userbyid(c.relowner) AS relation_owner,pg_get_userbyid(n.nspowner) AS namespace_owner,
  (SELECT oid::text FROM pg_database WHERE datname=current_database()) AS database_oid
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='mp_d1' AND c.relkind IN ('r','i') ORDER BY c.oid LIMIT 17) t) AS metadata`;
const locksProjection = `(SELECT count(*)::int FROM pg_locks WHERE pid IS NULL OR transactionid='775'::xid) AS lock_count,
 (SELECT coalesce(jsonb_agg(t ORDER BY t.virtualtransaction,t.locktype,t.relation_oid,t.mode),'[]'::jsonb) FROM
 (SELECT locktype,database::text AS database_oid,relation::text AS relation_oid,page,tuple,virtualxid,transactionid::text AS xid,
  classid::text,objid::text,objsubid,virtualtransaction,pid,mode,granted,fastpath,waitstart::text
  FROM pg_locks WHERE pid IS NULL OR transactionid='775'::xid ORDER BY virtualtransaction,locktype,relation,mode LIMIT 129) t) AS locks`;
const controlSql = `SELECT scope,version,generation::text,revision::text,status,manifest,checkpoint,phase_context,open_phase,open_xid::text,last_xid::text,
 statements,affected,touched,intent_id::text,origin_run::text,count(*) OVER()::int AS total_rows FROM mp_d1.execution_control ORDER BY scope LIMIT 2`;

async function run(args) {
  requireD1(
    args.length === 3 && args[0] === "--target-file" && args[2] === "--authorized-phase-a",
    "D1_RECOVERY_ARGUMENTS",
  );
  const target = validateTarget(JSON.parse(await readBoundedFile(args[1], 16384)));
  requireD1(
    target.kind === "docker" &&
      target.target.containerId === expected.containerId &&
      target.target.runId === expected.nonce &&
      target.target.port === expected.port &&
      target.target.dockerEndpoint === expected.endpoint &&
      target.target.user === "mp_b2ba_verify" &&
      target.target.database === "mp_b2ba_bootstrap",
    "D1_RECOVERY_TARGET",
  );
  const prior = JSON.parse(
    await readBoundedFile(
      fileURLToPath(
        new URL("./prepared-lock-reconciliation-review-2026-10-31.json", import.meta.url),
      ),
      65536,
    ),
  );
  const original = JSON.parse(
    await readBoundedFile(
      fileURLToPath(
        new URL("./prepared-lock-reconciliation-execution-2026-10-31.json", import.meta.url),
      ),
      65536,
    ),
  );
  const priorCensus = original.forensics.receipt.frames.find(
    (frame) => frame.name === "fixture_global_census_before_locks",
  ).rows[0];
  stage = "docker_control_identity_before_sql";
  const docker = localDocker(expected.endpoint);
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
    "D1_RECOVERY_DOCKER_IDENTITY",
  );
  evidence.dockerSystemIdentifier = expected.system;
  const config = {
    host: "127.0.0.1",
    port: expected.port,
    user: target.target.user,
    password: target.target.password,
    database: expected.database,
    ssl: false,
    connectionTimeoutMillis: 1000,
    statement_timeout: 500,
    lock_timeout: 500,
    idle_in_transaction_session_timeout: 1000,
    client_encoding: "UTF8",
    application_name: "mp-d1d-exact-tuple-phase-a",
  };
  const query = async (client, name, sql, values = [], maxRows = 1, privateRows = false) => {
    stage = name;
    requireD1(
      dispatches < 20 && remaining() > 0 && /^SELECT\b/.test(sql) && !sql.includes(";"),
      "D1_RECOVERY_QUERY_BOUND",
    );
    dispatches++;
    const frame = { name, dispatch: dispatches, outcome: "UNKNOWN" };
    evidence.frames.push(frame);
    const begin = performance.now();
    const result = await within(
      client.query(sql, values),
      remaining(),
      () => void client.end().catch(() => {}),
    );
    requireD1(
      result.command === "SELECT" &&
        result.rowCount === result.rows.length &&
        result.rows.length <= maxRows,
      "D1_RECOVERY_ROW_BOUND",
    );
    frame.outcome = "ACKNOWLEDGED";
    frame.ms = performance.now() - begin;
    frame.rowCount = result.rows.length;
    if (privateRows) frame.projectionSha256 = hash(result.rows);
    else frame.rows = result.rows;
    requireD1(client.recoveryTransactionStatus === "I", "D1_RECOVERY_TRANSACTION_BLOCK");
    return result.rows;
  };
  const identity = async (client, readonly, name) => {
    const [r] = await query(
      client,
      name,
      `SELECT current_database() AS database,session_user AS role,current_user AS effective_role,
   current_setting('server_version_num')::int AS version,(pg_control_system()).system_identifier::text AS system,
   current_setting('max_prepared_transactions')::int AS slots,current_setting('default_transaction_read_only') AS readonly,
   current_setting('transaction_read_only') AS current_readonly,pg_is_in_recovery() AS recovery,pg_backend_pid() AS pid,
   current_setting('fsync') AS fsync,current_setting('full_page_writes') AS full_page_writes,current_setting('synchronous_commit') AS synchronous_commit,
   (SELECT rolsuper FROM pg_roles WHERE rolname=session_user) AS superuser,
   current_setting('statement_timeout') AS statement_timeout,current_setting('lock_timeout') AS lock_timeout`,
    );
    requireD1(
      r &&
        r.database === expected.database &&
        r.role === config.user &&
        r.effective_role === config.user &&
        r.version === 160011 &&
        r.system === expected.system &&
        r.slots === 1 &&
        r.readonly === (readonly ? "on" : "off") &&
        r.current_readonly === r.readonly &&
        !r.recovery &&
        r.fsync === "on" &&
        r.full_page_writes === "on" &&
        r.synchronous_commit === "on" &&
        r.superuser === true &&
        r.statement_timeout === "500ms" &&
        r.lock_timeout === "500ms",
      "D1_RECOVERY_SQL_IDENTITY",
    );
  };
  const checkCensus = (r, prepared) => {
    requireD1(
      r &&
        r.prepared === prepared &&
        r.tuples.length === prepared &&
        r.databases === 1 &&
        r.roles === 3 &&
        r.peers === 0 &&
        canonical(r.database_metadata) === canonical(priorCensus.database_metadata) &&
        canonical(r.role_metadata) === canonical(priorCensus.role_metadata),
      "D1_RECOVERY_CENSUS_CHANGED",
    );
    if (prepared)
      requireD1(
        ["gid", "owner", "database", "xid", "prepared_at"].every(
          (key) => r.tuples[0][key] === expected[key],
        ),
        "D1_RECOVERY_TUPLE_CHANGED",
      );
  };
  const checkMetadataLocks = (r, prepared) => {
    requireD1(canonical(r.metadata) === canonical(prior.metadata), "D1_RECOVERY_FIXTURE_IDENTITY");
    requireD1(
      r.lock_count === r.locks.length && r.locks.length <= 128,
      "D1_RECOVERY_LOCK_CENSUS_BOUND",
    );
    if (prepared) {
      const anchors = r.locks.filter(
        (l) =>
          l.pid === null &&
          l.locktype === "transactionid" &&
          l.xid === expected.xid &&
          l.mode === "ExclusiveLock" &&
          l.granted === true,
      );
      requireD1(
        anchors.length === 1 && typeof anchors[0].virtualtransaction === "string",
        "D1_RECOVERY_LOCK_ANCHOR",
      );
      const held = r.locks.filter(
        (l) => l.pid === null && l.virtualtransaction === anchors[0].virtualtransaction,
      );
      requireD1(
        held.length === r.locks.length &&
          held.some(
            (l) =>
              l.locktype === "relation" &&
              l.database_oid === "16389" &&
              l.relation_oid === "16425" &&
              l.mode === "RowExclusiveLock" &&
              l.granted === true,
          ),
        "D1_RECOVERY_CONTROL_LOCK",
      );
      const sorted = (rows) => rows.map(canonical).sort();
      requireD1(
        canonical(sorted(held)) === canonical(sorted(prior.locks)),
        "D1_RECOVERY_DETACHED_LOCK_DRIFT",
      );
      evidence.preparedHolder = anchors[0].virtualtransaction;
    } else requireD1(r.lock_count === 0, "D1_RECOVERY_RETAINED_LOCKS");
  };
  const peers = async (client, name) => {
    const [r] = await query(client, name, `SELECT ${peersProjection}`);
    requireD1(r?.peers === 0, "D1_RECOVERY_UNEXPECTED_CLIENT");
  };
  const probe = async (client, name) => {
    const [r] = await query(client, name, "SELECT count(*)::int AS probe_rows FROM mp_d1.probe");
    requireD1(r?.probe_rows === 0, "D1_RECOVERY_UNEXPECTED_PROBE_EFFECTS");
  };
  const session = async (readonly, action) => {
    requireD1(connections < 3 && remaining() > 0 && !activeClient, "D1_RECOVERY_CONNECTION_BOUND");
    connections++;
    const client = new pg.Client({
      ...config,
      options: `-c default_transaction_read_only=${readonly ? "on" : "off"} -c search_path=pg_catalog`,
    });
    activeClient = client;
    client.on("error", () => {});
    client.connection.on("readyForQuery", (message) => {
      client.recoveryTransactionStatus = message.status;
    });
    try {
      await within(client.connect(), remaining(), () => void client.end().catch(() => {}));
      await action(client);
    } finally {
      await within(client.end(), Math.max(1, remaining()));
      activeClient = undefined;
    }
  };
  let before;
  await session(true, async (client) => {
    await identity(client, true, "baseline_identity");
    const [census] = await query(client, "baseline_full_census", censusSql);
    checkCensus(census, 1);
    await peers(client, "baseline_no_peers");
    const [metadata] = await query(
      client,
      "baseline_fixture_and_retained_locks",
      `SELECT ${metadataProjection},${locksProjection}`,
    );
    checkMetadataLocks(metadata, true);
    await probe(client, "baseline_probe_effects");
    const rows = await query(client, "baseline_private_control", controlSql, [], 2, true);
    requireD1(rows.length === 1 && rows[0].total_rows === 1, "D1_RECOVERY_CONTROL_CENSUS");
    before = rows[0];
    requireD1(
      before.scope === "metadata-execution-v1" &&
        before.version === 1 &&
        before.generation === "1" &&
        before.revision === "1" &&
        before.status === "INTENT" &&
        canonical(before.manifest) === canonical({ requested: [1] }) &&
        canonical(before.checkpoint) === "{}" &&
        canonical(before.phase_context) === "{}" &&
        before.open_phase === null &&
        before.open_xid === null &&
        before.last_xid === null &&
        before.statements === 0 &&
        before.affected === 0 &&
        canonical(before.touched) === "[]" &&
        [before.intent_id, before.origin_run].every(
          (v) => typeof v === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v),
        ),
      "D1_RECOVERY_BASELINE_STATE",
    );
    evidence.baseline = {
      probeRows: 0,
      expectedCommittedControl: true,
      controlProjectionSha256: hash(before),
      checkpointEmpty: true,
    };
  });
  await session(false, async (client) => {
    await identity(client, false, "resolution_original_database_autocommit_identity");
    const [immediate] = await query(
      client,
      "immediate_exact_tuple_peers_fixture_locks",
      `${censusSql},${metadataProjection},${locksProjection}`,
    );
    checkCensus(immediate, 1);
    checkMetadataLocks(immediate, true);
    requireD1(
      client.recoveryTransactionStatus === "I" && !evidence.rollback.dispatched && remaining() > 0,
      "D1_RECOVERY_RESOLUTION_GATE",
    );
    stage = "literal_owned_rollback";
    dispatches++;
    evidence.rollback = {
      dispatched: true,
      acknowledged: false,
      gid: expected.gid,
      dispatch: dispatches,
      transactionStatusBefore: "I",
      database: expected.database,
    };
    const begin = performance.now();
    const result = await within(
      client.query(resolutionSql),
      remaining(),
      () => void client.end().catch(() => {}),
    );
    evidence.rollback.response = {
      command: result.command,
      rowCount: result.rowCount,
      rows: result.rows.length,
      transactionStatusAfter: client.recoveryTransactionStatus,
      ms: performance.now() - begin,
    };
    requireD1(
      result.command === "ROLLBACK" &&
        result.rowCount === null &&
        result.rows.length === 0 &&
        client.recoveryTransactionStatus === "I",
      "D1_RECOVERY_ROLLBACK_ACK_AMBIGUOUS",
    );
    evidence.rollback.acknowledged = true;
  });
  await session(true, async (client) => {
    await identity(client, true, "independent_post_identity");
    const [census] = await query(client, "independent_global_prepared_absence", censusSql);
    checkCensus(census, 0);
    await probe(client, "independent_probe_effects_absent");
    const rows = await query(client, "independent_private_control", controlSql, [], 2, true);
    requireD1(
      rows.length === 1 && canonical(rows[0]) === canonical(before),
      "D1_RECOVERY_CONTROL_CHANGED",
    );
    const [metadata] = await query(
      client,
      "independent_lock_absence_fixture_identity",
      `SELECT ${metadataProjection},${locksProjection}`,
    );
    checkMetadataLocks(metadata, false);
    await peers(client, "independent_no_peers");
    evidence.post = {
      preparedClusterCount: 0,
      detachedOrXid775LockCount: 0,
      probeRows: 0,
      controlEqualsBaseline: true,
      controlProjectionSha256: hash(rows[0]),
      checkpointEmpty: true,
      retainedFixtureDatabase: expected.database,
      retainedDatabaseOid: "16389",
      retainedFixtureRoles: priorCensus.role_metadata.map((role) => role.rolname),
    };
  });
  requireD1(dispatches === 15 && connections === 3 && remaining() > 0, "D1_RECOVERY_ACCOUNTING");
  evidence.status = "PASS_PHASE_A";
  stage = "complete";
}
void run(process.argv.slice(2))
  .catch((error) => {
    evidence.status = "STOPPED_INCONCLUSIVE_NO_RETRY";
    evidence.failureCode =
      typeof error?.message === "string" && /^D1_[A-Z0-9_]+$/.test(error.message)
        ? error.message
        : "D1_RECOVERY_INCONCLUSIVE";
    process.exitCode = 1;
  })
  .finally(() => {
    evidence.stage = stage;
    evidence.sqlDispatches = dispatches;
    evidence.connections = connections;
    evidence.elapsedMs = performance.now() - started;
    const output = JSON.stringify(evidence);
    if (Buffer.byteLength(output) <= 131072) console.info(output);
    else {
      console.error("D1_RECOVERY_EVIDENCE_BOUND");
      process.exitCode = 1;
    }
  });
