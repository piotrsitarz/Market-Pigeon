// Import-safe, independently connected post-resolution checkpoint. No secret fields.
import { isDeepStrictEqual } from "node:util";

export const RESOLUTION_AUDIT_SQL = `SELECT
 current_database() AS database,session_user AS role,
 (pg_control_system()).system_identifier::text AS system,
 current_setting('server_version_num')::int AS version,pg_is_in_recovery() AS recovery,
 current_setting('default_transaction_read_only') AS readonly,
 current_setting('data_directory') AS directory,
 current_setting('synchronous_commit') AS sync,current_setting('fsync') AS fsync,
 current_setting('full_page_writes') AS full,
 (SELECT count(*)::int FROM pg_catalog.pg_prepared_xacts) AS prepared,
 (SELECT count(*)::int FROM pg_catalog.pg_locks WHERE pid IS NULL OR transactionid=$1::xid) AS retained_locks,
 (SELECT count(*)::int FROM mp_d1.probe) AS probes,
 (SELECT count(*)::int FROM mp_d1.execution_control) AS controls,
 (SELECT jsonb_build_object('generation',generation::text,'revision',revision::text,
 'intent_id',intent_id::text,'origin_run',origin_run::text,'status',status,
 'manifest',manifest,'checkpoint',checkpoint,'open_xid',open_xid::text)
 FROM mp_d1.execution_control WHERE scope='metadata-execution-v1') AS control,
 (SELECT pg_get_userbyid(relowner)::text FROM pg_catalog.pg_class WHERE oid='mp_d1.execution_control'::regclass) AS owner`;

type ExpectedSnapshot = {
  database: string;
  role: string;
  system: string;
  owner: string;
  before: unknown;
};
function requireSnapshot(input: unknown, expected: ExpectedSnapshot, retained: boolean) {
  const result = input as { rowCount?: unknown; rows?: Record<string, unknown>[] } | null;
  const row = result?.rows?.[0];
  if (
    !result ||
    result.rowCount !== 1 ||
    !Array.isArray(result.rows) ||
    result.rows.length !== 1 ||
    !row ||
    row.database !== expected.database ||
    row.role !== expected.role ||
    row.system !== expected.system ||
    row.owner !== expected.owner ||
    row.version !== 160011 ||
    row.recovery !== false ||
    row.readonly !== "on" ||
    row.directory !== "/var/lib/postgresql/data" ||
    row.sync !== "on" ||
    row.fsync !== "on" ||
    row.full !== "on" ||
    row.prepared !== (retained ? 1 : 0) ||
    (retained
      ? !Number.isSafeInteger(row.retained_locks) || (row.retained_locks as number) < 1
      : row.retained_locks !== 0) ||
    row.probes !== 0 ||
    row.controls !== 1 ||
    !isDeepStrictEqual(row.control, expected.before)
  )
    throw new Error("D1_RESOLUTION_AUDIT_INCOMPLETE");
}
export function requireResolutionAudit(input: unknown, expected: ExpectedSnapshot) {
  requireSnapshot(input, expected, false);
}
export function requireRetainedSnapshot(input: unknown, expected: ExpectedSnapshot) {
  requireSnapshot(input, expected, true);
}
