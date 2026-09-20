import { describe, expect, it, vi } from "vitest";
import { ponsV2Deployment, ProofFailure } from "@market-pigeon/chain";

import { formatResult, rpcOnlyEnv, runConnectivityProof, safeFailure } from "./connectivity.js";

describe("connectivity command", () => {
  it("requires only RPC configuration", () => {
    expect(() => rpcOnlyEnv({})).toThrow("ROBINHOOD_RPC_URL is required");
    expect(
      rpcOnlyEnv({ ROBINHOOD_RPC_URL: "https://example.test/key", DATABASE_URL: undefined }),
    ).toBe("https://example.test/key");
  });

  it("formats PASS and FAIL with decimal bigint values", () => {
    expect(formatResult("PASS", { reserve: 123n })).toBe('PASS {"reserve":"123"}');
    expect(
      formatResult("FAIL", {
        code: "CONTRACT_STATE_MISMATCH",
        stage: "factory_state",
        retryable: false,
      }),
    ).toBe('FAIL {"code":"CONTRACT_STATE_MISMATCH","stage":"factory_state","retryable":false}');
  });

  it("uses the durable known launch when the head is far beyond recent search", async () => {
    const anchor = ponsV2Deployment.knownLaunch;
    const getLogs = vi.fn().mockResolvedValue([]);
    const client = {
      getChainId: vi.fn().mockResolvedValue(4663),
      getCode: vi.fn().mockResolvedValue("0x6000"),
      getBlockNumber: vi.fn().mockResolvedValue(anchor.blockNumber + 100_000n),
      getBlock: vi.fn().mockResolvedValue({ hash: anchor.blockHash }),
      getLogs,
    } as unknown as Parameters<typeof runConnectivityProof>[0];
    await expect(runConnectivityProof(client)).rejects.toMatchObject({
      code: "ANCHORED_LAUNCH_NOT_FOUND",
    });
    expect(getLogs).toHaveBeenCalledWith(
      expect.objectContaining({
        fromBlock: anchor.blockNumber,
        toBlock: anchor.blockNumber,
      }),
    );
  });

  it("redacts unknown RPC errors", () => {
    const secret = "https://example.test/private-api-key";
    const output = formatResult("FAIL", safeFailure(new Error(`request failed for ${secret}`)));
    expect(output).toBe('FAIL {"code":"RPC_REQUEST_FAILED","stage":"rpc","retryable":true}');
    expect(output).not.toContain(secret);
  });

  it("serializes allowlisted canonicality context as deterministic JSON", () => {
    const failure = new ProofFailure("EVENT_BLOCK_HASH_MISMATCH", "event_block", {
      chainId: 4663,
      factory: "0x7eD598BcEf8bd9Edd8C97A195C6d13f40801EC7e",
      blockNumber: 123n,
      expectedBlockHash: `0x${"a".repeat(64)}`,
      observedBlockHash: `0x${"b".repeat(64)}`,
    });
    const output = formatResult("FAIL", safeFailure(failure));
    expect(JSON.parse(output.slice(5))).toEqual({
      code: "EVENT_BLOCK_HASH_MISMATCH",
      stage: "event_block",
      retryable: true,
      chainId: 4663,
      factory: "0x7eD598BcEf8bd9Edd8C97A195C6d13f40801EC7e",
      blockNumber: "123",
      expectedBlockHash: `0x${"a".repeat(64)}`,
      observedBlockHash: `0x${"b".repeat(64)}`,
    });
    expect(output).toBe(formatResult("FAIL", safeFailure(failure)));
  });

  it.each([
    ["INVALID_ANCHOR", "anchor_validation", false],
    ["ANCHORED_LAUNCH_NOT_FOUND", "event_lookup", false],
    ["STATE_BLOCK_HASH_CHANGED", "state_block", true],
    ["CONTRACT_STATE_MISMATCH", "factory_state", false],
  ] as const)("preserves typed %s diagnostics", (code, stage, retryable) => {
    const output = formatResult(
      "FAIL",
      safeFailure(
        new ProofFailure(code, stage, {
          chainId: 4663,
          blockNumber: 7n,
        }),
      ),
    );
    expect(JSON.parse(output.slice(5))).toEqual({
      code,
      stage,
      retryable,
      chainId: 4663,
      blockNumber: "7",
    });
  });

  it("omits malformed hashes and arbitrary diagnostic text", () => {
    const failure = new ProofFailure("EVENT_BLOCK_HASH_MISMATCH", "event_block", {
      expectedBlockHash: "https://example.test/private-api-key" as `0x${string}`,
    });
    const output = formatResult("FAIL", safeFailure(failure));
    expect(JSON.parse(output.slice(5))).toEqual({
      code: "EVENT_BLOCK_HASH_MISMATCH",
      stage: "event_block",
      retryable: true,
    });
    expect(output).not.toContain("private-api-key");
  });

  it.each([
    [{ status: 429, message: "https://example.test/secret" }, "RPC_RATE_LIMITED"],
    [{ name: "TimeoutError", message: "https://example.test/secret" }, "RPC_TIMEOUT"],
    [
      { name: "AbiDecodingDataSizeTooSmallError", message: "https://example.test/secret" },
      "ABI_DECODE_FAILED",
    ],
  ])("classifies provider failures without exposing provider data", (error, code) => {
    const output = formatResult("FAIL", safeFailure(error));
    expect(JSON.parse(output.slice(5)).code).toBe(code);
    expect(output).not.toContain("secret");
  });

  it.each([
    "INVALID_SEARCH_OPTIONS",
    "CHAIN_ID_MISMATCH",
    "CHAIN_HEIGHT_INSUFFICIENT",
    "CONTRACT_CODE_MISSING",
    "LOG_RESPONSE_LIMIT_EXCEEDED",
    "LOG_EMITTER_MISMATCH",
    "LOG_PROVENANCE_INCOMPLETE",
    "RECENT_LAUNCH_NOT_FOUND",
    "ONCHAIN_ADDRESS_INVALID",
    "CONTRACT_STATE_MISMATCH",
  ] as const)("never labels local %s as an RPC failure", (code) => {
    const output = formatResult("FAIL", safeFailure(new ProofFailure(code, "verification")));
    const parsed = JSON.parse(output.slice(5));
    expect(parsed.code).toBe(code);
    expect(parsed.retryable).toBe(false);
    expect(parsed.code).not.toBe("RPC_REQUEST_FAILED");
  });
});
