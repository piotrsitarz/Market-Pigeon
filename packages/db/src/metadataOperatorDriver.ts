import pg from "pg";
import { MetadataBudget, OperatorError, fail, type Permit } from "./metadataOperatorBudget.js";

// Fixed across invocations, assets, deployments and processing versions. Not a caller-selected lock.
export const LOCK_IDENTITY = "market-pigeon-metadata-enrichment-v1" as const;
export const LOCK_KEY = Object.freeze([0x4d50474e, 1] as const);
export const IDENTITY_SQL = `SELECT current_database() AS db, current_user AS role,
  current_setting('server_version_num')::int AS version, pg_is_in_recovery() AS recovery,
  current_setting('synchronous_commit') AS synchronous_commit, current_setting('fsync') AS fsync,
  current_setting('full_page_writes') AS full_page_writes, pg_backend_pid() AS pid,
  pg_try_advisory_lock($1::int, $2::int) AS locked`;
export const HEALTH_SQL = `SELECT pg_backend_pid() AS pid, EXISTS (
  SELECT 1 FROM pg_locks WHERE pid=pg_backend_pid() AND locktype='advisory'
  AND classid=$1::oid AND objid=$2::oid AND objsubid=2 AND granted) AS locked`;

export type Target = Readonly<{
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  tls: false | Readonly<{ rejectUnauthorized: true; ca?: string }>;
  direct: true;
}>;
export function validateTarget(target: Target, env = process.env) {
  if (
    !target ||
    Object.keys(target).some(
      (key) => !["host", "port", "database", "user", "password", "tls", "direct"].includes(key),
    ) ||
    typeof target.host !== "string" ||
    !/^[a-zA-Z0-9.:-]{1,253}$/.test(target.host) ||
    target.host.includes("-pooler") ||
    !Number.isInteger(target.port) ||
    target.port < 1 ||
    target.port > 65535 ||
    target.direct !== true ||
    ![target.database, target.user, target.password].every(
      (value) =>
        typeof value === "string" &&
        value.length > 0 &&
        value.length <= 1_024 &&
        !value.includes("\0"),
    ) ||
    !(
      target.tls === false ||
      (target.tls &&
        target.tls.rejectUnauthorized === true &&
        Object.keys(target.tls).every((key) => ["rejectUnauthorized", "ca"].includes(key)) &&
        (target.tls.ca === undefined ||
          (typeof target.tls.ca === "string" && target.tls.ca.length <= 65_536)))
    )
  )
    fail("MP_DB_TARGET_INVALID");
  if (Object.keys(env).some((key) => /^PG/i.test(key) && env[key] !== undefined))
    fail("MP_DB_AMBIENT_PG_CONFIG");
}

export type SqlKind =
  "identity" | "health" | "begin" | "isolation" | "body" | "commit" | "rollback" | "invalid";
export type Trace = {
  attempt: number;
  kind: SqlKind;
  delegated: boolean;
  outcome: "denied" | "pending" | "acknowledged" | "server_rejected" | "unresolved";
  sqlState?: string;
};
export type Session = {
  client: pg.Client;
  role: "lock" | "transaction";
  ended: boolean;
  permit?: Permit;
  busy: boolean;
  stage: "fresh" | "begun" | "isolated" | "ended";
  commitDelegated: boolean;
  committed: boolean;
  rolledBack: boolean;
  serverAbort: boolean;
  sqlState?: string;
  end?: Promise<void>;
};

export function sqlState(error: unknown): string | undefined {
  // pg 8.23.0 re-exports the pg-protocol 1.16.0 ErrorResponse constructor.
  // Socket/driver errors can also have five-character codes (e.g. EPIPE).
  // Require parser error provenance before interpreting a code as SQLSTATE.
  if (
    error instanceof pg.DatabaseError &&
    error.name === "error" &&
    typeof error.severity === "string" &&
    error.severity.length > 0 &&
    typeof error.code === "string" &&
    /^[0-9A-Z]{5}$/.test(error.code)
  )
    return error.code;
}

/** Public pg seams only. No engine hooks, streams, private query queues or driver fork. */
export type MetadataDriver = {
  lock: pg.Client;
  pool: pg.Pool;
  sessions: Session[];
  setPermit(permit: Permit): void;
  ready(permit: Permit): void;
  control(permit: Permit): void;
  records(): Readonly<Trace>[];
  stats(): { sessions: number; checkouts: number; waiters: number; pool: number };
  disposeTransactions(): Promise<void>;
  endPool(): Promise<void>;
};
export function createMetadataDriver(
  target: Target,
  budget: MetadataBudget,
  admission: (permit: Permit) => boolean,
  stop: (code: string) => void,
): MetadataDriver {
  const sessions: Session[] = [];
  const trace: Trace[] = [];
  const commitReady = new Set<Permit>();
  const checkoutIssued = new Set<Permit>();
  let current: Permit | undefined;
  let checkouts = 0;
  let poolEnded: Promise<void> | undefined;
  const config = (): pg.ClientConfig => {
    validateTarget(target);
    return {
      host: target.host,
      port: target.port,
      database: target.database,
      user: target.user,
      password: target.password,
      ssl: target.tls === false ? false : { ...target.tls },
      connectionTimeoutMillis: 1_000,
      statement_timeout: 1_000,
      lock_timeout: 500,
      idle_in_transaction_session_timeout: 1_000,
      application_name: "mp-metadata-operator",
      client_encoding: "UTF8",
      options: "",
      pipeline: false,
    };
  };
  class GuardedClient extends pg.Client {
    readonly session: Session;
    override query: pg.Client["query"];
    override end: pg.Client["end"];
    constructor(clientConfig: pg.ClientConfig | undefined, role: Session["role"]) {
      // Revalidate immediately before construction; no ambient fallback even after factory creation.
      validateTarget(target);
      super(clientConfig);
      const session: Session = {
        client: this,
        role,
        ended: false,
        busy: false,
        stage: "fresh",
        commitDelegated: false,
        committed: false,
        rolledBack: false,
        serverAbort: false,
      };
      this.session = session;
      sessions.push(session);
      this.on("error", () =>
        stop(role === "lock" ? "MP_DB_ADVISORY_LOST" : "MP_DB_CONNECTION_LOST"),
      );
      this.once("end", () => {
        session.ended = true;
        if (role === "lock") stop("MP_DB_ADVISORY_LOST");
      });
      const end = super.end.bind(this);
      this.end = ((callback?: () => void) => {
        session.end ??= new Promise<void>((resolve) =>
          end(() => {
            session.ended = true;
            resolve();
          }),
        );
        if (callback) {
          void session.end.then(callback);
          return;
        }
        return session.end;
      }) as pg.Client["end"];
      const query = super.query.bind(this) as (...args: unknown[]) => Promise<pg.QueryResult>;
      this.query = ((...args: unknown[]) => {
        const callback =
          typeof args.at(-1) === "function"
            ? (args.pop() as (error: Error | null, result?: pg.QueryResult) => void)
            : undefined;
        const execute = () => {
          budget.attempt();
          const first = args[0];
          const text =
            typeof first === "string"
              ? first
              : first &&
                  typeof first === "object" &&
                  "text" in first &&
                  typeof first.text === "string"
                ? first.text
                : "";
          const sql = text.trim();
          const kind: SqlKind =
            role === "lock"
              ? sql === IDENTITY_SQL.trim()
                ? "identity"
                : sql === HEALTH_SQL.trim()
                  ? "health"
                  : "invalid"
              : sql === "BEGIN"
                ? "begin"
                : sql === "SET TRANSACTION ISOLATION LEVEL SERIALIZABLE"
                  ? "isolation"
                  : sql === "COMMIT"
                    ? "commit"
                    : sql === "ROLLBACK"
                      ? "rollback"
                      : /^(SELECT|WITH|INSERT|UPDATE|DELETE)\b/i.test(sql)
                        ? "body"
                        : "invalid";
          const permit = session.permit;
          const entry: Trace = {
            attempt: permit?.index ?? -1,
            kind,
            delegated: false,
            outcome: "denied",
          };
          // At most 96 delegated entries plus 16 denied samples. Counters retain every denial.
          if (trace.length < 112) trace.push(entry);
          try {
            if (
              !permit ||
              session.ended ||
              session.busy ||
              !sql ||
              sql.length > 65_536 ||
              /[;\0]/.test(sql) ||
              (first && typeof first === "object" && "submit" in first) ||
              kind === "invalid"
            )
              fail("MP_DB_SQL_FORM");
            const cleanup = kind === "rollback";
            if (
              cleanup
                ? session.stage === "fresh" || session.stage === "ended" || session.commitDelegated
                : !admission(permit)
            )
              fail("MP_DB_ADMISSION_CLOSED");
            if (
              role === "transaction" &&
              !cleanup &&
              ((kind === "begin" && session.stage !== "fresh") ||
                (kind === "isolation" && session.stage !== "begun") ||
                (kind === "body" && session.stage !== "isolated") ||
                (kind === "commit" && (session.stage !== "isolated" || !commitReady.has(permit))))
            )
              fail("MP_DB_SQL_ORDER");
            // No await between admission/accounting and delegation, including Prisma startup and COMMIT.
            budget.dispatch(permit, cleanup);
          } catch (error) {
            budget.deny();
            if (permit) permit.revoked = true;
            stop(error instanceof OperatorError ? error.code : "MP_DB_SQL_FORM");
            return Promise.reject(
              error instanceof OperatorError ? error : new OperatorError("MP_DB_SQL_FORM"),
            );
          }
          entry.delegated = true;
          entry.outcome = "pending";
          session.busy = true;
          if (kind === "commit") session.commitDelegated = true;
          let pending: Promise<pg.QueryResult>;
          try {
            pending = query(...args);
          } catch (error) {
            pending = Promise.reject(error);
          }
          return pending
            .then(
              (result) => {
                budget.complete(false);
                entry.outcome = "acknowledged";
                if (kind === "begin") session.stage = "begun";
                if (kind === "isolation") session.stage = "isolated";
                if (kind === "commit" || kind === "rollback") {
                  session.stage = "ended";
                  session.committed = kind === "commit" && result.command === "COMMIT";
                  session.rolledBack = kind === "rollback" || result.command === "ROLLBACK";
                }
                return result;
              },
              (error: unknown) => {
                // pg may reject before ReadyForQuery. Never queue productive SQL behind that error.
                // The sole permitted follow-up is the already reserved rollback (or socket disposal).
                permit!.revoked = true;
                const state = sqlState(error);
                session.sqlState = state;
                entry.sqlState = state;
                if (
                  state &&
                  !state.startsWith("08") &&
                  !["57P01", "57P02", "57P03"].includes(state)
                ) {
                  budget.complete(true);
                  entry.outcome = "server_rejected";
                  session.serverAbort ||= ["40001", "40P01"].includes(state) || kind === "commit";
                } else entry.outcome = "unresolved";
                if (kind === "commit" || !state)
                  stop(
                    kind === "commit"
                      ? entry.outcome === "server_rejected"
                        ? "MP_DB_SERVER_REJECTED"
                        : "MP_DB_COMMIT_UNKNOWN"
                      : "MP_DB_CONNECTION_LOST",
                  );
                // Raw pg errors never escape this boundary (messages/parameters/credentials may be sensitive).
                throw new OperatorError(state ? "MP_DB_SERVER_REJECTED" : "MP_DB_CONNECTION_LOST");
              },
            )
            .finally(() => {
              session.busy = false;
            });
        };
        const result = execute();
        if (callback) {
          void result.then(
            (value) => callback(null, value),
            (error: Error) => callback(error),
          );
          return;
        }
        return result;
      }) as pg.Client["query"];
    }
  }
  class TransactionClient extends GuardedClient {
    constructor(clientConfig?: pg.ClientConfig) {
      super(clientConfig, "transaction");
    }
  }
  class OwnedPool extends pg.Pool {
    override connect: pg.Pool["connect"];
    constructor() {
      super({ ...config(), max: 1, min: 0, maxUses: 1, Client: TransactionClient });
      const connect = super.connect.bind(this);
      this.connect = ((
        callback?: (
          error: Error | undefined,
          client: pg.PoolClient | undefined,
          release: (error?: Error | boolean) => void,
        ) => void,
      ) => {
        const permit = current;
        const pending = (async () => {
          if (!permit || !admission(permit)) fail("MP_DB_ADMISSION_CLOSED");
          if (checkoutIssued.has(permit)) fail("MP_DB_CHECKOUT_ONCE");
          checkoutIssued.add(permit);
          checkouts++;
          try {
            const client = (await connect()) as pg.PoolClient & GuardedClient;
            if (!admission(permit)) {
              client.release(true);
              fail("MP_DB_ADMISSION_CLOSED");
            }
            client.session.permit = permit;
            return client;
          } finally {
            checkouts--;
          }
        })();
        if (callback) {
          void pending.then(
            (client) => callback(undefined, client, client.release),
            (error: unknown) =>
              callback(
                error instanceof OperatorError ? error : new OperatorError("MP_DB_CHECKOUT_FAILED"),
                undefined,
                () => {},
              ),
          );
          return;
        }
        return pending.catch((error: unknown) => {
          throw error instanceof OperatorError ? error : new OperatorError("MP_DB_CHECKOUT_FAILED");
        });
      }) as pg.Pool["connect"];
    }
  }
  const lock = new GuardedClient(config(), "lock");
  const pool = new OwnedPool();
  pool.on("error", () => stop("MP_DB_CONNECTION_LOST"));
  return {
    lock,
    pool,
    sessions,
    setPermit(permit: Permit) {
      current = permit;
    },
    ready(permit: Permit) {
      commitReady.add(permit);
    },
    control(permit: Permit) {
      lock.session.permit = permit;
    },
    records() {
      return trace.map((entry) => Object.freeze({ ...entry }));
    },
    stats() {
      return {
        sessions: sessions.filter((session) => !session.ended).length,
        checkouts,
        waiters: pool.waitingCount,
        pool: pool.totalCount,
      };
    },
    async disposeTransactions() {
      await Promise.all(
        sessions
          .filter((session) => session.role === "transaction")
          .map((session) => session.client.end()),
      );
    },
    endPool() {
      return (poolEnded ??= pool.end());
    },
  };
}
