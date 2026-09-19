import { describe, expect, it, vi } from "vitest";
import { decodeEventLog, zeroAddress, type PublicClient } from "viem";

import {
  assertSameAddress,
  ponsV2Deployment,
  ponsV2Event,
  provePonsV2,
  requiredAddress,
} from "./ponsV2.js";

// Live factory log at block 0x403e372, transaction
// 0x404f86c1628162b3e7a491c84ce945e5c3d429f5a4da48940a2a71636c6fa4c7.
const topics = [
  "0x8d4aad4953d0ca700d468f3753aa14432d1b35b43ec6409f051fb6aa43a89607",
  "0x0000000000000000000000006c6b290c84efe7531b76beac4623dc4a6cfcfa1b",
  "0x00000000000000000000000073ac168d046f8be2db136741ec778736f001eb21",
  "0x000000000000000000000000e63c2198d78adcb9ba02c1bba35510ae03ac0da3",
] as const;
const data =
  "0x000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000003a4965bf58a40000";
const blockHash = `0x${"a".repeat(64)}` as const;
const transactionHash = `0x${"b".repeat(64)}` as const;
const eventLog = {
  address: ponsV2Deployment.factory,
  topics: [...topics],
  data,
  blockNumber: 900n,
  blockHash,
  transactionHash,
  logIndex: 0,
};
const factoryState = {
  exists: true,
  token: "0x6c6b290c84efe7531b76beac4623dc4a6cfcfa1b",
  curve: "0x73ac168d046f8be2db136741ec778736f001eb21",
  deployer: "0xe63c2198d78adcb9ba02c1bba35510ae03ac0da3",
  pairToken: zeroAddress,
  graduationThreshold: 4_200_000_000_000_000_000n,
};

function mockClient() {
  const mock = {
    getChainId: vi.fn().mockResolvedValue(4663),
    getCode: vi.fn().mockResolvedValue("0x6000"),
    getBlockNumber: vi.fn().mockResolvedValue(1000n),
    getBlock: vi.fn().mockResolvedValue({ hash: blockHash }),
    getLogs: vi.fn().mockResolvedValue([eventLog]),
    readContract: vi.fn().mockImplementation(({ functionName }: { functionName: string }) => {
      if (functionName === "getLaunchedToken") return factoryState;
      if (functionName === "token") return factoryState.token;
      if (functionName === "pairToken") return zeroAddress;
      return [1n, 2n];
    }),
  };
  return { mock, client: mock as unknown as PublicClient };
}

describe("Pons V2 verification", () => {
  it("decodes a reviewed live factory log", () => {
    const decoded = decodeEventLog({ abi: [ponsV2Event], data, topics: [...topics] });
    expect(decoded.args.token.toLowerCase()).toBe("0x6c6b290c84efe7531b76beac4623dc4a6cfcfa1b");
    expect(decoded.args.curve.toLowerCase()).toBe("0x73ac168d046f8be2db136741ec778736f001eb21");
    expect(decoded.args.graduationThreshold).toBe(4_200_000_000_000_000_000n);
  });

  it("rejects zero and mismatched addresses", () => {
    expect(() => requiredAddress(zeroAddress, "token")).toThrow("token is not a nonzero address");
    expect(() =>
      assertSameAddress(
        requiredAddress(`0x${"1".repeat(40)}`, "a"),
        requiredAddress(`0x${"2".repeat(40)}`, "b"),
        "token",
      ),
    ).toThrow("token mismatch");
  });

  it("rejects wrong chain before protocol reads", async () => {
    const getCode = () => {
      throw new Error("protocol read attempted");
    };
    const client = { getChainId: async () => 1, getCode } as unknown as PublicClient;
    await expect(provePonsV2(client)).rejects.toThrow("chain ID mismatch");
  });

  it("rejects a curve address mismatch through the complete adapter path", async () => {
    const { mock, client } = mockClient();
    mock.readContract.mockResolvedValueOnce({ ...factoryState, curve: `0x${"1".repeat(40)}` });
    await expect(provePonsV2(client)).rejects.toMatchObject({
      code: "CONTRACT_STATE_MISMATCH",
      stage: "factory_state",
    });
    expect(mock.getCode).toHaveBeenCalledTimes(2);
  });

  it("codes an anchored launch that is absent", async () => {
    const { mock, client } = mockClient();
    mock.getLogs.mockResolvedValue([]);
    await expect(
      provePonsV2(client, {
        anchor: { blockNumber: 900n, blockHash, transactionHash, logIndex: 0 },
      }),
    ).rejects.toMatchObject({
      code: "ANCHORED_LAUNCH_NOT_FOUND",
      stage: "event_lookup",
      context: { blockNumber: 900n },
    });
  });

  it("codes an invalid anchor before RPC calls", async () => {
    const { mock, client } = mockClient();
    await expect(
      provePonsV2(client, {
        anchor: {
          blockNumber: 900n,
          blockHash: "0xdead",
          transactionHash,
          logIndex: 0,
        },
      }),
    ).rejects.toMatchObject({ code: "INVALID_ANCHOR", stage: "anchor_validation" });
    expect(mock.getChainId).not.toHaveBeenCalled();
  });

  it("codes event ABI decoding failure without exposing log data", async () => {
    const { mock, client } = mockClient();
    mock.getLogs.mockResolvedValue([{ ...eventLog, data: "0xdead" }]);
    await expect(provePonsV2(client)).rejects.toMatchObject({
      code: "ABI_DECODE_FAILED",
      stage: "event_decode",
    });
  });

  it("codes an event block hash mismatch", async () => {
    const { mock, client } = mockClient();
    mock.getBlock
      .mockResolvedValueOnce({ hash: blockHash })
      .mockResolvedValueOnce({ hash: `0x${"c".repeat(64)}` });
    await expect(provePonsV2(client)).rejects.toMatchObject({
      code: "EVENT_BLOCK_HASH_MISMATCH",
      stage: "event_block",
    });
  });

  it("codes a state block hash change", async () => {
    const { mock, client } = mockClient();
    mock.getBlock
      .mockResolvedValueOnce({ hash: blockHash })
      .mockResolvedValueOnce({ hash: blockHash })
      .mockResolvedValueOnce({ hash: `0x${"c".repeat(64)}` });
    await expect(provePonsV2(client)).rejects.toMatchObject({
      code: "STATE_BLOCK_HASH_CHANGED",
      stage: "state_block",
    });
  });
});
