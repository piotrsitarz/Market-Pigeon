import { describe, expect, it, vi } from "vitest";
import { decodeEventLog, zeroAddress, type PublicClient } from "viem";

const { reviewedFactoryCode, reviewedFactoryHash } = vi.hoisted(() => ({
  reviewedFactoryCode: "0x6000" as const,
  reviewedFactoryHash:
    "0x89a27da6f703e0a7cdd4f233e7cb57604ff75b164530962d3ff7cf8483a67d84" as const,
}));

vi.mock("viem", async (importOriginal) => {
  const actual = await importOriginal<typeof import("viem")>();
  return {
    ...actual,
    keccak256: (value: `0x${string}`) =>
      value === reviewedFactoryCode ? reviewedFactoryHash : actual.keccak256(value),
  };
});

import {
  assertSameAddress,
  ponsV2Deployment,
  ponsV2Event,
  provePonsV2,
  requiredAddress,
  verifyPonsV2SourceDeployment,
  verifyPonsV2Launch,
  type PonsV2LaunchLog,
} from "./ponsV2.js";
import { DeterministicContractCallFailure, MalformedProviderResultFailure } from "../client.js";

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
const eventLog: PonsV2LaunchLog = {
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

function blockHeader(number: bigint, hash = blockHash) {
  return { number, hash };
}

function mockClient() {
  const mock = {
    getChainId: vi.fn().mockResolvedValue(4663),
    getCode: vi.fn().mockResolvedValue(reviewedFactoryCode),
    getBlockNumber: vi.fn().mockResolvedValue(1000n),
    getBlock: vi
      .fn()
      .mockImplementation(({ blockNumber }: { blockNumber: bigint }) => blockHeader(blockNumber)),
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

  it("proves reviewed factory runtime identity at the immutable log block", async () => {
    const { mock, client } = mockClient();

    await expect(verifyPonsV2SourceDeployment(client, eventLog)).resolves.toBeUndefined();
    expect(mock.getCode).toHaveBeenCalledWith({
      address: ponsV2Deployment.factory,
      blockNumber: eventLog.blockNumber,
    });
  });

  it.each([
    ["0x6001", "DEPLOYMENT_CODE_MISMATCH"],
    ["0x", "CONTRACT_CODE_MISSING"],
  ] as const)(
    "preserves semantic factory-code failures for valid byte strings %s",
    async (code, expectedCode) => {
      const { mock, client } = mockClient();
      mock.getCode.mockResolvedValue(code);

      await expect(verifyPonsV2SourceDeployment(client, eventLog)).rejects.toMatchObject({
        code: expectedCode,
        stage: "factory_code",
        context: { blockNumber: eventLog.blockNumber },
      });
    },
  );

  it.each(["0x0", "0xgg", "6000", null])(
    "rejects malformed factory eth_getCode result %s as provider data",
    async (code) => {
      const { mock, client } = mockClient();
      mock.getCode.mockResolvedValue(code);

      await expect(verifyPonsV2SourceDeployment(client, eventLog)).rejects.toBeInstanceOf(
        MalformedProviderResultFailure,
      );
    },
  );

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
    await expect(provePonsV2(client)).rejects.toMatchObject({
      code: "CHAIN_ID_MISMATCH",
      stage: "chain",
    });
  });

  it("rejects a curve address mismatch through the complete adapter path", async () => {
    const { mock, client } = mockClient();
    mock.readContract.mockResolvedValueOnce({ ...factoryState, curve: `0x${"1".repeat(40)}` });
    await expect(provePonsV2(client, { mode: "recent" })).rejects.toMatchObject({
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

  it("defaults to the durable known launch even when the head is far ahead", async () => {
    const { mock, client } = mockClient();
    mock.getBlockNumber.mockResolvedValue(ponsV2Deployment.knownLaunch.blockNumber + 100_000n);
    mock.getLogs.mockResolvedValue([]);
    await expect(provePonsV2(client)).rejects.toMatchObject({
      code: "ANCHORED_LAUNCH_NOT_FOUND",
    });
    expect(mock.getLogs).toHaveBeenCalledWith(
      expect.objectContaining({
        fromBlock: ponsV2Deployment.knownLaunch.blockNumber,
        toBlock: ponsV2Deployment.knownLaunch.blockNumber,
      }),
    );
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

  it("codes missing anchor fields before RPC calls", async () => {
    const { mock, client } = mockClient();
    await expect(
      provePonsV2(client, {
        anchor: {
          blockNumber: 900n,
          blockHash,
          logIndex: 0,
        } as unknown as typeof ponsV2Deployment.knownLaunch,
      }),
    ).rejects.toMatchObject({ code: "INVALID_ANCHOR", stage: "anchor_validation" });
    expect(mock.getChainId).not.toHaveBeenCalled();
  });

  it("codes event ABI decoding failure without exposing log data", async () => {
    const { mock, client } = mockClient();
    mock.getLogs.mockResolvedValue([{ ...eventLog, data: "0xdead" }]);
    await expect(provePonsV2(client, { mode: "recent" })).rejects.toMatchObject({
      code: "ABI_DECODE_FAILED",
      stage: "event_decode",
    });
  });

  it("codes an event block hash mismatch", async () => {
    const { mock, client } = mockClient();
    mock.getBlock
      .mockResolvedValueOnce(blockHeader(988n))
      .mockResolvedValueOnce(blockHeader(900n, `0x${"c".repeat(64)}`));
    await expect(provePonsV2(client, { mode: "recent" })).rejects.toMatchObject({
      code: "EVENT_BLOCK_HASH_MISMATCH",
      stage: "event_block",
    });
  });

  it("codes a state block hash change", async () => {
    const { mock, client } = mockClient();
    mock.getBlock
      .mockResolvedValueOnce(blockHeader(988n))
      .mockResolvedValueOnce(blockHeader(900n))
      .mockResolvedValueOnce(blockHeader(988n, `0x${"c".repeat(64)}`));
    await expect(provePonsV2(client, { mode: "recent" })).rejects.toMatchObject({
      code: "STATE_BLOCK_HASH_CHANGED",
      stage: "state_block",
    });
  });

  it("returns the checked state block hash and descriptor provenance on PASS", async () => {
    const { client } = mockClient();
    const proof = await provePonsV2(client, { mode: "recent" });
    expect(proof.stateBlockNumber).toBe(988n);
    expect(proof.stateBlockHash).toBe(blockHash);
    expect(proof.generation).toBe(ponsV2Deployment.generation);
    expect(proof.adapterVersion).toBe(ponsV2Deployment.adapterVersion);
  });

  it("runs Pons V2 proof provider reads sequentially", async () => {
    const { mock, client } = mockClient();
    const calls: string[] = [];
    let active = 0;
    const sequential = async <T>(name: string, value: T): Promise<T> => {
      expect(active).toBe(0);
      active += 1;
      await Promise.resolve();
      calls.push(name);
      active -= 1;
      return value;
    };
    mock.getCode.mockImplementation(({ address }: { address: string }) =>
      sequential(`code:${address.toLowerCase()}`, reviewedFactoryCode),
    );
    mock.readContract.mockImplementation(({ functionName }: { functionName: string }) => {
      const value =
        functionName === "getLaunchedToken"
          ? factoryState
          : functionName === "token"
            ? factoryState.token
            : functionName === "pairToken"
              ? zeroAddress
              : [1n, 2n];
      return sequential(`read:${functionName}`, value);
    });

    const proof = await provePonsV2(client, { mode: "recent" });
    expect(proof.token.toLowerCase()).toBe(factoryState.token);
    expect(calls).toEqual([
      `code:${ponsV2Deployment.factory.toLowerCase()}`,
      `code:${ponsV2Deployment.factory.toLowerCase()}`,
      "read:getLaunchedToken",
      `code:${factoryState.token.toLowerCase()}`,
      `code:${factoryState.curve.toLowerCase()}`,
      "read:token",
      "read:pairToken",
      "read:getReserves",
    ]);
  });

  it("accepts reviewed factory runtime code in the exported proof", async () => {
    const { client } = mockClient();

    await expect(provePonsV2(client, { mode: "recent" })).resolves.toMatchObject({
      factory: ponsV2Deployment.factory,
    });
  });

  it("rejects non-empty factory runtime code that differs from the reviewed fingerprint", async () => {
    const { mock, client } = mockClient();
    mock.getCode.mockResolvedValueOnce("0x6001");

    await expect(provePonsV2(client, { mode: "recent" })).rejects.toMatchObject({
      code: "DEPLOYMENT_CODE_MISMATCH",
      stage: "factory_code",
    });
  });

  it("rejects wrong historical factory runtime code in the exported proof", async () => {
    const { mock, client } = mockClient();
    mock.getCode.mockResolvedValueOnce(reviewedFactoryCode).mockResolvedValueOnce("0x6001");

    await expect(provePonsV2(client, { mode: "recent" })).rejects.toMatchObject({
      code: "DEPLOYMENT_CODE_MISMATCH",
      stage: "factory_code",
      context: { blockNumber: 900n },
    });
  });

  it.each([
    ["token", 2, "token_code"],
    ["curve", 3, "curve_code"],
  ] as const)(
    "accepts well-formed non-empty %s bytecode as deployment evidence",
    async (_role, codeCall, stage) => {
      const { mock, client } = mockClient();
      mock.getCode.mockImplementation((_input: unknown) => {
        const call = mock.getCode.mock.calls.length;
        return call === codeCall + 1 ? "0x00" : reviewedFactoryCode;
      });

      await expect(provePonsV2(client, { mode: "recent" })).resolves.toMatchObject({
        verification: expect.objectContaining({
          [stage === "token_code" ? "tokenCode" : "curveCode"]: true,
        }),
      });
    },
  );

  it("preserves valid empty token bytecode as deterministic missing code", async () => {
    const { mock, client } = mockClient();
    mock.getCode
      .mockResolvedValueOnce(reviewedFactoryCode)
      .mockResolvedValueOnce(reviewedFactoryCode)
      .mockResolvedValueOnce("0x");

    await expect(provePonsV2(client, { mode: "recent" })).rejects.toMatchObject({
      code: "CONTRACT_CODE_MISSING",
      stage: "token_code",
    });
  });

  it.each(["0x0", "0x001", "0xzz", "6000", null])(
    "rejects malformed token eth_getCode result %s as provider data",
    async (code) => {
      const { mock, client } = mockClient();
      mock.getCode
        .mockResolvedValueOnce(reviewedFactoryCode)
        .mockResolvedValueOnce(reviewedFactoryCode)
        .mockResolvedValueOnce(code);

      await expect(provePonsV2(client, { mode: "recent" })).rejects.toBeInstanceOf(
        MalformedProviderResultFailure,
      );
    },
  );

  it("preserves valid empty curve bytecode as deterministic missing code", async () => {
    const { mock, client } = mockClient();
    mock.getCode
      .mockResolvedValueOnce(reviewedFactoryCode)
      .mockResolvedValueOnce(reviewedFactoryCode)
      .mockResolvedValueOnce("0x00")
      .mockResolvedValueOnce("0x");

    await expect(provePonsV2(client, { mode: "recent" })).rejects.toMatchObject({
      code: "CONTRACT_CODE_MISSING",
      stage: "curve_code",
    });
  });

  it.each(["0x0", "0x001", "0xzz", "6000", null])(
    "rejects malformed curve eth_getCode result %s as provider data",
    async (code) => {
      const { mock, client } = mockClient();
      mock.getCode
        .mockResolvedValueOnce(reviewedFactoryCode)
        .mockResolvedValueOnce(reviewedFactoryCode)
        .mockResolvedValueOnce("0x00")
        .mockResolvedValueOnce(code);

      await expect(provePonsV2(client, { mode: "recent" })).rejects.toBeInstanceOf(
        MalformedProviderResultFailure,
      );
    },
  );

  it("rejects malformed token bytecode as provider data before a launch can verify", async () => {
    const { mock, client } = mockClient();
    mock.getCode.mockResolvedValueOnce(reviewedFactoryCode).mockResolvedValueOnce("0x0");

    await expect(verifyPonsV2Launch(client, eventLog, eventLog.blockNumber)).rejects.toBeInstanceOf(
      MalformedProviderResultFailure,
    );
  });

  it.each([
    ["factory", "getLaunchedToken", "ContractFunctionZeroDataError"],
    ["curve", "token", "AbiDecodingDataSizeTooSmallError"],
  ] as const)(
    "treats malformed successful %s eth_call return data as provider failure",
    async (_read, failedFunction, decodeErrorName) => {
      const { mock, client } = mockClient();
      const malformedResult = Object.assign(new Error("provider details"), {
        name: "ContractFunctionExecutionError",
        cause: Object.assign(new Error("provider details"), { name: decodeErrorName }),
      });
      mock.readContract.mockImplementation(({ functionName }: { functionName: string }) => {
        if (functionName === failedFunction) return Promise.reject(malformedResult);
        if (functionName === "getLaunchedToken") return factoryState;
        if (functionName === "token") return factoryState.token;
        if (functionName === "pairToken") return zeroAddress;
        return [1n, 2n];
      });

      await expect(
        verifyPonsV2Launch(client, eventLog, eventLog.blockNumber),
      ).rejects.toMatchObject({
        name: "MalformedProviderResultFailure",
        method: "eth_call",
      });
    },
  );

  it("converts a launch-local wrapped curve revert into quarantinable proof failure", async () => {
    const { mock, client } = mockClient();
    const reverted = Object.assign(new Error("provider details"), {
      name: "ContractFunctionExecutionError",
      cause: Object.assign(new Error("reverted"), { name: "ContractFunctionRevertedError" }),
    });
    mock.readContract.mockImplementation(({ functionName }: { functionName: string }) => {
      if (functionName === "getLaunchedToken") return factoryState;
      if (functionName === "token") return Promise.reject(reverted);
      if (functionName === "pairToken") return zeroAddress;
      return [1n, 2n];
    });

    await expect(provePonsV2(client, { mode: "recent" })).rejects.toMatchObject({
      code: "CONTRACT_STATE_MISMATCH",
      stage: "curve_state",
    });
  });

  it("converts a sanitized identity-RPC eth_call revert into quarantinable proof failure", async () => {
    const { mock, client } = mockClient();
    const wrapped = Object.assign(new Error("viem wrapper"), {
      name: "ContractFunctionExecutionError",
      cause: new DeterministicContractCallFailure("zero_data"),
    });
    mock.readContract.mockImplementation(({ functionName }: { functionName: string }) => {
      if (functionName === "getLaunchedToken") return factoryState;
      if (functionName === "token") return Promise.reject(wrapped);
      if (functionName === "pairToken") return zeroAddress;
      return [1n, 2n];
    });

    await expect(provePonsV2(client, { mode: "recent" })).rejects.toMatchObject({
      code: "CONTRACT_STATE_MISMATCH",
      stage: "curve_state",
    });
  });

  it("leaves a launch-local provider transport failure terminal", async () => {
    const { mock, client } = mockClient();
    const transportFailure = Object.assign(new Error("provider details"), {
      name: "HttpRequestError",
    });
    mock.readContract.mockImplementation(({ functionName }: { functionName: string }) => {
      if (functionName === "getLaunchedToken") return factoryState;
      if (functionName === "token") return Promise.reject(transportFailure);
      if (functionName === "pairToken") return zeroAddress;
      return [1n, 2n];
    });

    await expect(provePonsV2(client, { mode: "recent" })).rejects.toBe(transportFailure);
  });

  it("rejects a well-formed block header returned at the wrong requested height", async () => {
    const { mock, client } = mockClient();
    mock.getBlock.mockResolvedValueOnce(blockHeader(989n));
    await expect(provePonsV2(client, { mode: "recent" })).rejects.toMatchObject({
      code: "STATE_BLOCK_HASH_CHANGED",
      stage: "state_block",
      context: { blockNumber: 988n },
    });
  });

  it("rejects a changed event block at the final canonicality check", async () => {
    const { mock, client } = mockClient();
    mock.getBlock
      .mockResolvedValueOnce(blockHeader(988n))
      .mockResolvedValueOnce(blockHeader(900n))
      .mockResolvedValueOnce(blockHeader(988n))
      .mockResolvedValueOnce(blockHeader(988n))
      .mockResolvedValueOnce(blockHeader(900n, `0x${"c".repeat(64)}`));
    await expect(provePonsV2(client, { mode: "recent" })).rejects.toMatchObject({
      code: "EVENT_BLOCK_HASH_MISMATCH",
      stage: "event_block",
    });
    expect(mock.readContract).toHaveBeenCalledTimes(4);
  });

  it("rejects a state block change at the final canonicality check", async () => {
    const { mock, client } = mockClient();
    for (const blockNumber of [988n, 900n, 988n, 988n, 900n])
      mock.getBlock.mockResolvedValueOnce(blockHeader(blockNumber));
    mock.getBlock.mockResolvedValueOnce(blockHeader(988n, `0x${"c".repeat(64)}`));
    await expect(provePonsV2(client, { mode: "recent" })).rejects.toMatchObject({
      code: "STATE_BLOCK_HASH_CHANGED",
      stage: "state_block",
    });
    expect(mock.getBlock).toHaveBeenCalledTimes(6);
  });

  it.each([
    ["invalid search options", () => ({ maxChunks: 0 }), "INVALID_SEARCH_OPTIONS"],
    ["invalid confirmation depth", () => ({ confirmations: 0 }), "INVALID_SEARCH_OPTIONS"],
    [
      "ambiguous recent mode and anchor",
      () => ({
        mode: "recent",
        anchor: { blockNumber: 900n, blockHash, transactionHash, logIndex: 0 },
      }),
      "INVALID_SEARCH_OPTIONS",
    ],
    [
      "insufficient chain height",
      (mock: ReturnType<typeof mockClient>["mock"]) => {
        mock.getBlockNumber.mockResolvedValue(1n);
        return {};
      },
      "CHAIN_HEIGHT_INSUFFICIENT",
    ],
    [
      "missing factory code",
      (mock: ReturnType<typeof mockClient>["mock"]) => {
        mock.getCode.mockResolvedValueOnce("0x");
        return {};
      },
      "CONTRACT_CODE_MISSING",
    ],
    [
      "too many logs",
      (mock: ReturnType<typeof mockClient>["mock"]) => {
        mock.getLogs.mockResolvedValue(Array(1001).fill(eventLog));
        return {};
      },
      "LOG_RESPONSE_LIMIT_EXCEEDED",
    ],
    [
      "wrong emitter",
      (mock: ReturnType<typeof mockClient>["mock"]) => {
        mock.getLogs.mockResolvedValue([{ ...eventLog, address: zeroAddress }]);
        return {};
      },
      "LOG_EMITTER_MISMATCH",
    ],
    [
      "incomplete provenance",
      (mock: ReturnType<typeof mockClient>["mock"]) => {
        mock.getLogs.mockResolvedValue([{ ...eventLog, blockHash: null }]);
        return {};
      },
      "LOG_PROVENANCE_INCOMPLETE",
    ],
    [
      "missing block number and log index",
      (mock: ReturnType<typeof mockClient>["mock"]) => {
        mock.getLogs.mockResolvedValue([
          { ...eventLog, blockNumber: undefined, logIndex: undefined },
        ]);
        return {};
      },
      "LOG_PROVENANCE_INCOMPLETE",
    ],
    [
      "missing recent launch",
      (mock: ReturnType<typeof mockClient>["mock"]) => {
        mock.getLogs.mockResolvedValue([]);
        return { maxChunks: 1 };
      },
      "RECENT_LAUNCH_NOT_FOUND",
    ],
    [
      "zero event token",
      (mock: ReturnType<typeof mockClient>["mock"]) => {
        mock.getLogs.mockResolvedValue([
          { ...eventLog, topics: [topics[0], `0x${"0".repeat(64)}`, topics[2], topics[3]] },
        ]);
        return {};
      },
      "ONCHAIN_ADDRESS_INVALID",
    ],
    [
      "malformed factory token",
      (mock: ReturnType<typeof mockClient>["mock"]) => {
        mock.readContract.mockResolvedValueOnce({ ...factoryState, token: "invalid" });
        return {};
      },
      "CONTRACT_STATE_MISMATCH",
    ],
  ] as const)("codes %s as %s", async (_label, setup, code) => {
    const { mock, client } = mockClient();
    const options = setup(mock);
    await expect(provePonsV2(client, { ...options, mode: "recent" })).rejects.toMatchObject({
      code,
    });
  });
});
