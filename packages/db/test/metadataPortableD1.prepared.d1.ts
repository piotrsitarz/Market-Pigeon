// Requires separate prepared-work AND exact owned-GID cleanup authorization.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  baseConfig,
  Invocation,
  newInvocation,
  openFixture,
  within,
  type Fixture,
} from "./metadataPortableD1Support.js";

describe("Portable D1 prepared transaction lock retention", () => {
  let f: Fixture;
  const runs: Invocation[] = [];
  beforeEach(async () => {
    f = await openFixture("prepared");
  });
  afterEach(async () => {
    const results = await Promise.allSettled(runs.splice(0).map((i) => i.close()));
    // No automatic resolution on failure. An unresolved prepared GID leaves cleanup uncertain.
    if (f) await f.close();
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
  });
  it("PD1-08: prepared protected effects retain the guard lock after backend exit", async () => {
    const old = await newInvocation(f);
    runs.push(old);
    const w = await old.begin();
    await w.guard();
    await w.insert(1);
    await w.lock([1]);
    await w.projection();
    await w.checkpoint([1], await w.revision(), 1);
    const pid = (await w.query("pid", "SELECT pg_backend_pid() AS pid")).rows[0].pid as number;
    await f.prepare(w);
    await old.close();
    await f.barrier(
      async () =>
        (
          await f.observe(
            "SELECT NOT EXISTS(SELECT 1 FROM pg_stat_activity WHERE pid=$1) AS gone",
            [pid],
            "prepared.backend-gone",
          )
        ).rows[0].gone,
      "PREPARED_BACKEND_GONE",
    );
    expect(
      (
        await f.observe(
          "SELECT count(*)::int AS n FROM pg_prepared_xacts WHERE gid=$1 AND database=$2",
          [f.gid, f.database],
          "prepared.visible",
        )
      ).rows[0].n,
    ).toBe(1);
    // The admin census runs on the bootstrap database. This owned prepared
    // transaction belongs to the separate fixture database and must still veto it.
    expect(f.initialTargetCensus).toEqual({ n: 0, databases: 0, roles: 0 });
    expect(f.database).not.toBe(baseConfig(f.target).database);
    await expect(f.checkTargetCensus()).rejects.toThrow("D1_PREEXISTING_PREPARED_WORK");
    const replacement = new Invocation(f);
    runs.push(replacement);
    const takeover = replacement.admit("RECOVER").then(
      () => ({ ok: true, code: "" }),
      (e) => ({ ok: false, code: (e as Error).message }),
    );
    await within(replacement.readDispatched.promise, 1_000);
    await f.barrier(() => f.blocked(replacement.admissionPid), "PREPARED_TAKEOVER_BLOCKED", 400);
    const result = await takeover;
    expect(result.ok).toBe(false);
    expect(["D1_SQL_55P03", "D1_SQL_57014", "D1_DEADLINE"]).toContain(result.code);
    await replacement.close();
    expect(await f.probes()).toEqual([]);
    // The explicit launcher flag authorizes only this generated, owner-verified GID.
    await f.resolveOwnedPrepared();
    const next = await newInvocation(f, "RECOVER");
    runs.push(next);
    expect(next.capability!.generation).toBe("2");
  });
});
