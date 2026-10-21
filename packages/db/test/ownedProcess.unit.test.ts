import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";
import { runOwnedNode } from "./ownedProcess.js";
import { toolEnvironment } from "./dockerTestSupport.js";

const fixture = fileURLToPath(new URL("./processTestFixture.mjs", import.meta.url));
describe("bounded verification process ownership", () => {
  it.each([
    ["success", 0],
    ["failure", 7],
  ] as const)(
    "reaps a normal %s process",
    async (mode, code) => {
      const result = await runOwnedNode([fixture, mode], { env: toolEnvironment(), workMs: 2_000 });
      expect(result.treeClean).toBe(true);
      expect(result.code).toBe(code);
      expect(result.timedOut).toBe(false);
    },
    15_000,
  );
  it("forces and reaps a child and worker that ignore graceful termination", async () => {
    const start = performance.now();
    const pids: number[] = [];
    const result = await runOwnedNode([fixture, "stubborn"], {
      env: toolEnvironment(),
      workMs: 1_200,
      graceMs: 150,
      forceMs: 2_000,
      onOutput: (text) => {
        const value = JSON.parse(text) as { fixture: string; parent: number; worker: number };
        if (value.fixture === "ready") pids.push(value.parent, value.worker);
      },
    });
    expect(pids).toHaveLength(2);
    expect(result).toMatchObject({ code: 1, timedOut: true, forced: true, treeClean: true });
    if (process.platform === "win32") expect(result.totalProcesses).toBeGreaterThanOrEqual(2);
    for (const pid of pids) expect(() => process.kill(pid, 0)).toThrow();
    expect(performance.now() - start).toBeLessThan(13_000);
  }, 15_000);
  it("rejects invalid bounds before spawning anything", async () => {
    await expect(runOwnedNode([], { env: {}, workMs: 0 })).rejects.toThrow(
      "B2BA_INVALID_PROCESS_BOUNDS",
    );
  });
  it("fails without spawning after prior cancellation", async () => {
    const abort = new AbortController();
    abort.abort();
    expect(await runOwnedNode([], { env: {}, workMs: 100, signal: abort.signal })).toMatchObject({
      code: 1,
      treeClean: true,
    });
  });
});
