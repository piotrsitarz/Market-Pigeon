// New auditor; the consumed attempt-one auditor remains immutable.
import pg from "pg";
import {
  baseConfig,
  authorize,
  EXECUTION_PHRASE,
  PREPARED_CENSUS_SQL,
  requireD1,
  requirePreparedCensus,
  within,
  type PreparedIdentity,
  type Target,
} from "./metadataPortableD1Support.js";

export const PREPARED_HOLDER_AUDIT_SQL = `WITH held AS MATERIALIZED (SELECT * FROM pg_catalog.pg_locks),
 prepared AS MATERIALIZED (SELECT * FROM pg_catalog.pg_prepared_xacts WHERE gid=$1 AND owner::text=$2 AND database::text=$3 AND transaction::text=$4 AND to_char(prepared AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')=$5),
 holder AS MATERIALIZED (SELECT l.virtualtransaction FROM held l JOIN prepared p ON l.transactionid=p.transaction WHERE l.pid IS NULL AND l.locktype='transactionid' AND l.mode='ExclusiveLock' AND l.granted)
 SELECT (SELECT count(*)::int FROM prepared) AS tuple_count,(SELECT count(*)::int FROM pg_catalog.pg_prepared_xacts) AS prepared_count,
 (SELECT count(*)::int FROM holder) AS holder_count,
 (SELECT virtualtransaction FROM holder WHERE (SELECT count(*) FROM holder)=1) AS holder,
 EXISTS(SELECT 1 FROM held l JOIN holder h ON h.virtualtransaction=l.virtualtransaction WHERE (SELECT count(*) FROM holder)=1 AND l.pid IS NULL AND l.locktype='relation' AND l.database=(SELECT oid FROM pg_database WHERE datname=$3) AND l.relation='mp_d1.execution_control'::regclass AND l.mode='RowExclusiveLock' AND l.granted) AS control_lock,
 (SELECT count(*)::int FROM held l JOIN holder h ON h.virtualtransaction=l.virtualtransaction WHERE l.pid IS NULL) AS lock_count,
 (SELECT coalesce(jsonb_agg(t),'[]'::jsonb) FROM (SELECT l.locktype,l.transactionid::text AS xid,l.virtualtransaction,l.mode,l.granted,l.pid,l.database::text AS database_oid,l.relation::text AS relation_oid FROM held l JOIN holder h ON h.virtualtransaction=l.virtualtransaction WHERE l.pid IS NULL ORDER BY l.locktype,l.database,l.relation,l.mode LIMIT 129) t) AS locks`;
export function requireHolderAudit(input: unknown) {
  const result = input as { rowCount?: unknown; rows?: Record<string, unknown>[] } | null;
  const row = result?.rows?.[0];
  requireD1(
    result &&
      result.rowCount === 1 &&
      Array.isArray(result.rows) &&
      result.rows.length === 1 &&
      row &&
      row.tuple_count === 1 &&
      row.prepared_count === 1 &&
      row.holder_count === 1 &&
      row.control_lock === true &&
      typeof row.holder === "string" &&
      row.holder.length <= 32 &&
      /^(?:-1|[1-9]\d*)\/[1-9]\d*$/.test(row.holder) &&
      Number.isSafeInteger(row.lock_count) &&
      (row.lock_count as number) >= 1 &&
      (row.lock_count as number) <= 128 &&
      Array.isArray(row.locks) &&
      row.locks.length === row.lock_count &&
      row.locks.every(
        (lock) =>
          lock &&
          lock.pid === null &&
          lock.virtualtransaction === row.holder &&
          lock.granted === true,
      ),
    "D1_A2_HOLDER_AUDIT_INCOMPLETE",
  );
  return row;
}
export async function auditAttempt2(
  target: Target,
  expected?: PreparedIdentity,
  runDeadline = Date.now() + 5000,
) {
  authorize({ group: "prepared", phrase: EXECUTION_PHRASE, resolvePrepared: true });
  requireD1(
    target.kind === "docker" && target.storage?.profile === "prepared-persistent-v1",
    "D1_A2_AUDIT_TARGET",
  );
  if (expected) requirePreparedCensus({ rowCount: 1, rows: [expected] }, expected);
  const database = expected?.database ?? target.target.database;
  const client = new pg.Client({
    ...baseConfig(target),
    database,
    options: "-c default_transaction_read_only=on",
    application_name: "mp-d1d-attempt2-external-audit",
  });
  client.on("error", () => {});
  const deadline = Math.min(runDeadline, Date.now() + 5000);
  let sql = 0;
  const query = async (text: string, values: unknown[] = []) => {
    requireD1(++sql <= 3 && Date.now() < deadline, "D1_A2_AUDIT_LIMIT");
    return within(
      client.query(text, values),
      Math.min(500, deadline - Date.now()),
      () => void client.end().catch(() => {}),
    );
  };
  try {
    requireD1(Date.now() < deadline, "D1_A2_AUDIT_LIMIT");
    await within(
      client.connect(),
      Math.min(500, deadline - Date.now()),
      () => void client.end().catch(() => {}),
    );
    const identity = await query(
      `SELECT current_database() AS database,session_user AS role,(pg_control_system()).system_identifier::text AS system,current_setting('server_version_num')::int AS version,pg_is_in_recovery() AS recovery,current_setting('default_transaction_read_only') AS readonly,
     (SELECT count(*)::int FROM pg_database WHERE NOT datistemplate AND datname NOT IN ('postgres',$1)) AS databases,
     (SELECT count(*)::int FROM pg_roles WHERE rolname !~ '^pg_' AND rolname<>$2) AS roles,
     (SELECT count(*)::int FROM pg_stat_activity WHERE backend_type='client backend' AND pid<>pg_backend_pid()) AS peers`,
      [target.target.database, target.target.user],
    );
    const row = identity.rows[0];
    requireD1(
      identity.rowCount === 1 &&
        identity.rows.length === 1 &&
        row.database === database &&
        row.role === target.target.user &&
        row.system === target.storage.systemIdentifier &&
        row.version === 160011 &&
        row.recovery === false &&
        row.readonly === "on" &&
        row.peers === 0 &&
        Number.isSafeInteger(row.databases) &&
        Number.isSafeInteger(row.roles),
      "D1_A2_AUDIT_IDENTITY",
    );
    const census = await query(PREPARED_CENSUS_SQL);
    requirePreparedCensus(census, expected);
    let holder;
    if (expected)
      holder = requireHolderAudit(
        await query(PREPARED_HOLDER_AUDIT_SQL, [
          expected.gid,
          expected.owner,
          expected.database,
          expected.xid,
          expected.prepared_at,
        ]),
      );
    else requireD1(row.databases === 0 && row.roles === 0, "D1_A2_FIXTURE_RETAINED");
    return {
      event: "d1d_attempt2_external_audit",
      sqlDispatches: sql,
      readOnly: true,
      systemIdentifier: row.system,
      preparedAbsent: !expected,
      fixtureAbsent: !expected,
      holder,
      rollbackDispatched: false,
      cleanupDispatched: false,
      historicalDenialProved: false,
    };
  } finally {
    await within(client.end(), Math.max(1, Math.min(500, deadline - Date.now())));
  }
}
