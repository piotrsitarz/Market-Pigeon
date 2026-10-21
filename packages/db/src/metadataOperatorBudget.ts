import { performance } from "node:perf_hooks";

export const PHASE_MS = Object.freeze({
  claim: 3_000,
  observation: 4_000,
  confirmation: 4_000,
  reconciliation: 4_000,
  terminal: 5_000,
  setupCleanup: 2_000,
  validation: 3_000,
});
export type TransactionPhase = Exclude<keyof typeof PHASE_MS, "setupCleanup" | "validation">;
export type TransactionPlan = Readonly<{
  phase: TransactionPhase;
  /** Includes BEGIN, isolation, timeout setup, body and COMMIT; excludes reserved rollback. */
  sql: number;
  windowMs: number;
  poolWaitMs: number;
}>;
export class OperatorError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "MetadataOperatorError";
  }
}
export function fail(code: string): never {
  throw new OperatorError(code);
}

export type Permit = {
  readonly index: number;
  readonly phase: TransactionPhase | "setupCleanup";
  readonly deadline: number;
  readonly sql: number;
  used: number;
  cleanupUsed: boolean;
  revoked: boolean;
};

/** Reservations are made once, before any connection, with no refunds or retry allowances. */
export class MetadataBudget {
  readonly plans: readonly TransactionPlan[];
  readonly runDeadline: number;
  private next = 0;
  private attempted = 0;
  private denied = 0;
  private delegated = 0;
  private acknowledged = 0;
  private rejected = 0;
  private terminal = false;
  private readonly elapsed = Object.fromEntries(
    Object.keys(PHASE_MS).map((key) => [key, 0]),
  ) as Record<keyof typeof PHASE_MS, number>;
  constructor(
    plans: readonly TransactionPlan[],
    runtimeMs: number,
    private readonly now = () => performance.now(),
  ) {
    if (!Number.isInteger(runtimeMs) || runtimeMs < 1 || runtimeMs > 210_000 || plans.length > 6)
      fail("MP_DB_PLAN_INVALID");
    let terminalSeen = false;
    const windows = { ...this.elapsed };
    for (const plan of plans) {
      if (
        !Object.hasOwn(PHASE_MS, plan.phase) ||
        plan.phase === ("setupCleanup" as string) ||
        plan.phase === ("validation" as string) ||
        !Number.isInteger(plan.sql) ||
        plan.sql < 4 ||
        !Number.isInteger(plan.windowMs) ||
        plan.windowMs < 20 ||
        !Number.isInteger(plan.poolWaitMs) ||
        plan.poolWaitMs < 1 ||
        plan.poolWaitMs > 1_000 ||
        plan.poolWaitMs >= plan.windowMs - 10 ||
        (terminalSeen && plan.phase !== "terminal")
      )
        fail("MP_DB_PLAN_INVALID");
      terminalSeen ||= plan.phase === "terminal";
      windows[plan.phase] += plan.windowMs;
      if (windows[plan.phase] > PHASE_MS[plan.phase]) fail("MP_DB_PHASE_LIMIT");
    }
    // One combined identity/lock query, one lock-health query per attempt, one rollback per attempt.
    if (1 + plans.reduce((sum, plan) => sum + plan.sql + 2, 0) > 96) fail("MP_DB_SQL_PLAN_LIMIT");
    this.plans = Object.freeze(plans.map((plan) => Object.freeze({ ...plan })));
    this.runDeadline = now() + runtimeMs;
  }
  deadline(phase: keyof typeof PHASE_MS, windowMs: number = PHASE_MS[phase]) {
    return Math.min(
      this.runDeadline,
      this.now() + Math.min(windowMs, PHASE_MS[phase] - this.elapsed[phase]),
    );
  }
  control(deadline: number, sql = 1): Permit {
    return {
      index: -1,
      phase: "setupCleanup",
      deadline,
      sql,
      used: 0,
      cleanupUsed: false,
      revoked: false,
    };
  }
  admit(index: number): { plan: TransactionPlan; permit: Permit } {
    const plan = this.plans[index];
    if (index !== this.next || !plan || (this.terminal && plan.phase !== "terminal"))
      fail("MP_DB_ATTEMPT_LIMIT");
    if (this.now() >= this.runDeadline || this.elapsed[plan.phase] >= PHASE_MS[plan.phase])
      fail("MP_DB_DEADLINE");
    this.next++;
    this.terminal ||= plan.phase === "terminal";
    return {
      plan,
      permit: {
        index,
        phase: plan.phase,
        deadline: this.deadline(plan.phase, plan.windowMs),
        sql: plan.sql,
        used: 0,
        cleanupUsed: false,
        revoked: false,
      },
    };
  }
  charge(phase: keyof typeof PHASE_MS, started: number) {
    this.elapsed[phase] += Math.max(0, this.now() - started);
  }
  attempt() {
    this.attempted++;
  }
  deny() {
    this.denied++;
  }
  dispatch(permit: Permit, cleanup: boolean) {
    if (this.now() >= permit.deadline || this.now() >= this.runDeadline) fail("MP_DB_DEADLINE");
    if (this.delegated >= 96) fail("MP_DB_SQL_LIMIT");
    if (cleanup) {
      if (permit.index < 0 || permit.cleanupUsed) fail("MP_DB_CLEANUP_LIMIT");
      permit.cleanupUsed = true;
    } else {
      if (permit.revoked || permit.used >= permit.sql) fail("MP_DB_SQL_LIMIT");
      permit.used++;
    }
    this.delegated++;
  }
  complete(serverRejected: boolean) {
    if (serverRejected) this.rejected++;
    else this.acknowledged++;
  }
  snapshot() {
    return Object.freeze({
      attempts: this.next,
      attempted: this.attempted,
      denied: this.denied,
      delegated: this.delegated,
      acknowledged: this.acknowledged,
      serverRejected: this.rejected,
      unresolved: this.delegated - this.acknowledged - this.rejected,
      elapsedMs: Object.freeze({ ...this.elapsed }),
      reserved: Object.freeze({
        controlSql: 1 + this.plans.length,
        rollbackSql: this.plans.length,
        ordinarySql: this.plans
          .filter((plan) => plan.phase !== "terminal")
          .reduce((sum, plan) => sum + plan.sql, 0),
        terminalSql: this.plans
          .filter((plan) => plan.phase === "terminal")
          .reduce((sum, plan) => sum + plan.sql, 0),
      }),
      reservedSql: 1 + this.plans.reduce((sum, plan) => sum + plan.sql + 2, 0),
    });
  }
}
