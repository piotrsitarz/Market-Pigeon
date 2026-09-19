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
    const client = {
      getChainId: vi.fn().mockResolvedValue(4663),
      getCode: vi.fn().mockResolvedValue("0x6000"),
      getBlockNumber: vi.fn().mockResolvedValue(1000n),
      getLogs: vi.fn().mockResolvedValue([
        {
          address: ponsV2Deployment.factory,
          topics: [...topics],
          data,
          blockNumber: 900n,
          blockHash: `0x${"a".repeat(64)}`,
          transactionHash: `0x${"b".repeat(64)}`,
          logIndex: 0,
        },
      ]),
      readContract: vi.fn().mockResolvedValue({
        exists: true,
        token: "0x6c6b290c84efe7531b76beac4623dc4a6cfcfa1b",
        curve: `0x${"1".repeat(40)}`,
        deployer: "0xe63c2198d78adcb9ba02c1bba35510ae03ac0da3",
        pairToken: zeroAddress,
        graduationThreshold: 4_200_000_000_000_000_000n,
      }),
    } as unknown as PublicClient;

    await expect(provePonsV2(client)).rejects.toThrow("curve mismatch");
    expect(client.getCode).toHaveBeenCalledTimes(2);
  });
});
