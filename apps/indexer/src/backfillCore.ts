import { createHash } from "node:crypto";

import { getAddress, isAddress, zeroAddress, type Address } from "viem";

export const MP003A_LIMIT_DEFAULTS = {
  // One block makes the checkpoint prefix and in-block progress exact.
  maxBlockRange: 1,
  // A valid Pons V2 event contains four 32-byte topics and 96 bytes of data, so
  // its identity-encoded JSON-RPC representation exceeds 512 bytes. This cap is
  // therefore implied by the 2 MiB response bound, not an arbitrary block cap.
  maxLogs: 4_096,
  maxLogsPerCommit: 2,
  maxAttempts: 80,
  maxRetriesPerOperation: 1,
  maxRuntimeMs: 5 * 60_000,
  requestTimeoutMs: 3_000,
  maxResponseBytes: 2 * 1024 * 1024,
  maxQuarantines: 25,
  maxQuarantineBytes: 1_024,
  maxQuarantineRunBytes: 16 * 1_024,
  maxLogBytes: 2_048,
  maxStructuredLogs: 200,
} as const;

export type BackfillArgs = { fromBlock: bigint; toBlock: bigint; providerAlias: string };

export type BackfillFailureCode =
  | "CONFIG_INVALID"
  | "PERSISTENCE_STARTUP_FAILED"
  | "PERSISTENCE_OPERATION_FAILED"
  | "INTERNAL_FAILURE"
  | "RAW_EVIDENCE_CONFLICT"
  | "RPC_LOG_PROVENANCE_INCOMPLETE"
  | "RPC_RESPONSE_TOO_LARGE"
  | "RPC_CONTENT_ENCODING_UNSUPPORTED"
  | "RPC_RATE_LIMITED"
  | "RPC_REQUEST_FAILED"
  | "RPC_JSONRPC_DETERMINISTIC"
  | "RPC_TIMEOUT"
  | "RUN_DEADLINE_EXCEEDED"
  | "RPC_ATTEMPT_LIMIT_EXCEEDED"
  | "CHECKPOINT_STREAM_MISMATCH"
  | "CHECKPOINT_CLAIM_LOST"
  | "CANONICALITY_MISMATCH"
  | "QUARANTINE_LIMIT_EXCEEDED"
  | "DEPLOYMENT_CODE_MISMATCH"
  | "CHAIN_ID_MISMATCH"
  | "CONTRACT_CODE_MISSING"
  | "CONTRACT_STATE_MISMATCH"
  | "ABI_DECODE_FAILED"
  | "ONCHAIN_ADDRESS_INVALID"
  | "LOG_EMITTER_MISMATCH";

export class BackfillFailure extends Error {
  constructor(
    readonly code: BackfillFailureCode,
    readonly stage: string,
    readonly retryable = false,
  ) {
    super(code);
    this.name = "BackfillFailure";
  }
}

function finiteDecimal(value: string | undefined): bigint | undefined {
  if (!value || !/^(0|[1-9][0-9]*)$/.test(value)) return undefined;
  return BigInt(value);
}

/** Parses required finite CLI coordinates before any environment or network access. */
export function parseBackfillArgs(argv: readonly string[]): BackfillArgs {
  const values = new Map<string, string>();
  const tokens = argv[0] === "--" ? argv.slice(1) : argv;
  for (let index = 0; index < tokens.length; index += 2) {
    const key = tokens[index];
    const value = tokens[index + 1];
    if (!key || !value || !["--from-block", "--to-block", "--provider-alias"].includes(key)) {
      throw new BackfillFailure("CONFIG_INVALID", "argument_validation");
    }
    if (values.has(key)) throw new BackfillFailure("CONFIG_INVALID", "argument_validation");
    values.set(key, value);
  }
  const fromBlock = finiteDecimal(values.get("--from-block"));
  const toBlock = finiteDecimal(values.get("--to-block"));
  const providerAlias = values.get("--provider-alias") ?? "configured-rpc";
  if (
    fromBlock === undefined ||
    toBlock === undefined ||
    fromBlock > toBlock ||
    toBlock - fromBlock + 1n > 100_000n ||
    !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(providerAlias)
  ) {
    throw new BackfillFailure("CONFIG_INVALID", "argument_validation");
  }
  return { fromBlock, toBlock, providerAlias };
}

export function stableFingerprint(value: Record<string, string>): string {
  const canonical = Object.entries(value)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, entry]) => `${key}:${entry}`)
    .join("\n");
  return createHash("sha256").update(canonical).digest("hex");
}

export function streamKey(input: {
  sourceDeploymentId: string;
  processingIdentityId: string;
  fromBlock: bigint;
  toBlock: bigint;
}): string {
  return stableFingerprint({
    sourceDeploymentId: input.sourceDeploymentId,
    processingIdentityId: input.processingIdentityId,
    mode: "backfill",
    fromBlock: input.fromBlock.toString(10),
    toBlock: input.toBlock.toString(10),
  });
}

export type CompleteLog = {
  address: Address;
  data: `0x${string}`;
  topics: `0x${string}`[];
  blockNumber: bigint;
  blockHash: `0x${string}`;
  transactionHash: `0x${string}`;
  logIndex: number;
};

const hashPattern = /^0x[0-9a-fA-F]{64}$/;
const bytesPattern = /^0x(?:[0-9a-fA-F]{2})*$/;

/** The provenance gate intentionally precedes decoding and any quarantine identity. */
export function validateLogProvenance(
  value: unknown,
  fromBlock: bigint,
  toBlock: bigint,
): CompleteLog[] {
  if (!Array.isArray(value))
    throw new BackfillFailure("RPC_LOG_PROVENANCE_INCOMPLETE", "log_provenance", true);
  const seen = new Map<string, string>();
  const accepted: CompleteLog[] = [];
  for (const item of value) {
    const log = item as Record<string, unknown>;
    const blockNumber = typeof log.blockNumber === "bigint" ? log.blockNumber : undefined;
    if (
      typeof log.address !== "string" ||
      !isAddress(log.address) ||
      !bytesPattern.test(String(log.data)) ||
      !Array.isArray(log.topics) ||
      !log.topics.every((topic) => typeof topic === "string" && hashPattern.test(topic)) ||
      blockNumber === undefined ||
      blockNumber < fromBlock ||
      blockNumber > toBlock ||
      typeof log.blockHash !== "string" ||
      !hashPattern.test(log.blockHash) ||
      typeof log.transactionHash !== "string" ||
      !hashPattern.test(log.transactionHash) ||
      typeof log.logIndex !== "number" ||
      !Number.isSafeInteger(log.logIndex) ||
      log.logIndex < 0
    ) {
      throw new BackfillFailure("RPC_LOG_PROVENANCE_INCOMPLETE", "log_provenance", true);
    }
    const normalized: CompleteLog = {
      address: getAddress(log.address),
      data: log.data as `0x${string}`,
      topics: log.topics as `0x${string}`[],
      blockNumber,
      blockHash: log.blockHash.toLowerCase() as `0x${string}`,
      transactionHash: log.transactionHash.toLowerCase() as `0x${string}`,
      logIndex: log.logIndex,
    };
    const identity = `${normalized.blockHash}:${normalized.transactionHash}:${normalized.logIndex}`;
    const content = stableFingerprint({
      address: normalized.address,
      data: normalized.data,
      topics: normalized.topics.join(","),
      blockNumber: normalized.blockNumber.toString(10),
    });
    const prior = seen.get(identity);
    if (prior && prior !== content)
      throw new BackfillFailure("RPC_LOG_PROVENANCE_INCOMPLETE", "log_provenance", true);
    if (!prior) {
      seen.set(identity, content);
      accepted.push(normalized);
    }
  }
  return accepted.sort((left, right) => {
    if (left.blockNumber < right.blockNumber) return -1;
    if (left.blockNumber > right.blockNumber) return 1;
    return (
      left.transactionHash.localeCompare(right.transactionHash) || left.logIndex - right.logIndex
    );
  });
}

export function normalizeQuoteAsset(
  rawPairToken: Address,
):
  | { kind: "native"; address: null; rawPairToken: Address }
  | { kind: "erc20"; address: Address; rawPairToken: Address } {
  if (rawPairToken === zeroAddress) return { kind: "native", address: null, rawPairToken };
  return { kind: "erc20", address: getAddress(rawPairToken), rawPairToken };
}

export function boundedJson(value: unknown, limit: number): string {
  const json = JSON.stringify(value, (_key, item: unknown) =>
    typeof item === "bigint" ? item.toString(10) : item,
  );
  return json.length <= limit ? json : json.slice(0, Math.max(0, limit - 3)) + "...";
}
