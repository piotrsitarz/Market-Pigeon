import { describe, expect, it } from "vitest";

import { formatResult, rpcOnlyEnv, safeFailure } from "./connectivity.js";

describe("connectivity command", () => {
  it("requires only RPC configuration", () => {
    expect(() => rpcOnlyEnv({})).toThrow("ROBINHOOD_RPC_URL is required");
    expect(
      rpcOnlyEnv({ ROBINHOOD_RPC_URL: "https://example.test/key", DATABASE_URL: undefined }),
    ).toBe("https://example.test/key");
  });

  it("formats PASS and FAIL with decimal bigint values", () => {
    expect(formatResult("PASS", { reserve: 123n })).toBe('PASS {"reserve":"123"}');
    expect(formatResult("FAIL", { reason: "chain ID mismatch" })).toBe(
      'FAIL {"reason":"chain ID mismatch"}',
    );
  });

  it("redacts unknown RPC errors", () => {
    const secret = "https://example.test/private-api-key";
    expect(safeFailure(new Error(`request failed for ${secret}`))).not.toContain(secret);
    expect(safeFailure(new Error(`request failed for ${secret}`))).toBe(
      "RPC call, decoding, or contract read failed",
    );
  });
});
