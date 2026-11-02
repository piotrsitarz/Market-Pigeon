// Requires separate prepared-work AND exact owned-GID rollback authorization.
// COMMIT PREPARED, server crashes and complete 94/96 ACQUIRE remain unproved.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  Invocation,
  newInvocation,
  openFixture,
  preparedControl,
  report,
  reportInternal,
  requireD1,
  requirePreparedCensus,
  requirePreparedDenial,
  requirePreparedRecovery,
  within,
  type Fixture,
} from "./metadataPortableD1Support.js";
import { fingerprint } from "./metadataPortableD1Persistent.js";

describe("Portable D1 prepared transaction lock retention", () => {
  let f: Fixture;
  const runs: Invocation[] = [];
  beforeEach(async () => {
    f = await openFixture("prepared");
  });
  afterEach(async () => {
    const ownedRuns = runs.splice(0);
    const results = await Promise.allSettled(ownedRuns.map((i) => i.close()));
    let cleanupPassed = false;
    try {
      if (f) {
        await f.close();
        cleanupPassed = true;
      }
    } finally {
      // Fixed projections only: no capability, secret, SQL, raw error or provider payload.
      for (const [invocation, i] of ownedRuns.entries()) {
        report("PD1-08-invocation", { invocation, ...i.ledger.snapshot() });
        for (let offset = 0; offset < i.ledger.trace.length; offset += 8)
          report("PD1-08-client-trace", {
            invocation,
            offset,
            entries: i.ledger.trace
              .slice(offset, offset + 8)
              .map(({ id, outcome, ms }) => ({ id, outcome, ms })),
          });
      }
      if (f) {
        report("PD1-08-fixture", { cleanupPassed, ...f.accounting() });
        for (let offset = 0; offset < f.trace.length; offset += 8)
          report("PD1-08-fixture-trace", {
            offset,
            entries: f.trace
              .slice(offset, offset + 8)
              .map(({ category, id, outcome, delegated }) => ({
                category,
                id,
                outcome,
                delegated,
              })),
          });
      }
    }
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    expect(f.accounting()).toMatchObject({ cleanup: 9, invocationCharges: 38 });
    requireD1(
      f.trace.every((entry) => entry.outcome === "acknowledged"),
      "D1_PREPARED_FIXTURE_OUTCOME_UNKNOWN",
    );
  });
  it("PD1-08: exact prepared protected work blocks takeover until acknowledged owned rollback", async () => {
    const beforeInternal = await f.internal();
    const old = await newInvocation(f);
    runs.push(old);
    const before = preparedControl(await f.state());
    report("PD1-08-baseline", { controlSha256: fingerprint(before) });
    const w = await old.begin();
    await w.guard();
    await w.insert(1);
    await w.lock([1]);
    await w.projection();
    await w.checkpoint([1], await w.revision(), 1);
    const { owned, pid } = await f.prepare(w);
    report("PD1-08-prepared-identity", { ...owned, originatingPid: pid });
    await old.close();
    await f.barrier(() => f.backendGone(pid, "prepared.backend-gone"), "PREPARED_BACKEND_GONE");
    requirePreparedCensus(await f.preparedCensus("prepared.detached"), owned);

    const replacement = new Invocation(f);
    runs.push(replacement);
    const takeover = replacement.admit("RECOVER").then(
      () => ({ ok: true, code: "" }),
      (e: unknown) => ({ ok: false, code: e instanceof Error ? e.message : "D1_UNKNOWN" }),
    );
    await within(replacement.readDispatched.promise, 1_000);
    await f.barrier(
      () => f.preparedBlocks(replacement.admissionPid, pid),
      "PREPARED_TAKEOVER_ATTRIBUTED",
      400,
    );
    const result = await takeover;
    await replacement.close();
    await f.barrier(
      () => f.backendGone(replacement.admissionPid!, "prepared.takeover-gone"),
      "TAKEOVER_BACKEND_GONE",
    );
    const afterDenied = preparedControl(await f.state());
    requirePreparedDenial({
      code: result.code,
      authorityIssued: replacement.capability !== undefined,
      backendGone: await f.backendGone(replacement.admissionPid!, "prepared.takeover-final"),
      stateUnchanged: JSON.stringify(afterDenied) === JSON.stringify(before),
      trace: replacement.ledger.trace,
    });
    expect(result.ok).toBe(false);
    requirePreparedCensus(await f.preparedCensus("prepared.still-owned"), owned);
    expect(await f.probes()).toEqual([]);
    report("PD1-08-denial", {
      exactPreparedBlocker: true,
      blockerPid: 0,
      originatingBackendGone: true,
      takeoverBackendGone: true,
      authorityIssued: false,
      stateUnchanged: true,
      code: result.code,
    });

    // No automatic resolution on failure. Only the original captured tuple is eligible.
    await f.resolveOwnedPrepared();
    requirePreparedCensus(await f.preparedCensus("prepared.after-resolution"));
    expect(await f.probes()).toEqual([]);
    expect(preparedControl(await f.state())).toEqual(before); // Includes checkpoint, manifest and revision.
    await f.auditPreparedResolution(before);

    const next = await newInvocation(f, "RECOVER");
    runs.push(next);
    const authority = next.capability!;
    const fresh = preparedControl(await f.state());
    requirePreparedRecovery(before, fresh, old.capability!, authority);
    requirePreparedCensus(await f.preparedCensus("prepared.before-fresh-work"));
    const recovery = await next.begin("R");
    await recovery.guard(); // Fresh capability actually works at the protected SQL boundary.
    await recovery.rollback();
    expect(preparedControl(await f.state())).toEqual(fresh);
    expect(await f.probes()).toEqual([]);
    reportInternal("PD1-08-internal-statistics", beforeInternal, await f.internal());
    expect(old.ledger.snapshot()).toMatchObject({ delegated: 19, attempts: 2, unresolved: 0 });
    expect(replacement.ledger.snapshot()).toMatchObject({
      delegated: 6,
      attempts: 1,
      unresolved: 0,
    });
    expect(next.ledger.snapshot()).toMatchObject({ delegated: 13, attempts: 2, unresolved: 0 });
    report("PD1-08-resolution", {
      rollbackAcknowledged: true,
      preparedAbsent: true,
      protectedEffectsRolledBack: true,
      checkpointRolledBack: true,
      freshAuthorityVerified: true,
      prepareDispatches: old.ledger.trace.filter((t) => t.id === "C.PREPARE").length,
      rollbackPreparedDispatches: f.trace.filter((t) => t.id === "prepared.rollback-owned").length,
      commitPrepared: "UNPROVED",
      completeAcquireBudget: "UNPROVED",
    });
    f.completePreparedProof();
  });
});
