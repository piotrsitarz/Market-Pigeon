import { describe, expect, it } from "vitest";
import { MetadataBudget, PHASE_MS, type TransactionPlan } from "../src/metadataOperatorBudget.js";
import { validateTarget } from "../src/metadataOperatorDriver.js";
import { createMetadataOperatorOwner } from "../src/metadataOperator.js";

const plan: TransactionPlan = { phase: "claim", sql: 8, windowMs: 500, poolWaitMs: 100 };
const target = {
  host: "127.0.0.1",
  port: 55432,
  database: "explicit",
  user: "explicit",
  password: "synthetic-only",
  tls: false as const,
  direct: true as const,
};
describe("metadata operator fixed resource contracts", () => {
  it("preserves B0 allocations without inventing a fixed SQL/terminal split", () => {
    expect(PHASE_MS).toEqual({
      claim: 3000,
      observation: 4000,
      confirmation: 4000,
      reconciliation: 4000,
      setupCleanup: 2000,
      validation: 3000,
      terminal: 5000,
    });
    expect(new MetadataBudget([plan], 1000).snapshot().reservedSql).toBe(11);
  });
  it("reserves all six attempts up front and never resets them", () => {
    const b = new MetadataBudget(
      Array.from({ length: 6 }, () => plan),
      1000,
    );
    for (let i = 0; i < 6; i++) b.admit(i);
    expect(() => b.admit(6)).toThrow("MP_DB_ATTEMPT_LIMIT");
    expect(b.snapshot().attempts).toBe(6);
    expect(
      () =>
        new MetadataBudget(
          Array.from({ length: 7 }, () => plan),
          1000,
        ),
    ).toThrow();
  });
  it("enforces 96 across control, productive and reserved cleanup dispatches", () => {
    const b = new MetadataBudget([{ ...plan, sql: 93 }], 1000);
    const { permit } = b.admit(0);
    b.dispatch(b.control(b.runDeadline), false);
    b.dispatch(b.control(b.runDeadline), false);
    for (let i = 0; i < 93; i++) b.dispatch(permit, false);
    expect(() => b.dispatch(permit, false)).toThrow("MP_DB_SQL_LIMIT");
    b.dispatch(permit, true);
    expect(b.snapshot().delegated).toBe(96);
    expect(() => b.dispatch(permit, true)).toThrow("MP_DB_SQL_LIMIT");
    expect(() => new MetadataBudget([{ ...plan, sql: 94 }], 1000)).toThrow("MP_DB_SQL_PLAN_LIMIT");
  });
  it("keeps terminal and cleanup capacity out of ordinary admission", () => {
    const b = new MetadataBudget([plan, { ...plan, phase: "terminal" }], 1000);
    const first = b.admit(0).permit;
    for (let i = 0; i < plan.sql; i++) b.dispatch(first, false);
    expect(() => b.dispatch(first, false)).toThrow();
    first.revoked = true;
    b.dispatch(first, true);
    expect(() => b.dispatch(first, true)).toThrow("MP_DB_CLEANUP_LIMIT");
    const terminal = b.admit(1).permit;
    b.dispatch(terminal, false);
    expect(terminal.used).toBe(1);
    expect(first.used).toBe(8);
  });
  it("charges elapsed time monotonically and does not extend a deadline after failure", () => {
    let now = 0;
    const b = new MetadataBudget([plan], 1000, () => now);
    const p = b.admit(0).permit;
    now = 501;
    expect(() => b.dispatch(p, false)).toThrow("MP_DB_DEADLINE");
    b.charge("claim", 0);
    expect(b.snapshot().elapsedMs.claim).toBe(501);
    expect(b.runDeadline).toBe(1000);
  });
  it.each([
    "PGHOST",
    "PGPORT",
    "PGDATABASE",
    "PGUSER",
    "PGPASSWORD",
    "PGOPTIONS",
    "PGSSLMODE",
    "PGSERVICE",
    "PGPASSFILE",
  ])("rejects ambient %s before construction", (key) => {
    expect(() => validateTarget(target, { [key]: "poison" })).toThrow("MP_DB_AMBIENT_PG_CONFIG");
  });
  it.each([
    { host: "remote-pooler.example" },
    { password: "" },
    { port: 0 },
    { direct: false },
    { connectionString: "poison" },
    { tls: { rejectUnauthorized: false } },
  ])("rejects target ambiguity %#", (change) => {
    expect(() => validateTarget({ ...target, ...change } as typeof target, {})).toThrow(
      "MP_DB_TARGET_INVALID",
    );
  });
  it("rejects an absent target without consulting DATABASE_URL", () => {
    expect(() => createMetadataOperatorOwner({} as never)).toThrow("MP_DB_TARGET_INVALID");
  });

  it("does not borrow a terminal allocation after ordinary phase exhaustion", () => {
    let now = 0;
    const b = new MetadataBudget([plan, { ...plan, phase: "terminal" }], 10_000, () => now);
    b.admit(0);
    now = 3000;
    b.charge("claim", 0);
    const terminal = b.admit(1).permit;
    expect(terminal.deadline).toBe(3500);
    expect(b.snapshot().reserved).toEqual({
      controlSql: 3,
      rollbackSql: 2,
      ordinarySql: 8,
      terminalSql: 8,
    });
    expect(b.snapshot().elapsedMs.claim).toBe(3000);
  });

  it("rejects phase overbooking and any ordinary work after terminal work", () => {
    expect(() => new MetadataBudget([{ ...plan, windowMs: 3001 }], 10_000)).toThrow(
      "MP_DB_PHASE_LIMIT",
    );
    expect(() => new MetadataBudget([{ ...plan, phase: "terminal" }, plan], 10_000)).toThrow(
      "MP_DB_PLAN_INVALID",
    );
  });
});
