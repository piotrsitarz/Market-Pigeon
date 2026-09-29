import { describe, expect, it } from "vitest";
import { zeroAddress } from "viem";

import {
  BackfillFailure,
  boundedJson,
  MAX_PERSISTED_BLOCK_NUMBER,
  MP003A_LIMIT_DEFAULTS,
  normalizeQuoteAsset,
  parseBackfillArgs,
  stableFingerprint,
  streamKey,
  validateLogProvenance,
} from "./backfillCore.js";

const log = {
  address: "0x1111111111111111111111111111111111111111",
  data: "0x",
  topics: [`0x${"a".repeat(64)}`],
  blockNumber: 10n,
  blockHash: `0x${"b".repeat(64)}`,
  transactionHash: `0x${"c".repeat(64)}`,
  logIndex: 3,
};

describe("MP-003A bounded backfill core", () => {
  it("rejects absent, invalid, inverted, and unbounded ranges before I/O", () => {
    for (const args of [
      [],
      ["--from-block", "1"],
      ["--from-block", "2", "--to-block", "1"],
      ["--from-block", "0", "--to-block", "100000"],
    ]) {
      expect(() => parseBackfillArgs(args)).toThrow(BackfillFailure);
    }
    expect(
      parseBackfillArgs([
        "--from-block",
        MAX_PERSISTED_BLOCK_NUMBER.toString(10),
        "--to-block",
        MAX_PERSISTED_BLOCK_NUMBER.toString(10),
      ]),
    ).toMatchObject({ fromBlock: MAX_PERSISTED_BLOCK_NUMBER, toBlock: MAX_PERSISTED_BLOCK_NUMBER });
    expect(
      parseBackfillArgs([
        "--from-block",
        (MAX_PERSISTED_BLOCK_NUMBER - 1n).toString(10),
        "--to-block",
        MAX_PERSISTED_BLOCK_NUMBER.toString(10),
      ]),
    ).toMatchObject({ toBlock: MAX_PERSISTED_BLOCK_NUMBER });
    for (const args of [
      [
        "--from-block",
        (MAX_PERSISTED_BLOCK_NUMBER + 1n).toString(10),
        "--to-block",
        (MAX_PERSISTED_BLOCK_NUMBER + 1n).toString(10),
      ],
      [
        "--from-block",
        MAX_PERSISTED_BLOCK_NUMBER.toString(10),
        "--to-block",
        (MAX_PERSISTED_BLOCK_NUMBER + 1n).toString(10),
      ],
    ]) {
      expect(() => parseBackfillArgs(args)).toThrow("CONFIG_INVALID");
    }
  });

  it("accepts pnpm's leading argument separator", () => {
    expect(parseBackfillArgs(["--", "--from-block", "10", "--to-block", "10"])).toMatchObject({
      fromBlock: 10n,
      toBlock: 10n,
    });
  });

  it("uses deterministic processing/checkpoint identities including the finite range", () => {
    const left = streamKey({
      sourceDeploymentId: "source",
      processingIdentityId: "identity",
      fromBlock: 1n,
      toBlock: 2n,
    });
    const right = streamKey({
      sourceDeploymentId: "source",
      processingIdentityId: "identity",
      fromBlock: 1n,
      toBlock: 3n,
    });
    expect(left).not.toBe(right);
    expect(stableFingerprint({ b: "2", a: "1" })).toBe(stableFingerprint({ a: "1", b: "2" }));
  });

  it("requires complete immutable provenance and rejects conflicting duplicates", () => {
    expect(validateLogProvenance([log, { ...log }], 10n, 10n)).toHaveLength(1);
    for (const malformed of [
      { ...log, blockNumber: undefined },
      { ...log, blockHash: "0x1" },
      { ...log, transactionHash: undefined },
      { ...log, logIndex: -1 },
      { ...log, blockNumber: 11n },
      { ...log, data: "not-bytes" },
    ]) {
      expect(() => validateLogProvenance([malformed], 10n, 10n)).toThrow(
        "RPC_LOG_PROVENANCE_INCOMPLETE",
      );
    }
    expect(() => validateLogProvenance([log, { ...log, data: "0x12" }], 10n, 10n)).toThrow(
      "RPC_LOG_PROVENANCE_INCOMPLETE",
    );
  });

  it("canonicalizes byte-equivalent data and topics before immutable evidence identity", () => {
    const lower = validateLogProvenance(
      [{ ...log, data: "0xabcd", topics: [`0x${"ab".repeat(32)}`] }],
      10n,
      10n,
    )[0];
    const upper = validateLogProvenance(
      [{ ...log, data: "0xABCD", topics: [`0x${"AB".repeat(32)}`] }],
      10n,
      10n,
    )[0];
    expect(upper).toEqual(lower);
    expect(upper).toMatchObject({ data: "0xabcd", topics: [`0x${"ab".repeat(32)}`] });
  });

  it("marks bounded oversized raw contents for quarantine and preserves valid boundary JSON", () => {
    const boundary = {
      ...log,
      data: `0x${"ab".repeat(MP003A_LIMIT_DEFAULTS.maxRawLogDataBytes)}`,
      topics: Array.from(
        { length: MP003A_LIMIT_DEFAULTS.maxRawLogTopics },
        () => `0x${"a".repeat(64)}`,
      ),
    };
    expect(validateLogProvenance([boundary], 10n, 10n)).toHaveLength(1);
    for (const oversized of [
      {
        ...log,
        topics: Array.from(
          { length: MP003A_LIMIT_DEFAULTS.maxRawLogTopics + 1 },
          () => log.topics[0],
        ),
      },
      { ...log, topics: [`0x${"a".repeat(66)}`] },
      { ...log, data: `0x${"ab".repeat(MP003A_LIMIT_DEFAULTS.maxRawLogDataBytes + 1)}` },
    ]) {
      expect(validateLogProvenance([oversized], 10n, 10n)[0]).toMatchObject({
        rawContentViolation: expect.any(String),
      });
    }
    const reduced = boundedJson({ payload: "x".repeat(100) }, 20);
    expect(() => JSON.parse(reduced)).not.toThrow();
  });

  it("preserves the native zero sentinel without creating an ERC-20 identity", () => {
    expect(normalizeQuoteAsset(zeroAddress)).toEqual({
      kind: "native",
      address: null,
      rawPairToken: zeroAddress,
    });
    expect(normalizeQuoteAsset("0x2222222222222222222222222222222222222222")).toEqual({
      kind: "erc20",
      address: "0x2222222222222222222222222222222222222222",
      rawPairToken: "0x2222222222222222222222222222222222222222",
    });
  });
});
