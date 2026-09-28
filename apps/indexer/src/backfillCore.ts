import { createHash } from "node:crypto";

import { getAddress, isAddress, zeroAddress, type Address } from "viem";

export const MP003A_LIMIT_DEFAULTS = {
  // One block makes the checkpoint prefix and in-block progress exact.
  maxBlockRange: 1,
  // A valid Pons V2 event contains four 32-byte topics and 96 bytes of data, so
  // its identity-encoded JSON-RPC representation exceeds 512 bytes. This cap is
  // therefore implied by the 2 MiB response bound, not an arbitrary block cap.
  maxLogs: 4_096,
  maxLogsPerCommit: 1,
  // TokenLaunched has exactly four indexed topics and 96 bytes of data. Keep a
  // little decoding headroom while never allowing response-sized raw evidence.
  maxRawLogTopics: 4,
  maxRawLogTopicBytes: 32,
  maxRawLogDataBytes: 1_024,
  maxInProgressRemainderBytes: 1_024 * 1_024,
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

/** PostgreSQL INTEGER maximum for every persisted MP-003A log-index field. */
export const MAX_PERSISTED_LOG_INDEX = 2_147_483_647;
/** PostgreSQL BIGINT maximum for persisted MP-003A block-number evidence. */
export const MAX_PERSISTED_BLOCK_NUMBER = 9_223_372_036_854_775_807n;

export type BackfillArgs = { fromBlock: bigint; toBlock: bigint; providerAlias: string };

export type BackfillFailureCode =
  | "CONFIG_INVALID"
  | "PERSISTENCE_STARTUP_FAILED"
  | "PERSISTENCE_OPERATION_FAILED"
  | "INTERNAL_FAILURE"
  | "SOURCE_DEPLOYMENT_CONFLICT"
  | "ABI_FRAGMENT_SET_CONFLICT"
  | "PROCESSING_IDENTITY_CONFLICT"
  | "RAW_EVIDENCE_CONFLICT"
  | "PROCESSING_OUTCOME_CONFLICT"
  | "RAW_LOG_CONTENT_INVALID"
  | "RPC_LOG_PROVENANCE_INCOMPLETE"
  | "RPC_RESPONSE_TOO_LARGE"
  | "RPC_CONTENT_ENCODING_UNSUPPORTED"
  | "RPC_RATE_LIMITED"
  | "RPC_REQUEST_FAILED"
  | "RPC_JSONRPC_DETERMINISTIC"
  | "RPC_TIMEOUT"
  | "RUN_DEADLINE_EXCEEDED"
  | "RPC_ATTEMPT_LIMIT_EXCEEDED"
  | "RANGE_NOT_CONFIRMED"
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
    fromBlock > MAX_PERSISTED_BLOCK_NUMBER ||
    toBlock > MAX_PERSISTED_BLOCK_NUMBER ||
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
  rawContentViolation?: "topic_count" | "topic_size" | "topic_shape" | "data_size";
};

const hashPattern = /^0x[0-9a-fA-F]{64}$/;
const bytesPattern = /^0x(?:[0-9a-fA-F]{2})*$/;

function hexByteLength(value: string): number {
  return (value.length - 2) / 2;
}

function rawContentViolation(
  topics: readonly `0x${string}`[],
  data: `0x${string}`,
): CompleteLog["rawContentViolation"] {
  if (topics.length > MP003A_LIMIT_DEFAULTS.maxRawLogTopics) return "topic_count";
  if (topics.some((topic) => hexByteLength(topic) > MP003A_LIMIT_DEFAULTS.maxRawLogTopicBytes))
    return "topic_size";
  if (topics.some((topic) => !hashPattern.test(topic))) return "topic_shape";
  if (hexByteLength(data) > MP003A_LIMIT_DEFAULTS.maxRawLogDataBytes) return "data_size";
  return undefined;
}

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
      !log.topics.every((topic) => typeof topic === "string" && bytesPattern.test(topic)) ||
      blockNumber === undefined ||
      blockNumber > MAX_PERSISTED_BLOCK_NUMBER ||
      blockNumber < fromBlock ||
      blockNumber > toBlock ||
      typeof log.blockHash !== "string" ||
      !hashPattern.test(log.blockHash) ||
      typeof log.transactionHash !== "string" ||
      !hashPattern.test(log.transactionHash) ||
      typeof log.logIndex !== "number" ||
      !Number.isSafeInteger(log.logIndex) ||
      log.logIndex < 0 ||
      log.logIndex > MAX_PERSISTED_LOG_INDEX
    ) {
      throw new BackfillFailure("RPC_LOG_PROVENANCE_INCOMPLETE", "log_provenance", true);
    }
    // The preceding gate establishes these runtime shapes; retain the explicit
    // narrowing because Record<string, unknown> does not carry it forward.
    const rawData = log.data as string;
    const rawTopics = log.topics as string[];
    const data = rawData.toLowerCase() as `0x${string}`;
    const topics = rawTopics.map((topic) => topic.toLowerCase() as `0x${string}`);
    const contentViolation = rawContentViolation(topics, data);
    // A bounded, fully provenanced content violation is a poison event, not a
    // provider-wide provenance failure. Its exact canonical bytes are retained
    // for immutable evidence and quarantine. Required block, transaction, and
    // log-index provenance was already validated above and remains terminal.
    const normalized: CompleteLog = {
      address: getAddress(log.address),
      data,
      topics,
      blockNumber,
      blockHash: log.blockHash.toLowerCase() as `0x${string}`,
      transactionHash: log.transactionHash.toLowerCase() as `0x${string}`,
      logIndex: log.logIndex,
      ...(contentViolation ? { rawContentViolation: contentViolation } : {}),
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
  // Preserve provider order here. The in-block state machine separately sorts
  // for work selection, but validates a saved observed remainder against the
  // response order before it can treat a partial block as complete.
  return accepted;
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
  const json =
    JSON.stringify(value, (_key, item: unknown) =>
      typeof item === "bigint" ? item.toString(10) : item,
    ) ?? "null";
  if (Buffer.byteLength(json) <= limit) return json;
  // Structured diagnostics may be reduced, but must remain valid JSON. Raw
  // evidence never calls this helper: its exact bytes are validated above.
  const fallback = '{"truncated":true}';
  return Buffer.byteLength(fallback) <= limit ? fallback : "null";
}
