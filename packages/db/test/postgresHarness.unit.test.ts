import { describe, expect, it } from "vitest";
import { checkTarget, createHarness, type TestTarget } from "./postgresHarness.js";

const target: TestTarget = {
  containerId: "a".repeat(64),
  runId: "b".repeat(32),
  port: 55432,
  user: "mp_b2ba_verify",
  password: "verification-only-password",
  database: "mp_b2ba_bootstrap",
  ci: false,
  dockerEndpoint:
    process.platform === "win32" ? "npipe:////./pipe/docker_engine" : "unix:///var/run/docker.sock",
};

describe("verification target configuration", () => {
  it.each([
    { port: 543 },
    { port: NaN },
    { port: 65536 },
    { port: 5432.5 },
    { containerId: "development" },
    { runId: "../dev" },
    { user: "postgres" },
    { database: "market_pigeon" },
    { password: "short" },
    { ci: "true" },
  ])("rejects an invalid explicit target %# before any Docker/SQL work", (change) => {
    expect(() => checkTarget({ ...target, ...change } as TestTarget)).toThrow(
      "B2BA_INVALID_TARGET",
    );
  });
  it("requires a verification target independently of the application URL", async () => {
    const previous = process.env.MP_PG_VERIFIED_TARGET;
    delete process.env.MP_PG_VERIFIED_TARGET;
    try {
      await expect(createHarness()).rejects.toThrow("B2BA_EXPLICIT_TEST_TARGET_REQUIRED");
    } finally {
      if (previous !== undefined) process.env.MP_PG_VERIFIED_TARGET = previous;
    }
  });
});
