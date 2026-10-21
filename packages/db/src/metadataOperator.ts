import { performance } from "node:perf_hooks";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "../generated/prisma/client.js";
import {
  MetadataBudget,
  OperatorError,
  fail,
  type Permit,
  type TransactionPlan,
} from "./metadataOperatorBudget.js";
import {
  createMetadataDriver,
  validateTarget,
  IDENTITY_SQL,
  HEALTH_SQL,
  LOCK_IDENTITY,
  LOCK_KEY,
  type Target,
  type MetadataDriver,
} from "./metadataOperatorDriver.js";

export { LOCK_IDENTITY as METADATA_OPERATOR_LOCK_IDENTITY } from "./metadataOperatorDriver.js";
export type { TransactionPlan, TransactionPhase } from "./metadataOperatorBudget.js";
export type { Target as MetadataDatabaseTarget } from "./metadataOperatorDriver.js";
export type OwnerState = "created" | "acquiring" | "active" | "closing" | "closed" | "failed";
export type MetadataOperatorConfig = Readonly<{
  target: Target;
  advisoryIdentity: typeof LOCK_IDENTITY;
  context: Readonly<{
    runId: string;
    chainId: number;
    source: string;
    processingIdentity: string;
    providerAlias: string;
  }>;
  runtimeMs: number;
  transactions: readonly TransactionPlan[];
  signal: AbortSignal;
}>;
export type TransactionOutcome<T> = Readonly<{
  outcome: "committed" | "aborted" | "not_committed" | "unknown";
  code: string;
  sqlState?: string;
  value?: T;
}>;
export type CloseReport = Readonly<{
  cleanup: "disposed" | "uncertain";
  code: string;
  sessions: number;
  checkouts: number;
  waiters: number;
  pool: number;
}>;

async function within<T>(pending: Promise<T>, deadline: number, expired: () => void): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      pending,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => {
            expired();
            reject(new OperatorError("MP_DB_DEADLINE"));
          },
          Math.max(0, deadline - performance.now()),
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
async function settled(check: () => boolean, deadline: number) {
  while (!check()) {
    if (performance.now() >= deadline) fail("MP_DB_CLEANUP_UNCERTAIN");
    await new Promise<void>((resolve) => setTimeout(resolve, 2));
  }
}

/** Internal metadata foundation. No application caller, mutation protocol, retries or environment discovery. */
export function createMetadataOperatorOwner(input: MetadataOperatorConfig) {
  validateTarget(input.target);
  if (
    input.advisoryIdentity !== LOCK_IDENTITY ||
    !input.signal ||
    typeof input.signal.addEventListener !== "function" ||
    !/^[0-9a-f-]{36}$/i.test(input.context.runId) ||
    !Number.isSafeInteger(input.context.chainId) ||
    input.context.chainId <= 0 ||
    ![input.context.source, input.context.processingIdentity, input.context.providerAlias].every(
      (value) => /^[a-zA-Z0-9_.:-]{1,128}$/.test(value),
    )
  )
    fail("MP_DB_CONTEXT_INVALID");
  const target = Object.freeze({
    ...input.target,
    tls: input.target.tls === false ? (false as const) : Object.freeze({ ...input.target.tls }),
  });
  const context = Object.freeze({ ...input.context });
  const signal = input.signal;
  const budget = new MetadataBudget(input.transactions, input.runtimeMs);
  let state: OwnerState = "created";
  let driver: MetadataDriver | undefined;
  let prisma: PrismaClient | undefined;
  let ownerPid: number | undefined;
  let reason: string | undefined;
  let permit: Permit | undefined;
  let control: Permit | undefined;
  let executing = false;
  let acquired = false;
  let closePromise: Promise<CloseReport> | undefined;
  let acquisitionDeadline: number | undefined;
  const stopped = () => state === "closing" || state === "closed" || state === "failed";
  const admission = (candidate: Permit) =>
    !candidate.revoked &&
    performance.now() < candidate.deadline &&
    !signal.aborted &&
    (candidate === control
      ? state === "acquiring" || state === "active"
      : state === "active" && candidate === permit);

  function stop(code: string) {
    if (stopped()) return;
    reason ??= code;
    state = "closing";
    if (permit) permit.revoked = true;
    if (control) control.revoked = true;
    // Start active connection termination now, before awaiting Prisma cleanup.
    void driver?.disposeTransactions().catch(() => {});
    void close();
  }
  const runTimer = setTimeout(() => stop("MP_DB_RUN_DEADLINE"), input.runtimeMs);
  runTimer.unref();
  const cancelled = () => stop("MP_DB_CANCELLED");
  signal.addEventListener("abort", cancelled, { once: true });
  if (signal.aborted) stop("MP_DB_CANCELLED");

  function close(): Promise<CloseReport> {
    if (closePromise) return closePromise;
    if (!stopped()) {
      state = "closing";
      if (permit) permit.revoked = true;
      if (control) control.revoked = true;
    }
    closePromise = (async () => {
      const started = performance.now();
      const deadline = Math.min(budget.deadline("setupCleanup"), acquisitionDeadline ?? Infinity);
      let clean = true;
      clearTimeout(runTimer);
      signal.removeEventListener("abort", cancelled);
      try {
        if (driver) {
          // All cleanup is initiated even if another component fails. Each wait shares one deadline.
          const endings = driver.disposeTransactions();
          const disconnect = Promise.resolve().then(() => prisma?.$disconnect());
          const poolEnd = Promise.resolve().then(() => driver!.endPool());
          const operations = Promise.allSettled([endings, disconnect, poolEnd]);
          try {
            const results = await within(operations, deadline, () => {});
            clean &&= results.every((result) => result.status === "fulfilled");
          } catch {
            clean = false;
          }
          // Closing the dedicated session releases the lock without another SQL dispatch.
          const lockEnd = driver.lock.end();
          try {
            await within(lockEnd, deadline, () => {});
            await settled(() => {
              const stats = driver!.stats();
              return (
                stats.sessions === 0 &&
                stats.checkouts === 0 &&
                stats.waiters === 0 &&
                stats.pool === 0
              );
            }, deadline);
          } catch {
            clean = false;
          }
          const stats = driver.stats();
          clean &&=
            stats.sessions === 0 &&
            stats.checkouts === 0 &&
            stats.waiters === 0 &&
            stats.pool === 0;
        }
      } finally {
        budget.charge("setupCleanup", started);
        state = clean ? "closed" : "failed";
      }
      const report: CloseReport = Object.freeze({
        cleanup: clean ? "disposed" : "uncertain",
        code: clean ? (reason ?? "MP_DB_CLOSED") : "MP_DB_CLEANUP_UNCERTAIN",
        ...(driver?.stats() ?? { sessions: 0, checkouts: 0, waiters: 0, pool: 0 }),
      });
      console.info(
        JSON.stringify({
          event: "metadata_operator_close",
          ...context,
          ...report,
          stage: "metadata_database",
          retryable: false,
          budget: budget.snapshot(),
        }),
      );
      return report;
    })();
    return closePromise;
  }

  async function acquire() {
    if (acquired || state !== "created") fail("MP_DB_ACQUIRE_ONCE");
    acquired = true;
    state = "acquiring";
    const started = performance.now();
    control = budget.control(budget.deadline("setupCleanup"));
    acquisitionDeadline = control.deadline;
    try {
      driver = createMetadataDriver(target, budget, admission, stop);
      driver.control(control);
      const work = (async () => {
        await driver!.lock.connect();
        if (!admission(control!)) fail("MP_DB_ADMISSION_CLOSED");
        const identity = (await driver!.lock.query(IDENTITY_SQL, [...LOCK_KEY])).rows[0];
        if (
          identity.db !== target.database ||
          identity.role !== target.user ||
          identity.version < 160000 ||
          identity.version >= 170000 ||
          identity.recovery ||
          identity.synchronous_commit !== "on" ||
          identity.fsync !== "on" ||
          identity.full_page_writes !== "on" ||
          !Number.isSafeInteger(identity.pid)
        )
          fail("MP_DB_IDENTITY_MISMATCH");
        if (!identity.locked) fail("MP_DB_LOCK_CONTENDED");
        if (!admission(control!)) fail("MP_DB_ADMISSION_CLOSED");
        ownerPid = identity.pid as number;
        prisma = new PrismaClient({
          adapter: new PrismaPg(driver!.pool, { disposeExternalPool: false }),
          log: [],
        });
        if (!admission(control!)) fail("MP_DB_ADMISSION_CLOSED");
        state = "active";
        return Object.freeze({ backendPid: ownerPid, advisoryIdentity: LOCK_IDENTITY });
      })();
      return await within(work, control.deadline, () => stop("MP_DB_ACQUIRE_DEADLINE"));
    } catch (error) {
      const code = error instanceof OperatorError ? error.code : "MP_DB_ACQUIRE_FAILED";
      stop(code);
      throw new OperatorError(code);
    } finally {
      control.revoked = true;
      budget.charge("setupCleanup", started);
      acquisitionDeadline = undefined;
    }
  }

  async function transaction<T>(
    index: number,
    body: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<TransactionOutcome<T>> {
    if (state !== "active" || executing || !driver || !prisma) fail("MP_DB_ADMISSION_CLOSED");
    executing = true;
    const started = performance.now();
    let phase: TransactionPlan["phase"] | undefined;
    let attemptPermit: Permit | undefined;
    let pending: Promise<T> | undefined;
    try {
      const admitted = budget.admit(index);
      phase = admitted.plan.phase;
      permit = attemptPermit = admitted.permit;
      const activePermit = permit;
      driver.setPermit(activePermit);
      // A separately reserved direct-session probe before every transaction attempt.
      control = budget.control(activePermit.deadline);
      driver.control(control);
      const health = await within(
        driver.lock.query(HEALTH_SQL, [...LOCK_KEY]),
        activePermit.deadline,
        () => stop("MP_DB_ADVISORY_LOST"),
      );
      control.revoked = true;
      if (health.rows[0]?.pid !== ownerPid || !health.rows[0]?.locked) fail("MP_DB_ADVISORY_LOST");
      if (!admission(activePermit)) fail("MP_DB_ADMISSION_CLOSED");
      const remaining = Math.floor(activePermit.deadline - performance.now());
      // Preserve cleanup time within the original phase; maxWait includes late driver startup.
      const cleanupMs = Math.min(100, Math.floor(remaining / 4));
      const maxWait = Math.min(admitted.plan.poolWaitMs, Math.floor((remaining - cleanupMs) / 2));
      const timeout = remaining - maxWait - cleanupMs;
      if (maxWait < 1 || timeout < 1) fail("MP_DB_DEADLINE");
      pending = prisma.$transaction(
        async (tx) => {
          if (!admission(activePermit)) fail("MP_DB_ADMISSION_CLOSED");
          const identity = (
            await tx.$queryRaw<
              Array<{
                db: string;
                role: string;
                pid: number;
                level: string;
                version: number;
                recovery: boolean;
                durability: string;
              }>
            >`
            SELECT set_config('statement_timeout', ${String(timeout)}, true),
              set_config('lock_timeout', ${String(Math.min(500, timeout))}, true),
              current_database() AS db, current_user AS role, pg_backend_pid() AS pid,
              current_setting('transaction_isolation') AS level,
              current_setting('server_version_num')::int AS version, pg_is_in_recovery() AS recovery,
              current_setting('synchronous_commit') AS durability`
          )[0];
          if (
            !identity ||
            identity.db !== target.database ||
            identity.role !== target.user ||
            !Number.isSafeInteger(identity.pid) ||
            identity.pid === ownerPid ||
            identity.level !== "serializable" ||
            identity.version < 160000 ||
            identity.version >= 170000 ||
            identity.recovery ||
            identity.durability !== "on"
          )
            fail("MP_DB_IDENTITY_MISMATCH");
          const value = await body(tx);
          if (!admission(activePermit)) fail("MP_DB_ADMISSION_CLOSED");
          driver!.ready(activePermit);
          return value;
        },
        { isolationLevel: "Serializable", maxWait, timeout },
      );
      const value = await within(pending, activePermit.deadline, () =>
        stop("MP_DB_TRANSACTION_DEADLINE"),
      );
      if (!driver.sessions.find((session) => session.permit === activePermit)?.committed)
        fail("MP_DB_NOT_COMMITTED");
      await within(driver.disposeTransactions(), activePermit.deadline, () =>
        stop("MP_DB_DISPOSAL_DEADLINE"),
      );
      if (driver.sessions.some((session) => session.role === "transaction" && !session.ended))
        fail("MP_DB_CLEANUP_UNCERTAIN");
      return Object.freeze({ outcome: "committed", code: "MP_DB_COMMITTED", value });
    } catch (error) {
      const session =
        attemptPermit &&
        driver.sessions.find(
          (candidate) => candidate.permit === attemptPermit && candidate.role === "transaction",
        );
      const outcome = session?.committed
        ? "committed"
        : session?.rolledBack || session?.serverAbort
          ? "aborted"
          : session?.commitDelegated
            ? "unknown"
            : "not_committed";
      const code =
        outcome === "unknown"
          ? "MP_DB_COMMIT_UNKNOWN"
          : outcome === "aborted"
            ? "MP_DB_TRANSACTION_ABORTED"
            : error instanceof OperatorError
              ? error.code
              : "MP_DB_TRANSACTION_FAILED";
      stop(code);
      // No raw pg/Prisma exception, callback value, SQL or parameters in the failure report.
      return Object.freeze({
        outcome,
        code,
        ...(session?.sqlState ? { sqlState: session.sqlState } : {}),
      });
    } finally {
      if (permit) permit.revoked = true;
      if (control) control.revoked = true;
      if (phase) budget.charge(phase, started);
      executing = false;
    }
  }

  return Object.freeze({
    get state() {
      return state;
    },
    acquire,
    transaction,
    close,
    budgetSnapshot: () => budget.snapshot(),
    diagnostics: () =>
      Object.freeze({
        context,
        state,
        code: reason ?? "MP_DB_OK",
        stage: "metadata_database",
        retryable: false,
        budget: budget.snapshot(),
        trace: Object.freeze(driver?.records() ?? []),
      }),
    validate<T>(body: () => T): T {
      if (state !== "active") fail("MP_DB_ADMISSION_CLOSED");
      const started = performance.now();
      const deadline = budget.deadline("validation");
      try {
        if (performance.now() >= deadline) fail("MP_DB_VALIDATION_DEADLINE");
        const result = body();
        if (
          result &&
          (typeof result === "object" || typeof result === "function") &&
          "then" in result
        ) {
          if (result instanceof Promise) void result.catch(() => {});
          fail("MP_DB_VALIDATION_ASYNC");
        }
        if (performance.now() >= deadline) {
          stop("MP_DB_VALIDATION_DEADLINE");
          fail("MP_DB_VALIDATION_DEADLINE");
        }
        return result;
      } catch (error) {
        const code = error instanceof OperatorError ? error.code : "MP_DB_VALIDATION_FAILED";
        stop(code);
        throw new OperatorError(code);
      } finally {
        budget.charge("validation", started);
      }
    },
  });
}
export type MetadataOperatorOwner = ReturnType<typeof createMetadataOperatorOwner>;
