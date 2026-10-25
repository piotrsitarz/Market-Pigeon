// Process and delivery-fault group: never default discovery.
// Delivery faults below withhold the owner callback after pg acknowledged COMMIT.
// Fresh controllers exit cleanly. Wire-level COMMIT loss and crash-at-boundary
// schedules are pending; no process exit is evidence that a transaction rolled back.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toolEnvironment } from "./dockerTestSupport.js";
import {
  ChildExchange,
  childReservation,
  validateChildRequest,
  type ChildRequest,
} from "./metadataPortableD1Child.js";
import {
  D1Error,
  EXECUTION_PHRASE,
  Invocation,
  LIMITS,
  latch,
  newInvocation,
  openFixture,
  requireD1,
  seedClaim,
  within,
  type Fixture,
} from "./metadataPortableD1Support.js";

function child(request: ChildRequest, remainingMs: number) {
  requireD1(process.env.MP_D1_TERMINATE_CHILDREN === "yes", "D1_CHILD_CLEANUP_NOT_AUTHORIZED");
  requireD1(remainingMs > 0 && remainingMs <= LIMITS.case, "D1_DEADLINE");
  request = validateChildRequest(request);
  const exchange = new ChildExchange(request);
  const p = spawn(
    process.execPath,
    ["--import", "tsx", fileURLToPath(new URL("./metadataPortableD1Child.ts", import.meta.url))],
    {
      cwd: fileURLToPath(new URL("../", import.meta.url)),
      windowsHide: true,
      env: { ...toolEnvironment(), MP_D1_EXECUTION: EXECUTION_PHRASE, MP_D1_GROUP: "process" },
      stdio: ["ignore", "ignore", "ignore", "ipc"],
    },
  );
  const ready = latch(),
    result = latch(),
    exit = latch();
  let code: number | null = null,
    exited = false,
    launchError = false;
  p.on("error", () => {
    launchError = true;
    result.release();
    ready.release();
  });
  p.on("message", (m) => {
    try {
      const event = exchange.receive(m);
      if (event === "ready") ready.release();
      if (event === "result") result.release();
    } catch {
      launchError = true;
      result.release();
      ready.release();
    }
  });
  p.on("close", () => {
    // A spawn failure has no child PID or exit event. Other errors never prove exit.
    if (!p.pid && launchError) {
      clearTimeout(timer);
      exited = true;
      exit.release();
    }
  });
  p.on("exit", (n) => {
    clearTimeout(timer);
    exited = true;
    code = n;
    exit.release();
    result.release();
    ready.release();
  });
  try {
    p.send({ kind: "init", phrase: EXECUTION_PHRASE, request }, (error) => {
      if (error) {
        launchError = true;
        result.release();
        ready.release();
      }
    });
  } catch {
    launchError = true;
    result.release();
    ready.release();
  }
  let closePromise: Promise<void> | undefined;
  const dispose = async () => {
    clearTimeout(timer);
    if (exited) return;
    requireD1(p.pid, "D1_CHILD_EXIT_UNCERTAIN");
    p.kill("SIGTERM");
    try {
      await within(exit.promise, 500);
    } catch {
      p.kill("SIGKILL");
      await within(exit.promise, 500);
    }
    requireD1(exited, "D1_CHILD_EXIT_UNCERTAIN");
    throw new D1Error("D1_CHILD_FORCED_CLEANUP");
  };
  const closeOwned = () => (closePromise ??= dispose());
  const timer = setTimeout(() => {
    launchError = true;
    result.release();
    ready.release();
    void closeOwned().catch(() => {});
  }, remainingMs);
  return {
    async ready() {
      await within(ready.promise, 3_000);
      requireD1(exchange.state === "ready" && !launchError && !exited, "D1_CHILD_READY_FAILED");
    },
    release() {
      requireD1(p.connected && !exited, "D1_CHILD_EXIT_UNCERTAIN");
      exchange.release();
      p.send({ kind: "release" }, (error) => {
        if (error) {
          launchError = true;
          result.release();
        }
      });
    },
    async result() {
      await within(result.promise, 3_000);
      requireD1(exchange.result && !launchError, "D1_CHILD_RESULT_UNESTABLISHED");
      await within(exit.promise, 1_000);
      requireD1(
        exited && code === 0 && !launchError && exchange.state === "result",
        "D1_CHILD_EXIT_UNCERTAIN",
      );
      return exchange.result;
    },
    close() {
      return closeOwned();
    },
  };
}
describe("Portable D1 explicitly authorized delivery/process faults", () => {
  let f: Fixture;
  const runs: Invocation[] = [];
  const children: ReturnType<typeof child>[] = [];
  const launch = (request: ChildRequest) => {
    f.reserveChild(childReservation(request));
    const c = child(request, Math.max(0, LIMITS.case - (performance.now() - f.started)));
    children.push(c);
    return c;
  };
  beforeEach(async () => {
    f = await openFixture("process");
  });
  afterEach(async () => {
    const c = await Promise.allSettled(children.splice(0).map((c) => c.close()));
    const r = await Promise.allSettled(runs.splice(0).map((i) => i.close()));
    if (f) await f.close();
    expect([...c, ...r].every((v) => v.status === "fulfilled")).toBe(true);
  });
  it("PD1-04: unknown admission COMMIT stops before worker handoff; restart preserves intent", async () => {
    const i = new Invocation(f);
    runs.push(i);
    await expect(
      i.admit("ACQUIRE", [1], async () => {
        throw new D1Error("D1_WITHHELD_DELIVERY");
      }),
    ).rejects.toThrow("D1_WITHHELD_DELIVERY");
    expect(i.capability).toBeUndefined();
    expect(i.ledger.trace.map((t) => t.id)).toHaveLength(8);
    expect(i.ledger.snapshot().unresolved).toBe(1);
    const before = await f.state();
    expect(before.status).toBe("INTENT");
    expect(await f.probes()).toEqual([]);
    await i.close();
    const next = await newInvocation(f, "RECOVER");
    runs.push(next);
    expect(next.capability!.intent).toBe(before.intent_id);
    expect(BigInt(next.capability!.generation)).toBe(BigInt(before.generation) + 1n);
  });
  it("PD1-03: real probe COMMIT with lost delivery is interpreted without replay", async () => {
    const i = await newInvocation(f);
    runs.push(i);
    const w = await i.begin();
    await w.guard();
    await w.insert(1);
    await w.lock([1]);
    await w.projection();
    await w.checkpoint([1], await w.revision(), 1);
    await expect(
      w.commit(async () => {
        throw new D1Error("D1_WITHHELD_DELIVERY");
      }),
    ).rejects.toThrow("D1_WITHHELD_DELIVERY");
    const before = await f.probes(),
      control = await f.state();
    expect(before).toHaveLength(1);
    expect(control.checkpoint.phase).toBe("C");
    await i.close();
    const next = await newInvocation(f, "RECOVER");
    runs.push(next);
    expect(next.capability!.intent).toBe(control.intent_id);
    expect(await f.probes()).toEqual(before);
    expect(next.ledger.trace.some((t) => t.id.startsWith("C."))).toBe(false);
  });
  it("PD1-05: an independently surviving old worker reconnects after takeover and is denied", async () => {
    const old = await newInvocation(f);
    runs.push(old);
    await seedClaim(old);
    const before = await f.probes();
    const stale = launch({ kind: "stale", worker: f.workerConfig(), capability: old.capability! });
    await stale.ready();
    await old.close();
    const current = await newInvocation(f, "RECOVER");
    runs.push(current);
    stale.release();
    expect((await stale.result()).outcome).toBe("denied");
    expect(await f.probes()).toEqual(before);
  });
  it("PD1-15: three fresh controller processes preserve durable intent and provenance", async () => {
    const start = (profile: "ACQUIRE" | "RECOVER", action: "claim" | "recover" | "admit") => {
      const c = launch({
        kind: "controller",
        worker: f.workerConfig(),
        admission: f.controllerConfig(),
        profile,
        action,
        ids: [1],
      });
      return c;
    };
    const first = await start("ACQUIRE", "claim").result();
    const probes = await f.probes();
    const second = await start("RECOVER", "recover").result();
    expect(second.intent).toBe(first.intent);
    expect(second.origin).toBe(first.origin);
    expect(BigInt(second.generation!)).toBe(BigInt(first.generation!) + 1n);
    const third = await start("ACQUIRE", "admit").result();
    expect(BigInt(third.generation!)).toBe(BigInt(second.generation!) + 1n);
    expect(third.intent).not.toBe(first.intent);
    expect(await f.probes()).toEqual(probes);
  });
});
