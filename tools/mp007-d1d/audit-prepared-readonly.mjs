// Independent post-run audit only. No fixture, prepared resolution or cleanup.
import { createRequire } from "node:module";
import {
  baseConfig,
  EXECUTION_PHRASE,
  readBoundedFile,
  requireD1,
  verifyTarget,
  within,
} from "../../packages/db/test/metadataPortableD1Support.ts";

const require = createRequire(new URL("../../packages/db/package.json", import.meta.url));
const pg = require("pg");
const expectedId = "eb08b72a308a0757a6feab6f26ac49685612c00372b29e1d30e60b31d8f4716d";
const expectedNonce = "2dfeca7d1fec41d28e210f9c013ead09";
async function main(args) {
  requireD1(args.length === 2 && args[0] === "--target-file", "D1_AUDIT_ARGUMENTS");
  const target = await within(
    verifyTarget(JSON.parse(await readBoundedFile(args[1], 16_384)), {
      group: "prepared",
      phrase: EXECUTION_PHRASE,
      resolvePrepared: true,
    }),
    45_000,
  );
  requireD1(
    target.kind === "docker" &&
      target.target.containerId === expectedId &&
      target.target.runId === expectedNonce &&
      target.target.port === 53780 &&
      target.target.dockerEndpoint === "npipe:////./pipe/dockerDesktopLinuxEngine",
    "D1_AUDIT_TARGET",
  );
  const config = baseConfig(target);
  const client = new pg.Client({
    ...config,
    options: "-c default_transaction_read_only=on",
    application_name: "mp-d1d-independent-postrun-audit",
  });
  client.on("error", () => {});
  let dispatches = 0;
  const query = async (sql, values = []) => {
    requireD1(++dispatches <= 3, "D1_AUDIT_SQL_BOUND");
    return within(client.query(sql, values), 1_000, () => void client.end().catch(() => {}));
  };
  try {
    await within(client.connect(), 1_000, () => void client.end().catch(() => {}));
    const identity = await query(`SELECT current_database() AS database,session_user AS role,
      current_setting('server_version_num')::int AS version,
      (pg_control_system()).system_identifier::text AS system,
      current_setting('max_prepared_transactions')::int AS slots,
      current_setting('default_transaction_read_only') AS readonly`);
    const row = identity.rows[0];
    requireD1(
      identity.rowCount === 1 &&
        identity.rows.length === 1 &&
        row.database === config.database &&
        row.role === config.user &&
        row.version === 160011 &&
        row.system === "7702549985269162023" &&
        row.slots === 1 &&
        row.readonly === "on",
      "D1_AUDIT_IDENTITY",
    );
    const census = await query(
      `SELECT
      (SELECT count(*)::int FROM pg_catalog.pg_prepared_xacts) AS prepared,
      (SELECT coalesce(jsonb_agg(t ORDER BY t.gid),'[]'::jsonb) FROM
        (SELECT gid,owner::text AS owner,database::text AS database,transaction::text AS xid,
         to_char(prepared AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS prepared_at
         FROM pg_catalog.pg_prepared_xacts ORDER BY gid LIMIT 2) t) AS tuples,
      (SELECT count(*)::int FROM pg_database WHERE NOT datistemplate AND datname NOT IN ('postgres',$1)) AS databases,
      (SELECT coalesce(jsonb_agg(datname ORDER BY datname),'[]'::jsonb) FROM
        (SELECT datname FROM pg_database WHERE NOT datistemplate AND datname NOT IN ('postgres',$1) ORDER BY datname LIMIT 2) d) AS database_names,
      (SELECT count(*)::int FROM pg_roles WHERE rolname !~ '^pg_' AND rolname<>$2) AS roles,
      (SELECT coalesce(jsonb_agg(rolname ORDER BY rolname),'[]'::jsonb) FROM
        (SELECT rolname FROM pg_roles WHERE rolname !~ '^pg_' AND rolname<>$2 ORDER BY rolname LIMIT 4) r) AS role_names,
      (SELECT count(*)::int FROM pg_stat_activity WHERE backend_type='client backend' AND pid<>pg_backend_pid()) AS peers`,
      [config.database, config.user],
    );
    requireD1(census.rowCount === 1 && census.rows.length === 1, "D1_AUDIT_CENSUS");
    const c = census.rows[0];
    for (const key of ["prepared", "databases", "roles", "peers"])
      requireD1(Number.isSafeInteger(c[key]) && c[key] >= 0, "D1_AUDIT_CENSUS");
    requireD1(
      c.prepared <= 1 &&
        Array.isArray(c.tuples) &&
        c.tuples.length === c.prepared &&
        Array.isArray(c.database_names) &&
        c.database_names.length === c.databases &&
        Array.isArray(c.role_names) &&
        c.role_names.length === c.roles,
      "D1_AUDIT_CENSUS_INCOMPLETE",
    );
    for (const tuple of c.tuples)
      requireD1(
        typeof tuple.gid === "string" &&
          tuple.gid.length <= 200 &&
          typeof tuple.owner === "string" &&
          tuple.owner.length <= 63 &&
          typeof tuple.database === "string" &&
          tuple.database.length <= 63 &&
          /^[1-9]\d{0,9}$/.test(tuple.xid) &&
          /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(tuple.prepared_at),
        "D1_AUDIT_TUPLE_INVALID",
      );
    let remainingPreparedLocks = [];
    if (c.prepared === 1) {
      const locks = await query(
        `SELECT locktype,transactionid::text AS xid,virtualtransaction,mode,granted,pid,
        database::text AS database_oid,relation::text AS relation_oid
        FROM pg_locks WHERE pid IS NULL AND
        (transactionid=$1::xid OR virtualtransaction='-1/'||$1)
        ORDER BY locktype,relation NULLS FIRST,mode LIMIT 17`,
        [c.tuples[0].xid],
      );
      requireD1(
        locks.rows.length <= 16 && locks.rowCount === locks.rows.length,
        "D1_AUDIT_LOCK_BOUND",
      );
      remainingPreparedLocks = locks.rows;
    }
    return {
      event: "d1d_independent_postrun_audit",
      containerId: expectedId,
      version: row.version,
      systemIdentifier: row.system,
      slots: row.slots,
      readOnly: true,
      sqlDispatches: dispatches,
      completeClusterWideCensus: true,
      census: c,
      remainingPreparedLocks,
      disposition:
        c.prepared === 0 && c.databases === 0 && c.roles === 0 && c.peers === 0
          ? "PRISTINE_CLEANUP_VERIFIED"
          : "RETAIN_EXACT_TARGET_NO_RESOLUTION_OR_CLEANUP",
      resolutionDispatched: false,
      fixtureDdlDmlDispatched: false,
    };
  } finally {
    await within(client.end(), 1_000);
  }
}
void main(process.argv.slice(2))
  .then((receipt) => console.info(JSON.stringify(receipt)))
  .catch(() => {
    console.error("D1D_INDEPENDENT_POSTRUN_AUDIT_FAILED");
    process.exitCode = 1;
  });
